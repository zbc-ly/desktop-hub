"""Remote secondary PC metrics collector with jitter debounce and focus relay."""
import json
import urllib.error
import urllib.request
from pathlib import Path

DEFAULT_CONFIG = {
    'localName': '',
    'weather': {
        'city': '北京',
    },
    'remote': {
        'name': '',
        'host': '192.168.1.85',
        'port': 8790,
        'token': '',
        'timeout': 2.0,
    },
}

_NO_PROXY_OPENER = urllib.request.build_opener(urllib.request.ProxyHandler({}))
_last_good = {}
_fail_streak = {}
OFFLINE_THRESHOLD = 3


def load_config(root):
    cfg = {
        'localName': DEFAULT_CONFIG['localName'],
        'weather': dict(DEFAULT_CONFIG['weather']),
        'remote': dict(DEFAULT_CONFIG['remote']),
    }
    path = Path(root) / 'office.json'
    if path.is_file():
        try:
            raw = json.loads(path.read_text(encoding='utf-8-sig'))
            if isinstance(raw.get('localName'), str) and raw['localName'].strip():
                cfg['localName'] = raw['localName'].strip()
            if isinstance(raw.get('weather'), dict):
                city = raw['weather'].get('city')
                if isinstance(city, str) and city.strip():
                    cfg['weather']['city'] = city.strip()
            if isinstance(raw.get('remote'), dict):
                cfg['remote'].update(raw['remote'])
        except Exception:
            pass
    return cfg


def save_weather_city(root, city):
    """Persist weather city into office.json without clobbering existing keys."""
    clean = str(city or '北京').strip() or '北京'
    path = Path(root) / 'office.json'
    raw = {}
    if path.is_file():
        try:
            loaded = json.loads(path.read_text(encoding='utf-8-sig'))
            if isinstance(loaded, dict):
                raw = loaded
        except Exception:
            raw = {}
    w = raw.get('weather')
    if not isinstance(w, dict):
        w = {}
    w['city'] = clean
    raw['weather'] = w
    path.write_text(json.dumps(raw, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')
    return clean


def remote_url(remote_cfg):
    if remote_cfg.get('url'):
        return str(remote_cfg['url'])
    host = str(remote_cfg.get('host', '192.168.1.85')).strip()
    port = int(remote_cfg.get('port', 8790))
    return f'http://{host}:{port}/metrics'


def fetch_remote(remote_cfg):
    """Fetch metrics JSON from the secondary PC with 3-miss offline debounce."""
    host = str(remote_cfg.get('host', '192.168.1.85')).strip()
    port = int(remote_cfg.get('port', 8790))
    name = str(remote_cfg.get('name') or host)
    short = '.' + host.split('.')[-1] if host.count('.') == 3 else name
    url = remote_url(remote_cfg)
    timeout = max(1.5, float(remote_cfg.get('timeout', 2.0)))
    token = str(remote_cfg.get('token', '')).strip()
    key = f'{host}:{port}'

    headers = {'Accept': 'application/json'}
    if token:
        headers['X-Hub-Token'] = token

    req = urllib.request.Request(url, headers=headers, method='GET')
    try:
        with _NO_PROXY_OPENER.open(req, timeout=timeout) as resp:
            data = json.loads(resp.read().decode('utf-8'))
            if not isinstance(data, dict) or 'cpu' not in data:
                raise ValueError('invalid payload')
            data['online'] = True
            data['ip'] = host
            data['shortIp'] = short
            data['label'] = name
            data['addr'] = key
            _fail_streak[key] = 0
            _last_good[key] = dict(data)
            return data
    except urllib.error.HTTPError as exc:
        err = 'Token 不匹配' if exc.code == 403 else f'HTTP {exc.code}'
        _fail_streak[key] = OFFLINE_THRESHOLD  # auth/http errors report immediately
    except Exception:
        err = '未连接 · 请在副机运行 hub-agent.exe'
        _fail_streak[key] = _fail_streak.get(key, 0) + 1

    # Absorb transient 1-2 second network/GC hiccups without flashing offline
    if _fail_streak.get(key, 0) < OFFLINE_THRESHOLD and key in _last_good:
        return dict(_last_good[key])

    return {
        'online': False,
        'ip': host,
        'shortIp': short,
        'label': name,
        'host': host,
        'addr': key,
        'error': err,
    }


def focus_remote(remote_cfg, app_id):
    """Ask the secondary PC's agent to focus or launch an AI app."""
    host = str(remote_cfg.get('host', '192.168.1.85')).strip()
    port = int(remote_cfg.get('port', 8790))
    url = f'http://{host}:{port}/focus'
    timeout = 10.0
    token = str(remote_cfg.get('token', '')).strip()

    headers = {'Content-Type': 'application/json', 'Accept': 'application/json'}
    if token:
        headers['X-Hub-Token'] = token

    body = json.dumps({'app': app_id}).encode('utf-8')
    req = urllib.request.Request(url, data=body, headers=headers, method='POST')
    try:
        with _NO_PROXY_OPENER.open(req, timeout=timeout) as resp:
            return json.loads(resp.read().decode('utf-8'))
    except urllib.error.HTTPError as exc:
        try:
            err_obj = json.loads(exc.read().decode('utf-8'))
            return {'ok': False, 'message': err_obj.get('message', f'副机返回 HTTP {exc.code}')}
        except Exception:
            return {'ok': False, 'message': '副机请更新到最新版 hub-agent.exe' if exc.code == 404 else f'副机 HTTP {exc.code}'}
    except Exception:
        return {'ok': False, 'message': '副机未连接，无法切换软件'}


def desktop_remote(remote_cfg):
    """Ask the secondary PC's agent to toggle Show Desktop (Win+D)."""
    host = str(remote_cfg.get('host', '192.168.1.85')).strip()
    port = int(remote_cfg.get('port', 8790))
    url = f'http://{host}:{port}/desktop'
    token = str(remote_cfg.get('token', '')).strip()

    headers = {'Content-Type': 'application/json', 'Accept': 'application/json'}
    if token:
        headers['X-Hub-Token'] = token

    req = urllib.request.Request(url, data=b'{}', headers=headers, method='POST')
    try:
        with _NO_PROXY_OPENER.open(req, timeout=3.0) as resp:
            return json.loads(resp.read().decode('utf-8'))
    except urllib.error.HTTPError as exc:
        return {'ok': False, 'message': '副机请更新最新版 hub-agent.exe' if exc.code == 404 else f'副机 HTTP {exc.code}'}
    except Exception:
        return {'ok': False, 'message': '副机未连接，无法显示桌面'}
