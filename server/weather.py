"""Local weather proxy for Desktop Hub using Open-Meteo (no API key required)."""
import json
import logging
import threading
import time
import urllib.parse
import urllib.request

log = logging.getLogger('desktop_hub.weather')

CACHE_TTL = 2700.0  # 45 minutes to avoid shared-IP rate limiting
REQUEST_TIMEOUT = 6.0
DEFAULT_CITY = '北京'

# Pre-seeded major Chinese cities so lookups work reliably even if geocoding is slow.
CITY_COORDS = {
    '北京': (39.9042, 116.4074, '北京'),
    'beijing': (39.9042, 116.4074, '北京'),
    '上海': (31.2304, 121.4737, '上海'),
    'shanghai': (31.2304, 121.4737, '上海'),
    '广州': (23.1291, 113.2644, '广州'),
    'guangzhou': (23.1291, 113.2644, '广州'),
    '深圳': (22.5431, 114.0579, '深圳'),
    'shenzhen': (22.5431, 114.0579, '深圳'),
    '武汉': (30.5928, 114.3055, '武汉'),
    'wuhan': (30.5928, 114.3055, '武汉'),
    '杭州': (30.2741, 120.1551, '杭州'),
    'hangzhou': (30.2741, 120.1551, '杭州'),
    '成都': (30.5728, 104.0668, '成都'),
    'chengdu': (30.5728, 104.0668, '成都'),
    '重庆': (29.5630, 106.5516, '重庆'),
    '南京': (32.0603, 118.7969, '南京'),
    '西安': (34.3416, 108.9398, '西安'),
    '苏州': (31.2989, 120.5853, '苏州'),
    '天津': (39.0842, 117.2009, '天津'),
    '长沙': (28.2282, 112.9388, '长沙'),
    '郑州': (34.7466, 113.6253, '郑州'),
    '青岛': (36.0671, 120.3826, '青岛'),
    '厦门': (24.4798, 118.0894, '厦门'),
    '哈尔滨': (45.8038, 126.5349, '哈尔滨'),
    '沈阳': (41.8057, 123.4315, '沈阳'),
    '昆明': (24.8801, 102.8329, '昆明'),
    '福州': (26.0745, 119.2965, '福州'),
    '合肥': (31.8206, 117.2272, '合肥'),
    '济南': (36.6512, 117.1201, '济南'),
    '大连': (38.9140, 121.6147, '大连'),
    '宁波': (29.8683, 121.5440, '宁波'),
    '无锡': (31.4912, 120.3119, '无锡'),
    '佛山': (23.0215, 113.1214, '佛山'),
    '东莞': (23.0207, 113.7518, '东莞'),
    '石家庄': (38.0428, 114.5149, '石家庄'),
    '太原': (37.8706, 112.5489, '太原'),
    '南昌': (28.6829, 115.8582, '南昌'),
    '贵阳': (26.6470, 106.6302, '贵阳'),
    '南宁': (22.8170, 108.3665, '南宁'),
    '兰州': (36.0611, 103.8343, '兰州'),
    '海口': (20.0440, 110.1999, '海口'),
    '三亚': (18.2528, 109.5119, '三亚'),
    '香港': (22.3193, 114.1694, '香港'),
    '台北': (25.0330, 121.5654, '台北'),
}

CONDITION_LABELS = {
    'clear': '晴朗',
    'cloudy': '多云阴',
    'rain_light': '小雨',
    'rain_heavy': '暴雨',
    'thunder': '雷雨',
    'snow': '下雪',
    'fog': '大雾',
    'wind': '大风',
}


def map_wmo_condition(wmo_code, wind_kmh=0.0):
    """Map WMO weather code + wind speed into the 8 loft scene weather types."""
    try:
        code = int(wmo_code)
    except (TypeError, ValueError):
        code = 0
    try:
        wind = float(wind_kmh or 0.0)
    except (TypeError, ValueError):
        wind = 0.0

    if code in (95, 96, 99):
        return 'thunder'
    if code in (71, 73, 75, 77, 85, 86):
        return 'snow'
    if code in (65, 67, 82):
        return 'rain_heavy'
    if code in (51, 53, 55, 56, 57, 61, 63, 66, 80, 81):
        return 'rain_light'
    if code in (45, 48):
        return 'fog'
    if wind >= 32.0:
        return 'wind'
    if code in (2, 3):
        return 'cloudy'
    return 'clear'


