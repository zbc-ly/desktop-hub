/**
 * V2 Shared Loft HUD Controller:
 * - Sill retro digital clock + Zen fullscreen focus clock
 * - Wall chalkboard (date, weather temp, Bluetooth audio toggle, USB status, settings)
 * - Floating rounded cream/walnut Dual-PC Monitor Strip (NO Hz, strict column alignment)
 * - Diegetic Modals (Weather Calendar, Notebook Settings, Laptop Device Detail, Work Sticky Note, Red Pin Error)
 */
import { store } from './store.js';

const WEEKDAYS = '日一二三四五六';
const WEATHER_CHOICES = [
  ['auto', '自动实况'],
  ['clear', '晴天'],
  ['cloudy', '阴天'],
  ['rain_light', '小雨'],
  ['rain_heavy', '暴雨'],
  ['thunder', '雷雨'],
  ['snow', '下雪'],
  ['fog', '大雾'],
  ['wind', '大风'],
];

const TIME_CHOICES = [
  ['auto', '实时'],
  [6.0, '清晨'],
  [9.5, '上午'],
  [13.5, '午后'],
  [17.5, '黄昏'],
  [20.5, '夜晚'],
  [1.0, '深夜'],
];

function $(id) { return document.getElementById(id); }
function pad(n) { return n < 10 ? '0' + n : String(n); }

function formatRate(bytesPerSec) {
  if (typeof bytesPerSec !== 'number' || !isFinite(bytesPerSec)) return '--';
  if (bytesPerSec >= 1048576) return (bytesPerSec / 1048576).toFixed(1) + 'M';
  if (bytesPerSec >= 1024) return Math.round(bytesPerSec / 1024) + 'K';
  return Math.round(bytesPerSec) + 'B';
}

function formatGB(bytes) {
  return (bytes / 1073741824).toFixed(1);
}

function formatTokens(n) {
  if (typeof n !== 'number' || !isFinite(n) || n < 0) return '--';
  if (n === 0) return '0M';
  const m = n / 1000000;
  if (m >= 1000) return m.toFixed(0) + 'M';
  if (m >= 0.1) return m.toFixed(1) + 'M';
  return m.toFixed(2) + 'M';
}

function clampPct(v) {
  if (typeof v !== 'number' || !isFinite(v)) return 0;
  return Math.max(0, Math.min(100, Math.round(v)));
}

function formatDur(sec) {
  if (typeof sec !== 'number' || !isFinite(sec) || sec < 0) return '00:00';
  return pad(Math.floor(sec / 60)) + ':' + pad(Math.floor(sec % 60));
}

let toastTimer = null;
export function showToast(msg, isError = false) {
  const t = $('toast');
  if (!t) return;
  t.textContent = msg;
  t.className = isError ? 'toast err' : 'toast';
  t.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { t.hidden = true; }, 1900);
}

export class LoftHud {
  constructor(actions) {
    this.actions = actions;
    this.lastTone = '';
    this.bindControls();
    this.renderSettingsChoices();
  }

