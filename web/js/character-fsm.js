/**
 * Desktop-Pet Grade AI Character Locomotion, Multi-Phase FSM, Touch/Mouse Drag Physics,
 * and Lightweight Game-NPC Floating HUD.
 *
 * Locomotion sequence:
 *   stand_up (起身) -> turn (转身) -> accel (起步) -> walk/run (步频同步真实位移)
 *   -> decel (减速) -> settle (缓冲落座) -> target pose
 *
 * Drag gesture disambiguation:
 *   pointerdown -> ears perk/alert -> 300ms hold enters pickup (dangling sprite, finger offset,
 *   velocity inertia sway, nearby furniture warm glow) -> release gravity drop -> knee-bend cushion
 *   -> automatic furniture activity. Strictly suppresses click/open-app on drag!
 */
import { ZONES, buildPath, clampFloor, findNearestZone } from './room-nav.js';

function rand(min, max) { return min + Math.random() * (max - min); }
function clamp(v, lo, hi) { return Math.max(lo, Math.min(hi, v)); }
function lerp(a, b, t) { return a + (b - a) * t; }
function pad(n) { return n < 10 ? '0' + n : String(n); }

function formatDuration(sec) {
  if (typeof sec !== 'number' || !isFinite(sec) || sec < 0) return '00:00';
  return pad(Math.floor(sec / 60)) + ':' + pad(Math.floor(sec % 60));
}

function formatClockHm(unixSec) {
  if (!unixSec) return '';
  const d = new Date(unixSec * 1000);
  return pad(d.getHours()) + ':' + pad(d.getMinutes());
}

const IDLE_EMOTES = ['♪', '🐟', '☕', '✦', '🌿'];
const LIFE_TEXT = {
  idle_sit: '在发呆晃腿',
  look_window: '窗边看风景',
  look_rain: '趴窗边听雨',
  look_snow: '看窗外飘雪',
  water_plant: '给绿植浇水',
  pet_cat: '蹲着摸小猫',
  read_book: '翻书充电中',
  sofa_rest: '窝在懒人沙发',
  stretch_coffee: '伸懒腰喝热饮',
  chat_peer: '和伙伴打招呼',
  deep_sleep: '呼呼大睡中',
};

const slotOwners = new Map();

export class LoftCharacter {
  constructor(cfg, container, callbacks) {
    this.cfg = cfg;
    this.callbacks = callbacks;

    const home = ZONES[cfg.homeZone] || ZONES.rugLeft;
    this.x = home.x;
    this.y = home.y;
    this.behindDesk = !!home.behindDesk;
    this.inBeanbag = !!home.inBeanbag;
    this.facing = 1;

    // Velocity & multi-phase locomotion
    this.path = [];
    this.locoPhase = 'none'; // none | stand_up | turn | move | settle | drop | land
    this.locoTimer = 0;
    this.speed = 0;
    this.runMode = false;
    this.strideAccum = 0;
    this.strideFrame = 0;
    this.pendingAction = null;

    // Business state (strictly from real backend)
    this.bizStatus = 'idle';
    this.bizActivity = 'idle';
    this.data = null;
    this.idleSinceMs = Date.now() - (cfg.slotIndex === 2 ? 24 * 60 * 1000 : cfg.slotIndex * 3 * 60 * 1000);

    // Calm independent autonomous living scheduler (staggered per character!)
    this.lifeAction = cfg.slotIndex === 2 ? 'deep_sleep' : 'idle_sit';
    this.lifeTimer = rand(22, 42) + cfg.slotIndex * 13;
    this.emoteTimer = rand(9, 20) + cfg.slotIndex * 7;
    this.emoteShowing = 0;
    this.ownedSlot = cfg.slotIndex === 2 ? 'beanbag' : null;
    if (this.ownedSlot) slotOwners.set(this.ownedSlot, cfg.id);

    this.sprintDir = 1;
    this.doneBurstTimer = 0;
    this.reactTimer = 0;
    this.reactPose = 'done';

    // Touch/Mouse drag & spring physics
    this.hovered = false;
    this.pressing = false;
    this.pickedUp = false;
    this.suppressNextClick = false;
    this.longPressTimer = null;
    this.liftOffset = 0;       // normalized vertical lift above floor shadow (0..0.12)
    this.dropVel = 0;
    this.swayAngle = 0;        // degrees from horizontal drag inertia
    this.swayVel = 0;
    this.lastDragX = 0;
    this.lastTapMs = 0;
    this.singleTapTimer = null;

    // Smooth GPU-composited HUD position
    this.hudX = this.x;
    this.hudY = this.y - 0.24;
    this.hudTargetX = this.x;
    this.hudTargetY = this.y - 0.24;
    this.lastRenderKey = '';

    // Preload all sprites cleanly so frame swaps never flicker
    this._preload = Object.values(cfg.sprites).map((url) => {
      const im = new Image();
      im.src = url;
      return im;
    });

    // Character DOM (positioned purely via GPU translate3d)
    this.el = document.createElement('div');
    this.el.className = 'loft-char';
    this.el.dataset.charId = cfg.id;
    this.el.innerHTML = `
      <div class="char-shadow" aria-hidden="true"></div>
      <div class="char-fx" aria-hidden="true"></div>
      <div class="char-body">
        <img class="char-sprite" src="${cfg.sprites.sit}" alt="${cfg.displayName}" draggable="false" />
      </div>
    `;
    container.appendChild(this.el);

    // Lightweight Game-NPC Floating HUD (no heavy box/border/pills!)
    this.hudEl = document.createElement('button');
    this.hudEl.type = 'button';
    this.hudEl.className = 'npc-hud state-idle';
    this.hudEl.title = '点击查看任务便签详情';
    this.hudEl.innerHTML = `
      <div class="npc-line1">
        <span class="npc-dot" aria-hidden="true"></span>
        <span class="npc-name">${cfg.displayName}</span>
        <span class="npc-ip">.--</span>
        <span class="npc-timer"></span>
      </div>
      <div class="npc-work" hidden>
        <div class="npc-detail"></div>
        <div class="npc-pbar"><i class="npc-pfill"></i></div>
      </div>
    `;
    callbacks.hudLayer.appendChild(this.hudEl);

    this.shadowEl = this.el.querySelector('.char-shadow');
    this.fxEl = this.el.querySelector('.char-fx');
    this.bodyEl = this.el.querySelector('.char-body');
    this.img = this.el.querySelector('.char-sprite');

    this.hIp = this.hudEl.querySelector('.npc-ip');
    this.hTimer = this.hudEl.querySelector('.npc-timer');
    this.hWork = this.hudEl.querySelector('.npc-work');
    this.hDetail = this.hudEl.querySelector('.npc-detail');
    this.hFill = this.hudEl.querySelector('.npc-pfill');

    this.bindEvents();
    this.setPose(this.lifeAction === 'deep_sleep' ? 'sleep' : 'sit');
    this.commitTransform(true);
  }

