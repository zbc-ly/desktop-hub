/**
 * Indoor L5 (animated props + calico cat) & L8 (dynamic day/night light, sunbeams,
 * dust motes, mug steam, laptop screen glow, interactive brass lantern, lightning bounce).
 */

function rand(min, max) {
  return min + Math.random() * (max - min);
}

export class IndoorAtmosphere {
  constructor(canvas) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.w = 800;
    this.h = 320;
    this.time = 0;

    this.dust = Array.from({ length: 34 }, () => ({
      x: rand(0.14, 0.84),
      y: rand(0.18, 0.88),
      r: rand(1.0, 2.5),
      vx: rand(-0.004, 0.008),
      vy: rand(-0.008, 0.005),
      phase: rand(0, Math.PI * 2),
    }));

    this.steam = Array.from({ length: 6 }, (_, i) => ({
      t: i / 6,
      xOff: rand(-0.004, 0.004),
    }));
  }

  resize(width, height) {
    const scale = 0.65;
    const nw = Math.max(320, Math.round(width * scale));
    const nh = Math.max(140, Math.round(height * scale));
    if (this.canvas.width !== nw || this.canvas.height !== nh) {
      this.canvas.width = nw;
      this.canvas.height = nh;
      this.w = nw;
      this.h = nh;
    }
  }

  updateAndDraw(dt, opts) {
    const { day, lampOn, lampStrength, localStatus, remoteStatus, lightningFlash, quality } = opts;
    this.time += dt;
    const ctx = this.ctx;
    const w = this.w;
    const h = this.h;
    const fxScale = quality === 'low' ? 0.35 : quality === 'high' ? 1.0 : 0.7;

    ctx.clearRect(0, 0, w, h);

    // 1. Ambient continuous day/night room tint
    const tint = day.roomTint;
    const tintAlpha = Math.max(0, tint[3] - (lampOn ? 0.07 * lampStrength : 0));
    if (tintAlpha > 0.01) {
      ctx.fillStyle = `rgba(${Math.round(tint[0])},${Math.round(tint[1])},${Math.round(tint[2])},${tintAlpha.toFixed(3)})`;
      ctx.fillRect(0, 0, w, h);
    }

    // 2. Angled sunlight beams through loft windows (rotates smoothly with time of day)
    if (day.sunbeamAlpha > 0.02 && quality !== 'low') {
      ctx.save();
      ctx.globalCompositeOperation = 'screen';
      const [sr, sg, sb] = day.sunbeamColor;
      const shift = day.sunAngle * w * 0.24;
      const beams = [
        { x1: w * 0.38, w1: w * 0.14 },
        { x1: w * 0.56, w1: w * 0.16 },
        { x1: w * 0.72, w1: w * 0.10 },
      ];
      for (const bm of beams) {
        const g = ctx.createLinearGradient(bm.x1, h * 0.06, bm.x1 + shift, h * 0.92);
        g.addColorStop(0, `rgba(${sr},${sg},${sb},${(day.sunbeamAlpha * 0.75).toFixed(3)})`);
        g.addColorStop(0.55, `rgba(${sr},${sg},${sb},${(day.sunbeamAlpha * 0.28).toFixed(3)})`);
        g.addColorStop(1, `rgba(${sr},${sg},${sb},0)`);
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.moveTo(bm.x1, h * 0.04);
        ctx.lineTo(bm.x1 + bm.w1, h * 0.04);
        ctx.lineTo(bm.x1 + bm.w1 + shift + w * 0.08, h * 0.95);
        ctx.lineTo(bm.x1 + shift - w * 0.04, h * 0.95);
        ctx.closePath();
        ctx.fill();
      }
      ctx.restore();
    }

    // 3. Moonlight gentle spill at night
    if (day.moonAlpha > 0.25 && day.isNight) {
      ctx.save();
      ctx.globalCompositeOperation = 'screen';
      const mg = ctx.createRadialGradient(w * 0.58, h * 0.35, 10, w * 0.58, h * 0.55, w * 0.38);
      mg.addColorStop(0, `rgba(148,184,255,${(day.moonAlpha * 0.14).toFixed(3)})`);
      mg.addColorStop(1, 'rgba(148,184,255,0)');
      ctx.fillStyle = mg;
      ctx.fillRect(0, 0, w, h);
      ctx.restore();
    }

    // 4. Floating sunlit dust motes
    if (day.dustAlpha > 0.06 && quality !== 'low') {
      const count = Math.round(this.dust.length * fxScale);
      for (let i = 0; i < count; i++) {
        const p = this.dust[i];
        p.x += (p.vx + Math.sin(this.time * 0.7 + p.phase) * 0.002) * dt;
        p.y += (p.vy + Math.cos(this.time * 0.6 + p.phase) * 0.002) * dt;
        if (p.x < 0.1) p.x = 0.86;
        if (p.x > 0.88) p.x = 0.12;
        if (p.y < 0.12) p.y = 0.88;
        if (p.y > 0.90) p.y = 0.14;
        const tw = 0.4 + 0.6 * Math.sin(this.time * 1.4 + p.phase);
        ctx.fillStyle = `rgba(255,248,220,${(day.dustAlpha * tw * 0.55).toFixed(3)})`;
        ctx.beginPath();
        ctx.arc(p.x * w, p.y * h, p.r, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    // 5. Slow rising warm steam from the desk mug (x ~ 0.422, y ~ 0.615)
    ctx.strokeStyle = `rgba(255,252,245,${day.isNight ? '0.16' : '0.32'})`;
    ctx.lineWidth = 1.4;
    for (const st of this.steam) {
      st.t = (st.t + dt * 0.24) % 1;
      const sx = (0.422 + st.xOff + Math.sin(st.t * 5 + this.time) * 0.004) * w;
      const sy = (0.615 - st.t * 0.075) * h;
      const alpha = Math.sin(st.t * Math.PI) * (day.isNight ? 0.20 : 0.36);
      ctx.fillStyle = `rgba(255,252,244,${alpha.toFixed(3)})`;
      ctx.beginPath();
      ctx.arc(sx, sy, 2.2 + st.t * 3.5, 0, Math.PI * 2);
      ctx.fill();
    }

    // 6. Laptop screen light bounce on desk (.245 left laptop & .85 right laptop)
    const drawScreenGlow = (cx, cy, status) => {
      if (status === 'offline') return;
      const working = status === 'running' || status === 'waiting';
      const flicker = working ? (0.82 + 0.18 * Math.sin(this.time * 7.5)) : 0.55;
      const baseAlpha = (day.isNight ? 0.34 : 0.14) * flicker;
      const col = status === 'error' ? '255,105,95' : working ? '124,218,255' : '212,232,255';
      ctx.save();
      ctx.globalCompositeOperation = 'screen';
      const g = ctx.createRadialGradient(cx * w, cy * h, 4, cx * w, cy * h, w * 0.11);
      g.addColorStop(0, `rgba(${col},${baseAlpha.toFixed(3)})`);
      g.addColorStop(1, `rgba(${col},0)`);
      ctx.fillStyle = g;
      ctx.fillRect((cx - 0.12) * w, (cy - 0.14) * h, w * 0.24, h * 0.28);
      ctx.restore();
    };
    drawScreenGlow(0.452, 0.585, localStatus);
    drawScreenGlow(0.562, 0.585, remoteStatus);

    // 7. Interactive Brass Lantern warm radial light pool (right side x=0.914, y=0.695)
    if (lampOn && lampStrength > 0.02) {
      const flicker = 0.94 + 0.06 * Math.sin(this.time * 5.2) * Math.cos(this.time * 3.1);
      const strength = lampStrength * flicker;
      const lx = w * 0.914;
      const ly = h * 0.695;
      ctx.save();
      ctx.globalCompositeOperation = 'screen';
      const g = ctx.createRadialGradient(lx, ly, 4, lx, ly, w * 0.32);
      g.addColorStop(0, `rgba(255,212,118,${(0.75 * strength).toFixed(3)})`);
      g.addColorStop(0.28, `rgba(255,176,82,${(0.32 * strength).toFixed(3)})`);
      g.addColorStop(0.70, `rgba(255,152,64,${(0.10 * strength).toFixed(3)})`);
      g.addColorStop(1, 'rgba(255,152,64,0)');
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, w, h);

      // Warm ceiling/room bounce when night lamp is on
      const cg = ctx.createRadialGradient(w * 0.55, h * 0.58, 12, w * 0.55, h * 0.58, w * 0.48);
      cg.addColorStop(0, `rgba(255,196,112,${(0.14 * strength).toFixed(3)})`);
      cg.addColorStop(1, 'rgba(255,196,112,0)');
      ctx.fillStyle = cg;
      ctx.fillRect(0, 0, w, h);
      ctx.restore();
    }

    // 8. Thunder soft indoor flash bounce
    if (lightningFlash > 0.02) {
      ctx.fillStyle = `rgba(224,238,255,${(lightningFlash * 0.24).toFixed(3)})`;
      ctx.fillRect(0, 0, w, h);
    }
  }
}

export class CalicoCat {
  constructor(el, sprites) {
    this.el = el;
    this.img = el.querySelector('img');
    this.fx = el.querySelector('.cat-fx');
    this.sprites = sprites;
    this.x = 0.485;
    this.y = 0.815;
    this.targetX = 0.485;
    this.targetY = 0.815;
    this.facing = 1;
    this.state = 'sleep'; // sleep | sit | stretch | walk
    this.timer = rand(8, 18);
    this.fxTimer = 0;
    this.setPose('sleep');
    this.applyPos();
  }

  setPose(pose) {
    this.state = pose;
    const url = this.sprites[pose] || this.sprites.sleep;
    if (this.img && this.img.dataset.pose !== pose) {
      this.img.src = url;
      this.img.dataset.pose = pose;
    }
    this.el.dataset.state = pose;
  }

  poke(characters) {
    // User clicked cat -> playful stretch / roll / walk toward a nearby character
    const roll = Math.random();
    if (roll < 0.45) {
      this.setPose('stretch');
      this.timer = 4.2;
      this.showFx('♥ 呼噜噜');
    } else if (roll < 0.78 && characters && characters.length) {
      const target = characters[Math.floor(Math.random() * characters.length)];
      this.targetX = Math.max(0.22, Math.min(0.76, target.x + (Math.random() > 0.5 ? 0.06 : -0.06)));
      this.targetY = Math.max(0.74, Math.min(0.84, target.y + 0.02));
      this.setPose('walk');
      this.timer = 7.0;
      this.showFx('喵~ ♪');
    } else {
      this.setPose('sit');
      this.timer = 5.5;
      this.showFx('摇尾巴 ✦');
    }
  }

  showFx(text) {
    if (!this.fx) return;
    this.fx.textContent = text;
    this.fx.classList.add('show');
    this.fxTimer = 2.4;
  }

  update(dt, dayState) {
    if (this.fxTimer > 0) {
      this.fxTimer -= dt;
      if (this.fxTimer <= 0 && this.fx) this.fx.classList.remove('show');
    }

    if (this.state === 'walk') {
      const dx = this.targetX - this.x;
      const dy = this.targetY - this.y;
      const dist = Math.hypot(dx, dy);
      if (dist < 0.008) {
        this.x = this.targetX;
        this.y = this.targetY;
        this.setPose(Math.random() < 0.6 ? 'sit' : 'sleep');
        this.timer = rand(10, 22);
      } else {
        const speed = 0.065;
        this.x += (dx / dist) * speed * dt;
        this.y += (dy / dist) * speed * dt;
        this.facing = dx >= 0 ? 1 : -1;
      }
      this.applyPos();
      return;
    }

    this.timer -= dt;
    if (this.timer <= 0) {
      const r = Math.random();
      if (dayState.isLateNight || r < 0.48) {
        this.setPose('sleep');
        this.timer = rand(14, 28);
      } else if (r < 0.72) {
        this.setPose('sit');
        this.timer = rand(7, 15);
      } else if (r < 0.86) {
        this.setPose('stretch');
        this.timer = rand(3.5, 5.5);
      } else {
        this.targetX = rand(0.32, 0.68);
        this.targetY = rand(0.75, 0.83);
        this.setPose('walk');
        this.timer = 8.0;
      }
    }
    this.applyPos();
  }

  applyPos() {
    this.el.style.left = (this.x * 100).toFixed(2) + '%';
    this.el.style.top = (this.y * 100).toFixed(2) + '%';
    this.el.style.zIndex = '70';
    if (this.img) {
      this.img.style.transform = this.facing < 0 ? 'scaleX(-1)' : 'scaleX(1)';
    }
  }
}
