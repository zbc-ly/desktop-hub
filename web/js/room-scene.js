/**
 * V2 Shared Loft Indoor Lighting & Beanbag Calico Cat.
 *
 * CRITICAL OPAQUE GUARANTEE:
 * - Never paints opaque/translucent color washes over characters that cause see-through ghosting.
 * - Night/dusk brightness harmonization is handled via subtle CSS filter on opaque layers,
 *   while this Canvas strictly draws additive sunbeams, sunlit dust motes, gentle mug steam,
 *   localized floor/table lamp warm pools, open-laptop gentle face fill, and thunder soft bounce.
 */

function rand(min, max) { return min + Math.random() * (max - min); }

export class IndoorAtmosphere {
  constructor(canvas) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.w = 800;
    this.h = 360;
    this.time = 0;

    this.dust = Array.from({ length: 28 }, () => ({
      x: rand(0.10, 0.88),
      y: rand(0.14, 0.82),
      r: rand(0.9, 2.2),
      vx: rand(-0.003, 0.006),
      vy: rand(-0.006, 0.004),
      phase: rand(0, Math.PI * 2),
    }));

    this.steam = Array.from({ length: 8 }, (_, i) => ({
      t: (i % 4) / 4,
      mug: i < 4 ? 0 : 1,
      xOff: rand(-0.003, 0.003),
    }));
  }

  resize(width, height) {
    const scale = 0.6;
    const nw = Math.max(320, Math.round(width * scale));
    const nh = Math.max(160, Math.round(height * scale));
    if (this.canvas.width !== nw || this.canvas.height !== nh) {
      this.canvas.width = nw;
      this.canvas.height = nh;
      this.w = nw;
      this.h = nh;
    }
  }

  updateAndDraw(dt, opts) {
    const { day, lampOn, lampStrength, stations, lightningFlash, quality } = opts;
    this.time += dt;
    const ctx = this.ctx;
    const w = this.w;
    const h = this.h;
    const fxScale = quality === 'low' ? 0.35 : quality === 'high' ? 1.0 : 0.7;

    ctx.clearRect(0, 0, w, h);

    // 1. Soft angled sunlight beams from left & center bay windows (screen blend, never washes out characters)
    if (day.sunbeamAlpha > 0.03 && quality !== 'low') {
      ctx.save();
      ctx.globalCompositeOperation = 'screen';
      const [sr, sg, sb] = day.sunbeamColor;
      const shift = day.sunAngle * w * 0.16;
      const alpha = day.sunbeamAlpha * 0.42;
      const beams = [
        { x1: w * 0.06, w1: w * 0.14 },
        { x1: w * 0.36, w1: w * 0.22 },
      ];
      for (const bm of beams) {
        const g = ctx.createLinearGradient(bm.x1, h * 0.06, bm.x1 + shift, h * 0.90);
        g.addColorStop(0, `rgba(${sr},${sg},${sb},${alpha.toFixed(3)})`);
        g.addColorStop(0.6, `rgba(${sr},${sg},${sb},${(alpha * 0.28).toFixed(3)})`);
        g.addColorStop(1, `rgba(${sr},${sg},${sb},0)`);
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.moveTo(bm.x1, h * 0.04);
        ctx.lineTo(bm.x1 + bm.w1, h * 0.04);
        ctx.lineTo(bm.x1 + bm.w1 + shift + w * 0.06, h * 0.92);
        ctx.lineTo(bm.x1 + shift - w * 0.03, h * 0.92);
        ctx.closePath();
        ctx.fill();
      }
      ctx.restore();
    }

    // 2. Floating sunlit dust motes
    if (day.dustAlpha > 0.08 && quality !== 'low') {
      const count = Math.round(this.dust.length * fxScale);
      for (let i = 0; i < count; i++) {
        const p = this.dust[i];
        p.x += (p.vx + Math.sin(this.time * 0.7 + p.phase) * 0.002) * dt;
        p.y += (p.vy + Math.cos(this.time * 0.6 + p.phase) * 0.002) * dt;
        if (p.x < 0.08) p.x = 0.88;
        if (p.x > 0.90) p.x = 0.10;
        if (p.y < 0.12) p.y = 0.82;
        if (p.y > 0.84) p.y = 0.14;
        const tw = 0.4 + 0.6 * Math.sin(this.time * 1.4 + p.phase);
        ctx.fillStyle = `rgba(255,248,220,${(day.dustAlpha * tw * 0.45).toFixed(3)})`;
        ctx.beginPath();
        ctx.arc(p.x * w, p.y * h, p.r, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    // 3. Gentle rising steam above the two desk coffee mugs (left x=0.285 & right x=0.625)
    const mugs = [{ x: 0.284, y: 0.528 }, { x: 0.624, y: 0.528 }];
    for (const st of this.steam) {
      st.t = (st.t + dt * 0.22) % 1;
      const m = mugs[st.mug];
      const sx = (m.x + st.xOff + Math.sin(st.t * 4.5 + this.time) * 0.003) * w;
      const sy = (m.y - st.t * 0.055) * h;
      const a = Math.sin(st.t * Math.PI) * (day.isNight ? 0.18 : 0.28);
      ctx.fillStyle = `rgba(255,252,244,${a.toFixed(3)})`;
      ctx.beginPath();
      ctx.arc(sx, sy, 1.8 + st.t * 2.6, 0, Math.PI * 2);
      ctx.fill();
    }

    // 4. Open laptop gentle screen fill glow toward seated character's face
    if (stations && stations.length) {
      ctx.save();
      ctx.globalCompositeOperation = 'screen';
      for (const st of stations) {
        if (!st.laptopOpen || st.bizStatus === 'offline') continue;
        const cx = (st.cfg.workPos.x + 0.015) * w;
        const cy = (st.cfg.workPos.y - 0.11) * h;
        const pulse = 0.88 + 0.12 * Math.sin(this.time * 5.2 + st.cfg.slotIndex * 2);
        const baseA = (day.isNight ? 0.24 : 0.08) * pulse;
        const col = st.bizStatus === 'error' ? '255,112,96' : st.bizActivity === 'thinking' ? '146,204,255' : '216,238,255';
        const g = ctx.createRadialGradient(cx, cy, 4, cx, cy, w * 0.085);
        g.addColorStop(0, `rgba(${col},${baseA.toFixed(3)})`);
        g.addColorStop(1, `rgba(${col},0)`);
        ctx.fillStyle = g;
        ctx.fillRect(cx - w * 0.09, cy - h * 0.16, w * 0.18, h * 0.32);
      }
      ctx.restore();
    }

    // 5. Warm floor lamp (x=0.816, y=0.36) + mini table lamp (x=0.728, y=0.31) additive pools
    if (lampOn && lampStrength > 0.03) {
      const flicker = 0.96 + 0.04 * Math.sin(this.time * 3.8);
      const s = lampStrength * flicker;
      ctx.save();
      ctx.globalCompositeOperation = 'screen';

      // Tall arched floor lamp over orange beanbag
      const fx = w * 0.816;
      const fy = h * 0.37;
      const fg = ctx.createRadialGradient(fx, fy, 6, fx, fy + h * 0.14, w * 0.24);
      fg.addColorStop(0, `rgba(255,222,140,${(0.55 * s).toFixed(3)})`);
      fg.addColorStop(0.45, `rgba(255,186,96,${(0.20 * s).toFixed(3)})`);
      fg.addColorStop(1, 'rgba(255,168,78,0)');
      ctx.fillStyle = fg;
      ctx.fillRect(0, 0, w, h);

      // Small vintage sill lamp
      const mx = w * 0.728;
      const my = h * 0.305;
      const mg = ctx.createRadialGradient(mx, my, 3, mx, my, w * 0.12);
      mg.addColorStop(0, `rgba(255,214,122,${(0.48 * s).toFixed(3)})`);
      mg.addColorStop(1, 'rgba(255,176,80,0)');
      ctx.fillStyle = mg;
      ctx.fillRect(0, 0, w, h);
      ctx.restore();
    }

    // 6. Soft thunder indoor bounce
    if (lightningFlash > 0.02) {
      ctx.fillStyle = `rgba(220,236,255,${(lightningFlash * 0.16).toFixed(3)})`;
      ctx.fillRect(0, 0, w, h);
    }
  }
}

export class BeanbagCat {
  constructor(el, sprites, opts = {}) {
    this.el = el;
    this.img = el.querySelector('img');
    this.fx = el.querySelector('.cat-fx');
    this.sprites = sprites;
    this.onActivity = opts.onActivity || null;
    this.state = 'sleep';
    this.timer = rand(12, 24);
    this.fxTimer = 0;
    this.visible = false;
    this.setPose('sleep');
  }

  setVisible(vis) {
    this.visible = !!vis;
    this.el.hidden = !this.visible;
  }

  setPose(pose) {
    this.state = pose;
    if (this.img && this.img.dataset.pose !== pose) {
      this.img.src = this.sprites[pose] || this.sprites.sleep;
      this.img.dataset.pose = pose;
    }
    this.el.dataset.state = pose;
  }

  poke() {
    if (!this.visible) return;
    const roll = Math.random();
    if (roll < 0.5) {
      this.setPose('stretch');
      this.timer = 4.2;
      this.showFx('♥ 呼噜噜');
    } else {
      this.setPose('sit');
      this.timer = 6.0;
      this.showFx('喵~ ♪');
    }
    if (this.onActivity) this.onActivity(true);
  }

  showFx(text) {
    if (!this.fx) return;
    this.fx.textContent = text;
    this.fx.classList.add('show');
    this.fxTimer = 2.4;
  }

  update(dt, dayState) {
    if (!this.visible) return;
    if (this.fxTimer > 0) {
      this.fxTimer -= dt;
      if (this.fxTimer <= 0 && this.fx) this.fx.classList.remove('show');
    }
    this.timer -= dt;
    if (this.timer <= 0) {
      const r = Math.random();
      if (dayState.isLateNight || r < 0.62) {
        this.setPose('sleep');
        this.timer = rand(16, 32);
      } else if (r < 0.84) {
        this.setPose('sit');
        this.timer = rand(8, 16);
        if (this.onActivity) this.onActivity(false);
      } else {
        this.setPose('stretch');
        this.timer = rand(3.5, 5.5);
        this.showFx('喵~');
        if (this.onActivity) this.onActivity(false);
      }
    }
  }
}