  bindControls() {
    $('desk-clock')?.addEventListener('click', (e) => {
      e.stopPropagation();
      this.openZenClock(true);
    });
    $('zen-clock')?.addEventListener('click', () => this.openZenClock(false));

    $('board-audio-btn')?.addEventListener('click', (e) => {
      e.stopPropagation();
      this.actions.toggleAudioBridge();
    });
    $('board-settings-btn')?.addEventListener('click', (e) => {
      e.stopPropagation();
      this.openModal('modal-settings');
    });

    $('local-desk-btn')?.addEventListener('click', (e) => {
      e.stopPropagation();
      this.actions.toggleDesktop('local');
    });
    $('remote-desk-btn')?.addEventListener('click', (e) => {
      e.stopPropagation();
      this.actions.toggleDesktop('remote');
    });
    $('row-local')?.addEventListener('click', () => this.openDeviceModal('local'));
    $('row-remote')?.addEventListener('click', () => this.openDeviceModal('remote'));

    document.querySelectorAll('.loft-modal').forEach((m) => {
      m.addEventListener('click', (e) => {
        if (e.target === m || e.target.closest('.modal-close')) {
          this.closeModals();
        }
      });
    });

    $('weather-city-form')?.addEventListener('submit', (e) => {
      e.preventDefault();
      const city = ($('weather-city-input')?.value || '').trim();
      if (city) this.actions.setWeatherCity(city);
    });

    $('set-fps')?.addEventListener('change', (e) => store.savePrefs({ fps: Number(e.target.value) || 30 }));
    $('set-quality')?.addEventListener('change', (e) => store.savePrefs({ fxQuality: e.target.value }));
    $('set-weather-on')?.addEventListener('change', (e) => store.savePrefs({ weatherEnabled: !!e.target.checked }));
    $('set-sound-on')?.addEventListener('change', (e) => store.savePrefs({ ambientSound: !!e.target.checked }));
    $('set-fs-btn')?.addEventListener('click', () => {
      const doc = document;
      const el = doc.documentElement;
      if (doc.fullscreenElement || doc.webkitFullscreenElement) {
        (doc.exitFullscreen || doc.webkitExitFullscreen)?.call(doc);
      } else {
        (el.requestFullscreen || el.webkitRequestFullscreen)?.call(el);
      }
    });
  }

  openZenClock(show) {
    const z = $('zen-clock');
    if (!z) return;
    if (show) {
      z.hidden = false;
      requestAnimationFrame(() => z.classList.add('is-open'));
    } else {
      z.classList.remove('is-open');
      setTimeout(() => { z.hidden = true; }, 190);
    }
  }

  renderSettingsChoices() {
    const buildWeatherPills = (target) => {
      if (!target) return;
      target.innerHTML = '';
      for (const [val, label] of WEATHER_CHOICES) {
        const b = document.createElement('button');
        b.type = 'button';
        b.className = 'pill-btn' + (store.prefs.weatherPreview === val ? ' active' : '');
        b.textContent = label;
        b.dataset.val = val;
        b.addEventListener('click', () => {
          store.savePrefs({ weatherPreview: val, weatherEnabled: true });
          this.syncSettingsUI();
        });
        target.appendChild(b);
      }
    };
    buildWeatherPills($('weather-preview-pills'));
    buildWeatherPills($('weather-modal-pills'));

    const tWrap = $('time-preview-pills');
    if (tWrap) {
      tWrap.innerHTML = '';
      for (const [val, label] of TIME_CHOICES) {
        const b = document.createElement('button');
        b.type = 'button';
        b.className = 'pill-btn' + (store.prefs.timePreview === val ? ' active' : '');
        b.textContent = label;
        b.dataset.val = String(val);
        b.addEventListener('click', () => {
          store.savePrefs({ timePreview: val });
          this.syncSettingsUI();
        });
        tWrap.appendChild(b);
      }
    }
    this.syncSettingsUI();
  }

  syncSettingsUI() {
    const p = store.prefs;
    if ($('set-fps')) $('set-fps').value = String(p.fps);
    if ($('set-quality')) $('set-quality').value = p.fxQuality;
    if ($('set-weather-on')) $('set-weather-on').checked = !!p.weatherEnabled;
    if ($('set-sound-on')) $('set-sound-on').checked = !!p.ambientSound;
    document.querySelectorAll('#weather-preview-pills .pill-btn, #weather-modal-pills .pill-btn').forEach((b) => {
      b.classList.toggle('active', b.dataset.val === p.weatherPreview);
    });
    document.querySelectorAll('#time-preview-pills .pill-btn').forEach((b) => {
      b.classList.toggle('active', b.dataset.val === String(p.timePreview));
    });
  }

  closeModals() {
    document.querySelectorAll('.loft-modal').forEach((m) => {
      if (!m.hidden) {
        m.classList.remove('is-open');
        setTimeout(() => { m.hidden = true; }, 180);
      }
    });
  }

  openModal(id) {
    document.querySelectorAll('.loft-modal').forEach((m) => {
      if (m.id !== id) { m.classList.remove('is-open'); m.hidden = true; }
    });
    const el = $(id);
    if (el) {
      el.hidden = false;
      requestAnimationFrame(() => el.classList.add('is-open'));
    }
  }

