/**
 * Desktop Hub · Sunlit Loft AI Studio (Refactored Motion, NPC HUD, Tactile Drag & Perf).
 * Preserves 100% of existing WebSocket, AI focus/ack, desktop toggle, weather & Bluetooth audio bridge APIs.
 */
import { store } from './js/store.js';
import { getCurrentHour, sampleDayNight } from './js/time-system.js';
import { OutdoorWeatherRenderer } from './js/weather-system.js';
import { IndoorAtmosphere, CalicoCat } from './js/room-scene.js';
import { LoftCharacter, updateNpcHudLayout } from './js/character-fsm.js';
import { LoftHud, showToast } from './js/ui-hud.js';
import { AmbientSound } from './js/ambient-audio.js';

let ws = null;
let lastBeat = 0;
let reconnectTimer = null;
let prevAiStatus = {};
let characters = [];
let cat = null;
let outdoor = null;
let indoor = null;
let hud = null;
let ambient = new AmbientSound();
let stageEl = null;
let glowEl = null;
let stageSize = { width: 1600, height: 576 };

function triggerVibrate() {
  try {
    if (navigator.vibrate) navigator.vibrate([55, 40, 55]);
  } catch (_) {}
}

function focusAiApp(node, app) {
  fetch('/api/ai/focus', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ node, app }),
  })
    .then((res) => res.json().then((data) => {
      if (!res.ok) throw new Error(data.detail || '切换失败');
      showToast(data.message || '已切换应用', false);
    }))
    .catch((err) => showToast(err.message || '无法打开软件', true));
}

function toggleDesktop(node) {
  fetch('/api/desktop', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ node, app: 'desktop' }),
  })
    .then((res) => res.json().then((data) => {
      if (!res.ok) throw new Error(data.detail || '切换失败');
      showToast(data.message || '已切换显示桌面', false);
    }))
    .catch((err) => showToast(err.message || '无法显示桌面', true));
}

function fetchWeather(force = false) {
  fetch('/api/weather' + (force ? '?force=1' : ''))
    .then((r) => (r.ok ? r.json() : null))
    .then((data) => {
      if (data && data.ok) {
        store.weather = data;
        hud?.updateWeatherPanel();
        ambient.syncCondition(store.getActiveWeatherCondition());
      }
    })
    .catch(() => {});
}

function setWeatherCity(city) {
  fetch('/api/weather/config', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ city }),
  })
    .then((r) => r.json().then((d) => {
      if (!r.ok) throw new Error(d.detail || '切换城市失败');
      if (d.weather) store.weather = d.weather;
      store.savePrefs({ weatherPreview: 'auto', weatherEnabled: true });
      hud?.updateWeatherPanel();
      hud?.syncSettingsUI();
      showToast(`已切换城市：${d.city}`, false);
    }))
    .catch((err) => showToast(err.message || '更新城市失败', true));
}

// Native Android WebView Bluetooth audio bridge compatibility
window.__onHubAudioState = function (st) {
  const prevErr = store.audio.error;
  if (st) store.audio = { ...store.audio, ...st };
  hud?.updateAudio(store.audio);
  if (st && st.enabled && st.error && st.error !== prevErr) {
    showToast('音频转发异常：' + st.error, true);
  }
};

function toggleAudioBridge() {
  const nativeBridge = window.DesktopHubAudio;
  if (!nativeBridge || typeof nativeBridge.toggle !== 'function') {
    showToast('请在红米 9A App 屏幕上点击开启蓝牙传声', false);
    return;
  }
  try {
    const wasBt = !!store.audio.bluetooth;
    const wasEnabled = !!store.audio.enabled;
    const on = nativeBridge.toggle();
    const raw = nativeBridge.getState ? nativeBridge.getState() : '';
    if (raw) {
      store.audio = { ...store.audio, ...JSON.parse(raw) };
      hud?.updateAudio(store.audio);
    }
    if (!wasBt && !wasEnabled) {
      if (store.audio.savedBtName) {
        showToast('🎧 正在回连 ' + store.audio.savedBtName + '…', false);
      } else {
        showToast('已打开手机蓝牙设置，请连接蓝牙耳机', false);
      }
    } else if (on) {
      showToast('🎧 已开启电脑音频 → ' + (store.audio.btName || '蓝牙耳机'), false);
    } else {
      showToast('已暂停电脑音频转发', false);
    }
  } catch (_) {
    showToast('切换音频失败', true);
  }
}

function highlightFurnitureZone(zone) {
  if (!glowEl) return;
  if (!zone || !zone.highlight) {
    glowEl.hidden = true;
    return;
  }
  const h = zone.highlight;
  glowEl.style.left = (h.x * 100).toFixed(2) + '%';
  glowEl.style.top = (h.y * 100).toFixed(2) + '%';
  glowEl.style.width = (h.w * 100).toFixed(2) + '%';
  glowEl.style.height = (h.h * 100).toFixed(2) + '%';
  glowEl.dataset.label = zone.label || '';
  glowEl.hidden = false;
}