  releaseSlot() {
    if (this.ownedSlot && slotOwners.get(this.ownedSlot) === this.cfg.id) {
      slotOwners.delete(this.ownedSlot);
    }
    this.ownedSlot = null;
  }

  claimSlot(slotId) {
    if (!slotId) return true;
    if (this.ownedSlot === slotId) return true;
    const holder = slotOwners.get(slotId);
    if (holder && holder !== this.cfg.id) return false;
    this.releaseSlot();
    slotOwners.set(slotId, this.cfg.id);
    this.ownedSlot = slotId;
    return true;
  }

  setPose(pose) {
    const src = this.cfg.sprites[pose] || this.cfg.sprites.sit;
    if (this.img.dataset.pose !== pose) {
      this.img.src = src;
      this.img.dataset.pose = pose;
    }
    this.el.dataset.pose = pose;
  }

  showFx(html, cls = '') {
    const key = cls + '|' + html;
    if (this._fxKey === key) return;
    this._fxKey = key;
    this.fxEl.innerHTML = html;
    this.fxEl.className = 'char-fx show ' + cls;
  }

  clearFx() {
    if (!this._fxKey) return;
    this._fxKey = '';
    this.fxEl.className = 'char-fx';
    this.fxEl.innerHTML = '';
  }

  /**
   * Initiate a physically staged movement: stand_up -> turn -> move -> settle.
   */
  navigateTo(x, y, { behindDesk = false, inBeanbag = false, run = false, onArrive = null } = {}) {
    const dest = clampFloor(x, y);
    const dist = Math.hypot(dest.x - this.x, dest.y - this.y);
    if (dist < 0.025 && behindDesk === this.behindDesk && inBeanbag === this.inBeanbag) {
      this.path = [];
      this.locoPhase = 'none';
      if (onArrive) onArrive();
      return;
    }

    this.path = buildPath(this.x, this.y, this.behindDesk, dest.x, dest.y, behindDesk, inBeanbag);
    this.runMode = !!run;
    this.pendingAction = onArrive;
    this.speed = 0;

    // If currently seated or sleeping, play explicit stand_up transition first!
    const curPose = this.img.dataset.pose || 'sit';
    if (curPose === 'sleep' || curPose === 'sit' || this.inBeanbag) {
      this.inBeanbag = false;
      this.locoPhase = 'stand_up';
      this.locoTimer = curPose === 'sleep' ? 0.34 : 0.20;
      this.setPose('land');
    } else {
      this.locoPhase = 'turn';
      this.locoTimer = 0.10;
    }
  }

