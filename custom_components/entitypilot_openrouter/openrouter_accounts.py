"""Administrator-only OpenRouter credential health and account budget overview.

Secrets remain in Home Assistant config entries (agent keys) or private .storage
(management key). Never send, log, archive, or export raw credentials.
"""
from __future__ import annotations

import asyncio
import hashlib
import logging
import time
from datetime import datetime, timezone

import voluptuous as vol
from homeassistant.components import websocket_api
from homeassistant.helpers.aiohttp_client import async_get_clientsession
from homeassistant.helpers.storage import Store

from .const import DOMAIN, DEFAULT_BASE_URL
from .credential_display import mask_api_token
from .openrouter_client import OpenRouterClient, OpenRouterError

_LOGGER = logging.getLogger(__name__)
DATA_KEY = f"{DOMAIN}_account_overview"
STORAGE_KEY = f"{DOMAIN}.accounts"
CACHE_SECONDS = 300


def _amount(value):
    if value is None or isinstance(value, bool):
        return None
    try:
        numeric = float(value)
        if numeric != numeric or numeric in (float('inf'), float('-inf')):
            return None
        return round(numeric, 6)
    except (ValueError, TypeError, OverflowError):
        return None


def _safe_key_result(details: dict) -> dict:
    """Allowlist financial fields; provider-provided labels cannot become HTML."""
    if not isinstance(details, dict):
        raise ValueError('OpenRouter returned invalid key details')
    return {
        'label': str(details.get('label') or '')[:100],
        'usage': _amount(details.get('usage')),
        'usage_daily': _amount(details.get('usage_daily')),
        'usage_weekly': _amount(details.get('usage_weekly')),
        'usage_monthly': _amount(details.get('usage_monthly')),
        'limit': _amount(details.get('limit')),
        'limit_remaining': _amount(details.get('limit_remaining')),
        'limit_reset': str(details.get('limit_reset') or '')[:32] or None,
        'is_free_tier': details.get('is_free_tier') if isinstance(details.get('is_free_tier'), bool) else None,
        'disabled': details.get('disabled') if isinstance(details.get('disabled'), bool) else None,
    }


def _credential_groups(hass):
    groups = {}
    for entry in hass.config_entries.async_entries(DOMAIN):
        settings = {**entry.data, **entry.options}
        token = settings.get('api_token')
        if not isinstance(token, str) or not token:
            continue
        url = str(settings.get('base_url') or DEFAULT_BASE_URL).rstrip('/')
        digest = hashlib.sha256((url + '\0' + token).encode()).hexdigest()
        group = groups.setdefault(digest, {'token': token, 'base_url': url, 'agents': []})
        group['agents'].append({'agent_id': entry.entry_id, 'name': entry.title})
    return groups


