/**
 * Outdoor sky, celestial bodies, distant city/trees, and 8-condition weather engine.
 * Rendered strictly on the L1-L3 outdoor canvas BEHIND the alpha-cutout room shell,
 * guaranteeing rain, snow, clouds, and lightning never penetrate indoors.
 */

function rand(min, max) {
  return min + Math.random() * (max - min);
}

export class OutdoorWeatherRenderer {
  constructor(canvas) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d', { alpha: false });
    this.w = 800;
    this.h = 320;
    this.time = 0;

    // Persistent pools (zero per-frame allocations for steady Redmi 9A RAM)
    this.stars = Array.from({ length: 56 }, () => ({
      x: Math.random(),
      y: Math.random() * 0.36,
      r: rand(0.7, 1.8),
      phase: rand(0, Math.PI * 2),
      speed: rand(1.1, 2.8),
    }));

    this.clouds = Array.from({ length: 7 }, (_, i) => ({
      x: (i / 7) + rand(-0.06, 0.06),
      y: rand(0.05, 0.21),
      scale: rand(0.65, 1.15),
      speed: rand(0.004, 0.011),
    }));

    this.rain = Array.from({ length: 95 }, () => ({
      x: Math.random(),
      y: Math.random() * 0.45,
      len: rand(12, 24),
      speed: rand(0.75, 1.35),
      layer: Math.random(),
    }));

    this.droplets = Array.from({ length: 28 }, () => ({
      x: rand(0.02, 0.78),
      y: rand(0.04, 0.38),
      r: rand(1.4, 3.0),
      vy: rand(0.004, 0.018),
      wobble: rand(0, Math.PI * 2),
    }));

    this.snow = Array.from({ length: 85 }, () => ({
      x: Math.random(),
      y: Math.random() * 0.45,
      r: rand(1.2, 3.4),
      vy: rand(0.045, 0.12),
      drift: rand(0.5, 1.8),
      phase: rand(0, Math.PI * 2),
    }));

    this.birds = [
      { active: false, x: -0.1, y: 0.14, speed: 0.06, wing: 0 },
      { active: false, x: -0.15, y: 0.17, speed: 0.055, wing: 1.4 },
    ];
    this.birdCooldown = 6;

    this.meteor = { active: false, x: 0.7, y: 0.08, vx: -0.55, vy: 0.24, life: 0 };
    this.meteorCooldown = 14;

    this.lightningFlash = 0;
    this.lightningCooldown = 5;
    this.snowAccum = 0; // 0..1 gradual snow buildup on sill

    this.cityBlocks = Array.from({ length: 24 }, (_, i) => ({
      x: 0.24 + (i / 24) * 0.54,
      w: rand(0.016, 0.032),
      h: rand(0.035, 0.095),
      windows: Array.from({ length: 6 }, () => Math.random() > 0.38),
    }));