  applyBusinessData(item) {
    if (!item) return;
    this.data = item;
    const prevStatus = this.bizStatus;
    const nextStatus = item.status || 'idle';
    const nextAct = item.activity || nextStatus;

    // Business state ALWAYS updates HUD immediately; visual motion transitions smoothly!
    if (prevStatus !== 'running' && nextStatus === 'running') {
      this.releaseSlot();
      const seat = ZONES[this.cfg.workZone] || ZONES.deskLocal;
      this.navigateTo(seat.x, seat.y, {
        behindDesk: seat.behindDesk,
        inBeanbag: false,
        run: true,
        onArrive: () => { this.facing = 1; },
      });
    } else if (prevStatus !== 'done' && nextStatus === 'done') {
      this.doneBurstTimer = 4.5;
    } else if (nextStatus === 'idle' && prevStatus !== 'idle') {
      this.idleSinceMs = Date.now();
      this.lifeTimer = rand(18, 36);
    } else if (nextStatus === 'idle' && item.finishedAt) {
      const finMs = item.finishedAt * 1000;
      if (finMs < this.idleSinceMs) this.idleSinceMs = finMs;
    }

    this.bizStatus = nextStatus;
    this.bizActivity = nextAct;
    this.updateNpcHud(item);
  }

  triggerCuteReaction() {
    this.reactPose = Math.random() < 0.5 ? 'done' : 'wave';
    this.reactTimer = 2.2;
    const icons = ['♥', '✦ 嘿嘿', '♪', '☀'];
    this.showFx(icons[Math.floor(Math.random() * icons.length)], 'fx-cute');
  }

  bindEvents() {
    let downX = 0;
    let downY = 0;
    let pointerType = 'mouse';

    const enterPickup = (clientX, clientY) => {
      if (this.pickedUp) return;
      this.pickedUp = true;
      this.suppressNextClick = true;
      this.pressing = false;
      this.path = [];
      this.locoPhase = 'none';
      this.releaseSlot();
      this.behindDesk = false;
      this.inBeanbag = false;
      this.liftOffset = 0.055;
      this.swayAngle = 0;
      this.swayVel = 0;
      this.el.classList.remove('is-pressing');
      this.el.classList.add('is-picked');
      this.hudEl.classList.add('is-hidden');
      this.setPose('pickup');
      this.clearFx();
      this.updateDragPosition(clientX, clientY, pointerType);
    };

    const onDown = (ev) => {
      if (ev.button !== undefined && ev.button !== 0) return;
      ev.stopPropagation();
      downX = ev.clientX;
      downY = ev.clientY;
      this.lastDragX = ev.clientX;
      pointerType = ev.pointerType || 'mouse';
      this.pressing = true;
      this.pickedUp = false;
      this.suppressNextClick = false;
      this.el.classList.add('is-pressing'); // Immediate perk-ears tactile response!
      try { this.el.setPointerCapture(ev.pointerId); } catch (_) {}

      clearTimeout(this.longPressTimer);
      this.longPressTimer = setTimeout(() => {
        if (this.pressing && !this.pickedUp) {
          enterPickup(this.lastDragX, downY);
          try { if (navigator.vibrate) navigator.vibrate(18); } catch (_) {}
        }
      }, 300);
    };

    const onMove = (ev) => {
      if (!this.pressing && !this.pickedUp) return;
      const dist = Math.hypot(ev.clientX - downX, ev.clientY - downY);
      if (this.pressing && !this.pickedUp && dist > 14) {
        clearTimeout(this.longPressTimer);
        enterPickup(ev.clientX, ev.clientY);
      }
      if (this.pickedUp) {
        this.updateDragPosition(ev.clientX, ev.clientY, pointerType);
      }
    };

    const onUp = () => {
      clearTimeout(this.longPressTimer);
      this.el.classList.remove('is-pressing');
      if (!this.pressing && !this.pickedUp) return;
      this.pressing = false;

      if (this.pickedUp) {
        this.pickedUp = false;
        this.el.classList.remove('is-picked');
        this.callbacks.highlightZone(null);
        this.startDropLanding();
        // Guard against synthetic click right after pointerup
        setTimeout(() => { this.suppressNextClick = false; }, 120);
        return;
      }

      if (this.suppressNextClick) return;
      const now = Date.now();
      if (now - this.lastTapMs < 290) {
        clearTimeout(this.singleTapTimer);
        this.singleTapTimer = null;
        this.lastTapMs = 0;
        this.triggerCuteReaction();
      } else {
        this.lastTapMs = now;
        this.singleTapTimer = setTimeout(() => {
          this.singleTapTimer = null;
          this.callbacks.onCharClick(this);
        }, 250);
      }
    };

    this.el.addEventListener('pointerdown', onDown);
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onUp);