  openWeatherModal() {
    this.updateWeatherPanel();
    this.syncSettingsUI();
    this.openModal('modal-weather');
  }

  openTaskStickyModal(station) {
    const item = station.data || {};
    const status = station.bizStatus || 'idle';
    if (status === 'error') {
      this.openErrorModal(station);
      return;
    }
    const statusNames = {
      running: station.bizActivity === 'thinking' ? '思考分析中' : '工位办公中',
      waiting: '等待你确认',
      done: '本轮已完成',
      offline: '设备或应用离线',
      idle: '休闲休息中',
    };
    const nowSec = Math.floor(Date.now() / 1000);
    const elapsed = item.startedAt ? Math.max(0, nowSec - item.startedAt) : (item.duration || 0);
    const shortIp = item.nodeLabel || (station.cfg.node === 'local' ? '.245' : '.85');
    $('task-modal-title').textContent = `${station.cfg.displayName} ${shortIp}`;
    $('task-modal-body').innerHTML = `
      <div class="sticky-meta">
        <span><b>状态</b> ${statusNames[status] || status}</span>
        <span><b>耗时</b> ${status === 'running' || status === 'done' ? formatDur(elapsed) : '--'}</span>
        <span><b>步数</b> ${item.step ? `第 ${item.step} 步` : '--'}</span>
      </div>
      <div class="sticky-note-text">${status === 'idle' ? `当前状态：${station.getRestDescription()}` : (item.detail || '空闲待命')}</div>
      ${(status === 'running' || status === 'done') && item.progress ? `
        <div class="sticky-prog">
          <div class="sticky-pbar"><i style="width:${clampPct(item.progress)}%"></i></div>
          <span>${clampPct(item.progress)}%</span>
        </div>
      ` : ''}
    `;
    const jump = $('task-modal-jump');
    if (jump) {
      jump.onclick = () => {
        this.closeModals();
        this.actions.focusAiApp(station.cfg.node, station.cfg.app);
      };
    }
    this.openModal('modal-task');
  }

  openDeviceModal(node) {
    const data = node === 'local' ? store.local : store.remote;
    const body = $('device-modal-body');
    const title = $('device-modal-title');
    if (!body || !title) return;
    const ip = (data && (data.ip || data.host)) || (node === 'local' ? '主力机' : '192.168.1.85');
    title.textContent = `${node === 'local' ? '主力机' : '副机'} · ${ip}`;

    if (!data || !data.online) {
      body.innerHTML = `<div class="dev-off">当前设备离线：${(data && data.error) || '未连接'}</div>`;
    } else {
      const gpu = data.gpu ? `${data.gpu.util}% · ${data.gpu.temp}°C · 显存 ${data.gpu.vram?.percent || 0}%` : '未检测到独显';
      const tokToday = data.tokens?.available ? formatTokens(data.tokens.today) : '--';
      const tokWeek = data.tokens?.available ? formatTokens(data.tokens.week) : '--';
      body.innerHTML = `
        <div class="laptop-grid">
          <div class="lap-kv"><span>主机名</span><strong>${data.host || '--'}</strong></div>
          <div class="lap-kv"><span>开机时间</span><strong>${data.bootTime || '--'}</strong></div>
          <div class="lap-kv"><span>今日 Token</span><strong class="accent">${tokToday}</strong></div>
          <div class="lap-kv"><span>本周 Token</span><strong>${tokWeek}</strong></div>
          <div class="lap-kv"><span>CPU</span><strong>${clampPct(data.cpu)}% · ${data.cpuFreq ? (data.cpuFreq / 1000).toFixed(1) + 'GHz' : '--'} · ${data.cpuCores || '--'}T</strong></div>
          <div class="lap-kv"><span>内存</span><strong>${clampPct(data.ram?.percent)}% (${data.ram ? formatGB(data.ram.used) + 'G / ' + Math.round(data.ram.total / 1073741824) + 'G' : '--'})</strong></div>
          <div class="lap-kv"><span>GPU</span><strong>${gpu}</strong></div>
          <div class="lap-kv"><span>网络 / 磁盘</span><strong>↓${formatRate(data.netDown)} · W${formatRate(data.diskWrite)}</strong></div>
        </div>
        <div class="dev-actions">
          <button type="button" class="btn-laptop" id="modal-desk-btn">切换显示桌面 (Win+D)</button>
        </div>
      `;
      $('modal-desk-btn')?.addEventListener('click', () => this.actions.toggleDesktop(node));
    }
    this.openModal('modal-device');
  }

