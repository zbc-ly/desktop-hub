/**
 * Fixed 3-Workstation / 3-Leisure-Zone Soulful Character State Machine (V3 Living Loft).
 *
 * Key upgrades:
 * - Renders via LivingCharacterRenderer (Canvas 2D localized chest breathing, independent ear flicks,
 *   root-anchored tail/hair sway, smooth gaze shifts, grounded contact shadows) — ZERO whole-image CSS scaling/bouncing!
 * - Distinct personality profiles & circadian rhythms (Idle != Sleeping!).
 * - Multi-zone natural touch & stroke recognition (headpat stroke, ear-poke, 3-stage sleep wake escalation,
 *   reading look-up, gaming distraction glance, proud cat show-off) while keeping single-tap AI app focus conflict-free!
 * - Cross-character social hooks via LoftSocialDirector.
 * - 100% solid opaque characters with 380ms comic puff transitions & 20s anti-thrash desk cooldown.
 */

import { LivingCharacterRenderer } from './living-character.js';

function rand(min, max) { return min + Math.random() * (max - min); }
function pad(n) { return n < 10 ? '0' + n : String(n); }
function clamp(v, lo, hi) { return Math.max(lo, Math.min(hi, v)); }

function formatDuration(sec) {
  if (typeof sec !== 'number' || !isFinite(sec) || sec < 0) return '00:00';
  return pad(Math.floor(sec / 60)) + ':' + pad(Math.floor(sec % 60));
}

const RETURN_COOLDOWN_SEC = 20.0;

const REST_DESCRIPTIONS = {
  tatami: {
    game_prone: '趴在飘窗翘脚打掌机',
    game_win: '游戏通关开心举手庆祝中',
    game_tense: '全神贯注打 Boss 中',
    game_look: '分神转头看你一眼',
    phone: '懒洋洋躺着刷手机',
    window: '靠在飘窗看窗外风景',
    pillow: '抱着软软的花朵抱枕',
    yawn: '打了个哈欠准备歇会儿',
    sleep: '横躺在飘窗上抱着花朵抱枕熟睡',
  },
  bench: {
    read_prone: '趴在长椅上翻看兔兔绘本',
    read_look: '从书本抬头温柔地看着你',
    side_phone: '侧躺在软垫上悠闲刷手机',
    tea: '靠着靠枕慢悠悠喝热茶',
    window: '托腮看着左侧窗外发呆',
    yawn: '轻轻揉眼打了个小哈欠',
    sleep: '盖着紫色格子毯在长椅上侧躺熟睡',
  },
  beanbag: {
    pet: '窝在懒人沙发里轻柔撸猫',
    nuzzle: '低头亲昵地蹭着三花猫',
    show_cat: '微笑着把三花猫举给你看',
    play: '拿丝带逗怀里的三花猫',
    stretch: '在沙发里舒舒服服伸懒腰',
    yawn: '慵懒地打了个小哈欠',
    sleep: '缩在懒人沙发里和三花猫依偎熟睡',
  },
};

