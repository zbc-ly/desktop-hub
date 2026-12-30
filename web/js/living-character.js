/**
 * LivingCharacterRenderer — Lightweight Canvas 2D localized anatomical micro-animation renderer.
 *
 * Replaces mechanical CSS whole-image scaling/bouncing with organic, localized motion:
 * - Contact-pinned mesh strips: hips/legs/cushion contact stay 100% anchored (zero floating!).
 * - Torso/chest/shoulder breathing band: slower deep rhythm when sleeping (0.21Hz), gentle awake rhythm (0.35Hz).
 * - Independent left/right ear micro-flicks, thunder ear-tuck, and blissful headpat ear-fold.
 * - Soft secondary hair/tail tip sway anchored at root.
 * - Smooth micro head-tilt/gaze shifts when glancing at neighbors, windows, cat, or user.
 * - Grounded pose-tailored contact shadow & warm rosy blush overlay during headpats.
 * - 100% SOLID OPAQUE character painting — zero background bleed-through.
 */

function clamp(v, lo, hi) {
  return Math.max(lo, Math.min(hi, v));
}

function easeOutBack(t) {
  const c1 = 1.70158;
  const c3 = c1 + 1;
  return 1 + c3 * Math.pow(t - 1, 3) + c1 * Math.pow(t - 1, 2);
}

export class LivingCharacterRenderer {
  constructor(canvas, opts = {}) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d', { alpha: true });
    this.hasCatEars = !!opts.hasCatEars;
    this.hasTail = !!opts.hasTail;
    this.baseBreathHz = opts.baseBreathHz || 0.34;

    // Logical backing store (capped DPR <= 1.25 for crisp yet ultra-low-power Redmi 9A rendering)
    this.w = 240;
    this.h = 240;
    this.dpr = 1;

    // Continuous organic animation phases (randomized per character so nobody syncs!)
    this.breathPhase = Math.random() * Math.PI * 2;
    this.tailPhase = Math.random() * Math.PI * 2;
    this.hairPhase = Math.random() * Math.PI * 2;

    // Ear springs
    this.earFlickL = 0;       // 0..1 impulsive flick timer
    this.earFlickR = 0;
    this.earNextL = 3.5 + Math.random() * 6.5;
    this.earNextR = 4.0 + Math.random() * 7.5;
    this.earFlatten = 0;      // smoothed 0..1 (headpat fold or thunder tuck)
    this.earFlattenTarget = 0;
    this.earStartleTimer = 0;

    // Smooth head gaze/tilt
    this.gazeX = 0;           // -1..1
    this.gazeTargetX = 0;
    this.gazeY = 0;           // -1..1
    this.gazeTargetY = 0;
    this.gazeTimer = 0;

    // Rosy headpat blush alpha (0..1)
    this.blush = 0;
    this.blushTarget = 0;