    this.el.addEventListener('mouseenter', () => {
      this.hovered = true;
      this.hudEl.classList.add('is-hovered');
    });
    this.el.addEventListener('mouseleave', () => {
      this.hovered = false;
      this.hudEl.classList.remove('is-hovered');
    });

    // Tapping the NPC status text opens the sticky-note task detail popup (touchscreen friendly!)
    this.hudEl.addEventListener('click', (ev) => {
      ev.stopPropagation();
      if (this.pickedUp || this.suppressNextClick) return;
      this.callbacks.onHudClick(this);
    });
  }

  updateDragPosition(clientX, clientY, pointerType) {
    const r = this.callbacks.getStageRect();
    if (!r.width || !r.height) return;
    const vx = (clientX - this.lastDragX) / Math.max(1, r.width);
    this.lastDragX = clientX;
    // Velocity-driven pendulum sway (smooth inertia!)
    this.swayVel += clamp(-vx * 420, -18, 18);

    // On touch screens, keep character lifted cleanly above finger so finger never hides character!
    const touchLiftPx = pointerType === 'touch' ? 46 : 12;
    this.x = clamp((clientX - r.left) / r.width, 0.09, 0.85);
    this.y = clamp((clientY - touchLiftPx - r.top) / r.height, 0.48, 0.86);

    const near = findNearestZone(this.x, this.y, 0.16);
    this.callbacks.highlightZone(near);
    this.commitTransform(false);
  }

  startDropLanding() {
    // Natural gravity drop onto valid floor + knee-bend cushion + furniture-aware settle!
    const near = findNearestZone(this.x, this.y, 0.17);
    this.dropZone = near;
    this.dropTargetY = near ? near.y : clampFloor(this.x, this.y).y;
    this.dropTargetX = near ? clamp(lerp(this.x, near.x, 0.45), 0.11, 0.83) : clampFloor(this.x, this.y).x;
    this.dropVel = 0;
    this.locoPhase = 'drop';
    this.setPose('pickup');
  }

  finishDropSettle() {
    const zone = this.dropZone;
    this.dropZone = null;
    this.hudEl.classList.remove('is-hidden');

    if (this.bizStatus === 'running') {
      // Business task always retains priority: cushion land then run back to desk
      const seat = ZONES[this.cfg.workZone] || ZONES.deskLocal;
      this.navigateTo(seat.x, seat.y, { behindDesk: seat.behindDesk, run: true });
      return;
    }

    if (zone) {
      this.claimSlot(zone.id);
      this.behindDesk = !!zone.behindDesk;
      this.inBeanbag = !!zone.inBeanbag;
      this.x = zone.x;
      this.y = zone.y;
      if (zone.kind === 'sofa') {
        this.lifeAction = 'sofa_rest';
        this.setPose('sit');
        this.showFx('软乎乎~', 'fx-life');
      } else if (zone.kind === 'cat') {
        this.lifeAction = 'pet_cat';
        this.setPose('wave');
        this.showFx('♥ 摸摸猫', 'fx-cute');
      } else if (zone.kind === 'window') {
        this.lifeAction = 'look_window';
        this.setPose('think');
        this.showFx('☁ 看窗外', 'fx-life');
      } else if (zone.kind === 'desk') {
        this.lifeAction = 'idle_sit';
        this.setPose('sit');
        this.showFx('回工位啦', 'fx-life');
      } else if (zone.kind === 'bookshelf') {
        this.lifeAction = 'read_book';
        this.setPose('think');
        this.showFx('📖 看书', 'fx-life');
      } else if (zone.kind === 'plant') {
        this.lifeAction = 'water_plant';
        this.setPose('wave');
        this.showFx('💧 浇水', 'fx-life');
      } else {
        this.lifeAction = 'stretch_coffee';
        this.setPose('sit');
      }
      this.lifeTimer = rand(28, 52);
      setTimeout(() => { if (this.bizStatus === 'idle' && this.reactTimer <= 0) this.clearFx(); }, 2200);
    } else {
      this.behindDesk = false;
      this.inBeanbag = false;
      this.lifeAction = 'idle_sit';
      this.setPose('sit');
      this.lifeTimer = rand(20, 40);
    }
  }

  pickNextIdleLife(dayState, weatherCond, peers) {
    const idleMins = (Date.now() - this.idleSinceMs) / 60000;

    // Quiet late-night or long-idle napping
    if ((dayState.isLateNight && idleMins >= 5) || idleMins >= 22) {
      if (this.claimSlot('beanbag')) {
        const z = ZONES.beanbag;
        this.navigateTo(z.x, z.y, {
          behindDesk: false, inBeanbag: true, run: false,
          onArrive: () => { this.lifeAction = 'deep_sleep'; },
        });
        this.lifeTimer = rand(45, 90);
        return;
      }
      const seat = ZONES[this.cfg.workZone] || ZONES.deskLocal;
      this.navigateTo(seat.x, seat.y, {
        behindDesk: true, inBeanbag: false, run: false,
        onArrive: () => { this.lifeAction = 'deep_sleep'; },
      });
      this.lifeTimer = rand(40, 80);
      return;
    }

    // 55% chance to stay quietly in place with a calm seated/ambient life habit (avoids restless pacing!)
    if (Math.random() < 0.52) {
      const calm = ['idle_sit', 'stretch_coffee', 'read_book'];
      this.lifeAction = calm[Math.floor(Math.random() * calm.length)];
      this.lifeTimer = rand(26, 54);
      return;
    }

    // Rain / snow attracts characters to look out the window
    if ((weatherCond === 'rain_light' || weatherCond === 'rain_heavy' || weatherCond === 'thunder' || weatherCond === 'snow') && Math.random() < 0.45) {
      if (this.claimSlot('windowSpot')) {
        const z = ZONES.windowSpot;
        this.navigateTo(z.x, z.y, {
          behindDesk: z.behindDesk, inBeanbag: false, run: false,
          onArrive: () => { this.lifeAction = weatherCond === 'snow' ? 'look_snow' : 'look_rain'; },
        });
        this.lifeTimer = rand(30, 58);
        return;
      }
    }

    // Occasionally greet another idle peer
    const idlePeer = peers.find((p) => p !== this && p.bizStatus === 'idle' && p.locoPhase === 'none' && !p.pickedUp && p.lifeAction !== 'deep_sleep');
    if (idlePeer && Math.random() < 0.16 && !idlePeer.behindDesk) {
      const gx = clamp(idlePeer.x + (idlePeer.x > 0.5 ? -0.095 : 0.095), 0.14, 0.76);
      const gy = clamp(idlePeer.y, 0.76, 0.85);
      this.releaseSlot();
      this.navigateTo(gx, gy, {
        behindDesk: false, inBeanbag: false, run: false,
        onArrive: () => {
          this.facing = idlePeer.x >= this.x ? 1 : -1;
          this.lifeAction = 'chat_peer';
        },
      });
      this.lifeTimer = rand(18, 32);
      return;
    }

    // Pick a free furniture destination
    const pool = [
      { id: 'bookshelf', act: 'read_book' },
      { id: 'plantLeft', act: 'water_plant' },
      { id: 'catSpot', act: 'pet_cat' },
      { id: 'beanbag', act: 'sofa_rest' },
      { id: 'windowSpot', act: 'look_window' },
      { id: this.cfg.workZone, act: 'idle_sit' },
      { id: 'rugLeft', act: 'stretch_coffee' },
    ];
    const pick = pool[Math.floor(Math.random() * pool.length)];
    const z = ZONES[pick.id];
    if (!z || !this.claimSlot(pick.id)) {
      this.lifeAction = 'idle_sit';
      this.lifeTimer = rand(22, 42);
      return;
    }
    this.navigateTo(z.x + rand(-0.012, 0.012), z.y, {
      behindDesk: !!z.behindDesk,
      inBeanbag: !!z.inBeanbag,
      run: false,
      onArrive: () => { this.lifeAction = pick.act; },
    });
    this.lifeTimer = rand(32, 64);
  }

  updateLocomotion(dt) {
    if (this.locoPhase === 'drop') {
      this.dropVel += 1.45 * dt;
      this.liftOffset = Math.max(0, this.liftOffset - this.dropVel * dt);
      this.x = lerp(this.x, this.dropTargetX, Math.min(1, dt * 10));
      this.y = lerp(this.y, this.dropTargetY, Math.min(1, dt * 10));
      this.swayAngle = lerp(this.swayAngle, 0, Math.min(1, dt * 14));
      if (this.liftOffset <= 0.001) {
        this.liftOffset = 0;
        this.x = this.dropTargetX;
        this.y = this.dropTargetY;
        this.locoPhase = 'land';
        this.locoTimer = 0.22;
        this.setPose('land');
      }
      return true;
    }

    if (this.locoPhase === 'land') {
      this.locoTimer -= dt;
      if (this.locoTimer <= 0) {
        this.locoPhase = 'none';
        this.finishDropSettle();
      }
      return true;
    }

    if (this.locoPhase === 'stand_up') {
      this.locoTimer -= dt;
      this.setPose('land');
      if (this.locoTimer <= 0) {
        this.locoPhase = 'turn';
        this.locoTimer = 0.10;
      }
      return true;
    }

    if (this.locoPhase === 'turn') {
      if (this.path.length > 0) {
        const next = this.path[0];
        if (Math.abs(next.x - this.x) > 0.005) {
          this.facing = next.x >= this.x ? 1 : -1;
        }
      }
      this.locoTimer -= dt;
      if (this.locoTimer <= 0) {
        this.locoPhase = 'move';
        this.strideAccum = 0;
      }
      return true;
    }

    if (this.locoPhase === 'move') {
      if (!this.path.length) {
        this.locoPhase = 'settle';
        this.locoTimer = 0.18;
        this.setPose('land');
        return true;
      }
      const wp = this.path[0];
      const dx = wp.x - this.x;
      const dy = wp.y - this.y;
      const dist = Math.hypot(dx, dy);

      // Total remaining distance for natural acceleration & smooth ease-out deceleration
      let rem = dist;
      for (let i = 1; i < this.path.length; i++) {
        rem += Math.hypot(this.path[i].x - this.path[i - 1].x, this.path[i].y - this.path[i - 1].y);
      }

      const maxSpeed = this.runMode ? 0.24 : 0.095;
      const targetSpeed = rem < 0.06 ? Math.max(0.035, maxSpeed * (rem / 0.06)) : maxSpeed;
      this.speed = lerp(this.speed, targetSpeed, Math.min(1, dt * 8.5));

      const step = this.speed * dt;
      if (dist <= step + 0.006) {
        this.x = wp.x;
        this.y = wp.y;
        this.behindDesk = !!wp.behindDesk;
        this.inBeanbag = !!wp.inBeanbag;
        this.path.shift();
        if (!this.path.length) {
          this.speed = 0;
          this.locoPhase = 'settle';
          this.locoTimer = 0.16;
          this.setPose('land');
          return true;
        }
      } else {
        this.x += (dx / dist) * step;
        this.y += (dy / dist) * step;
        if (Math.abs(dx) > 0.004) this.facing = dx >= 0 ? 1 : -1;
      }

      // Stride frame rate locked to ACTUAL ground displacement (zero foot sliding!)
      const strideLen = this.runMode ? 0.036 : 0.025;
      this.strideAccum += step;
      if (this.strideAccum >= strideLen) {
        this.strideAccum -= strideLen;
        this.strideFrame = (this.strideFrame + 1) % (this.runMode ? 3 : 4);
      }
      if (this.runMode) {
        const runSeq = ['run1', 'sprint', 'run2'];
        this.setPose(runSeq[this.strideFrame % 3]);
      } else {
        const walkSeq = ['walk1', 'walk2', 'walk3', 'walk4'];
        this.setPose(walkSeq[this.strideFrame % 4]);
      }
      return true;
    }

    if (this.locoPhase === 'settle') {
      this.locoTimer -= dt;
      this.setPose('land');
      if (this.locoTimer <= 0) {
        this.locoPhase = 'none';
        const cb = this.pendingAction;
        this.pendingAction = null;
        if (cb) cb();
      }
      return true;
    }

    return false;
  }

  update(dt, ctx) {
    const { dayState, weatherCond, peers, pointer } = ctx;

    // While picked up, run smooth damped pendulum spring physics
    if (this.pickedUp) {
      const spring = -42 * this.swayAngle - 6.5 * this.swayVel;
      this.swayVel += spring * dt;
      this.swayAngle = clamp(this.swayAngle + this.swayVel * dt, -22, 22);
      this.commitTransform(false);
      return;
    }

    // Double-tap cute reaction
    if (this.reactTimer > 0) {
      this.reactTimer -= dt;
      this.setPose(this.reactPose);
      if (this.reactTimer <= 0) this.clearFx();
      this.commitTransform(false);
      return;
    }

    // 10. Offline
    if (this.bizStatus === 'offline') {
      this.releaseSlot();
      this.path = [];
      this.locoPhase = 'none';
      this.el.classList.add('is-offline');
      this.setPose('sleep');
      this.showFx('zZz', 'fx-sleep');
      this.commitTransform(false);
      return;
    }
    this.el.classList.remove('is-offline');

    // Run staged locomotion if active
    const inMotion = this.updateLocomotion(dt);
    this.hudEl.classList.toggle('is-moving', inMotion);
    if (inMotion) {
      this.clearFx();
      this.commitTransform(false);
      return;
    }

    // Business states (highest priority!)
    if (this.bizStatus === 'running') {
      if (this.bizActivity === 'sprinting') {
        const tr = this.cfg.sprintTrack;
        if (this.behindDesk || Math.abs(this.y - tr.y) > 0.05) {
          this.navigateTo(tr.x1 + 0.04, tr.y, { behindDesk: false, inBeanbag: false, run: true });
          this.commitTransform(false);
          return;
        }
        const step = 0.14 * dt;
        this.x += this.sprintDir * step;
        if (this.x > tr.x2) { this.x = tr.x2; this.sprintDir = -1; }
        if (this.x < tr.x1) { this.x = tr.x1; this.sprintDir = 1; }
        this.facing = this.sprintDir;
        this.strideAccum += step;
        if (this.strideAccum >= 0.032) {
          this.strideAccum -= 0.032;
          this.strideFrame = (this.strideFrame + 1) % 3;
        }
        this.setPose(['run1', 'sprint', 'run2'][this.strideFrame]);
        this.showFx('⚡', 'fx-sprint');
        this.commitTransform(false);
        return;
      }

      const seat = ZONES[this.cfg.workZone] || ZONES.deskLocal;
      if (Math.hypot(this.x - seat.x, this.y - seat.y) > 0.045 || !this.behindDesk) {
        this.navigateTo(seat.x, seat.y, { behindDesk: seat.behindDesk, run: true });
        this.commitTransform(false);
        return;
      }

      this.facing = 1;
      if (this.bizActivity === 'thinking') {
        this.setPose('think');
        const bulb = Math.sin(Date.now() / 1800) > 0.78 ? '💡' : '···';
        this.showFx(bulb, 'fx-think');
      } else {
        this.setPose('type');
        this.clearFx();
      }
      this.commitTransform(false);
      return;
    }

    if (this.bizStatus === 'waiting') {
      this.facing = 1;
      this.setPose('wave');
      this.showFx('!', 'fx-wait');
      this.commitTransform(false);
      return;
    }

    if (this.bizStatus === 'done') {
      this.facing = 1;
      this.setPose('done');
      if (this.doneBurstTimer > 0) {
        this.doneBurstTimer -= dt;
        this.showFx('✦ ★ ✦', 'fx-done');
      } else {
        this.clearFx();
      }
      this.commitTransform(false);
      return;
    }

    if (this.bizStatus === 'error') {
      this.facing = 1;
      this.setPose('error');
      this.showFx('!', 'fx-error');
      this.commitTransform(false);
      return;
    }

    // Calm independent autonomous living
    this.lifeTimer -= dt;
    if (this.lifeTimer <= 0) {
      this.pickNextIdleLife(dayState, weatherCond, peers);
    }

    // Occasional soft idle emote icon (Zzz / ♪ / 🐟 / ☕)
    if (this.lifeAction === 'deep_sleep') {
      this.setPose('sleep');
      this.showFx('zZz', 'fx-sleep');
    } else if (this.lifeAction === 'read_book' || this.lifeAction === 'look_window' || this.lifeAction === 'look_rain') {
      this.setPose('think');
      this.showFx(this.lifeAction === 'read_book' ? '📖' : this.lifeAction === 'look_rain' ? '🌧' : '☁', 'fx-life');
    } else if (this.lifeAction === 'look_snow') {
      this.setPose('done');
      this.showFx('❄', 'fx-life');
    } else if (this.lifeAction === 'water_plant') {
      this.setPose('wave');
      this.showFx('🌿', 'fx-life');
    } else if (this.lifeAction === 'pet_cat' || this.lifeAction === 'chat_peer') {
      this.setPose('wave');
      this.showFx(this.lifeAction === 'pet_cat' ? '♥' : '♪', 'fx-cute');
    } else {
      this.setPose('sit');
      this.emoteTimer -= dt;
      if (this.emoteTimer <= 0) {
        this.emoteTimer = rand(14, 28);
        this.emoteShowing = 3.2;
        this.showFx(IDLE_EMOTES[Math.floor(Math.random() * IDLE_EMOTES.length)], 'fx-life');
      } else if (this.emoteShowing > 0) {
        this.emoteShowing -= dt;
        if (this.emoteShowing <= 0) this.clearFx();
      } else {
        this.clearFx();
      }
    }

    if (this.hovered && pointer.active) {
      this.facing = pointer.x >= this.x ? 1 : -1;
    }

    this.commitTransform(false);
  }

  updateNpcHud(item) {
    const status = item.status || 'idle';
    const nowSec = Math.floor(Date.now() / 1000);
    this.hIp.textContent = item.nodeLabel || '.--';
    this.hudEl.dataset.status = status;

    const isWorking = status === 'running' || status === 'waiting' || status === 'error';
    this.hudEl.classList.toggle('state-idle', !isWorking && status !== 'done');
    this.hudEl.classList.toggle('state-work', isWorking);
    this.hudEl.classList.toggle('state-done', status === 'done');

    if (status === 'running') {
      const elapsed = item.startedAt ? Math.max(0, nowSec - item.startedAt) : (item.duration || 0);
      const pct = clamp(Math.round(item.progress || 20), 8, 98);
      const act = item.activity || 'executing';
      const verb = act === 'sprinting' ? '冲刺中' : act === 'thinking' ? '思考中' : '执行中';
      this.hTimer.textContent = `${verb} ${formatDuration(elapsed)}`;
      this.hDetail.textContent = item.detail || '正在处理任务…';
      this.hFill.style.width = pct + '%';
      this.hWork.hidden = false;
    } else if (status === 'waiting') {
      this.hTimer.textContent = '等待确认';
      this.hDetail.textContent = item.detail || '点击查看并确认';
      this.hFill.style.width = '100%';
      this.hWork.hidden = false;
    } else if (status === 'error') {
      this.hTimer.textContent = '任务异常';
      this.hDetail.textContent = item.detail || '点击查看报错';
      this.hFill.style.width = '100%';
      this.hWork.hidden = false;
    } else if (status === 'done') {
      this.hTimer.textContent = '已完成 ✦';
      this.hWork.hidden = true;
    } else if (status === 'offline') {
      this.hTimer.textContent = '离线';
      this.hWork.hidden = true;
    } else {
      const hm = formatClockHm(item.finishedAt);
      this.hTimer.textContent = hm ? hm : '';
      this.hWork.hidden = true;
    }
  }

  getLifeLabel() {
    return LIFE_TEXT[this.lifeAction] || '自由活动中';
  }

  /**
   * GPU-composited transform update (zero left/top reflow!).
   */
  commitTransform(snapHud) {
    const r = this.callbacks.getStageSize();
    const px = this.x * r.width;
    const py = (this.y - this.liftOffset) * r.height;
    this.el.style.transform = `translate3d(${px.toFixed(1)}px, ${py.toFixed(1)}px, 0) translate(-50%, -88%)`;

    // Depth sorting:
    // desk-front.webp = 62 | beanbag-front.webp = 68 | foreground = 78
    let z = 72;
    if (this.pickedUp) z = 96;
    else if (this.behindDesk) z = 55;
    else if (this.inBeanbag) z = 65;
    else z = Math.round(70 + (this.y - 0.65) * 30);
    this.el.style.zIndex = String(z);

    // Body tilt & facing
    const tilt = this.pickedUp ? this.swayAngle : 0;
    this.bodyEl.style.transform = `rotate(${tilt.toFixed(2)}deg)`;
    this.img.style.transform = this.facing < 0 ? 'scaleX(-1)' : 'scaleX(1)';

    // Ground contact shadow shrinks smoothly when picked up
    const shadowScale = Math.max(0.38, 1 - this.liftOffset * 5.2);
    const shadowY = this.liftOffset * r.height;
    this.shadowEl.style.transform = `translate(-50%, ${shadowY.toFixed(1)}px) scale(${shadowScale.toFixed(2)})`;
    this.shadowEl.style.opacity = String(clamp(1 - this.liftOffset * 4.5, 0.25, 1));

    // Desired NPC HUD anchor cleanly ABOVE cat ears & hair (never covering head/ears!)
    this.hudTargetX = clamp(this.x, 0.11, 0.80);
    const isSleep = this.img.dataset.pose === 'sleep';
    const headOffset = isSleep ? 0.28 : 0.42;
    this.hudTargetY = clamp(this.y - headOffset, 0.06, 0.46);
    if (snapHud) {
      this.hudX = this.hudTargetX;
      this.hudY = this.hudTargetY;
    }
  }
}