export class StationAgent {
  constructor(cfg, layers, callbacks) {
    this.cfg = cfg;
    this.callbacks = callbacks;
    this.social = callbacks.social || null;

    // Real backend business truth
    this.bizStatus = 'idle';      // idle | running | waiting | done | error | offline
    this.bizActivity = 'idle';    // idle | thinking | executing | sprinting | waiting | done | error | offline
    this.data = null;

    // Fixed 2-location state
    this.location = 'rest';
    this.laptopOpen = false;
    this.idleDeskTimer = 0;
    this.transitionTimer = 0;
    this.pendingLocation = null;
    this._alertTimeout = null;
    this._swapTimeout = null;
    this.alertTimer = 0;

    // Living work micro-cadence (burst typing -> brief glance/mouse -> resume, occasional desk stretch)
    this.workSubMode = 'type';       // type | kb_glance | mouse | stretch
    this.workSubTimer = rand(3.2, 6.8);
    this.workContinuousSec = 0;
    this.nextDeskStretchSec = rand(150, 260);
    this.animAccum = 0;
    this.frameFlip = 0;

    // Staggered non-periodic blink cadence (unique per character!)
    this.blinkTimer = rand(2.4, 5.8) + cfg.slotIndex * 1.9;
    this.blinkHold = 0;
    this.doubleBlinkPending = false;

    // Personality-driven leisure scheduler (Idle != Sleeping! Staggered phases!)
    this.restMode = cfg.restKind === 'tatami' ? 'game_prone' : cfg.restKind === 'bench' ? 'read_prone' : 'pet';
    this.restTimer = rand(18, 36) + cfg.slotIndex * 11;
    this.restSubPhase = 0;           // 0 = hold/main, 1 = active motion (page turn / kick / stroke)
    this.restSubTimer = rand(1.4, 3.2);
    this.idleSinceMs = Date.now() - cfg.slotIndex * 120000;

    // Organic touch / stroke / 3-stage sleep wake interaction state
    this.interactMode = null;        // null | 'headpat' | 'ear_poke' | 'sleep_twitch' | 'sleep_rub' | 'sleep_pout' | 'read_look' | 'game_look' | 'show_cat' | 'nuzzle' | 'work_smile' | 'contagious_yawn'
    this.interactTimer = 0;
    this.isStroking = false;
    this.sleepDisturbLevel = 0;      // 0 -> 1 (twitch) -> 2 (rub eyes) -> 3 (pout pull blanket)
    this.lastDisturbMs = 0;

    // Pointer gesture disambiguation (single tap = focus app; stroke = headpat; double-tap / long-press = zone reaction)
    this.pointerDown = false;
    this.pointerId = null;
    this.downX = 0;
    this.downY = 0;
    this.moveDist = 0;
    this.downZone = 'head';
    this.lastTapMs = 0;
    this.tapTimer = null;
    this.longPressTimer = null;
    this.gestureConsumed = false;

    // Preload ALL sprite URLs into Image objects for instant zero-flicker canvas draws
    this.images = new Map();
    const allUrls = [
      ...Object.values(cfg.restSprites || {}),
      ...Object.values(cfg.workSprites || {}),
      cfg.laptop.closed,
      cfg.laptop.open,
    ];
    for (const url of allUrls) {
      if (!url || this.images.has(url)) continue;
      const im = new Image();
      im.src = url;
      this.images.set(url, im);
    }

    // 1. Character DOM hosting LivingCharacterRenderer Canvas (ZERO CSS card bounce/scale!)
    this.el = document.createElement('div');
    this.el.className = 'station-char';
    this.el.dataset.station = cfg.id;
    this.el.dataset.loc = 'rest';
    this.el.innerHTML = `
      <div class="char-emote" aria-hidden="true"></div>
      <canvas class="char-canvas"></canvas>
    `;
    layers.charLayer.appendChild(this.el);

    this.canvas = this.el.querySelector('.char-canvas');
    this.emoteEl = this.el.querySelector('.char-emote');
    this.renderer = new LivingCharacterRenderer(this.canvas, {
      hasCatEars: !!cfg.hasCatEars,
      hasTail: !!cfg.hasTail,
      baseBreathHz: cfg.breathHz || 0.34,
    });

    // 2. Independent Open/Closed Laptop (z=68)
    this.laptopEl = document.createElement('button');
    this.laptopEl.type = 'button';
    this.laptopEl.className = 'desk-laptop is-closed';
    this.laptopEl.title = `${cfg.displayName} 工位电脑 · 点击查看设备详情`;
    this.laptopEl.style.left = (cfg.laptopPos.x * 100).toFixed(2) + '%';
    this.laptopEl.style.top = (cfg.laptopPos.y * 100).toFixed(2) + '%';
    this.laptopEl.style.width = cfg.laptopPos.closedW + '%';
    this.laptopEl.innerHTML = `
      <span class="laptop-screen-glow" aria-hidden="true"></span>
      <img class="laptop-img" src="${cfg.laptop.closed}" alt="笔记本电脑" draggable="false" />
    `;
    layers.laptopLayer.appendChild(this.laptopEl);

    // 3. Comic Puff / Starlight Transition Burst (z=74)
    this.puffEl = document.createElement('div');
    this.puffEl.className = 'puff-burst';
    this.puffEl.hidden = true;
    this.puffEl.innerHTML = '<span class="puff-ring"></span><span class="puff-stars">✦ ☁ ✦</span>';
    layers.fxLayer.appendChild(this.puffEl);

    // 4. Desk Front-Edge Embedded Status Slot
    this.deskStatusEl = document.getElementById(`desk-slot-${cfg.slotIndex}`);
    this.ledEl = this.deskStatusEl?.querySelector('.desk-led');
    this.labelEl = this.deskStatusEl?.querySelector('.desk-label');
    this.stateEl = this.deskStatusEl?.querySelector('.desk-state');
    this.progEl = this.deskStatusEl?.querySelector('.desk-prog-fill');
    this.laptopImg = this.laptopEl.querySelector('.laptop-img');

    this._poseKey = '';
    this._currentBoxMode = '';
    this._activeLayout = 'seated';

    this.applyPosition();
    this.syncDefaultSpriteForLocation();
    this.bindEvents();
    this.updateDeskEdge();
  }

  getAnchorX() {
    const box = this.getActiveBox();
    return box.x;
  }

  isSleeping() {
    return this.location === 'rest' && (
      this.restMode === 'sleep' ||
      this.bizStatus === 'offline' ||
      this.interactMode === 'sleep_twitch' ||
      this.interactMode === 'sleep_rub' ||
      this.interactMode === 'sleep_pout'
    );
  }

  getActiveBox() {
    if (this.location === 'work') return this.cfg.workPos;
    // Use wide lying/prone box when sprawled horizontally on tatami or diagonally on bench!
    const isWidePose = this._activeLayout === 'lying_horiz' || this._activeLayout === 'lying_diag' || this._activeLayout === 'prone';
    if (isWidePose && this.cfg.restWidePos) return this.cfg.restWidePos;
    return this.cfg.restPos;
  }

  setPose(url, poseKey, layout = 'seated') {
    if (!url) return;
    const im = this.images.get(url);
    if (!im) {
      const fresh = new Image();
      fresh.src = url;
      this.images.set(url, fresh);
      this.renderer.setImage(fresh, layout);
    } else {
      this.renderer.setImage(im, layout);
    }
    this._poseKey = poseKey;
    if (this._activeLayout !== layout) {
      this._activeLayout = layout;
      this.el.dataset.layout = layout;
      this.applyPosition();
    }
  }

  setEmote(text, cls = '') {
    const key = cls + '|' + text;
    if (this._emoteKey === key) return;
    this._emoteKey = key;
    if (!text) {
      this.emoteEl.className = 'char-emote';
      this.emoteEl.textContent = '';
    } else {
      this.emoteEl.textContent = text;
      this.emoteEl.className = 'char-emote show ' + cls;
    }
  }

  setLaptop(open) {
    const next = !!open;
    if (this.laptopOpen === next) return;
    this.laptopOpen = next;
    this.laptopEl.classList.toggle('is-open', next);
    this.laptopEl.classList.toggle('is-closed', !next);
    this.laptopEl.style.width = (next ? this.cfg.laptopPos.openW : this.cfg.laptopPos.closedW) + '%';
    this.laptopImg.src = next ? this.cfg.laptop.open : this.cfg.laptop.closed;
    this.laptopEl.classList.remove('lid-anim');
    void this.laptopEl.offsetWidth;
    this.laptopEl.classList.add('lid-anim');
  }

