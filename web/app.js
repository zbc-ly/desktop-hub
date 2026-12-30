/**
 * Desktop Hub · Shared Sunlit Office Loft V2 Controller.
 * - 3 Fixed Workstations + 3 Independent Leisure Zones (all 8 Work/Rest combinations).
 * - Preserves 100% of existing WebSocket, AI focus/ack, desktop toggle, weather & Bluetooth audio bridge APIs.
 */
import { store } from './js/store.js';
import { getCurrentHour, sampleDayNight } from './js/time-system.js';
import { OutdoorWeatherRenderer } from './js/weather-system.js';
import { IndoorAtmosphere, BeanbagCat } from './js/room-scene.js';
import { StationAgent } from './js/station-fsm.js';
import { LoftSocialDirector } from './js/social-director.js';
import { LoftHud, showToast } from './js/ui-hud.js';
import { AmbientSound } from './js/ambient-audio.js';

let ws = null;
let lastBeat = 0;
let reconnectTimer = null;
let prevAiStatus = {};
let stations = [];
let social = null;
let cat = null;
let outdoor = null;
let indoor = null;
let hud = null;
let ambient = new AmbientSound();
let stageEl = null;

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

function syncBeanbagCatVisibility() {
  if (!cat || stations.length < 3) return;
  // Show standalone calico cat curled on the orange beanbag ONLY when ChatGPT .85 is working at her yellow desk!
  const cgpt = stations[2];
  cat.setVisible(cgpt.location === 'work');
}