    // Lush sunlit garden treeline visible across BOTH left windows (y~0.34) and center open window (y~0.265)!
    this.treeCanopies = [
      { x: 0.04, y: 0.35, r: 0.065, phase: 0.3 },
      { x: 0.11, y: 0.34, r: 0.070, phase: 1.1 },
      { x: 0.18, y: 0.35, r: 0.068, phase: 2.2 },
      { x: 0.28, y: 0.29, r: 0.058, phase: 0.6 },
      { x: 0.35, y: 0.275, r: 0.062, phase: 1.5 },
      { x: 0.43, y: 0.285, r: 0.056, phase: 2.4 },
      { x: 0.51, y: 0.275, r: 0.064, phase: 3.3 },
      { x: 0.59, y: 0.280, r: 0.060, phase: 4.1 },
      { x: 0.68, y: 0.275, r: 0.066, phase: 4.9 },
      { x: 0.76, y: 0.29, r: 0.058, phase: 5.5 },
    ];
  }

  resize(width, height) {
    // Half-resolution outdoor canvas looks silky-soft behind glass & cuts GPU fill by 75% on Redmi 9A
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

  getWindStrength(condition) {
    if (condition === 'wind') return 1.0;
    if (condition === 'thunder') return 0.92;
    if (condition === 'rain_heavy') return 0.75;
    if (condition === 'rain_light' || condition === 'snow') return 0.35;
    return 0.15;
  }

  update(dt, dayState, condition, quality = 'standard') {
    this.time += dt;
    const wind = this.getWindStrength(condition);

    // Clouds drift
    const cloudBoost = condition === 'wind' ? 3.2 : condition === 'rain_heavy' || condition === 'thunder' ? 2.1 : 1.0;
    for (const c of this.clouds) {
      c.x += c.speed * cloudBoost * dt;
      if (c.x > 1.18) c.x = -0.18;
    }

    // Dawn / daytime birds
    if ((dayState.period === '清晨' || dayState.period === '上午') && condition === 'clear') {
      this.birdCooldown -= dt;
      if (this.birdCooldown <= 0) {
        this.birdCooldown = rand(18, 36);
        const baseY = rand(0.16, 0.34);
        this.birds.forEach((b, idx) => {
          b.active = true;
          b.x = -0.05 - idx * 0.045;
          b.y = baseY + idx * 0.025;
          b.speed = rand(0.055, 0.075);
        });
      }
    }
    for (const b of this.birds) {
      if (!b.active) continue;
      b.x += b.speed * dt;
      b.wing += dt * 9.5;
      if (b.x > 0.96) b.active = false;
    }

    // Night shooting star
    if (dayState.starAlpha > 0.5 && condition === 'clear') {
      this.meteorCooldown -= dt;
      if (this.meteorCooldown <= 0) {
        this.meteorCooldown = rand(16, 35);
        this.meteor = { active: true, x: rand(0.55, 0.82), y: rand(0.06, 0.22), vx: -0.42, vy: 0.20, life: 1.0 };
      }
    }
    if (this.meteor.active) {
      this.meteor.x += this.meteor.vx * dt;
      this.meteor.y += this.meteor.vy * dt;
      this.meteor.life -= dt * 1.4;
      if (this.meteor.life <= 0) this.meteor.active = false;
    }

    // Rain
    if (condition === 'rain_light' || condition === 'rain_heavy' || condition === 'thunder') {
      const speedMul = condition === 'rain_light' ? 1.1 : 1.75;
      for (const r of this.rain) {
        r.y += r.speed * speedMul * dt;
        r.x -= wind * 0.24 * dt;
        if (r.y > 0.72) { r.y = rand(-0.1, 0.02); r.x = rand(0.0, 1.15); }
        if (r.x < -0.05) r.x += 1.15;
      }
      for (const d of this.droplets) {
        d.y += d.vy * (condition === 'rain_light' ? 0.7 : 1.35) * dt;
        if (d.y > 0.64) { d.y = rand(0.04, 0.25); d.x = rand(0.24, 0.85); }
      }
    }

    // Snow + gradual sill snow accumulation
    if (condition === 'snow') {
      this.snowAccum = Math.min(1, this.snowAccum + dt * 0.025);
      for (const s of this.snow) {
        s.y += s.vy * dt;
        s.x += (Math.sin(this.time * s.drift + s.phase) * 0.025 - wind * 0.04) * dt;
        if (s.y > 0.68) { s.y = -0.04; s.x = Math.random(); }
        if (s.x < 0) s.x += 1;
        if (s.x > 1) s.x -= 1;
      }
    } else {
      this.snowAccum = Math.max(0, this.snowAccum - dt * 0.08);
    }

    // Thunder lightning
    if (condition === 'thunder') {
      this.lightningCooldown -= dt;
      if (this.lightningCooldown <= 0) {
        this.lightningCooldown = rand(5.5, 13.0);
        this.lightningFlash = 1.0;
      }
    }
    this.lightningFlash = Math.max(0, this.lightningFlash - dt * 3.4);

    this.draw(dayState, condition, quality);
    return { lightningFlash: this.lightningFlash, wind };
  }

  draw(day, condition, quality) {
    const ctx = this.ctx;
    const w = this.w;
    const h = this.h;
    const fxScale = quality === 'low' ? 0.45 : quality === 'high' ? 1.0 : 0.72;

    // 1. Sky gradient (L1)
    const grad = ctx.createLinearGradient(0, 0, 0, h * 0.72);
    const desat = (condition === 'cloudy' || condition === 'rain_light' || condition === 'rain_heavy' || condition === 'thunder' || condition === 'fog') ? 0.42 : 0;
    const mixSky = (rgb) => {
      if (!desat) return `rgb(${rgb[0]},${rgb[1]},${rgb[2]})`;
      const avg = (rgb[0] + rgb[1] + rgb[2]) / 3;
      const dark = (condition === 'rain_heavy' || condition === 'thunder') ? 0.68 : 0.88;
      return `rgb(${Math.round((rgb[0] * (1 - desat) + avg * desat) * dark)},${Math.round((rgb[1] * (1 - desat) + avg * desat) * dark)},${Math.round((rgb[2] * (1 - desat) + (avg + 14) * desat) * dark)})`;
    };
    grad.addColorStop(0, mixSky(day.skyTop));
    grad.addColorStop(0.55, mixSky(day.skyMid));
    grad.addColorStop(1, mixSky(day.skyBot));
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, w, h);

    // 2. Stars & Shooting Star
    if (day.starAlpha > 0.03) {
      const count = Math.round(this.stars.length * fxScale);
      for (let i = 0; i < count; i++) {
        const s = this.stars[i];
        const tw = 0.55 + 0.45 * Math.sin(this.time * s.speed + s.phase);
        ctx.fillStyle = `rgba(255,250,232,${(day.starAlpha * tw).toFixed(3)})`;
        ctx.beginPath();
        ctx.arc(s.x * w, s.y * h, s.r, 0, Math.PI * 2);
        ctx.fill();
      }
      if (this.meteor.active) {
        const mx = this.meteor.x * w;
        const my = this.meteor.y * h;
        const mg = ctx.createLinearGradient(mx, my, mx + 52, my - 24);
        mg.addColorStop(0, `rgba(255,252,240,${this.meteor.life.toFixed(2)})`);
        mg.addColorStop(1, 'rgba(255,252,240,0)');
        ctx.strokeStyle = mg;
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(mx, my);
        ctx.lineTo(mx + 52, my - 24);
        ctx.stroke();
      }
    }

    // 3. Sun or Moon
    if (day.sunAlpha > 0.05) {
      const sunProgress = Math.max(0, Math.min(1, (day.hour - 5.5) / 13.5));
      const sx = (0.34 + sunProgress * 0.44) * w;
      const sy = (0.42 - Math.sin(sunProgress * Math.PI) * 0.30) * h;
      const sg = ctx.createRadialGradient(sx, sy, 4, sx, sy, 62);
      sg.addColorStop(0, `rgba(255,250,224,${(day.sunAlpha * 0.95).toFixed(2)})`);
      sg.addColorStop(0.35, `rgba(255,226,165,${(day.sunAlpha * 0.42).toFixed(2)})`);
      sg.addColorStop(1, 'rgba(255,226,165,0)');
      ctx.fillStyle = sg;
      ctx.beginPath();
      ctx.arc(sx, sy, 62, 0, Math.PI * 2);
      ctx.fill();
    }
    if (day.moonAlpha > 0.05) {
      const mx = 0.67 * w;
      const my = 0.21 * h;
      const glow = ctx.createRadialGradient(mx, my, 5, mx, my, 44);
      glow.addColorStop(0, `rgba(255,248,220,${(day.moonAlpha * 0.9).toFixed(2)})`);
      glow.addColorStop(0.45, `rgba(210,228,255,${(day.moonAlpha * 0.25).toFixed(2)})`);
      glow.addColorStop(1, 'rgba(210,228,255,0)');
      ctx.fillStyle = glow;
      ctx.fillRect(mx - 44, my - 44, 88, 88);
      ctx.fillStyle = `rgba(255,250,232,${day.moonAlpha.toFixed(2)})`;
      ctx.beginPath();
      ctx.arc(mx, my, 12, 0, Math.PI * 2);
      ctx.fill();
    }

    // 4. Clouds (soft anime painted puffs)
    const cloudOpacity = condition === 'clear' ? (day.isNight ? 0.14 : 0.78)
      : condition === 'cloudy' ? (day.isNight ? 0.35 : 0.90)
      : (condition === 'rain_light' || condition === 'rain_heavy' || condition === 'thunder') ? 0.72 : 0.65;
    const cloudColor = (condition === 'rain_heavy' || condition === 'thunder')
      ? (day.isNight ? '36,44,62' : '98,110,128')
      : day.period === '黄昏'
      ? '255,196,158'
      : day.isNight ? '72,90,132' : '255,255,255';
    ctx.fillStyle = `rgba(${cloudColor},${cloudOpacity.toFixed(2)})`;
    for (const c of this.clouds) {
      const cx = c.x * w;
      const cy = c.y * h;
      const s = c.scale * (w / 24);
      ctx.beginPath();
      ctx.arc(cx, cy, s * 0.72, 0, Math.PI * 2);
      ctx.arc(cx + s * 0.65, cy - s * 0.15, s * 0.85, 0, Math.PI * 2);
      ctx.arc(cx + s * 1.35, cy + s * 0.05, s * 0.66, 0, Math.PI * 2);
      ctx.arc(cx - s * 0.58, cy + s * 0.12, s * 0.54, 0, Math.PI * 2);
      ctx.fill();
    }

    // 5. Distant dawn/morning birds
    ctx.strokeStyle = 'rgba(55,68,90,0.65)';
    ctx.lineWidth = 1.5;
    for (const b of this.birds) {
      if (!b.active) continue;
      const bx = b.x * w;
      const by = b.y * h;
      const flap = Math.sin(b.wing) * 4;
      ctx.beginPath();
      ctx.moveTo(bx - 7, by + flap);
      ctx.quadraticCurveTo(bx - 3, by - 3, bx, by);
      ctx.quadraticCurveTo(bx + 3, by - 3, bx + 7, by + flap);
      ctx.stroke();
    }

    // 6. Distant City Skyline + Sunlit Lush Outdoor Garden Trees (L3, aligned to V2 sill y=0.28)
    const horizonY = h * 0.295;
    const cityTone = day.isNight ? 'rgba(18,28,54,0.88)' : day.period === '黄昏' ? 'rgba(116,78,94,0.48)' : 'rgba(142,174,212,0.28)';
    ctx.fillStyle = cityTone;
    for (const blk of this.cityBlocks) {
      const bx = blk.x * w;
      const bw = blk.w * w;
      const bh = blk.h * h;
      ctx.fillRect(bx, horizonY - bh, bw, bh + h * 0.16);
      if (day.cityLights > 0.12) {
        ctx.fillStyle = `rgba(255,222,148,${(day.cityLights * 0.85).toFixed(2)})`;
        for (let wi = 0; wi < blk.windows.length; wi++) {
          if (!blk.windows[wi]) continue;
          const wx = bx + 3 + (wi % 2) * (bw * 0.42);
          const wy = horizonY - bh + 4 + Math.floor(wi / 2) * 6;
          if (wy < horizonY - 3) ctx.fillRect(wx, wy, 2.5, 3);
        }
        ctx.fillStyle = cityTone;
      }
    }

    // Lush sunlit multi-tone tree canopies swaying with real wind
    const wind = this.getWindStrength(condition);
    const treeDark = day.isNight ? 'rgba(18,36,46,0.94)' : day.period === '黄昏' ? 'rgba(78,76,48,0.88)' : 'rgba(84,148,74,0.92)';
    const treeLight = day.isNight ? 'rgba(32,58,72,0.85)' : day.period === '黄昏' ? 'rgba(184,132,68,0.85)' : 'rgba(154,202,94,0.90)';
    for (const tr of this.treeCanopies) {
      const sway = Math.sin(this.time * (1.2 + wind * 2.4) + tr.phase) * (1.8 + wind * 8);
      const tx = tr.x * w + sway;
      const ty = tr.y * h;
      const r = tr.r * w;
      ctx.fillStyle = treeDark;
      ctx.beginPath();
      ctx.arc(tx, ty + 4, r * 0.62, 0, Math.PI * 2);
      ctx.arc(tx - r * 0.44, ty + 9, r * 0.50, 0, Math.PI * 2);
      ctx.arc(tx + r * 0.44, ty + 8, r * 0.48, 0, Math.PI * 2);
      ctx.fill();
      // Sunlit / snow-dusted upper crown highlight
      ctx.fillStyle = condition === 'snow' ? 'rgba(242,248,255,0.86)' : treeLight;
      ctx.beginPath();
      ctx.arc(tx - r * 0.10, ty - 2, r * 0.42, 0, Math.PI * 2);
      ctx.arc(tx + r * 0.28, ty + 1, r * 0.30, 0, Math.PI * 2);
      ctx.fill();
    }

    // 7. Fog veil outside (L2)
    if (condition === 'fog' || condition === 'rain_light' || condition === 'rain_heavy') {
      const fogAlpha = condition === 'fog' ? 0.56 : condition === 'rain_heavy' ? 0.28 : 0.16;
      const fg = ctx.createLinearGradient(0, 0, 0, h * 0.68);
      fg.addColorStop(0, `rgba(218,228,236,${(fogAlpha * 0.65).toFixed(2)})`);
      fg.addColorStop(1, `rgba(225,234,242,${fogAlpha.toFixed(2)})`);
      ctx.fillStyle = fg;
      ctx.fillRect(0, 0, w, h * 0.72);
    }

    // 8. Rain streaks + sliding window glass droplets (L2)
    if (condition === 'rain_light' || condition === 'rain_heavy' || condition === 'thunder') {
      const count = Math.round((condition === 'rain_light' ? 48 : this.rain.length) * fxScale);
      const slant = condition === 'rain_light' ? 5 : 13;
      ctx.strokeStyle = day.isNight ? 'rgba(186,214,255,0.45)' : 'rgba(235,246,255,0.62)';
      ctx.lineWidth = condition === 'rain_light' ? 1.1 : 1.5;
      ctx.beginPath();
      for (let i = 0; i < count; i++) {
        const r = this.rain[i];
        const rx = r.x * w;
        const ry = r.y * h;
        ctx.moveTo(rx, ry);
        ctx.lineTo(rx - slant, ry + r.len);
      }
      ctx.stroke();

      // Sliding glass droplets
      const dCount = Math.round(this.droplets.length * fxScale);
      ctx.fillStyle = 'rgba(235,248,255,0.48)';
      for (let i = 0; i < dCount; i++) {
        const d = this.droplets[i];
        ctx.beginPath();
        ctx.ellipse(d.x * w, d.y * h, d.r * 0.75, d.r * 1.25, 0, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    // 9. Snowflakes + windowsill snow accumulation (L2)
    if (condition === 'snow' || this.snowAccum > 0.01) {
      if (condition === 'snow') {
        const count = Math.round(this.snow.length * fxScale);
        for (let i = 0; i < count; i++) {
          const s = this.snow[i];
          ctx.fillStyle = `rgba(255,255,255,${(0.45 + (s.r / 4) * 0.5).toFixed(2)})`;
          ctx.beginPath();
          ctx.arc(s.x * w, s.y * h, s.r, 0, Math.PI * 2);
          ctx.fill();
        }
      }
      if (this.snowAccum > 0.01) {
        const sh = this.snowAccum * 10;
        ctx.fillStyle = `rgba(248,252,255,${(0.90 * this.snowAccum).toFixed(2)})`;
        ctx.fillRect(w * 0.30, h * 0.275 - sh, w * 0.42, sh + 10);
        ctx.fillRect(0, h * 0.405 - sh, w * 0.22, sh + 10);
      }
    }

    // 10. Thunder lightning flash outside
    if (this.lightningFlash > 0.02) {
      ctx.fillStyle = `rgba(235,244,255,${(this.lightningFlash * 0.65).toFixed(2)})`;
      ctx.fillRect(0, 0, w, h * 0.72);
    }
  }
}