  applyPosition() {
    const box = this.getActiveBox();
    const boxSig = `${this.location}:${box.x}:${box.y}:${box.widthPct}:${box.heightPct || 0}`;
    if (this._currentBoxMode === boxSig) return;
    this._currentBoxMode = boxSig;

    this.el.dataset.loc = this.location;
    this.el.style.left = (box.x * 100).toFixed(2) + '%';
    this.el.style.top = (box.y * 100).toFixed(2) + '%';
    this.el.style.width = box.widthPct + '%';
    this.el.style.height = (box.heightPct || (box.widthPct * 2.05)) + '%';

    // Exact physical depth layering (100% opaque, authentic furniture wrap!):
    // - Center raised tatami (ag-245 rest): z=36
    // - Left daybed bench (ag-85 rest): z=42
    // - Right orange beanbag cavity (cgpt-85 rest): z=55 (BEHIND beanbag-front.webp z=57!)
    // - Seated work at desk (all 3): z=58 (BEHIND desk-front.webp z=62 & open laptop z=68!)
    if (this.location === 'work') {
      this.el.style.zIndex = '58';
    } else if (this.cfg.restKind === 'tatami') {
      this.el.style.zIndex = '36';
    } else if (this.cfg.restKind === 'bench') {
      this.el.style.zIndex = '42';
    } else {
      this.el.style.zIndex = '55';
    }

    // Resize canvas cleanly to match new CSS box
    requestAnimationFrame(() => this.syncCanvasSize());
  }

  syncCanvasSize() {
    const r = this.el.getBoundingClientRect();
    if (r.width > 10 && r.height > 10) {
      this.renderer.resize(r.width, r.height);
    }
  }

  syncDefaultSpriteForLocation() {
    if (this.location === 'work') {
      const ws = this.cfg.workSprites;
      if (this.bizStatus === 'error') {
        this.setPose(ws.error, 'work_error', 'seated');
        this.setEmote('!', 'em-err');
      } else if (this.bizStatus === 'waiting') {
        this.setPose(ws.wait, 'work_wait', 'seated');
        this.setEmote('!', 'em-warn');
      } else if (this.bizStatus === 'done') {
        this.setPose(ws.done, 'work_done', 'seated');
        this.setEmote('✦', 'em-star');
      } else if (this.bizActivity === 'thinking') {
        this.setPose(ws.think, 'work_think', 'seated');
        this.setEmote('···', 'em-think');
      } else {
        this.setPose(ws.type_1, 'work_type_1', 'seated');
        this.setEmote('');
      }
    } else {
      this.applyRestPose(0);
    }
  }

  triggerTransition(toLocation, immediate = false) {
    clearTimeout(this._alertTimeout);
    this._alertTimeout = null;
    this.interactMode = null;
    this.interactTimer = 0;
    this.renderer.setHeadpat(false);

    if (immediate) {
      clearTimeout(this._swapTimeout);
      this._swapTimeout = null;
      this.alertTimer = 0;
      this.location = toLocation;
      this.pendingLocation = null;
      this.transitionTimer = 0;
      this.puffEl.hidden = true;
      this.setLaptop(toLocation === 'work');
      this.applyPosition();
      this.syncDefaultSpriteForLocation();
      this.callbacks.onLocationChanged(this);
      return;
    }
    if (this.location === toLocation && !this.pendingLocation) return;

    clearTimeout(this._swapTimeout);
    this.pendingLocation = toLocation;
    this.transitionTimer = 0.38;
    const targetPos = toLocation === 'work' ? this.cfg.workPos : this.cfg.restPos;
    this.puffEl.style.left = (targetPos.x * 100).toFixed(2) + '%';
    this.puffEl.style.top = ((targetPos.y - 0.12) * 100).toFixed(2) + '%';
    this.puffEl.hidden = false;
    this.puffEl.classList.remove('play');
    void this.puffEl.offsetWidth;
    this.puffEl.classList.add('play');

    this._swapTimeout = setTimeout(() => {
      if (this.pendingLocation !== toLocation) return;
      this.alertTimer = 0;
      this.location = toLocation;
      this.pendingLocation = null;
      this.applyPosition();
      this.setLaptop(toLocation === 'work');
      this.syncDefaultSpriteForLocation();
      this.callbacks.onLocationChanged(this);
      if (toLocation === 'work' && this.social) {
        this.social.onTaskStarted(this);
      }
    }, 160);
  }

  // ==================== ANATOMICAL HIT-ZONE DETECTION ====================
  detectTouchZone(clientX, clientY) {
    const r = this.el.getBoundingClientRect();
    if (!r.width || !r.height) return 'head';
    const rx = clamp((clientX - r.left) / r.width, 0, 1);
    const ry = clamp((clientY - r.top) / r.height, 0, 1);

    const isHorizontal = this._activeLayout === 'lying_horiz' || this._activeLayout === 'lying_diag' || this._activeLayout === 'prone';
    if (isHorizontal) {
      // Head is on the left side (rx < 0.45), cat ears along upper-left edge
      if (rx < 0.46 && ry < 0.36 && this.cfg.hasCatEars) return 'ears';
      if (rx < 0.50) return 'head';
      return 'body';
    }
    if (this._activeLayout === 'beanbag') {
      if (ry < 0.28) return 'ears';
      if (ry < 0.52) return 'head';
      if (ry >= 0.52 && ry <= 0.82 && rx >= 0.25 && rx <= 0.78) return 'cat';
      return 'body';
    }
    // Seated work or upright rest
    if (ry < 0.24 && this.cfg.hasCatEars) return 'ears';
    if (ry < 0.54) return 'head';
    return 'body';
  }

  // ==================== NATURAL TOUCH & STROKE REACTIONS ====================
  beginHeadpat() {
    this.interactMode = 'headpat';
    this.interactTimer = 2.0;
    this.renderer.setHeadpat(true);
    this.renderer.setGaze(0, -0.25, 2.0);
    const msgs = { tatami: '♥ 咕噜~', bench: '♥ 好舒服', beanbag: '♥ 嗯~' };
    this.setEmote(msgs[this.cfg.restKind] || '♥', 'em-heart');
  }