function handleSnapshot(data) {
  store.local = data.local || data;
  store.remote = data.remote || null;
  store.aiCards = data.aiCards || [];

  hud.updatePcRow('local', store.local);
  hud.updatePcRow('remote', store.remote);

  for (let i = 0; i < characters.length; i++) {
    const item = store.aiCards[i];
    if (!item) continue;
    const key = item.key || String(i);
    const prev = prevAiStatus[key];
    if (prev === 'running' && (item.status === 'done' || item.status === 'error')) {
      triggerVibrate();
    }
    prevAiStatus[key] = item.status;
    characters[i].applyBusinessData(item);
  }
}

function scheduleReconnect() {
  if (reconnectTimer) return;
  reconnectTimer = setTimeout(() => {
    reconnectTimer = null;
    connectWs();
  }, 2000);
}

function connectWs() {
  if (ws && (ws.readyState === 0 || ws.readyState === 1)) return;
  store.connected = 'connecting';
  hud?.updateConnection('connecting');
  const proto = location.protocol === 'https:' ? 'wss://' : 'ws://';
  try {
    ws = new WebSocket(proto + location.host + '/ws');
  } catch (_) {
    store.connected = 'offline';
    hud?.updateConnection('offline');
    scheduleReconnect();
    return;
  }

  lastBeat = Date.now();
  ws.onopen = () => {
    lastBeat = Date.now();
    store.connected = 'online';
    hud?.updateConnection('online');
  };
  ws.onmessage = (ev) => {
    lastBeat = Date.now();
    store.connected = 'online';
    hud?.updateConnection('online');
    try {
      handleSnapshot(JSON.parse(ev.data));
    } catch (_) {}
  };
  ws.onerror = () => {
    try { ws.close(); } catch (_) {}
  };
  ws.onclose = () => {
    store.connected = 'offline';
    hud?.updateConnection('offline');
    scheduleReconnect();
  };
}

