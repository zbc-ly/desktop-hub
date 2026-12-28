(function () {
  'use strict';

  var RING_CIRC = 138.23; // 2 * PI * 22
  var WEEKDAYS = '日一二三四五六';

  var SPRITE_URLS = [
    '/sprites/gemini-idle.webp',
    '/sprites/gemini-running.webp',
    '/sprites/gemini-done.webp',
    '/sprites/gpt-idle.webp',
    '/sprites/gpt-running.webp',
    '/sprites/gpt-done.webp'
  ];
  for (var p = 0; p < SPRITE_URLS.length; p++) {
    var preload = new Image();
    preload.src = SPRITE_URLS[p];
  }

  var ws = null;
  var lastBeat = 0;
  var reconnectTimer = null;
  var toastTimer = null;
  var prevAiStatus = {};

  function $(id) {
    return document.getElementById(id);
  }

  function pad(n) {
    return n < 10 ? '0' + n : String(n);
  }

  function formatDuration(sec) {
    if (typeof sec !== 'number' || sec < 0) return '00:00';
    var m = Math.floor(sec / 60);
    var s = Math.floor(sec % 60);
    return pad(m) + ':' + pad(s);
  }

  function formatClockHm(unixSec) {
    if (!unixSec) return '';
    var d = new Date(unixSec * 1000);
    return pad(d.getHours()) + ':' + pad(d.getMinutes());
  }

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
    var m = n / 1000000;
    if (m >= 1000) return m.toFixed(0) + 'M';
    if (m >= 0.1) return m.toFixed(1) + 'M';
    return m.toFixed(2) + 'M';
  }

  function clampPct(v) {
    if (typeof v !== 'number' || !isFinite(v)) return 0;
    if (v < 0) return 0;
    if (v > 100) return 100;
    return Math.round(v);
  }

  function setRing(arcEl, txtEl, pct, baseArc, baseTxt) {
    var offset = RING_CIRC * (1 - pct / 100);
    arcEl.setAttribute('stroke-dashoffset', offset.toFixed(2));
    txtEl.textContent = pct + '%';
    var arcCls = pct >= 90 ? 'arc-high' : pct >= 75 ? 'arc-warn' : baseArc;
    var txtCls = pct >= 90 ? 'txt-high' : pct >= 75 ? 'txt-warn' : baseTxt;
    arcEl.setAttribute('class', 'ring-arc ' + arcCls);
    txtEl.setAttribute('class', 'ring-txt ' + txtCls);
  }

  function createPcView(prefix) {
    var el = {
      card: $('pc-' + prefix),
      shortIp: $(prefix + '-short'),
      fullIp: $(prefix + '-full'),
      body: $(prefix + '-body'),
      offline: $(prefix + '-offline'),
      offMsg: $(prefix + '-off-msg'),
      cpuArc: $(prefix + '-cpu-arc'),
      cpuVal: $(prefix + '-cpu-val'),
      cpuFreq: $(prefix + '-cpu-freq'),
      cpuCores: $(prefix + '-cpu-cores'),
      ramArc: $(prefix + '-ram-arc'),
      ramVal: $(prefix + '-ram-val'),
      ramUsed: $(prefix + '-ram-used'),
      ramTotal: $(prefix + '-ram-total'),
      tokToday: $(prefix + '-tok-today'),
      boot: $(prefix + '-boot'),
      netDown: $(prefix + '-net-down'),
      diskWrite: $(prefix + '-disk-write')
    };

    return {
      update: function (data) {
        if (!data) return { cpu: 0, ram: 0 };

        var ip = data.ip || data.host || '--';
        var shortIp = data.shortIp || ip;
        el.shortIp.textContent = shortIp;

        if (!data.online) {
          el.card.classList.add('is-offline');
          el.fullIp.textContent = ip + ' · 离线';
          el.body.hidden = true;
          el.offline.hidden = false;
          if (el.offMsg) el.offMsg.textContent = ip + ' · ' + (data.error || '离线');
          return { cpu: 0, ram: 0 };
        }

        el.card.classList.remove('is-offline');
        var hzPart = (data.display && data.display.hz) ? (' · ' + data.display.hz + 'Hz') : '';
        el.fullIp.textContent = ip + hzPart;
        el.body.hidden = false;
        el.offline.hidden = true;

        var cpu = clampPct(data.cpu);
        setRing(el.cpuArc, el.cpuVal, cpu, 'arc-cpu', 'txt-cpu');
        el.cpuFreq.textContent = data.cpuFreq ? ((data.cpuFreq / 1000).toFixed(1) + ' GHz') : '-- GHz';
        el.cpuCores.textContent = data.cpuCores ? (data.cpuCores + 'T') : '--';

        var ramPct = 0;
        if (data.ram) {
          ramPct = clampPct(data.ram.percent);
          setRing(el.ramArc, el.ramVal, ramPct, 'arc-ram', 'txt-ram');
          el.ramUsed.textContent = formatGB(data.ram.used) + ' G';
          el.ramTotal.textContent = '/ ' + Math.round(data.ram.total / 1073741824) + 'G';
        }

        var tok = data.tokens;
        if (tok && tok.available) {
          el.tokToday.textContent = formatTokens(tok.today);
          el.tokToday.className = tok.today > 0 ? 'tok-val' : 'tok-val is-zero';
        } else {
          el.tokToday.textContent = '--';
          el.tokToday.className = 'tok-val is-zero';
        }

        el.boot.textContent = '开机时间 ' + (data.bootTime || '--:--');
        el.netDown.textContent = formatRate(data.netDown);
        el.diskWrite.textContent = formatRate(data.diskWrite);
        return { cpu: cpu, ram: ramPct };
      }
    };
  }

  var aiSlots = [0, 1, 2].map(function (idx) {
    var card = $('ai-' + idx);
    var slot = {
      card: card,
      ip: $('ai-' + idx + '-ip'),
      badge: $('ai-' + idx + '-badge'),
      img: $('ai-' + idx + '-img'),
      bubble: $('ai-' + idx + '-bubble'),
      name: $('ai-' + idx + '-name'),
      timer: $('ai-' + idx + '-timer'),
      detail: $('ai-' + idx + '-detail'),
      bar: $('ai-' + idx + '-bar'),
      lastSprite: '',
      data: null
    };
    card.addEventListener('click', function () {
      var node = (slot.data && slot.data.node) || card.getAttribute('data-node') || 'local';
      var app = (slot.data && slot.data.app) || card.getAttribute('data-app') || 'antigravity';
      focusAiApp(node, app);
    });
    return slot;
  });

  function spriteFor(appId, status) {
    var charName = appId === 'codex' ? 'gpt' : 'gemini';
    var pose = 'idle';
    if (status === 'running') pose = 'running';
    else if (status === 'done') pose = 'done';
    return '/sprites/' + charName + '-' + pose + '.webp';
  }

  function showToast(msg, isError) {
    var t = $('toast');
    if (!t) return;
    t.textContent = msg;
    t.className = isError ? 'toast err' : 'toast';
    t.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () {
      t.hidden = true;
    }, 1800);
  }

  function focusAiApp(node, app) {
    fetch('/api/ai/focus', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ node: node, app: app })
    }).then(function (res) {
      return res.json().then(function (data) {
        if (!res.ok) throw new Error(data.detail || '切换失败');
        showToast(data.message || '已切换应用', false);
      });
    }).catch(function (err) {
      showToast(err.message || '无法打开软件', true);
    });
  }

  function toggleDesktop(node) {
    fetch('/api/desktop', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ node: node, app: 'desktop' })
    }).then(function (res) {
      return res.json().then(function (data) {
        if (!res.ok) throw new Error(data.detail || '切换失败');
        showToast(data.message || '已切换显示桌面', false);
      });
    }).catch(function (err) {
      showToast(err.message || '无法显示桌面', true);
    });
  }

  function triggerVibrate() {
    try {
      if (navigator.vibrate) navigator.vibrate([65, 45, 65]);
    } catch (e) {}
  }

  function renderAiCards(cards) {
    var list = cards || [];
    var hasDone = false;
    var hasError = false;
    var nowSec = Math.floor(Date.now() / 1000);

    for (var i = 0; i < aiSlots.length; i++) {
      var slot = aiSlots[i];
      var item = list[i];
      if (!item) continue;
      slot.data = item;

      var key = item.key || String(i);
      var status = item.status || 'idle';
      var prev = prevAiStatus[key];
      if (prev === 'running' && (status === 'done' || status === 'error')) {
        triggerVibrate();
      }
      prevAiStatus[key] = status;

      var spriteUrl = spriteFor(item.app, status);
      if (slot.lastSprite !== spriteUrl) {
        slot.img.src = spriteUrl;
        slot.lastSprite = spriteUrl;
      }

      slot.ip.textContent = item.nodeLabel || item.ip || '--';
      slot.name.textContent = item.name || item.app;
      slot.card.className = 'card st-' + status;

      if (status === 'running') {
        var elapsed = item.startedAt ? Math.max(0, nowSec - item.startedAt) : (item.duration || 0);
        var pct = clampPct(item.progress || 20);
        slot.badge.textContent = '奔跑中';
        slot.bubble.textContent = item.app === 'codex' ? '起舞编码⚡' : '冲刺中⚡';
        slot.timer.textContent = formatDuration(elapsed);
        slot.detail.textContent = item.detail || '正在处理任务…';
        slot.bar.style.width = Math.max(14, pct) + '%';
      } else if (status === 'done') {
        hasDone = true;
        slot.badge.textContent = '已完成';
        slot.bubble.textContent = '搞定啦 ✦';
        slot.timer.textContent = item.duration ? formatDuration(item.duration) : '刚刚';
        slot.detail.textContent = (item.detail || '本轮已完成') + ' · 点击查看';
        slot.bar.style.width = '100%';
      } else if (status === 'error') {
        hasError = true;
        slot.badge.textContent = '已中断';
        slot.bubble.textContent = '出状况!';
        slot.timer.textContent = item.duration ? formatDuration(item.duration) : '--';
        slot.detail.textContent = (item.detail || '执行异常') + ' · 点击查看';
        slot.bar.style.width = '100%';
      } else if (status === 'offline') {
        slot.badge.textContent = '未启动';
        slot.bubble.textContent = '离线';
        slot.timer.textContent = '--';
        slot.detail.textContent = '点击启动软件';
        slot.bar.style.width = '0%';
      } else {
        var lastHm = formatClockHm(item.finishedAt);
        slot.badge.textContent = '待机中';
        slot.bubble.textContent = 'zZ 摸鱼中';
        slot.timer.textContent = lastHm || '待命';
        slot.detail.textContent = '空闲待命 · 点击打开';
        slot.bar.style.width = '0%';
      }
    }

    return { hasDone: hasDone, hasError: hasError };
  }

  var appEl = $('app');
  var connDot = $('conn-dot');
  var connText = $('conn-text');
  var clockHms = $('clock-hms');
  var clockDate = $('clock-date');
  var zenClock = $('zen-clock');
  var zenHm = $('zen-hm');
  var zenDate = $('zen-date');
  var fsBtn = $('fs-btn');
  var audioBtn = $('audio-btn');
  var audioTxt = $('audio-txt');
  var audioState = { native: false, enabled: false, streaming: false, bluetooth: false, btName: '', error: '' };

  var localView = createPcView('local');
  var remoteView = createPcView('remote');

  function setOnline(state) {
    if (state === 'online') {
      connDot.className = 'dot online';
      connText.textContent = 'USB · 127.0.0.1';
    } else if (state === 'offline') {
      connDot.className = 'dot offline';
      connText.textContent = '重连中';
    } else {
      connDot.className = 'dot';
      connText.textContent = '连接中';
    }
  }

  function render(data) {
    var l = localView.update(data.local || data);
    var r = remoteView.update(data.remote);
    var ai = renderAiCards(data.aiCards || []);

    var maxCpu = Math.max(l.cpu, r.cpu);
    var maxRam = Math.max(l.ram, r.ram);

    if (ai.hasError || maxCpu >= 92 || maxRam >= 92) {
      appEl.className = 'app alert-high';
    } else if (ai.hasDone) {
      appEl.className = 'app alert-done';
    } else if (maxCpu >= 82 || maxRam >= 85) {
      appEl.className = 'app alert-warn';
    } else {
      appEl.className = 'app';
    }
  }

  function scheduleReconnect() {
    if (reconnectTimer) return;
    reconnectTimer = setTimeout(function () {
      reconnectTimer = null;
      connect();
    }, 2000);
  }

  function connect() {
    if (ws && (ws.readyState === 0 || ws.readyState === 1)) return;
    setOnline('connecting');
    var proto = location.protocol === 'https:' ? 'wss://' : 'ws://';
    try {
      ws = new WebSocket(proto + location.host + '/ws');
    } catch (e) {
      setOnline('offline');
      scheduleReconnect();
      return;
    }

    lastBeat = Date.now();
    ws.onopen = function () {
      lastBeat = Date.now();
      setOnline('online');
    };
    ws.onmessage = function (ev) {
      lastBeat = Date.now();
      setOnline('online');
      try {
        render(JSON.parse(ev.data));
      } catch (e) {}
    };
    ws.onerror = function () {
      try { ws.close(); } catch (e) {}
    };
    ws.onclose = function () {
      setOnline('offline');
      scheduleReconnect();
    };
  }

  function updateClock() {
    var d = new Date();
    var hm = pad(d.getHours()) + ':' + pad(d.getMinutes());
    var dateStr = (d.getMonth() + 1) + '月' + d.getDate() + '日 星期' + WEEKDAYS.charAt(d.getDay());
    clockHms.textContent = hm + ':' + pad(d.getSeconds());
    clockDate.textContent = dateStr;
    zenHm.textContent = hm;
    zenDate.textContent = dateStr;
    if (ws && ws.readyState === 1 && Date.now() - lastBeat > 8000) {
      ws.close();
    }
  }

  function toggleFullscreen() {
    var doc = document;
    var el = doc.documentElement;
    if (doc.fullscreenElement || doc.webkitFullscreenElement) {
      if (doc.exitFullscreen) doc.exitFullscreen();
      else if (doc.webkitExitFullscreen) doc.webkitExitFullscreen();
    } else {
      if (el.requestFullscreen) el.requestFullscreen();
      else if (el.webkitRequestFullscreen) el.webkitRequestFullscreen();
    }
  }

  function renderAudioButton(st) {
    if (!audioBtn || !audioTxt) return;
    if (st) audioState = st;
    var cls = 'audio-btn';
    if (audioState.bluetooth) cls += ' bt-ready';
    if (audioState.reconnecting && !audioState.bluetooth) {
      cls += ' is-connecting';
      audioTxt.textContent = '回连中';
    } else if (audioState.enabled) {
      if (audioState.streaming) {
        cls += ' is-on';
        audioTxt.textContent = audioState.bluetooth ? '蓝牙传声' : '传声中';
      } else {
        cls += ' is-connecting';
        audioTxt.textContent = '连接中';
      }
    } else if (audioState.bluetooth) {
      audioTxt.textContent = '蓝牙就绪';
    } else {
      audioTxt.textContent = audioState.savedBtName ? '重连耳机' : '耳机';
    }
    audioBtn.className = cls;
  }

  window.__onHubAudioState = function (st) {
    var prevErr = audioState.error;
    renderAudioButton(st);
    if (st && st.enabled && st.error && st.error !== prevErr) {
      showToast('音频转发异常：' + st.error, true);
    }
  };

  function toggleAudioBridge() {
    var nativeBridge = window.DesktopHubAudio;
    if (!nativeBridge || typeof nativeBridge.toggle !== 'function') {
      showToast('请在红米 9A App 屏幕上点击开启蓝牙传声', false);
      return;
    }
    try {
      var wasBt = !!audioState.bluetooth;
      var wasEnabled = !!audioState.enabled;
      var on = nativeBridge.toggle();
      var raw = nativeBridge.getState ? nativeBridge.getState() : '';
      if (raw) renderAudioButton(JSON.parse(raw));
      if (!wasBt && !wasEnabled) {
        if (audioState.savedBtName) {
          showToast('🎧 正在回连 ' + audioState.savedBtName + '…', false);
        } else {
          showToast('已打开手机蓝牙设置，请连接蓝牙耳机', false);
        }
      } else if (on) {
        showToast('🎧 已开启电脑音频 → ' + (audioState.btName || '蓝牙耳机'), false);
      } else {
        showToast('已暂停电脑音频转发', false);
      }
    } catch (e) {
      showToast('切换音频失败', true);
    }
  }

  $('local-desk-btn').addEventListener('click', function () { toggleDesktop('local'); });
  $('remote-desk-btn').addEventListener('click', function () { toggleDesktop('remote'); });
  $('clock-pill').addEventListener('click', function () { zenClock.hidden = false; });
  zenClock.addEventListener('click', function () { zenClock.hidden = true; });
  if (audioBtn) audioBtn.addEventListener('click', toggleAudioBridge);

  if (window.DesktopHubAudio && typeof window.DesktopHubAudio.getState === 'function') {
    try {
      renderAudioButton(JSON.parse(window.DesktopHubAudio.getState()));
    } catch (e) {}
  }

  if (navigator.userAgent.indexOf('DesktopHubOffice/') !== -1) {
    fsBtn.hidden = true;
  }

  fsBtn.addEventListener('click', toggleFullscreen);
  document.addEventListener('visibilitychange', function () {
    if (!document.hidden && (!ws || ws.readyState > 1)) connect();
  });

  updateClock();
  setInterval(updateClock, 1000);
  connect();
})();
