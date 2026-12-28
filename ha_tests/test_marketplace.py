"""Exercise native Marketplace parsing, source archive installation and loader discovery.

The only simulated part is GitHub response bytes and atomic manager notifications.
"""
import io
import json
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import AsyncMock, Mock
import zipfile
import pytest
from awesomeversion import AwesomeVersion
from homeassistant.const import __version__
from homeassistant.components.marketplace.exceptions import MarketplaceError
from homeassistant.components.marketplace.repositories.base import RepositoryManifest
from homeassistant.components.marketplace.repositories.integration import IntegrationRepository

ROOT = Path(__file__).resolve().parent.parent
DOMAIN = "entitypilot_openrouter"
COMPONENT = ROOT / "custom_components" / DOMAIN

def release_bytes():
    """Build a GitHub-shaped source archive from the exact release tree."""
    stream = io.BytesIO()
    with zipfile.ZipFile(stream, "w", zipfile.ZIP_DEFLATED) as z:
        for p in sorted(ROOT.rglob("*")):
            rel = p.relative_to(ROOT)
            if p.is_file() and not any(
                x in {".git", "__pycache__", ".pytest_cache", ".storage"} for x in rel.parts
            ) and p.suffix not in {".pyc", ".zip", ".log"}:
                z.write(p, "ha-entitypilot-openrouter-3.3.15/" + rel.as_posix())
    return stream.getvalue()

async def test_marketplace_install_source_archive(hass, tmp_path):
    archive = await hass.async_add_executor_job(release_bytes)
    meta = (ROOT / "hacs.json").read_bytes()
    manifest = (COMPONENT / "manifest.json").read_bytes()

    async def download(url, **kwargs):
        # Native Marketplace uses typed RemoteFile URL models; only the remote
        # HTTP transport is replaced here.
        value = str(url)
        if "hacs.json" in value:
            return meta
        if "manifest.json" in value:
            return manifest
        if "archive" in value or "zip" in value:
            return archive
        raise AssertionError(f"Unexpected Marketplace request: {url!r}")

    manager = SimpleNamespace(
        hass=hass,
        core=SimpleNamespace(config_path=str(tmp_path)),
        configuration=SimpleNamespace(plugin_path="www/community", theme_path="themes"),
        version=AwesomeVersion(__version__),
        repositories=SimpleNamespace(list_installed=[]),
        async_download_file=AsyncMock(side_effect=download),
        async_dispatch=Mock(),
    )
    repo = IntegrationRepository(manager, "MeyerDaniel/ha-entitypilot-openrouter")
    metadata = RepositoryManifest.from_dict(json.loads(meta))
    assert metadata.name == "EntityPilot" and metadata.homeassistant == "2026.11.0"
    assert not metadata.zip_release and not metadata.content_in_root
    repo._check_minimum_version(metadata)
    manager.version = AwesomeVersion("2026.10.0")
    with pytest.raises(MarketplaceError):
        repo._check_minimum_version(metadata)
    manager.version = AwesomeVersion(__version__)
    writer = await repo._async_prepare_catalog_install("v3.3.15", commit=False)
    assert repo.data.domain == DOMAIN and repo.data.config_flow
    assert repo.content.path.remote == f"custom_components/{DOMAIN}"
    assert not await repo.async_replaces_built_in()
    await repo._async_write_content(writer)
    installed = tmp_path / "custom_components" / DOMAIN
    expected = {p.relative_to(COMPONENT) for p in COMPONENT.rglob("*") if p.is_file() and "__pycache__" not in p.parts and p.suffix != ".pyc"}
    actual = {p.relative_to(installed) for p in installed.rglob("*") if p.is_file()}
    assert actual == expected
    for path in expected:
        assert (installed / path).read_bytes() == (COMPONENT / path).read_bytes()
    assert not (tmp_path / "README.md").exists()
    await repo.async_check_written_content()