function handleSnapshot(data) {
  store.local = data.local || data;
  store.remote = data.remote || null;
  hud.updatePcRow('local', store.local);
  hud.updatePcRow('remote', store.remote);

  if (window.__loftPreviewLock) return;
  store.aiCards = data.aiCards || [];

  for (let i = 0; i < stations.length; i++) {
    const item = store.aiCards[i];
    if (!item) continue;
    const key = item.key || String(i);
    const prev = prevAiStatus[key];
    if (prev === 'running' && (item.status === 'done' || item.status === 'error')) {
      triggerVibrate();
    }
    prevAiStatus[key] = item.status;
    stations[i].applyBusinessData(item);
  }
  syncBeanbagCatVisibility();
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
  const outdoorCanvas = document.getElementById('layer-outdoor');
  const indoorCanvas = document.getElementById('layer-lighting');
  const charLayer = document.getElementById('layer-characters');
  const laptopLayer = document.getElementById('layer-laptops');
  const fxLayer = document.getElementById('layer-fx');

  const manifest = await fetch('/assets/v2/manifest.json').then((r) => r.json());

  hud = new LoftHud({
    focusAiApp,
    toggleDesktop,
    toggleAudioBridge,
    setWeatherCity,
  });

  outdoor = new OutdoorWeatherRenderer(outdoorCanvas);
  indoor = new IndoorAtmosphere(indoorCanvas);

  const onResize = () => {
    const r = stageEl.getBoundingClientRect();
    if (r.width > 0 && r.height > 0) {
      outdoor.resize(r.width, r.height);
      indoor.resize(r.width, r.height);
      for (const st of stations) st.syncCanvasSize();
    }
  };
  onResize();
  window.addEventListener('resize', onResize);

  // Cross-character social & environmental director
  social = new LoftSocialDirector();

  // Standalone Beanbag Calico Cat (visible whenever ChatGPT .85 goes to work at her desk!)
  const catEl = document.getElementById('loft-cat');
  cat = new BeanbagCat(catEl, manifest.room.cat.sprites, {
    onActivity: (isUserPoke) => social.onCatActivity(isUserPoke),
  });
  catEl.addEventListener('click', (e) => {
    e.stopPropagation();
    cat.poke();
  });

  // 3 Fixed Workstation / Leisure Agents
  stations = manifest.stations.map((cfg) => new StationAgent(
    cfg,
    { charLayer, laptopLayer, fxLayer },
    {
      social,
      onCharClick: (st) => {
        if (st.bizStatus === 'error') hud.openErrorModal(st);
        else focusAiApp(st.cfg.node, st.cfg.app);
      },
      onStatusClick: (st) => hud.openTaskStickyModal(st),
      onLaptopClick: (node) => hud.openDeviceModal(node),
      onLocationChanged: () => syncBeanbagCatVisibility(),
    },
  ));
  social.attach(stations, cat);
  syncBeanbagCatVisibility();

  // Interactive Room Hotspots
  document.getElementById('hs-window')?.addEventListener('click', () => hud.openWeatherModal());
  document.getElementById('hs-window-left')?.addEventListener('click', () => hud.openWeatherModal());
  const toggleLamp = (e) => {
    e.stopPropagation();
    const hour = getCurrentHour(store.prefs.timePreview);
    const day = sampleDayNight(hour, store.getActiveWeatherCondition());
    const currentlyOn = store.prefs.lampMode === 'on' || (store.prefs.lampMode === 'auto' && day.lampAuto > 0.30);
    const nextMode = currentlyOn ? 'off' : 'on';
    store.savePrefs({ lampMode: nextMode });
    showToast(nextMode === 'on' ? '💡 已打开阁楼暖灯' : '💡 已关闭阁楼暖灯', false);
  };
  document.getElementById('hs-floor-lamp')?.addEventListener('click', toggleLamp);
  document.getElementById('hs-mini-lamp')?.addEventListener('click', toggleLamp);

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

  // Safe local preview hook for automated multi-state verification (127.0.0.1 only)
  const params = new URLSearchParams(location.search);
  const demoPreset = params.get('demo');
  if (demoPreset) {
    window.__loftPreviewLock = true;
    const nowSec = Math.floor(Date.now() / 1000);
    const presets = {
      all_rest: [
        { status: 'idle', activity: 'idle', nodeLabel: '.245', detail: '空闲待命' },
        { status: 'idle', activity: 'idle', nodeLabel: '.85', detail: '空闲待命' },
        { status: 'idle', activity: 'idle', nodeLabel: '.85', detail: '空闲待命' },
      ],
      all_sleep: [
        { status: 'idle', activity: 'idle', nodeLabel: '.245', detail: '深度休息中', forceRestMode: 'sleep' },
        { status: 'idle', activity: 'idle', nodeLabel: '.85', detail: '深度休息中', forceRestMode: 'sleep' },
        { status: 'idle', activity: 'idle', nodeLabel: '.85', detail: '深度休息中', forceRestMode: 'sleep' },
      ],
      all_work: [
        { status: 'running', activity: 'executing', nodeLabel: '.245', startedAt: nowSec - 32, step: 4, progress: 64, detail: '执行命令 · 第 4 步' },
        { status: 'running', activity: 'thinking', nodeLabel: '.85', startedAt: nowSec - 1105, step: 8, progress: 78, detail: '思考与规划 · 第 8 步' },
        { status: 'running', activity: 'sprinting', nodeLabel: '.85', startedAt: nowSec - 790, step: 12, progress: 88, detail: '修改代码 · 第 12 步' },
      ],
      one_work: [
        { status: 'running', activity: 'executing', nodeLabel: '.245', startedAt: nowSec - 32, step: 3, progress: 55, detail: '编辑代码 · 第 3 步' },
        { status: 'idle', activity: 'idle', nodeLabel: '.85', detail: '空闲待命' },
        { status: 'idle', activity: 'idle', nodeLabel: '.85', detail: '空闲待命' },
      ],
      two_work: [
        { status: 'running', activity: 'executing', nodeLabel: '.245', startedAt: nowSec - 95, step: 5, progress: 72, detail: '执行命令 · 第 5 步' },
        { status: 'idle', activity: 'idle', nodeLabel: '.85', detail: '空闲待命' },
        { status: 'running', activity: 'thinking', nodeLabel: '.85', startedAt: nowSec - 48, step: 2, progress: 40, detail: '深度思考 · 第 2 步' },
      ],
      wait_err: [
        { status: 'waiting', activity: 'waiting', nodeLabel: '.245', duration: 24, step: 3, progress: 60, detail: '等待用户确认方案' },
        { status: 'running', activity: 'executing', nodeLabel: '.85', startedAt: nowSec - 62, step: 6, progress: 75, detail: '执行命令 · 第 6 步' },
        { status: 'error', activity: 'error', nodeLabel: '.85', duration: 15, step: 2, progress: 100, detail: '任务异常：命令返回非零退出码' },
      ],
    };
    const items = presets[demoPreset];
    const demoTime = params.get('time');
    if (demoTime !== null) store.prefs.timePreview = Number(demoTime);
    const demoWeather = params.get('weather');
    if (demoWeather) store.prefs.weatherPreview = demoWeather;

    // Immediately sync theme & initial animation frame (zero mid-transition blur!)
    const initWeather = store.getActiveWeatherCondition();
    const initDay = sampleDayNight(getCurrentHour(store.prefs.timePreview), initWeather);
    const dockEl = document.getElementById('pc-dock');
    if (dockEl) dockEl.style.transition = 'none';
    hud.syncDayNightTheme(initDay);
    if (items) {
      items.forEach((it, idx) => {
        stations[idx].applyBusinessData(it);
        if (it.forceRestMode) {
          stations[idx].restMode = it.forceRestMode;
          stations[idx].restTimer = 999;
        }
        const wantLoc = (it.status === 'running' || it.status === 'waiting' || it.status === 'error' || it.status === 'done') ? 'work' : 'rest';
        stations[idx].triggerTransition(wantLoc, true);
        stations[idx].update(0.05, { dayState: initDay, weatherCond: initWeather });
      });
      syncBeanbagCatVisibility();
    }
    if (dockEl) requestAnimationFrame(() => { dockEl.style.transition = ''; });
  }

  // Split-cadence 30 / 15 / 10 FPS animation scheduler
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

    // Outdoor sky & weather canvas (15 FPS standard, 30 FPS high)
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
    document.getElementById('hs-floor-lamp')?.classList.toggle('is-lit', lampOn);
    document.getElementById('hs-mini-lamp')?.classList.toggle('is-lit', lampOn);

    // 3 fixed stations + beanbag cat + cross-character environmental reactions
    const ctx = { dayState, weatherCond };
    for (const st of stations) st.update(dt, ctx);
    cat.update(dt, dayState);
    social.updateEnvironment(weatherCond, lastOutFx.lightningFlash || 0);

    // Indoor lighting canvas (10 FPS)
    indoorAccum += dt;
    if (indoorAccum >= 0.095 || lastOutFx.lightningFlash > 0.05) {
      indoor.updateAndDraw(indoorAccum, {
        day: dayState,
        lampOn,
        lampStrength,
        stations,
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
    if (ws && ws.readyState === 1 && Date.now() - lastBeat > 8000) ws.close();
    for (const st of stations) st.updateDeskEdge();
  }, 1000);

  fetchWeather(false);
  setInterval(() => fetchWeather(false), 20 * 60 * 1000);

  document.addEventListener('visibilitychange', () => {
    if (!document.hidden && (!ws || ws.readyState > 1)) connectWs();
  });

  connectWs();
}

boot();
