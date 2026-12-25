(function () {
  'use strict';

  var HISTORY_LIMIT = 40;
  var SEG_COUNT = 20;
  var cpuHistory = [];
  var ramHistory = [];
  var gpuHistory = [];

  var ws = null;
  var lastBeat = 0;
  var reconnectTimer = null;
  var wakeLock = null;

  function $(id) {
    return document.getElementById(id);
  }

  var els = {
    app: $('app'),
    grid: $('grid'),
    host: $('host-name'),
    uptime: $('uptime'),
    connDot: $('conn-dot'),
    connText: $('conn-text'),
    clock: $('clock'),
    fsBtn: $('fs-btn'),
    cpuMeta: $('cpu-meta'),
    cpuVal: $('cpu-val'),
    cpuLine: $('cpu-line'),
    cpuBar: $('cpu-bar'),
    ramDetail: $('ram-detail'),
    ramVal: $('ram-val'),
    ramLine: $('ram-line'),
    ramSegs: $('ram-segs'),
    netDown: $('net-down'),
    netUp: $('net-up'),
    diskMount: $('disk-mount'),
    diskRead: $('disk-read'),
    diskWrite: $('disk-write'),
    diskText: $('disk-text'),
    diskPct: $('disk-pct'),
    diskBar: $('disk-bar'),
    cardGpu: $('card-gpu'),
    gpuTemp: $('gpu-temp'),
    gpuVal: $('gpu-val'),
    gpuLine: $('gpu-line'),
    vramText: $('vram-text'),
    vramBar: $('vram-bar')
  };

  // Pre-build 20 RAM segment elements once.
  var ramSegNodes = [];
  for (var i = 0; i < SEG_COUNT; i++) {
    var seg = document.createElement('i');
    els.ramSegs.appendChild(seg);
    ramSegNodes.push(seg);
  }

  function pad(n) {
    return n < 10 ? '0' + n : String(n);
  }

  function formatUptime(sec) {
    if (typeof sec !== 'number' || sec < 0) return 'UP --:--:--';
    var h = Math.floor(sec / 3600);
    var m = Math.floor((sec % 3600) / 60);
    var s = Math.floor(sec % 60);
    return 'UP ' + pad(h) + ':' + pad(m) + ':' + pad(s);
  }

  function formatRate(bytesPerSec) {
    if (typeof bytesPerSec !== 'number' || !isFinite(bytesPerSec)) return '--';
    if (bytesPerSec >= 1048576) {
      return (bytesPerSec / 1048576).toFixed(1) + ' MB/s';
    }
    if (bytesPerSec >= 1024) {
      return Math.round(bytesPerSec / 1024) + ' KB/s';
    }
    return Math.round(bytesPerSec) + ' B/s';
  }

  function formatGB(bytes) {
    return (bytes / 1073741824).toFixed(1);
  }

  function clampPct(v) {
    if (typeof v !== 'number' || !isFinite(v)) return 0;
    if (v < 0) return 0;
    if (v > 100) return 100;
    return Math.round(v);
  }

  function levelClass(pct, baseClass) {
    if (pct >= 90) return 'level-high';
    if (pct >= 75) return 'level-warn';
    return baseClass;
  }

  function barClass(pct, baseClass) {
    if (pct >= 90) return 'bg-high';
    if (pct >= 75) return 'bg-warn';
    return baseClass;
  }

  function pushHistory(list, value) {
    list.push(clampPct(value));
    if (list.length > HISTORY_LIMIT) {
      list.shift();
    }
  }

  function renderSpark(poly, list) {
    if (!list.length) {
      poly.setAttribute('points', '');
      return;
    }
    var w = 240;
    var h = 68;
    var step = w / (HISTORY_LIMIT - 1);
    var parts = [];
    for (var idx = 0; idx < list.length; idx++) {
      var x = w - (list.length - 1 - idx) * step;
      var y = h - 4 - (list[idx] / 100) * (h - 8);
      parts.push(x.toFixed(1) + ',' + y.toFixed(1));
    }
    poly.setAttribute('points', parts.join(' '));
  }

  function setOnline(state) {
    if (state === 'online') {
      els.connDot.className = 'dot online';
      els.connText.textContent = '已连接';
    } else if (state === 'offline') {
      els.connDot.className = 'dot offline';
      els.connText.textContent = '重连中';
    } else {
      els.connDot.className = 'dot';
      els.connText.textContent = '连接中';
    }
  }

  function render(data) {
    if (data.host) {
      els.host.textContent = data.host;
    }
    els.uptime.textContent = formatUptime(data.uptime);

    // CPU
    var cpu = clampPct(data.cpu);
    els.cpuVal.textContent = String(cpu);
    els.cpuVal.className = 'big-num ' + levelClass(cpu, 'accent-cpu');
    els.cpuLine.setAttribute('class', 'spark-line ' + levelClass(cpu, 'accent-cpu'));
    els.cpuBar.className = 'bar-fill ' + barClass(cpu, 'bg-cpu');
    els.cpuBar.style.width = cpu + '%';

    var metaParts = [];
    if (data.cpuCores) metaParts.push(data.cpuCores + 'T');
    if (data.cpuFreq) metaParts.push((data.cpuFreq / 1000).toFixed(2) + ' GHz');
    els.cpuMeta.textContent = metaParts.join(' · ') || '--';

    pushHistory(cpuHistory, cpu);
    renderSpark(els.cpuLine, cpuHistory);

    // RAM
    var ramPct = 0;
    if (data.ram) {
      ramPct = clampPct(data.ram.percent);
      els.ramVal.textContent = String(ramPct);
      els.ramVal.className = 'big-num ' + levelClass(ramPct, 'accent-ram');
      els.ramLine.setAttribute('class', 'spark-line ' + levelClass(ramPct, 'accent-ram'));
      els.ramDetail.textContent = formatGB(data.ram.used) + ' / ' + Math.round(data.ram.total / 1073741824) + ' GB';

      var litCount = Math.round((ramPct / 100) * SEG_COUNT);
      var litClass = ramPct >= 90 ? 'lit-high' : ramPct >= 75 ? 'lit-warn' : 'lit';
      for (var s = 0; s < SEG_COUNT; s++) {
        ramSegNodes[s].className = s < litCount ? litClass : '';
      }
      pushHistory(ramHistory, ramPct);
      renderSpark(els.ramLine, ramHistory);
    }

    // Network & Disk IO
    els.netDown.textContent = formatRate(data.netDown);
    els.netUp.textContent = formatRate(data.netUp);
    els.diskRead.textContent = formatRate(data.diskRead);
    els.diskWrite.textContent = formatRate(data.diskWrite);

    if (data.disk) {
      var diskPct = clampPct(data.disk.percent);
      els.diskMount.textContent = data.disk.mount || 'C:';
      els.diskText.textContent = formatGB(data.disk.used) + ' / ' + Math.round(data.disk.total / 1073741824) + ' GB';
      els.diskPct.textContent = diskPct + '%';
      els.diskBar.style.width = diskPct + '%';
      els.diskBar.className = 'bar-fill ' + barClass(diskPct, 'bg-disk');
    }

    // Optional GPU
    if (data.gpu) {
      if (els.cardGpu.hidden) {
        els.cardGpu.hidden = false;
        els.grid.classList.add('has-gpu');
      }
      var gpuUtil = clampPct(data.gpu.util);
      els.gpuVal.textContent = String(gpuUtil);
      els.gpuTemp.textContent = typeof data.gpu.temp === 'number' ? data.gpu.temp + '°C' : '--°C';
      pushHistory(gpuHistory, gpuUtil);
      renderSpark(els.gpuLine, gpuHistory);
      if (data.gpu.vram) {
        var vPct = clampPct(data.gpu.vram.percent);
        els.vramText.textContent = formatGB(data.gpu.vram.used) + ' / ' + Math.round(data.gpu.vram.total / 1073741824) + ' GB';
        els.vramBar.style.width = vPct + '%';
      }
    } else if (!els.cardGpu.hidden) {
      els.cardGpu.hidden = true;
      els.grid.classList.remove('has-gpu');
    }

    // Quiet border alert on sustained high load
    if (cpu >= 92 || ramPct >= 92) {
      els.app.className = 'app alert-high';
    } else if (cpu >= 82 || ramPct >= 85) {
      els.app.className = 'app alert-warn';
    } else {
      els.app.className = 'app';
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
      } catch (e) {
        // Ignore malformed frame
      }
    };
    ws.onerror = function () {
      try {
        ws.close();
      } catch (e) {
        // Ignore
      }
    };
    ws.onclose = function () {
      setOnline('offline');
      scheduleReconnect();
    };
  }

  function updateClock() {
    var d = new Date();
    els.clock.textContent = pad(d.getHours()) + ':' + pad(d.getMinutes()) + ':' + pad(d.getSeconds());
    if (ws && ws.readyState === 1 && Date.now() - lastBeat > 8000) {
      ws.close();
    }
  }

  function requestWakeLock() {
    if (!navigator.wakeLock || document.hidden) return;
    if (wakeLock && !wakeLock.released) return;
    navigator.wakeLock.request('screen').then(function (lock) {
      wakeLock = lock;
      lock.addEventListener('release', function () {
        if (wakeLock === lock) wakeLock = null;
      });
    }).catch(function () {
      // Browser or OS policy may block wakeLock; MIUI keep-screen-on handles it.
    });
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
    requestWakeLock();
  }

  els.fsBtn.addEventListener('click', toggleFullscreen);
  document.addEventListener('visibilitychange', function () {
    if (!document.hidden) {
      requestWakeLock();
      if (!ws || ws.readyState > 1) connect();
    }
  });

  updateClock();
  setInterval(updateClock, 1000);
  connect();
})();