  triggerZoneInteraction(zone) {
    // 1. Sleeping -> Progressive 3-stage wake escalation!
    if (this.isSleeping()) {
      const now = Date.now();
      if (now - this.lastDisturbMs > 12000) this.sleepDisturbLevel = 0;
      this.lastDisturbMs = now;
      this.sleepDisturbLevel = Math.min(3, this.sleepDisturbLevel + 1);

      if (this.sleepDisturbLevel === 1) {
        this.interactMode = 'sleep_twitch';
        this.interactTimer = 2.8;
        this.renderer.triggerEarFlick('left');
        this.setEmote('唔…', 'em-soft');
      } else if (this.sleepDisturbLevel === 2) {
        this.interactMode = 'sleep_rub';
        this.interactTimer = 3.6;
        this.renderer.triggerEarFlick('both');
        this.renderer.setGaze(0, 0.2, 2.5);
        this.setEmote('嗯？困…', 'em-soft');
      } else {
        this.interactMode = 'sleep_pout';
        this.interactTimer = 4.4;
        this.renderer.triggerEarStartle(0.9);
        this.setEmote('再睡五分钟嘛…', 'em-soft');
      }
      return;
    }

    // 2. Ear poke -> surprised ear flick + turn!
    if (zone === 'ears' && this.cfg.hasCatEars) {
      this.interactMode = 'ear_poke';
      this.interactTimer = 2.1;
      this.renderer.triggerEarFlick('both');
      this.renderer.setGaze(this.cfg.slotIndex === 0 ? 0.65 : -0.65, -0.35, 1.9);
      this.setEmote('呀!', 'em-star');
      return;
    }

    // 3. Working at desk -> warm attentive glance & smile
    if (this.location === 'work') {
      this.interactMode = 'work_smile';
      this.interactTimer = 2.2;
      this.renderer.setHeadpat(zone === 'head');
      this.renderer.setGaze(0, -0.3, 2.0);
      this.setEmote('♥ 交给我吧', 'em-heart');
      return;
    }

    // 4. Context-aware leisure interactions!
    if (this.cfg.restKind === 'bench') {
      if (this.restMode === 'read_prone') {
        // Lift gaze from bunny book toward user with gentle smile
        this.interactMode = 'read_look';
        this.interactTimer = 2.8;
        this.renderer.setGaze(0.25, -0.35, 2.6);
        this.setEmote('♥ 你来啦', 'em-heart');
      } else {
        this.beginHeadpat();
      }
    } else if (this.cfg.restKind === 'tatami') {
      if (this.restMode === 'game_prone' || this.restMode === 'game_tense') {
        // Momentarily distracted from handheld looking playfully at user
        this.interactMode = 'game_look';
        this.interactTimer = 2.5;
        this.renderer.triggerEarFlick('right');
        this.renderer.setGaze(0, -0.25, 2.4);
        this.setEmote('♪ 要一起玩吗', 'em-star');
      } else {
        this.beginHeadpat();
      }
    } else {
      // Right orange beanbag (ChatGPT .85 + calico cat)
      if (zone === 'cat') {
        this.interactMode = 'nuzzle';
        this.interactTimer = 2.8;
        this.renderer.setGaze(0, 0.5, 2.6);
        this.setEmote('♥ 喵呜~', 'em-heart');
      } else {
        // Look up smiling & proudly lift the calico cat toward user!
        this.interactMode = 'show_cat';
        this.interactTimer = 3.2;
        this.renderer.setGaze(0, -0.35, 3.0);
        this.setEmote('♥ 给你看小猫', 'em-heart');
      }
    }
  }

  // ==================== CROSS-CHARACTER SOCIAL REACTIONS ====================
  glanceToward(targetNormX, durationSec = 2.0, emoteText = '') {
    const dir = targetNormX >= this.getAnchorX() ? 1 : -1;
    this.renderer.setGaze(dir * 0.78, -0.1, durationSec);
    if (this.cfg.hasCatEars) this.renderer.triggerEarFlick(dir > 0 ? 'right' : 'left');
    if (emoteText && !this.interactMode) {
      this.setEmote(emoteText, 'em-soft');
      setTimeout(() => {
        if (!this.interactMode && this._emoteKey.endsWith('|' + emoteText)) this.setEmote('');
      }, durationSec * 1000);
    }
  }

  triggerContagiousYawn(sourceNormX) {
    if (this.location !== 'rest' || this.isSleeping() || this.interactMode) return;
    this.glanceToward(sourceNormX, 1.2, '');
    this.interactMode = 'contagious_yawn';
    this.interactTimer = 2.8;
    this.setEmote('哈欠…', 'em-soft');
  }

  triggerEarStartle(durationSec = 1.5) {
    this.renderer.triggerEarStartle(durationSec);
  }

  glanceAtWindow(weatherCond) {
    if (this.location !== 'rest' || this.isSleeping() || this.interactMode) return;
    if (this.cfg.restKind === 'bench' || this.cfg.restKind === 'tatami') {
      this.restMode = 'window';
      this.restTimer = rand(10, 18);
      this.renderer.setGaze(this.cfg.restKind === 'bench' ? -0.7 : 0, -0.4, 4.0);
    } else {
      this.renderer.setGaze(-0.75, -0.45, 3.2);
    }
  }

  onCatAttention(isUserPoke) {
    if (this.location === 'work') {
      // Fondly glance right toward the beanbag cat for 1.8s while keeping hands at desk
      this.renderer.setGaze(0.85, 0.25, 1.8);
      return;
    }
    if (!this.isSleeping() && !this.interactMode) {
      this.interactMode = 'nuzzle';
      this.interactTimer = isUserPoke ? 2.8 : 2.0;
      this.renderer.setGaze(0, 0.55, 2.2);
      if (isUserPoke) this.setEmote('♥ 乖乖~', 'em-heart');
    }
  }