  openErrorModal(station) {
    const item = station.data || {};
    const shortIp = item.nodeLabel || (station.cfg.node === 'local' ? '.245' : '.85');
    $('error-modal-title').textContent = `${station.cfg.displayName} ${shortIp} 任务异常`;
    $('error-modal-text').textContent = item.detail || '执行过程中发生异常或被中断';
    const jump = $('error-modal-jump');
    if (jump) {
      jump.onclick = () => {
        this.closeModals();
        this.actions.focusAiApp(station.cfg.node, station.cfg.app);
      };
    }
    this.openModal('modal-error');
  }

  syncDayNightTheme(dayState) {
    const tone = dayState.isLateNight ? 'late' : dayState.isNight ? 'night' : dayState.period === '黄昏' ? 'dusk' : 'day';
    if (tone !== this.lastTone) {
      this.lastTone = tone;
      const app = $('app');
      if (app) app.dataset.tone = tone;
      const dock = $('pc-dock');
      if (dock) dock.dataset.tone = tone;
    }
  }

  updateClock() {
    const d = new Date();
    const hm = pad(d.getHours()) + ':' + pad(d.getMinutes());
    const dateShort = (d.getMonth() + 1) + '月' + d.getDate() + '日';
    const dateFull = `${dateShort} 星期${WEEKDAYS.charAt(d.getDay())}`;
    if ($('desk-clock-hm')) $('desk-clock-hm').textContent = hm;
    if ($('board-date')) $('board-date').textContent = dateShort;
    if ($('zen-hm')) $('zen-hm').textContent = hm;
    if ($('zen-sec')) $('zen-sec').textContent = ':' + pad(d.getSeconds());
    if ($('zen-date')) $('zen-date').textContent = dateFull;
  }

  updateConnection(state) {
    const el = $('board-usb-txt');
    const dot = $('board-usb-dot');
    if (!el || !dot) return;
    if (state === 'online') {
      dot.className = 'usb-dot online';
      el.textContent = 'USB · 127.0.0.1';
    } else if (state === 'offline') {
      dot.className = 'usb-dot offline';
      el.textContent = 'USB · 重连中';
    } else {
      dot.className = 'usb-dot';
      el.textContent = 'USB · 连接中';
    }
  }

  updateAudio(st) {
    const btn = $('board-audio-btn');
    const txt = $('board-audio-txt');
    if (!btn || !txt || !st) return;
    let cls = 'board-btn';
    if (st.reconnecting && !st.bluetooth) {
      cls += ' is-connecting';
      txt.textContent = '回连中…';
    } else if (st.enabled) {
      cls += st.streaming ? ' is-on' : ' is-connecting';
      txt.textContent = st.streaming ? (st.bluetooth ? '蓝牙传声' : '传声中') : '连接中';
    } else if (st.bluetooth) {
      cls += ' is-ready';
      txt.textContent = '蓝牙就绪';
    } else {
      txt.textContent = st.savedBtName ? '重连耳机' : '蓝牙传声';
    }
    btn.className = cls;
  }