/**
 * Smoothly interpolate & de-conflict NPC floating labels so they glide naturally
 * and never overlap or jump abruptly.
 */
export function updateNpcHudLayout(chars, dt, stageSize) {
  if (!chars || !chars.length) return;
  const active = chars.filter((c) => !c.pickedUp);
  const sorted = active.slice().sort((a, b) => a.hudTargetX - b.hudTargetX);
  const targets = sorted.map((c) => c.hudTargetX);
  const minGap = 0.175;

  for (let i = 1; i < targets.length; i++) {
    if (targets[i] - targets[i - 1] < minGap) {
      targets[i] = targets[i - 1] + minGap;
    }
  }
  if (targets.length && targets[targets.length - 1] > 0.81) {
    targets[targets.length - 1] = 0.81;
    for (let i = targets.length - 2; i >= 0; i--) {
      if (targets[i + 1] - targets[i] < minGap) {
        targets[i] = targets[i + 1] - minGap;
      }
    }
  }
  if (targets.length && targets[0] < 0.09) {
    const shift = 0.09 - targets[0];
    for (let i = 0; i < targets.length; i++) targets[i] = Math.min(0.81, targets[i] + shift);
  }

  const alpha = Math.min(1, dt * 6.5);
  for (let i = 0; i < sorted.length; i++) {
    const ch = sorted[i];
    ch.hudX = lerp(ch.hudX, targets[i], alpha);
    ch.hudY = lerp(ch.hudY, ch.hudTargetY, alpha);
    const px = ch.hudX * stageSize.width;
    const py = ch.hudY * stageSize.height;
    ch.hudEl.style.transform = `translate3d(${px.toFixed(1)}px, ${py.toFixed(1)}px, 0) translate(-50%, -100%)`;
    ch.hudEl.style.zIndex = String(ch.hovered ? 98 : ch.bizStatus === 'running' ? 92 : 88);
  }
}
