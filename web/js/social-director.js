/**
 * LoftSocialDirector — Low-frequency organic cross-character & environmental interactions.
 *
 * Keeps the 3 roommates feeling genuinely alive and aware of each other & the weather
 * without ever becoming noisy or theatrical:
 * - Contagious yawn (when one idle roommate yawns, another occasionally catches it 1.8–3.4s later).
 * - Game victory glance (when AG-.245 cheers a win on tatami, an idle neighbor glances over smiling).
 * - Cat meow / rollover glance (when standalone calico cat rolls/meows, ChatGPT .85 glances fondly).
 * - Rain window gaze & thunder-flash cat-ear tuck.
 * - New task start glance (when one character starts a task, an idle neighbor glances toward her desk).
 */

function rand(min, max) {
  return min + Math.random() * (max - min);
}

export class LoftSocialDirector {
  constructor() {
    this.agents = [];
    this.cat = null;
    this.lastSocialMs = 0;
    this.lastThunderMs = 0;
    this.lastRainGlanceMs = 0;
  }

  attach(agents, cat) {
    this.agents = agents || [];
    this.cat = cat || null;
  }

  canTrigger(cooldownMs = 14000) {
    return Date.now() - this.lastSocialMs >= cooldownMs;
  }

  /** Called when an agent begins a yawn/stretch while resting. */
  onAgentYawn(sourceAgent) {
    if (!this.canTrigger(18000)) return;
    const candidates = this.agents.filter(
      (a) => a !== sourceAgent && a.location === 'rest' && !a.isSleeping() && a.bizStatus === 'idle',
    );
    if (!candidates.length || Math.random() > 0.42) return;
    this.lastSocialMs = Date.now();
    const target = candidates[Math.floor(Math.random() * candidates.length)];
    const delay = Math.round(rand(1700, 3400));
    setTimeout(() => {
      if (target.location === 'rest' && target.bizStatus === 'idle' && !target.isSleeping()) {
        target.triggerContagiousYawn(sourceAgent.getAnchorX());
      }
    }, delay);
  }

  /** Called when AG-.245 celebrates a handheld game victory on the tatami. */
  onGameWin(sourceAgent) {
    if (!this.canTrigger(15000)) return;
    const candidates = this.agents.filter(
      (a) => a !== sourceAgent && a.location === 'rest' && !a.isSleeping(),
    );
    if (!candidates.length || Math.random() > 0.58) return;
    this.lastSocialMs = Date.now();
    const target = candidates[Math.floor(Math.random() * candidates.length)];
    setTimeout(() => {
      if (target.location === 'rest' && !target.isSleeping()) {
        target.glanceToward(sourceAgent.getAnchorX(), 2.2, '♪');
      }
    }, Math.round(rand(450, 1100)));
  }

  /** Called when the calico cat rolls over, stretches, or is poked by the user. */
  onCatActivity(isUserPoke = false) {
    const cgpt = this.agents[2];
    if (!cgpt) return;
    if (isUserPoke || (this.canTrigger(14000) && Math.random() < 0.55)) {
      this.lastSocialMs = Date.now();
      cgpt.onCatAttention(isUserPoke);
    }
  }

  /** Called when an agent receives a real task and switches from rest -> work. */
  onTaskStarted(sourceAgent) {
    if (!this.canTrigger(9000)) return;
    const candidates = this.agents.filter(
      (a) => a !== sourceAgent && a.location === 'rest' && !a.isSleeping(),
    );
    if (!candidates.length || Math.random() > 0.65) return;
    this.lastSocialMs = Date.now();
    const target = candidates[Math.floor(Math.random() * candidates.length)];
    setTimeout(() => {
      if (target.location === 'rest' && !target.isSleeping()) {
        target.glanceToward(sourceAgent.cfg.workPos.x, 2.0, '');
      }
    }, Math.round(rand(350, 900)));
  }

  /** Periodic environmental reaction check (thunder ear-tuck & rainy window glance). */
  updateEnvironment(weatherCond, lightningFlash) {
    const now = Date.now();

    // Thunder lightning flash -> cat-eared roommates gently tuck their ears!
    if (lightningFlash > 0.55 && now - this.lastThunderMs > 6000) {
      this.lastThunderMs = now;
      for (const a of this.agents) {
        if (a.cfg.hasCatEars) {
          a.triggerEarStartle(1.5);
        }
      }
    }

    // Rain / Snow -> occasional gentle glance toward window
    const isScenic = weatherCond === 'rain_light' || weatherCond === 'rain_heavy' || weatherCond === 'thunder' || weatherCond === 'snow';
    if (isScenic && now - this.lastRainGlanceMs > 24000) {
      this.lastRainGlanceMs = now;
      const idleAwake = this.agents.filter((a) => a.location === 'rest' && !a.isSleeping() && a.bizStatus === 'idle');
      if (idleAwake.length && Math.random() < 0.45) {
        const chosen = idleAwake[Math.floor(Math.random() * idleAwake.length)];
        chosen.glanceAtWindow(weatherCond);
      }
    }
  }
}