  updateWeatherPanel() {
    const w = store.weather;
    const activeCond = store.getActiveWeatherCondition();
    const labelMap = Object.fromEntries(WEATHER_CHOICES);
    const activeLabel = labelMap[activeCond] || w.conditionLabel || '晴朗';
    const iconMap = {
      clear: '☀', cloudy: '☁', rain_light: '🌧', rain_heavy: '⛈',
      thunder: '⚡', snow: '❄', fog: '🌫', wind: '💨',
    };
    const ico = iconMap[activeCond] || '☀';
    if ($('weather-city-input') && document.activeElement !== $('weather-city-input')) {
      $('weather-city-input').value = w.city || '北京';
    }
    if ($('weather-now-summary')) {
      const tempStr = w.temp !== null && w.temp !== undefined ? `${w.temp}°C` : '--°C';
      const humStr = w.humidity !== null && w.humidity !== undefined ? `湿度 ${w.humidity}%` : '湿度 --';
      const windStr = `风速 ${w.windKmh || 0} km/h`;
      const previewTag = store.prefs.weatherPreview !== 'auto' ? ` · 预览:${activeLabel}` : '';
      $('weather-now-summary').innerHTML = `
        <div class="w-big">${w.city || '北京'} · ${activeLabel} <span>${tempStr}</span></div>
        <div class="w-meta">${humStr} · ${windStr}${previewTag}</div>
        ${w.error ? `<div class="w-err">${w.error}</div>` : ''}
      `;
    }
    if ($('weather-forecast-list')) {
      const days = w.daily || [];
      $('weather-forecast-list').innerHTML = days.length
        ? days.map((d) => `<div class="w-day"><span>${d.date.slice(5)}</span><b>${d.label}</b><em>${d.min}° ~ ${d.max}°</em></div>`).join('')
        : '<div class="w-empty">暂无多日预报</div>';
    }
    if ($('board-weather-mini')) {
      const tempShort = w.temp !== null && w.temp !== undefined ? `${Math.round(w.temp)}°C` : activeLabel;
      $('board-weather-mini').textContent = `${ico} ${tempShort}`;
    }
  }

  updatePcRow(prefix, data) {
    const row = $('row-' + prefix);
    if (!row || !data) return;
    const ip = data.ip || data.host || (prefix === 'remote' ? '192.168.1.85' : '--');
    $(prefix + '-ip').textContent = ip;

    if (!data.online) {
      row.classList.add('is-offline');
      $(prefix + '-tok').textContent = '--';
      $(prefix + '-cpu').textContent = '--%';
      $(prefix + '-cpu-sub').textContent = '离线';
      $(prefix + '-ram').textContent = '--%';
      $(prefix + '-ram-sub').textContent = '--';
      $(prefix + '-boot').textContent = '--:--';
      $(prefix + '-net').textContent = '↓--';
      $(prefix + '-disk').textContent = 'W--';
      return;
    }

    row.classList.remove('is-offline');

    const tokEl = $(prefix + '-tok');
    if (data.tokens && data.tokens.available) {
      tokEl.textContent = formatTokens(data.tokens.today);
      tokEl.classList.toggle('is-zero', !data.tokens.today);
    } else {
      tokEl.textContent = '--';
      tokEl.classList.add('is-zero');
    }

    const cpu = clampPct(data.cpu);
    const cpuLevel = cpu >= 88 ? 'high' : cpu >= 72 ? 'warn' : 'ok';
    const cpuEl = $(prefix + '-cpu');
    cpuEl.textContent = cpu + '%';
    cpuEl.dataset.level = cpuLevel;
    const freq = data.cpuFreq ? (data.cpuFreq / 1000).toFixed(1) + 'GHz' : '--GHz';
    const cores = data.cpuCores ? data.cpuCores + 'T' : '--';
    $(prefix + '-cpu-sub').textContent = `${freq} ${cores}`;

    const ramPct = clampPct(data.ram?.percent);
    const ramLevel = ramPct >= 88 ? 'high' : ramPct >= 78 ? 'warn' : 'ok';
    const ramEl = $(prefix + '-ram');
    ramEl.textContent = ramPct + '%';
    ramEl.dataset.level = ramLevel;
    $(prefix + '-ram-sub').textContent = data.ram
      ? `${formatGB(data.ram.used)}/${Math.round(data.ram.total / 1073741824)}G`
      : '--';

    $(prefix + '-boot').textContent = data.bootTime || '--:--';
    $(prefix + '-net').textContent = `↓${formatRate(data.netDown)}`;
    $(prefix + '-disk').textContent = `W ${formatRate(data.diskWrite)}`;
  }
}