async function boot() {
  stageEl = document.getElementById('loft-stage');
  glowEl = document.getElementById('furniture-glow');
  const outdoorCanvas = document.getElementById('layer-outdoor');
  const indoorCanvas = document.getElementById('layer-lighting');
  const charLayer = document.getElementById('layer-characters');
  const hudLayer = document.getElementById('layer-bubbles');

  const manifest = await fetch('/assets/manifest.json').then((r) => r.json());

  const refreshStageSize = () => {
    const r = stageEl.getBoundingClientRect();
    if (r.width > 0 && r.height > 0) {
      stageSize = { width: r.width, height: r.height };
      outdoor?.resize(r.width, r.height);
      indoor?.resize(r.width, r.height);
      for (const ch of characters) ch.commitTransform(false);
    }
  };

  hud = new LoftHud({
    focusAiApp,
    toggleDesktop,
    toggleAudioBridge,
    setWeatherCity,
  });

  outdoor = new OutdoorWeatherRenderer(outdoorCanvas);
  indoor = new IndoorAtmosphere(indoorCanvas);
  refreshStageSize();

  // Living Calico Cat
  const catEl = document.getElementById('loft-cat');
  cat = new CalicoCat(catEl, manifest.room.cat.sprites);
  catEl.addEventListener('click', (e) => {
    e.stopPropagation();
    cat.poke(characters);
  });

  // 3 Independent AI Characters
  characters = manifest.characters.map((cfg) => new LoftCharacter(
    cfg,
    charLayer,
    {
      hudLayer,
      getStageRect: () => stageEl.getBoundingClientRect(),
      getStageSize: () => stageSize,
      highlightZone: highlightFurnitureZone,
      onCharClick: (ch) => {
        if (ch.bizStatus === 'error') {
          hud.openErrorModal(ch);
        } else {
          focusAiApp(ch.cfg.node, ch.cfg.app);
        }
      },
      onHudClick: (ch) => {
        hud.openTaskStickyModal(ch);
      },
    },
  ));

  // Interactive Room Furniture Hotspots
  document.getElementById('hs-window')?.addEventListener('click', () => hud.openWeatherModal());
  document.getElementById('hs-pc-local')?.addEventListener('click', () => hud.openDeviceModal('local'));
  document.getElementById('hs-pc-remote')?.addEventListener('click', () => hud.openDeviceModal('remote'));
  document.getElementById('hs-lantern')?.addEventListener('click', (e) => {
    e.stopPropagation();
    const hour = getCurrentHour(store.prefs.timePreview);
    const day = sampleDayNight(hour, store.getActiveWeatherCondition());
    const currentlyOn = store.prefs.lampMode === 'on' || (store.prefs.lampMode === 'auto' && day.lampAuto > 0.35);
    const nextMode = currentlyOn ? 'off' : 'on';
    store.savePrefs({ lampMode: nextMode });
    showToast(nextMode === 'on' ? '🏮 已点亮复古提灯' : '🏮 已关闭复古提灯', false);
  });

  // Pointer tracking for hover head-turning (desktop mouse)
  stageEl.addEventListener('pointermove', (ev) => {
    if (ev.pointerType === 'touch') return;
    const r = stageEl.getBoundingClientRect();
    if (r.width > 0 && r.height > 0) {
      store.pointer.x = (ev.clientX - r.left) / r.width;
      store.pointer.y = (ev.clientY - r.top) / r.height;
      store.pointer.active = true;
    }
  });
  stageEl.addEventListener('pointerleave', () => { store.pointer.active = false; });

  if (window.DesktopHubAudio && typeof window.DesktopHubAudio.getState === 'function') {
    try {
      store.audio = { ...store.audio, ...JSON.parse(window.DesktopHubAudio.getState()) };
      hud.updateAudio(store.audio);
    } catch (_) {}
  }

  store.subscribe((topic) => {
    if (topic === 'prefs') {
      hud.updateWeatherPanel();
      ambient.setEnabled(store.prefs.ambientSound);
      ambient.syncCondition(store.getActiveWeatherCondition());
    }
  });

  window.addEventListener('resize', refreshStageSize);

  // Split-cadence animation loop (30fps characters, 15fps outdoor weather, 10fps indoor lighting)
  let lastTs = performance.now();
  let accum = 0;
  let outdoorAccum = 1;
  let indoorAccum = 1;
  let lastOutFx = { lightningFlash: 0, wind: 0.15 };

  function frame(ts) {
    requestAnimationFrame(frame);
    if (document.hidden) {
      lastTs = ts;
      return;
    }
    const fps = Math.max(12, Math.min(60, store.prefs.fps || 30));
    const targetDt = 1000 / fps;
    const rawDelta = Math.min(100, ts - lastTs);
    lastTs = ts;
    accum += rawDelta;
    if (accum < targetDt * 0.90) return;
    const dt = Math.min(0.1, accum / 1000);
    accum = 0;

    const weatherCond = store.getActiveWeatherCondition();
    const hour = getCurrentHour(store.prefs.timePreview);
    const dayState = sampleDayNight(hour, weatherCond);
    hud.syncDayNightTheme(dayState);

    // Outdoor weather canvas runs at ~15 FPS (or 30 FPS on high) to spare Redmi 9A GPU
    const outInterval = store.prefs.fxQuality === 'high' ? 0.033 : 0.066;
    outdoorAccum += dt;
    if (outdoorAccum >= outInterval) {
      lastOutFx = outdoor.update(outdoorAccum, dayState, weatherCond, store.prefs.fxQuality);
      outdoorAccum = 0;
    }

    const lampOn = store.prefs.lampMode === 'on'
      ? true
      : store.prefs.lampMode === 'off'
      ? false
      : dayState.lampAuto > 0.22;
    const lampStrength = store.prefs.lampMode === 'on' ? 1.0 : store.prefs.lampMode === 'off' ? 0.0 : dayState.lampAuto;
    document.getElementById('hs-lantern')?.classList.toggle('is-lit', lampOn);

    // Characters & cat always update at full configured FPS (30fps smooth!)
    cat.update(dt, dayState);
    const charCtx = { dayState, weatherCond, peers: characters, pointer: store.pointer };
    for (const ch of characters) {
      ch.update(dt, charCtx);
    }
    updateNpcHudLayout(characters, dt, stageSize);

    // Indoor lighting / sunbeam / steam / dust canvas updates at ~10 FPS (or on lightning)
    indoorAccum += dt;
    if (indoorAccum >= 0.095 || lastOutFx.lightningFlash > 0.05) {
      const localSt = store.local?.online ? (store.aiCards[0]?.status || 'idle') : 'offline';
      const remoteSt = store.remote?.online
        ? ((store.aiCards[1]?.status === 'running' || store.aiCards[2]?.status === 'running') ? 'running' : 'idle')
        : 'offline';
      indoor.updateAndDraw(indoorAccum, {
        day: dayState,
        lampOn,
        lampStrength,
        localStatus: localSt,
        remoteStatus: remoteSt,
        lightningFlash: lastOutFx.lightningFlash,
        quality: store.prefs.fxQuality,
      });
      indoorAccum = 0;
    }
  }
  requestAnimationFrame(frame);

  hud.updateClock();
  setInterval(() => {
    hud.updateClock();
    if (ws && ws.readyState === 1 && Date.now() - lastBeat > 8000) {
      ws.close();
    }
    for (let i = 0; i < characters.length; i++) {
      if (store.aiCards[i]) characters[i].updateNpcHud(store.aiCards[i]);
    }
  }, 1000);

  fetchWeather(false);
  setInterval(() => fetchWeather(false), 20 * 60 * 1000);

  document.addEventListener('visibilitychange', () => {
    if (!document.hidden && (!ws || ws.readyState > 1)) connectWs();
  });

  connectWs();
}

boot();