class AccountsManager:
    def __init__(self, hass):
        self.hass = hass
        self.store = Store(hass, 1, STORAGE_KEY)
        self.management_key = ''
        self._lock = asyncio.Lock()
        self._cache = {}
        self._credit_cache = None

    async def initialize(self):
        saved = await self.store.async_load() or {}
        self.management_key = saved.get('management_key') if isinstance(saved.get('management_key'), str) else ''

    async def set_management_key(self, key):
        if key and (not isinstance(key, str) or len(key) > 2048 or len(key) < 5):
            raise ValueError('Invalid management credential')
        async with self._lock:
            await self.store.async_save({'management_key': key})
            self.management_key = key
            self._credit_cache = None

    async def _query_key(self, digest, group):
        cached = self._cache.get(digest)
        if cached and time.monotonic() - cached[0] < CACHE_SECONDS:
            return cached[1]
        client = OpenRouterClient(async_get_clientsession(self.hass), {
            'base_url': group['base_url'], 'api_token': group['token'],
            'connect_timeout': 8, 'response_timeout': 12, 'max_retries': 0,
        })
        try:
            info = _safe_key_result(await client.get_key())
            status = 'disabled' if info.get('disabled') else 'valid'
            result = {'status': status, 'details': info, 'error_category': None}
        except OpenRouterError as exc:
            status = 'invalid' if exc.http_status == 401 else 'unverified'
            result = {'status': status, 'details': None, 'error_category': exc.category}
        except Exception:
            _LOGGER.warning('OpenRouter key health lookup failed (category=unverified)')
            result = {'status': 'unverified', 'details': None, 'error_category': 'unverified'}
        self._cache[digest] = (time.monotonic(), result)
        return result

    async def _query_credits(self):
        if not self.management_key:
            return {'status': 'not_configured'}
        if self._credit_cache and time.monotonic() - self._credit_cache[0] < CACHE_SECONDS:
            return self._credit_cache[1]
        client = OpenRouterClient(async_get_clientsession(self.hass), {
            'base_url': DEFAULT_BASE_URL, 'api_token': self.management_key,
            'connect_timeout': 8, 'response_timeout': 12, 'max_retries': 0,
        })
        try:
            details = await client.get_credits()
            total = _amount(details.get('total_credits'))
            used = _amount(details.get('total_usage'))
            result = {'status': 'valid', 'total_credits': total,
                      'total_usage': used, 'remaining': round(total-used, 6) if total is not None and used is not None else None}
        except OpenRouterError as exc:
            result = {'status': 'invalid' if exc.http_status == 401 else 'unverified',
                      'error_category': exc.category}
        except Exception:
            result = {'status': 'unverified', 'error_category': 'unverified'}
        self._credit_cache = (time.monotonic(), result)
        return result

    async def overview(self, refresh=False):
        async with self._lock:
            if refresh:
                self._cache.clear()
                self._credit_cache = None
            groups = _credential_groups(self.hass)
            for digest in list(self._cache):
                if digest not in groups:
                    self._cache.pop(digest, None)
            semaphore = asyncio.Semaphore(3)
            async def collect(digest, group):
                async with semaphore:
                    return digest, await self._query_key(digest, group)
            outcomes = dict(await asyncio.gather(*(collect(d, g) for d,g in groups.items())))
            result = []
            for index, (digest, group) in enumerate(sorted(groups.items(), key=lambda item: item[1]['agents'][0]['name'].casefold()), 1):
                details = outcomes[digest]
                result.append({'id': f'key-{index}', 'masked_key': mask_api_token(group['token']),
                               'agents': sorted(group['agents'], key=lambda a: a['name'].casefold()),
                               'base_url': group['base_url'], **details})
            return {'keys': result, 'credits': await self._query_credits(),
                    'management_key_configured': bool(self.management_key),
                    'checked_at': datetime.now(timezone.utc).isoformat()}


@websocket_api.require_admin
@websocket_api.websocket_command({vol.Required('type'): f'{DOMAIN}/accounts/list', vol.Optional('refresh', default=False): bool})
@websocket_api.async_response
async def ws_accounts_list(hass, connection, msg):
    try:
        result = await hass.data[DATA_KEY].overview(refresh=msg['refresh'])
        connection.send_result(msg['id'], result)
    except Exception:
        _LOGGER.exception('Unable to load OpenRouter account overview')
        connection.send_error(msg['id'], 'accounts_unavailable', 'Unable to retrieve OpenRouter account information')


@websocket_api.require_admin
@websocket_api.websocket_command({vol.Required('type'): f'{DOMAIN}/accounts/management_key',
                                   vol.Required('api_token'): vol.All(str, vol.Length(max=2048))})
@websocket_api.async_response
async def ws_accounts_management_key(hass, connection, msg):
    try:
        await hass.data[DATA_KEY].set_management_key(msg['api_token'])
        connection.send_result(msg['id'], {'saved': True, 'configured': bool(msg['api_token'])})
    except Exception:
        connection.send_error(msg['id'], 'credential_save_failed', 'Unable to save management credential')


def register_accounts_commands(hass):
    websocket_api.async_register_command(hass, ws_accounts_list)
    websocket_api.async_register_command(hass, ws_accounts_management_key)