  // ==================== GESTURE BINDING (ZERO CARD EFFECTS!) ====================
  bindEvents() {
    this.el.addEventListener('pointerdown', (ev) => {
      if (ev.button !== undefined && ev.button !== 0) return;
      ev.stopPropagation();
      this.pointerDown = true;
      this.pointerId = ev.pointerId;
      this.downX = ev.clientX;
      this.downY = ev.clientY;
      this.moveDist = 0;
      this.isStroking = false;
      this.gestureConsumed = false;
      this.downZone = this.detectTouchZone(ev.clientX, ev.clientY);

      // Subtle living micro-acknowledgment (ear perk / slight look — ZERO CSS card scale!)
      if (this.cfg.hasCatEars && !this.isSleeping()) {
        this.renderer.triggerEarFlick(this.downZone === 'ears' ? 'both' : 'left');
      }

      clearTimeout(this.longPressTimer);
      this.longPressTimer = setTimeout(() => {
        if (!this.pointerDown || this.isStroking) return;
        this.gestureConsumed = true;
        this.triggerZoneInteraction(this.downZone);
        try { if (navigator.vibrate) navigator.vibrate(14); } catch (_) {}
      }, 340);
    });

    this.el.addEventListener('pointermove', (ev) => {
      if (!this.pointerDown || ev.pointerId !== this.pointerId) return;
      const dx = ev.clientX - this.downX;
      const dy = ev.clientY - this.downY;
      this.moveDist += Math.hypot(dx, dy);
      this.downX = ev.clientX;
      this.downY = ev.clientY;

      // Gentle stroke / rub across head or body -> blissful headpat!
      if (this.moveDist >= 16) {
        clearTimeout(this.longPressTimer);
        this.gestureConsumed = true;
        if (!this.isStroking) {
          this.isStroking = true;
          this.beginHeadpat();
        } else {
          // Keep enjoying as long as user keeps stroking!
          this.interactTimer = 1.8;
        }
      }
    });

    const endPress = (ev) => {
      if (!this.pointerDown) return;
      this.pointerDown = false;
      clearTimeout(this.longPressTimer);

      if (this.isStroking) {
        this.isStroking = false;
        this.interactTimer = 1.6; // Linger fondly after hand lifts
        return;
      }
      if (ev.type === 'pointercancel' || this.gestureConsumed) {
        this.gestureConsumed = false;
        return;
      }

      const now = Date.now();
      if (now - this.lastTapMs < 290) {
        // Double-tap -> anatomical zone reaction (sleep wake stages / ear poke / look up / show cat)!
        clearTimeout(this.tapTimer);
        this.tapTimer = null;
        this.lastTapMs = 0;
        this.triggerZoneInteraction(this.downZone);
      } else {
        this.lastTapMs = now;
        const tappedZone = this.downZone;
        this.tapTimer = setTimeout(() => {
          this.tapTimer = null;
          // Single quick tap -> preserve focus/launch corresponding AI app, plus gentle gaze!
          this.renderer.setGaze(0, -0.25, 0.7);
          this.callbacks.onCharClick(this, tappedZone);
        }, 240);
      }
    };

    this.el.addEventListener('pointerup', endPress);
    this.el.addEventListener('pointercancel', endPress);

    this.laptopEl.addEventListener('click', (ev) => {
      ev.stopPropagation();
      this.callbacks.onLaptopClick(this.cfg.node);
    });

    this.deskStatusEl?.addEventListener('click', (ev) => {
      ev.stopPropagation();
      this.callbacks.onStatusClick(this);
    });
  }

  // ==================== REAL BUSINESS STATE SYNC ====================
  applyBusinessData(item) {
    if (!item) return;
    this.data = item;
    const prev = this.bizStatus;
    const next = item.status || 'idle';
    const nextAct = item.activity || next;

    const isActiveWork = (st) => st === 'running' || st === 'waiting' || st === 'error' || st === 'done';

    if (isActiveWork(next)) {
      this.idleDeskTimer = 0;
      if (this.location === 'rest' && !this.pendingLocation) {
        clearTimeout(this._alertTimeout);
        this.alertTimer = 0.22;
        this.renderer.triggerEarFlick('both');
        this.setEmote('!', 'em-warn');
        this._alertTimeout = setTimeout(() => {
          this._alertTimeout = null;
          this.triggerTransition('work', false);
        }, 220);
      } else if (this.location === 'work') {
        this.setLaptop(true);
      }
    } else if (next === 'offline') {
      this.idleDeskTimer = 0;
      if (this.location === 'work') {
        this.setLaptop(false);
        this.triggerTransition('rest', false);
      } else {
        this.setLaptop(false);
      }
    } else if (next === 'idle') {
      if (prev !== 'idle') {
        this.idleSinceMs = Date.now();
        this.idleDeskTimer = 0;
        this.workContinuousSec = 0;
      } else if (item.finishedAt) {
        const finMs = item.finishedAt * 1000;
        if (finMs < this.idleSinceMs) this.idleSinceMs = finMs;
      }
    }

    this.bizStatus = next;
    this.bizActivity = nextAct;
    this.updateDeskEdge();
  }

  getRestDescription() {
    const map = REST_DESCRIPTIONS[this.cfg.restKind] || {};
    return map[this.restMode] || '休息中';
  }