def _http_get_json(url, timeout=REQUEST_TIMEOUT):
    req = urllib.request.Request(
        url,
        headers={'Accept': 'application/json', 'User-Agent': 'DesktopHubOffice/1.4'},
        method='GET',
    )
    with urllib.request.urlopen(req, timeout=timeout) as resp:
        return json.loads(resp.read().decode('utf-8'))


def resolve_city(city_name):
    """Resolve Chinese/English city name to (lat, lon, display_name)."""
    raw = str(city_name or DEFAULT_CITY).strip()
    if not raw:
        raw = DEFAULT_CITY
    normalized = raw.rstrip('市').strip()
    hit = CITY_COORDS.get(normalized) or CITY_COORDS.get(normalized.lower()) or CITY_COORDS.get(raw.lower())
    if hit:
        return hit

    q = urllib.parse.urlencode({'name': normalized, 'count': 1, 'language': 'zh', 'format': 'json'})
    url = f'https://geocoding-api.open-meteo.com/v1/search?{q}'
    data = _http_get_json(url)
    results = data.get('results') or []
    if results:
        first = results[0]
        return float(first['latitude']), float(first['longitude']), str(first.get('name') or normalized)
    return CITY_COORDS[DEFAULT_CITY]


def fetch_open_meteo(city_name):
    """Fetch current weather + short forecast from Open-Meteo for the given city."""
    lat, lon, display_name = resolve_city(city_name)
    params = urllib.parse.urlencode({
        'latitude': f'{lat:.4f}',
        'longitude': f'{lon:.4f}',
        'current': 'temperature_2m,relative_humidity_2m,weather_code,wind_speed_10m,apparent_temperature',
        'daily': 'weather_code,temperature_2m_max,temperature_2m_min',
        'forecast_days': 3,
        'timezone': 'auto',
    })
    url = f'https://api.open-meteo.com/v1/forecast?{params}'
    data = _http_get_json(url)
    cur = data.get('current') or {}
    wmo = int(cur.get('weather_code', 0))
    wind = float(cur.get('wind_speed_10m', 0.0))
    cond = map_wmo_condition(wmo, wind)

    daily_raw = data.get('daily') or {}
    dates = daily_raw.get('time') or []
    codes = daily_raw.get('weather_code') or []
    tmax = daily_raw.get('temperature_2m_max') or []
    tmin = daily_raw.get('temperature_2m_min') or []
    daily = []
    for i in range(min(3, len(dates), len(codes), len(tmax), len(tmin))):
        dc = map_wmo_condition(codes[i], 0.0)
        daily.append({
            'date': str(dates[i]),
            'condition': dc,
            'label': CONDITION_LABELS.get(dc, '晴朗'),
            'max': round(float(tmax[i]), 1),
            'min': round(float(tmin[i]), 1),
        })

    return {
        'ok': True,
        'city': display_name,
        'lat': round(lat, 4),
        'lon': round(lon, 4),
        'wmoCode': wmo,
        'condition': cond,
        'conditionLabel': CONDITION_LABELS.get(cond, '晴朗'),
        'temp': round(float(cur.get('temperature_2m', 20.0)), 1),
        'feelsLike': round(float(cur.get('apparent_temperature', cur.get('temperature_2m', 20.0))), 1),
        'humidity': int(round(float(cur.get('relative_humidity_2m', 45)))),
        'windKmh': round(wind, 1),
        'daily': daily,
        'updatedAt': int(time.time()),
        'source': 'open-meteo',
        'error': '',
    }


def _map_wttr_code(code, wind_kmh=0.0):
    try:
        c = int(code)
    except (TypeError, ValueError):
        c = 113
    if c in (200, 386, 389, 392, 395):
        return 'thunder'
    if c in (179, 182, 185, 227, 230, 323, 326, 329, 332, 335, 338, 368, 371, 374, 377):
        return 'snow'
    if c in (302, 305, 308, 356, 359):
        return 'rain_heavy'
    if c in (176, 263, 266, 281, 284, 293, 296, 299, 311, 314, 317, 320, 353, 362, 365):
        return 'rain_light'
    if c in (143, 248, 260):
        return 'fog'
    if float(wind_kmh or 0.0) >= 32.0:
        return 'wind'
    if c in (116, 119, 122):
        return 'cloudy'
    return 'clear'


