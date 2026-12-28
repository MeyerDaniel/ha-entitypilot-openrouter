# Owner acceptance and first Marketplace publication

## 1. Prepare GitHub

- Test the v3.3.15 release baseline on a fresh Home Assistant instance. See the [acceptance checklist](docs/wiki/Review.md).
- Confirm the included MIT license and anonymized screenshots before publication.
- Use the approved repository `MeyerDaniel/ha-entitypilot-openrouter`, make it public, enable Issues and Wiki, and commit the contents of this archive at the repository root on `main`. Do not upload Home Assistant credentials, backups or private run history.
- Set the GitHub repository description: **AI-assisted Home Assistant analysis and controlled actions through OpenRouter.**
- Add GitHub topics: `home-assistant`, `home-assistant-integration`, `openrouter`, `ai`, `automation`, `entitypilot`. These are GitHub repository settings, not entries in hacs.json.

## 2. Publish documentation and validate

Initialize the GitHub Wiki, clone the separate `ha-entitypilot-openrouter.wiki.git` repository, then copy the eleven Markdown documents from `wiki-publication/` into its root, commit and push. The Wiki copy points to assets and example downloads on the main repository and uses extensionless Wiki page links.

Check the GitHub Actions tab. Both `hacs/action` (the native Marketplace catalog validation action keeps its old name) and hassfest must pass **without ignored checks**. The source/documentation and Home Assistant runtime workflows must also pass, with no unresolved repository-owned warnings. Review the actual Actions annotations on the final commit; local tests alone do not establish official CI success. Verify each live contextual Help link and example download.

## 3. Publish the release and test custom repository installation

Create a full GitHub release and tag **v3.3.15** pointing to the accepted commit. The integration manifest version is `3.3.15`. Release-candidate package labels (RC2, RC3, RC4) are not published versions. Do not mark the first public stable release as a prerelease. GitHub's automatically generated source ZIP is sufficient; no separate ZIP asset, app repository or custom dashboard resource is required.

In Home Assistant 2026.11 or newer, open **Settings → Marketplace → Add from link** as an administrator with GitHub connected. Add the public repository URL, select Integration, install, restart if requested, then add EntityPilot under Devices & services. Verify the exact version, panel, docs and a real OpenRouter request.

## 4. Request catalog inclusion

Fork [hacs/default](https://github.com/hacs/default) (the native Marketplace uses this catalog), add `MeyerDaniel/ha-entitypilot-openrouter` to its `integration` list on a branch from the upstream master, and submit a pull request following the upstream instructions. Review may take months. Until approval, users can install the public release by its custom-repository link.

Official references:
- [Repository structure](https://contributors.home-assistant.io/marketplace/reference/repository-structure/)
- [Validation checks](https://contributors.home-assistant.io/marketplace/reference/validation/)
- [Catalog submission](https://contributors.home-assistant.io/marketplace/guides/catalog/)

The source and Wiki repositories are already public. The validation-fix package does not publish a release by itself. Complete the checks above before creating the release.