  updateDeskEdge() {
    if (!this.deskStatusEl) return;
    const item = this.data || {};
    const status = this.bizStatus;
    const act = this.bizActivity;
    const nowSec = Math.floor(Date.now() / 1000);
    const shortIp = item.nodeLabel || (this.cfg.node === 'local' ? '.245' : '.85');

    if (this.labelEl) {
      this.labelEl.textContent = `${this.cfg.displayName} ${shortIp}`;
    }

    let led = 'idle';
    let stateText = '休息中';
    let prog = 0;

    if (status === 'running') {
      const elapsed = item.startedAt ? Math.max(0, nowSec - item.startedAt) : (item.duration || 0);
      led = act === 'thinking' ? 'think' : 'work';
      stateText = formatDuration(elapsed);
      prog = clamp(Math.round(item.progress || 0), 0, 98);
    } else if (status === 'waiting') {
      led = 'wait';
      stateText = '待确认';
      prog = clamp(Math.round(item.progress || 0), 0, 98);
    } else if (status === 'done') {
      led = 'work';
      stateText = '已完成';
      prog = 100;
    } else if (status === 'error') {
      led = 'error';
      stateText = '异常';
      prog = 100;
    } else if (status === 'offline') {
      led = 'offline';
      stateText = '离线';
      prog = 0;
    } else {
      led = 'idle';
      stateText = this.location === 'work' ? '刚结束' : '休息中';
      prog = 0;
    }

    this.deskStatusEl.dataset.led = led;
    if (this.ledEl) this.ledEl.dataset.led = led;
    if (this.stateEl) this.stateEl.textContent = stateText;
    if (this.progEl) {
      this.progEl.style.width = prog + '%';
      this.progEl.dataset.led = led;
      this.progEl.parentElement.style.opacity = prog > 0 ? '1' : '0';
    }
  }

  // ==================== PERSONALITY-DRIVEN LEISURE SCHEDULER ====================
  pickNextRestMode(dayState, weatherCond) {
    const idleMins = (Date.now() - this.idleSinceMs) / 60000;
    const isNight = dayState.isNight || dayState.isLateNight;
    const isScenicWeather = weatherCond === 'rain_light' || weatherCond === 'rain_heavy' || weatherCond === 'thunder' || weatherCond === 'snow';

    // Progressive drowsiness: long idle OR night increases yawn -> sleep probability (Idle != instant sleep!)
    if (this.restMode === 'yawn') {
      // Natural arc: Yawn -> Sleep!
      this.restMode = 'sleep';
      this.restTimer = rand(38, 72);
      return;
    }

    const sleepChance = dayState.isLateNight
      ? (idleMins >= 3 ? 0.65 : 0.38)
      : isNight
      ? (idleMins >= 8 ? 0.48 : 0.24)
      : (idleMins >= 24 ? 0.45 : idleMins >= 14 ? 0.18 : 0.06);

    if (Math.random() < sleepChance && this.restMode !== 'sleep') {
      this.restMode = 'yawn';
      this.restTimer = rand(3.6, 5.2);
      if (this.social) this.social.onAgentYawn(this);
      return;
    }

    if (isScenicWeather && this.cfg.restKind !== 'beanbag' && Math.random() < 0.32) {
      this.restMode = 'window';
      this.restTimer = rand(14, 24);
      return;
    }

    // Distinct personality weighted pools
    if (this.cfg.restKind === 'tatami') {
      // Purple: lively, playful gamer!
      const pool = ['game_prone', 'game_prone', 'game_prone', 'game_win', 'pillow', 'window'];
      let next = pool[Math.floor(Math.random() * pool.length)];
      if (next === 'game_win') {
        this.restMode = 'game_win';
        this.restTimer = rand(2.8, 3.8);
        if (this.social) this.social.onGameWin(this);
        return;
      }
      this.restMode = next;
      this.restTimer = rand(18, 34);
    } else if (this.cfg.restKind === 'bench') {
      // Green: quiet, gentle bookworm!
      const pool = ['read_prone', 'read_prone', 'read_prone', 'side_phone', 'tea', 'window'];
      this.restMode = pool[Math.floor(Math.random() * pool.length)];
      this.restTimer = rand(20, 38);
    } else {
      // White: lazy, graceful cat-lover!
      const pool = ['pet', 'pet', 'pet', 'nuzzle', 'play', 'stretch'];
      const next = pool[Math.floor(Math.random() * pool.length)];
      this.restMode = next;
      this.restTimer = next === 'stretch' ? rand(3.8, 5.4) : rand(18, 34);
      if (next === 'stretch' && this.social) this.social.onAgentYawn(this);
    }
  }

  applyRestPose(subPhase) {
    const rs = this.cfg.restSprites;
    if (this.bizStatus === 'offline') {
      this.setPose(rs.sleep_deep || rs.sleep || rs.sleep_1, 'rest_sleep_deep', this.cfg.restKind === 'tatami' ? 'lying_horiz' : this.cfg.restKind === 'bench' ? 'lying_diag' : 'beanbag');
      this.setEmote('zZz', 'em-zzz');
      return;
    }

    if (this.cfg.restKind === 'tatami') {
      if (this.restMode === 'game_prone') {
        const use2 = subPhase === 1;
        this.setPose(use2 ? (rs.game_prone_2 || rs.game_2) : (rs.game_prone_1 || rs.game_1), use2 ? 'tatami_gp2' : 'tatami_gp1', 'prone');
        this.setEmote(use2 && Math.random() < 0.01 ? '♪' : '', 'em-soft');
      } else if (this.restMode === 'game_win') {
        this.setPose(rs.game_win || rs.happy, 'tatami_win', 'prone');
        this.setEmote('✦ 太棒啦!', 'em-star');
      } else if (this.restMode === 'sleep') {
        this.setPose(rs.sleep_deep || rs.sleep_1, 'tatami_sleep', 'lying_horiz');
        this.setEmote('zZz', 'em-zzz');
      } else if (this.restMode === 'yawn') {
        this.setPose(rs.yawn || rs.sleep_rub, 'tatami_yawn', 'lying_horiz');
        this.setEmote('哈欠…', 'em-soft');
      } else if (this.restMode === 'pillow') {
        this.setPose(rs.pillow, 'tatami_pillow', 'beanbag');
        this.setEmote('', '');
      } else {
        this.setPose(rs.window, 'tatami_window', 'beanbag');
        this.setEmote('', '');
      }
    } else if (this.cfg.restKind === 'bench') {
      if (this.restMode === 'read_prone') {
        const use2 = subPhase === 1;
        this.setPose(use2 ? (rs.read_prone_2 || rs.read_2) : (rs.read_prone_1 || rs.read_1), use2 ? 'bench_rp2' : 'bench_rp1', 'lying_diag');
        this.setEmote('', '');
      } else if (this.restMode === 'side_phone') {
        this.setPose(rs.side_phone || rs.phone, 'bench_phone', 'lying_diag');
        this.setEmote('', '');
      } else if (this.restMode === 'tea') {
        this.setPose(rs.tea, 'bench_tea', 'beanbag');
        this.setEmote('☕', 'em-soft');
      } else if (this.restMode === 'sleep') {
        this.setPose(rs.sleep_deep || rs.sleep, 'bench_sleep', 'lying_diag');
        this.setEmote('zZz', 'em-zzz');
      } else if (this.restMode === 'yawn') {
        this.setPose(rs.yawn || rs.sleep_rub, 'bench_yawn', 'lying_diag');
        this.setEmote('哈欠…', 'em-soft');
      } else {
        this.setPose(rs.window, 'bench_window', 'beanbag');
        this.setEmote('', '');
      }
    } else {
      // Right orange beanbag (ALWAYS curled deeply inside beanbag cavity!)
      if (this.restMode === 'pet') {
        const use2 = subPhase === 1;
        this.setPose(use2 ? (rs.pet_2 || rs.pet_1) : rs.pet_1, use2 ? 'bb_pet2' : 'bb_pet1', 'beanbag');
        this.setEmote('', '');
      } else if (this.restMode === 'nuzzle') {
        this.setPose(rs.nuzzle || rs.hug, 'bb_nuzzle', 'beanbag');
        this.setEmote('♥', 'em-soft');
      } else if (this.restMode === 'play') {
        this.setPose(rs.play || rs.pet_2, 'bb_play', 'beanbag');
        this.setEmote('♪', 'em-soft');
      } else if (this.restMode === 'stretch' || this.restMode === 'yawn') {
        this.setPose(rs.stretch_yawn || rs.stretch || rs.yawn, 'bb_stretch', 'beanbag');
        this.setEmote(this.restMode === 'yawn' ? '哈欠…' : '', 'em-soft');
      } else {
        this.setPose(rs.sleep_deep || rs.sleep, 'bb_sleep', 'beanbag');
        this.setEmote('zZz', 'em-zzz');
      }
    }
  }