def fetch_wttr_backup(city_name):
    """Backup zero-key weather source when Open-Meteo returns 429 on shared office IPs."""
    lat, lon, display_name = resolve_city(city_name)
    url = f'https://wttr.in/{lat:.2f},{lon:.2f}?format=j1'
    data = _http_get_json(url, timeout=6.0)
    cur = (data.get('current_condition') or [{}])[0]
    wind = float(cur.get('windspeedKmph', 0.0))
    cond = _map_wttr_code(cur.get('weatherCode', 113), wind)
    daily = []
    for day in (data.get('weather') or [])[:3]:
        hourly = day.get('hourly') or [{}]
        mid = hourly[len(hourly) // 2] if hourly else {}
        dc = _map_wttr_code(mid.get('weatherCode', 113), 0.0)
        daily.append({
            'date': str(day.get('date', '')),
            'condition': dc,
            'label': CONDITION_LABELS.get(dc, '晴朗'),
            'max': round(float(day.get('maxtempC', 0)), 1),
            'min': round(float(day.get('mintempC', 0)), 1),
        })
    return {
        'ok': True,
        'city': display_name,
        'lat': round(lat, 4),
        'lon': round(lon, 4),
        'wmoCode': int(cur.get('weatherCode', 113)),
        'condition': cond,
        'conditionLabel': CONDITION_LABELS.get(cond, '晴朗'),
        'temp': round(float(cur.get('temp_C', 20.0)), 1),
        'feelsLike': round(float(cur.get('FeelsLikeC', cur.get('temp_C', 20.0))), 1),
        'humidity': int(round(float(cur.get('humidity', 45)))),
        'windKmh': round(wind, 1),
        'daily': daily,
        'updatedAt': int(time.time()),
        'source': 'wttr.in',
        'error': '',
    }


def _fallback_payload(city_name, error=''):
    return {
        'ok': True,
        'city': str(city_name or DEFAULT_CITY).strip() or DEFAULT_CITY,
        'condition': 'clear',
        'conditionLabel': CONDITION_LABELS['clear'],
        'temp': None,
        'feelsLike': None,
        'humidity': None,
        'windKmh': 0.0,
        'daily': [],
        'updatedAt': int(time.time()),
        'source': 'fallback',
        'error': str(error or ''),
    }


class WeatherService:
    """Thread-safe cached weather provider for local FastAPI serving."""

    def __init__(self, city=DEFAULT_CITY, ttl=CACHE_TTL):
        self._lock = threading.Lock()
        self._city = str(city or DEFAULT_CITY).strip() or DEFAULT_CITY
        self._ttl = float(ttl)
        self._cache = None
        self._cached_at = 0.0

    @property
    def city(self):
        with self._lock:
            return self._city

    def set_city(self, city_name):
        clean = str(city_name or DEFAULT_CITY).strip() or DEFAULT_CITY
        with self._lock:
            changed = clean != self._city
            self._city = clean
            if changed:
                self._cache = None
                self._cached_at = 0.0
        return clean

    def get_weather(self, force=False):
        now = time.monotonic()
        with self._lock:
            city = self._city
            if not force and self._cache and (now - self._cached_at) < self._ttl:
                return dict(self._cache)

        try:
            fresh = fetch_open_meteo(city)
        except Exception as exc:
            log.warning('Open-Meteo failed for %s (%s), trying wttr.in backup', city, exc)
            try:
                fresh = fetch_wttr_backup(city)
            except Exception as exc2:
                log.warning('Backup weather failed for %s: %s', city, exc2)
                with self._lock:
                    if self._cache and self._cache.get('city') == city:
                        stale = dict(self._cache)
                        stale['error'] = '网络暂不可用，显示缓存天气'
                        return stale
                return _fallback_payload(city, error='天气服务暂不可用')

        with self._lock:
            if self._city == city:
                self._cache = fresh
                self._cached_at = time.monotonic()
        return dict(fresh)


service = WeatherService(city=DEFAULT_CITY)