    // Cached current image & natural ratio
    this.img = null;
    this.lastDrawW = 0;
    this.lastDrawH = 0;
    this.poseLayout = 'seated'; // seated | lying_horiz | lying_diag | beanbag | prone
  }

  resize(cssWidth, cssHeight) {
    const dpr = Math.min(1.25, window.devicePixelRatio || 1);
    const nw = Math.max(80, Math.round(cssWidth * dpr));
    const nh = Math.max(80, Math.round(cssHeight * dpr));
    if (this.canvas.width !== nw || this.canvas.height !== nh) {
      this.canvas.width = nw;
      this.canvas.height = nh;
      this.w = nw;
      this.h = nh;
      this.dpr = dpr;
    }
  }

  setImage(img, poseLayout = 'seated') {
    this.img = img;
    this.poseLayout = poseLayout;
  }

  triggerEarFlick(side = 'both') {
    if (side === 'left' || side === 'both') this.earFlickL = 1.0;
    if (side === 'right' || side === 'both') this.earFlickR = 1.0;
  }

  triggerEarStartle(durationSec = 1.5) {
    this.earStartleTimer = Math.max(this.earStartleTimer, durationSec);
  }

  setHeadpat(active) {
    this.blushTarget = active ? 1.0 : 0.0;
    this.earFlattenTarget = active ? 0.85 : 0.0;
  }

  setGaze(gx, gy, durationSec = 2.0) {
    this.gazeTargetX = clamp(gx, -1, 1);
    this.gazeTargetY = clamp(gy, -1, 1);
    this.gazeTimer = durationSec;
  }

  /**
   * Step organic localized physics & render sprite onto canvas.
   * @param {number} dt seconds
   * @param {object} mood { sleeping, typingFast, happy, tense, working, showShadow }
   */
  updateAndDraw(dt, mood = {}) {
    const sleeping = !!mood.sleeping;
    const happy = !!mood.happy;
    const typingFast = !!mood.typingFast;
    const working = !!mood.working;

    // 1. Breathing cadence: noticeably slower & deeper when asleep, gently brisk when excited/fast typing
    const breathHz = sleeping ? 0.21 : typingFast ? this.baseBreathHz * 1.28 : this.baseBreathHz;
    this.breathPhase += dt * Math.PI * 2 * breathHz;

    // 2. Tail & hair secondary cadence
    const tailHz = sleeping ? 0.24 : happy ? 1.45 : typingFast ? 0.95 : 0.52;
    this.tailPhase += dt * Math.PI * 2 * tailHz;
    this.hairPhase += dt * Math.PI * 2 * (sleeping ? 0.26 : 0.58);

    // 3. Independent non-periodic left/right ear micro-flicks
    if (this.hasCatEars) {
      this.earNextL -= dt;
      this.earNextR -= dt;
      const freqMul = sleeping ? 2.4 : 1.0;
      if (this.earNextL <= 0) {
        this.earFlickL = 1.0;
        this.earNextL = (4.2 + Math.random() * 7.8) * freqMul;
      }
      if (this.earNextR <= 0) {
        this.earFlickR = 1.0;
        this.earNextR = (4.8 + Math.random() * 8.4) * freqMul;
      }
    }
    this.earFlickL = Math.max(0, this.earFlickL - dt * 4.2);
    this.earFlickR = Math.max(0, this.earFlickR - dt * 4.2);

    if (this.earStartleTimer > 0) {
      this.earStartleTimer -= dt;
    }
    const flatGoal = this.earStartleTimer > 0 ? 1.0 : this.earFlattenTarget;
    this.earFlatten += (flatGoal - this.earFlatten) * Math.min(1, dt * 8.5);

    // 4. Smooth gaze decay
    if (this.gazeTimer > 0) {
      this.gazeTimer -= dt;
      if (this.gazeTimer <= 0) {
        this.gazeTargetX = 0;
        this.gazeTargetY = 0;
      }
    }
    this.gazeX += (this.gazeTargetX - this.gazeX) * Math.min(1, dt * 5.2);
    this.gazeY += (this.gazeTargetY - this.gazeY) * Math.min(1, dt * 5.2);

    // 5. Warm blush smoothing
    this.blush += (this.blushTarget - this.blush) * Math.min(1, dt * 6.5);

    this.draw(mood);
  }

  draw(mood) {
    const ctx = this.ctx;
    const cw = this.w;
    const ch = this.h;
    ctx.clearRect(0, 0, cw, ch);

    const img = this.img;
    if (!img || !img.complete || !img.naturalWidth) return;

    // Fit image inside canvas with small breathing margin (bottom-anchored cleanly!)
    const padX = cw * 0.04;
    const padTop = ch * 0.06;
    const padBot = ch * 0.02;
    const availW = cw - padX * 2;
    const availH = ch - padTop - padBot;
    const aspect = img.naturalWidth / img.naturalHeight;

    let drawW = availW;
    let drawH = drawW / aspect;
    if (drawH > availH) {
      drawH = availH;
      drawW = drawH * aspect;
    }
    const baseX = (cw - drawW) * 0.5;
    const baseY = ch - padBot - drawH;
    this.lastDrawW = drawW;
    this.lastDrawH = drawH;

    // 1. Grounded pose-tailored ambient-occlusion contact shadow (NEVER for desk-occluded work poses)
    if (mood.showShadow !== false && this.poseLayout !== 'seated') {
      ctx.save();
      const sCx = baseX + drawW * 0.50;
      let sCy = baseY + drawH * 0.93;
      let sRx = drawW * 0.36;
      let sRy = drawH * 0.075;
      let rot = 0;

      if (this.poseLayout === 'lying_horiz' || this.poseLayout === 'prone') {
        sCy = baseY + drawH * 0.89;
        sRx = drawW * 0.44;
        sRy = drawH * 0.095;
      } else if (this.poseLayout === 'lying_diag') {
        sCy = baseY + drawH * 0.88;
        sRx = drawW * 0.42;
        sRy = drawH * 0.10;
        rot = -0.14;
      } else if (this.poseLayout === 'beanbag') {
        sCy = baseY + drawH * 0.88;
        sRx = drawW * 0.38;
        sRy = drawH * 0.11;
      }

      ctx.translate(sCx, sCy);
      if (rot) ctx.rotate(rot);
      const sg = ctx.createRadialGradient(0, 0, sRx * 0.1, 0, 0, sRx);
      sg.addColorStop(0, 'rgba(48, 26, 12, 0.34)');
      sg.addColorStop(0.68, 'rgba(48, 26, 12, 0.16)');
      sg.addColorStop(1, 'rgba(48, 26, 12, 0)');
      ctx.fillStyle = sg;
      ctx.scale(1, sRy / Math.max(1, sRx));
      ctx.beginPath();
      ctx.arc(0, 0, sRx, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }

    // 2. Region-Aware Strip Mesh Rendering (100% solid opaque! ZERO whole-image scale/bounce!)
    const strips = 14;
    const srcW = img.naturalWidth;
    const srcH = img.naturalHeight;
    const breathRaw = Math.sin(this.breathPhase);
    const breathAmp = (mood.sleeping ? 2.1 : 1.35) * this.dpr;
    const tailSway = Math.sin(this.tailPhase) * (mood.sleeping ? 1.0 : mood.happy ? 2.6 : 1.6) * this.dpr;
    const hairSway = Math.sin(this.hairPhase) * (mood.sleeping ? 0.7 : 1.35) * this.dpr;

    // Ear flick displacement (crisp spring pulse)
    const flickL = this.earFlickL > 0 ? Math.sin(this.earFlickL * Math.PI) * 3.4 * this.dpr : 0;
    const flickR = this.earFlickR > 0 ? Math.sin(this.earFlickR * Math.PI) * 3.4 * this.dpr : 0;
    const earPressY = this.earFlatten * 4.2 * this.dpr;

    const isHorizontal = (this.poseLayout === 'lying_horiz' || this.poseLayout === 'lying_diag' || this.poseLayout === 'prone');

    ctx.save();
    ctx.globalAlpha = 1.0;

    if (!isHorizontal) {
      // UPRIGHT / SEATED / CURLED BEANBAG: horizontal slices pinned strictly at bottom contact (v=1.0 -> weight 0!)
      for (let i = 0; i < strips; i++) {
        const v0 = i / strips;
        const v1 = (i + 1) / strips;
        const vMid = (v0 + v1) * 0.5;

        // Overlap 0.6px to prevent sub-pixel hairline seams between strips
        const sy = v0 * srcH;
        const sh = (v1 - v0) * srcH + 0.8;
        const dyBase = baseY + v0 * drawH;
        const dh = (v1 - v0) * drawH + 0.8;

        // Localized chest/shoulder breathing bell curve: peaks at chest/shoulders (v=0.46), ZERO at bottom contact (v>=0.86)
        const breathMask = vMid > 0.86 ? 0 : Math.sin(clamp((0.86 - vMid) / 0.86, 0, 1) * Math.PI);
        let dy = -breathRaw * breathAmp * breathMask;
        let dx = 0;

        // Head gaze micro-shift & gentle nod (v < 0.48)
        if (vMid < 0.48) {
          const headW = Math.cos((vMid / 0.48) * Math.PI * 0.5);
          dx += this.gazeX * 3.4 * this.dpr * headW;
          dy += this.gazeY * 1.8 * this.dpr * headW;
        }

        // Upper ear crown micro-flick / fold (v < 0.22)
        if (vMid < 0.22) {
          const earW = 1 - vMid / 0.22;
          dy += earPressY * earW;
          // Left/right ear asymmetry via split half-strip if either ear is actively flicking!
          if ((flickL > 0.05 || flickR > 0.05) && this.hasCatEars) {
            const halfSrcW = srcW * 0.5;
            const halfDrawW = drawW * 0.5;
            // Left half
            ctx.drawImage(img, 0, sy, halfSrcW + 1, sh, baseX + dx - flickL * 0.4 * earW, dyBase + dy - flickL * earW, halfDrawW + 1, dh);
            // Right half
            ctx.drawImage(img, halfSrcW, sy, halfSrcW, sh, baseX + halfDrawW + dx + flickR * 0.4 * earW, dyBase + dy - flickR * earW, halfDrawW, dh);
            continue;
          }
        }

        // Secondary flowing hair/tail sway in mid-lower band (v = 0.42..0.82), zero at ground contact
        if (vMid > 0.40 && vMid < 0.86) {
          const swayW = Math.sin(((vMid - 0.40) / 0.46) * Math.PI);
          dx += (this.hasTail ? tailSway : hairSway) * 0.55 * swayW;
        }

        ctx.drawImage(img, 0, sy, srcW, sh, baseX + dx, dyBase + dy, drawW, dh);
      }
    } else {
      // HORIZONTAL LYING / PRONE / DIAGONAL DAYBED: vertical slices along body axis so pillow head & feet stay anchored while mid-torso breathes smoothly!
      for (let i = 0; i < strips; i++) {
        const u0 = i / strips;
        const u1 = (i + 1) / strips;
        const uMid = (u0 + u1) * 0.5;

        const sx = u0 * srcW;
        const sw = (u1 - u0) * srcW + 0.8;
        const dxBase = baseX + u0 * drawW;
        const dw = (u1 - u0) * drawW + 0.8;

        // Torso/ribcage breathing rises gently in the chest region (u = 0.28..0.68), while pillow-head & leg contact stay anchored!
        const chestBell = (uMid > 0.22 && uMid < 0.74)
          ? Math.sin(((uMid - 0.22) / 0.52) * Math.PI)
          : 0;
        let dy = -breathRaw * breathAmp * 1.15 * chestBell;
        let dx = 0;

        // Head / ear region on left side (u < 0.36)
        if (uMid < 0.36) {
          const headW = 1 - uMid / 0.36;
          dx += this.gazeX * 2.4 * this.dpr * headW;
          dy += this.gazeY * 1.6 * this.dpr * headW + earPressY * 0.65 * headW;
          if ((flickL > 0.05 || flickR > 0.05) && this.hasCatEars) {
            dy -= Math.max(flickL, flickR) * 0.85 * headW;
          }
        }

        // Tail / kicking foot tip subtle follow-through on right end (u > 0.68)
        if (uMid > 0.68) {
          const tipW = (uMid - 0.68) / 0.32;
          dy += tailSway * 0.75 * tipW;
        }

        ctx.drawImage(img, sx, 0, sw, srcH, dxBase + dx, baseY + dy, dw, drawH);
      }
    }

    // 3. Soft rosy cheek glow during headpat / blushing (warm anime touch!)
    if (this.blush > 0.04) {
      const bx = isHorizontal ? baseX + drawW * 0.26 : baseX + drawW * 0.50;
      const by = isHorizontal ? baseY + drawH * 0.42 : baseY + drawH * 0.36;
      const br = drawW * 0.14;
      const bg = ctx.createRadialGradient(bx, by, 1, bx, by, br);
      bg.addColorStop(0, `rgba(255, 134, 162, ${(0.28 * this.blush).toFixed(3)})`);
      bg.addColorStop(1, 'rgba(255, 134, 162, 0)');
      ctx.fillStyle = bg;
      ctx.beginPath();
      ctx.arc(bx, by, br, 0, Math.PI * 2);
      ctx.fill();
    }

    ctx.restore();
  }
}