  // ==================== MAIN 30 FPS LIVING TICK ====================
  update(dt, ctx) {
    const { dayState, weatherCond } = ctx;

    // Ensure canvas resolution matches layout
    if (this.renderer.w <= 80) this.syncCanvasSize();

    // Clear puff after animation completes
    if (this.transitionTimer > 0) {
      this.transitionTimer -= dt;
      if (this.transitionTimer <= 0) this.puffEl.hidden = true;
    }

    // Laptop screen glow active when open & online
    const glowing = this.laptopOpen && this.bizStatus !== 'offline';
    this.laptopEl.classList.toggle('is-glowing', glowing);
    this.laptopEl.dataset.mood = this.bizStatus === 'error' ? 'error' : this.bizActivity === 'thinking' ? 'think' : 'work';

    // Anti-thrash 20s desk cooldown before closing laptop & returning to leisure
    if (this.location === 'work' && this.bizStatus === 'idle' && !this.pendingLocation) {
      this.idleDeskTimer += dt;
      if (this.idleDeskTimer >= RETURN_COOLDOWN_SEC) {
        this.idleDeskTimer = 0;
        this.setLaptop(false);
        this.triggerTransition('rest', false);
        this.updateDeskEdge();
      }
    }

    // Natural non-periodic blinking (occasional double-blink!)
    this.blinkTimer -= dt;
    if (this.blinkTimer <= 0) {
      this.blinkHold = 0.14;
      if (this.doubleBlinkPending) {
        this.doubleBlinkPending = false;
        this.blinkTimer = rand(3.2, 7.2);
      } else if (Math.random() < 0.22) {
        this.doubleBlinkPending = true;
        this.blinkTimer = 0.30;
      } else {
        this.blinkTimer = rand(2.8, 6.8);
      }
    }
    if (this.blinkHold > 0) this.blinkHold -= dt;

    if (this.alertTimer > 0) {
      this.alertTimer -= dt;
      this.renderer.updateAndDraw(dt, { sleeping: false, happy: false, working: this.location === 'work' });
      return;
    }

    // 1. Active User Touch / Stroke / Social Interaction Override
    if (this.interactTimer > 0) {
      if (!this.isStroking) this.interactTimer -= dt;
      const rs = this.cfg.restSprites;
      const ws = this.cfg.workSprites;
      const sleepLayout = this.cfg.restKind === 'tatami' ? 'lying_horiz' : this.cfg.restKind === 'bench' ? 'lying_diag' : 'beanbag';

      if (this.interactMode === 'headpat') {
        if (this.location === 'work') {
          this.setPose(ws.headpat || ws.done, 'work_headpat', 'seated');
        } else {
          this.setPose(rs.headpat || rs.happy, 'rest_headpat', this.cfg.restKind === 'beanbag' ? 'beanbag' : 'beanbag');
        }
      } else if (this.interactMode === 'sleep_twitch') {
        this.setPose(rs.sleep_twitch || rs.sleep_deep, 'sleep_twitch', sleepLayout);
      } else if (this.interactMode === 'sleep_rub') {
        this.setPose(rs.sleep_rub || rs.yawn, 'sleep_rub', sleepLayout);
      } else if (this.interactMode === 'sleep_pout') {
        this.setPose(rs.sleep_pout || rs.sleep_rub, 'sleep_pout', sleepLayout);
      } else if (this.interactMode === 'read_look') {
        this.setPose(rs.read_look || rs.happy, 'bench_look', 'lying_diag');
      } else if (this.interactMode === 'game_look') {
        this.setPose(rs.game_look || rs.happy, 'tatami_look', 'prone');
      } else if (this.interactMode === 'show_cat') {
        this.setPose(rs.show_cat || rs.happy, 'bb_show_cat', 'beanbag');
      } else if (this.interactMode === 'nuzzle') {
        this.setPose(rs.nuzzle || rs.hug, 'bb_nuzzle_react', 'beanbag');
      } else if (this.interactMode === 'work_smile') {
        this.setPose(ws.headpat || ws.done, 'work_smile', 'seated');
      } else if (this.interactMode === 'contagious_yawn') {
        this.setPose(rs.stretch_yawn || rs.yawn || rs.sleep_rub, 'social_yawn', sleepLayout);
      }

      if (this.interactTimer <= 0) {
        this.interactMode = null;
        this.renderer.setHeadpat(false);
        this.setEmote('');
      }

      this.renderer.updateAndDraw(dt, {
        sleeping: this.interactMode === 'sleep_twitch',
        happy: this.interactMode === 'headpat' || this.interactMode === 'show_cat' || this.interactMode === 'work_smile',
        working: this.location === 'work',
      });
      return;
    }

    // 2. WORKSTATION LIVING ANIMATIONS
    if (this.location === 'work') {
      const ws = this.cfg.workSprites;
      let mood = { sleeping: false, happy: false, typingFast: false, working: true };

      if (this.bizStatus === 'error') {
        this.setPose(ws.error, 'work_error', 'seated');
        this.setEmote('!', 'em-err');
      } else if (this.bizStatus === 'waiting') {
        this.setPose(ws.wait, 'work_wait', 'seated');
        this.setEmote('!', 'em-warn');
      } else if (this.bizStatus === 'done') {
        this.setPose(ws.done, 'work_done', 'seated');
        this.setEmote('✦', 'em-star');
        mood.happy = true;
      } else if (this.bizStatus === 'idle') {
        this.setPose(this.blinkHold > 0 ? ws.blink : ws.think, this.blinkHold > 0 ? 'work_blink' : 'work_think', 'seated');
        this.setEmote('');
      } else if (this.bizActivity === 'thinking') {
        this.setPose(this.blinkHold > 0 ? ws.blink : ws.think, this.blinkHold > 0 ? 'work_blink' : 'work_think', 'seated');
        this.setEmote(Math.sin(Date.now() / 2200) > 0.80 ? '💡' : '···', 'em-think');
      } else {
        // Active coding: burst typing + keyboard glance + mouse click + periodic shoulder stretch!
        const isFast = this.bizActivity === 'sprinting';
        mood.typingFast = isFast;
        this.workContinuousSec += dt;
        this.workSubTimer -= dt;

        if (this.workContinuousSec >= this.nextDeskStretchSec && ws.stretch && !isFast) {
          this.workSubMode = 'stretch';
          this.workSubTimer = 2.6;
          this.nextDeskStretchSec = this.workContinuousSec + rand(180, 300);
        } else if (this.workSubTimer <= 0) {
          const r = Math.random();
          if (r < (isFast ? 0.72 : 0.56)) {
            this.workSubMode = 'type';
            this.workSubTimer = rand(2.6, 5.2);
          } else if (r < 0.78 && ws.kb_glance) {
            this.workSubMode = 'kb_glance';
            this.workSubTimer = rand(1.1, 2.0);
          } else {
            this.workSubMode = 'mouse';
            this.workSubTimer = rand(1.6, 3.4);
          }
        }

        if (this.workSubMode === 'stretch' && ws.stretch) {
          this.setPose(ws.stretch, 'work_stretch', 'seated');
          this.setEmote('', '');
        } else if (this.workSubMode === 'kb_glance' && ws.kb_glance) {
          this.setPose(ws.kb_glance, 'work_kb_glance', 'seated');
          this.setEmote('');
        } else if (this.workSubMode === 'mouse') {
          this.setPose(this.blinkHold > 0 ? ws.blink : ws.mouse, this.blinkHold > 0 ? 'work_blink' : 'work_mouse', 'seated');
          this.setEmote('');
        } else {
          const fps = isFast ? 10.5 : 6.2;
          this.animAccum += dt;
          if (this.animAccum >= 1 / fps) {
            this.animAccum = 0;
            this.frameFlip = 1 - this.frameFlip;
          }
          if (this.blinkHold > 0 && !isFast) {
            this.setPose(ws.blink, 'work_blink', 'seated');
          } else {
            this.setPose(this.frameFlip ? ws.type_2 : ws.type_1, this.frameFlip ? 'work_type_2' : 'work_type_1', 'seated');
          }
          this.setEmote('');
        }
      }

      this.renderer.updateAndDraw(dt, mood);
      return;
    }

    // 3. LEISURE ZONE LIVING ANIMATIONS (Non-uniform natural pause -> action -> hold!)
    this.restTimer -= dt;
    if (this.restTimer <= 0 && this.bizStatus !== 'offline') {
      this.pickNextRestMode(dayState, weatherCond);
    }

    this.restSubTimer -= dt;
    if (this.restSubTimer <= 0) {
      this.restSubPhase = 1 - this.restSubPhase;
      // Natural non-robotic envelopes: reading turns page briefly (0.85s) then reads quietly (2.8–5.4s);
      // gaming kicks feet playfully (0.55–0.95s); petting strokes gently (1.1s) then rests hand fondly (1.8–3.4s)!
      if (this.cfg.restKind === 'bench' && this.restMode === 'read_prone') {
        this.restSubTimer = this.restSubPhase === 1 ? rand(0.75, 1.15) : rand(2.8, 5.6);
      } else if (this.cfg.restKind === 'tatami' && this.restMode === 'game_prone') {
        this.restSubTimer = rand(0.55, 1.15);
      } else if (this.cfg.restKind === 'beanbag' && this.restMode === 'pet') {
        this.restSubTimer = this.restSubPhase === 1 ? rand(0.95, 1.35) : rand(1.7, 3.2);
      } else {
        this.restSubTimer = rand(2.0, 4.2);
      }
    }

    this.applyRestPose(this.restSubPhase);
    this.renderer.updateAndDraw(dt, {
      sleeping: this.isSleeping(),
      happy: this.restMode === 'game_win' || this.restMode === 'nuzzle',
      working: false,
    });
  }
}
