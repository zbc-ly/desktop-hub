/**
 * Central state store & persistent user preferences for Desktop Hub Loft.
 */
const STORAGE_KEY = 'desktop_hub_loft_prefs_v1';

const isMobileApp = /DesktopHubOffice|Android/i.test(navigator.userAgent || '');

export const DEFAULT_PREFS = {
  fps: isMobileApp ? 30 : 60,
  fxQuality: isMobileApp ? 'standard' : 'high', // 'low' | 'standard' | 'high'
  weatherEnabled: true,
  weatherPreview: 'auto', // 'auto' | clear | cloudy | rain_light | rain_heavy | thunder | snow | fog | wind
  timePreview: 'auto',    // 'auto' | number (hour 0..23.99)
  lampMode: 'auto',       // 'auto' | 'on' | 'off'
  ambientSound: false,
};

function loadPrefs() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return { ...DEFAULT_PREFS };
    const parsed = JSON.parse(raw);
    return { ...DEFAULT_PREFS, ...(parsed && typeof parsed === 'object' ? parsed : {}) };
  } catch (_) {
    return { ...DEFAULT_PREFS };
  }
}

export const store = {
  prefs: loadPrefs(),
  connected: 'connecting', // 'connecting' | 'online' | 'offline'
  local: null,
  remote: null,
  aiCards: [],
  audio: {
    native: false,
    enabled: false,
    streaming: false,
    bluetooth: false,
    btName: '',
    savedBtName: '',
    reconnecting: false,
    error: '',
  },
  weather: {
    city: '北京',
    condition: 'clear',
    conditionLabel: '晴朗',
    temp: null,
    feelsLike: null,
    humidity: null,
    windKmh: 0,
    daily: [],
    updatedAt: 0,
    source: 'fallback',
    error: '',
  },
  pointer: {
    x: 0.5,
    y: 0.5,
    active: false,
  },
  listeners: new Set(),

  subscribe(fn) {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  },

  emit(topic, payload) {
    for (const fn of this.listeners) {
      try {
        fn(topic, payload);
      } catch (e) {
        // Keep loop resilient
      }
    }
  },

  savePrefs(patch) {
    Object.assign(this.prefs, patch || {});
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(this.prefs));
    } catch (_) {}
    this.emit('prefs', this.prefs);
  },

  getActiveWeatherCondition() {
    if (!this.prefs.weatherEnabled) return 'clear';
    if (this.prefs.weatherPreview && this.prefs.weatherPreview !== 'auto') {
      return this.prefs.weatherPreview;
    }
    return this.weather.condition || 'clear';
  },
};
