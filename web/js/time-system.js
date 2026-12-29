/**
 * Continuous 24-hour day/night lighting & sky interpolation engine.
 * Smoothly blends across 6 distinct real-time periods with zero hard cuts:
 * 05:00-07:00 Dawn | 07:00-11:00 Morning | 11:00-16:00 Afternoon
 * 16:00-19:00 Dusk | 19:00-23:00 Night   | 23:00-05:00 Late Night
 */

const KEYFRAMES = [
  {
    hour: 0.0, period: '深夜', isNight: true,
    skyTop: [7, 12, 28], skyMid: [14, 24, 52], skyBot: [26, 38, 68],
    starAlpha: 0.95, moonAlpha: 0.92, sunAlpha: 0.0, cityLights: 0.55,
    sunbeamAlpha: 0.0, sunbeamColor: [180, 208, 255], sunAngle: -0.35,
    roomTint: [14, 20, 42, 0.52], brightness: 0.56, lampAuto: 0.72, dustAlpha: 0.06,
  },
  {
    hour: 4.5, period: '深夜', isNight: true,
    skyTop: [12, 20, 46], skyMid: [24, 38, 76], skyBot: [48, 62, 102],
    starAlpha: 0.70, moonAlpha: 0.65, sunAlpha: 0.0, cityLights: 0.40,
    sunbeamAlpha: 0.0, sunbeamColor: [195, 215, 255], sunAngle: -0.42,
    roomTint: [18, 26, 52, 0.44], brightness: 0.62, lampAuto: 0.58, dustAlpha: 0.08,
  },
  {
    hour: 6.0, period: '清晨', isNight: false,
    skyTop: [96, 154, 214], skyMid: [172, 210, 238], skyBot: [252, 216, 184],
    starAlpha: 0.05, moonAlpha: 0.05, sunAlpha: 0.75, cityLights: 0.0,
    sunbeamAlpha: 0.24, sunbeamColor: [255, 234, 198], sunAngle: -0.52,
    roomTint: [255, 224, 196, 0.10], brightness: 0.93, lampAuto: 0.12, dustAlpha: 0.45,
  },
  {
    hour: 9.0, period: '上午', isNight: false,
    skyTop: [62, 148, 236], skyMid: [128, 196, 250], skyBot: [212, 238, 255],
    starAlpha: 0.0, moonAlpha: 0.0, sunAlpha: 0.95, cityLights: 0.0,
    sunbeamAlpha: 0.34, sunbeamColor: [255, 248, 222], sunAngle: -0.25,
    roomTint: [255, 250, 238, 0.03], brightness: 1.02, lampAuto: 0.0, dustAlpha: 0.80,
  },
  {
    hour: 13.5, period: '午后', isNight: false,
    skyTop: [46, 134, 232], skyMid: [110, 184, 248], skyBot: [204, 234, 255],
    starAlpha: 0.0, moonAlpha: 0.0, sunAlpha: 1.0, cityLights: 0.0,
    sunbeamAlpha: 0.30, sunbeamColor: [255, 246, 218], sunAngle: 0.12,
    roomTint: [255, 248, 232, 0.02], brightness: 1.03, lampAuto: 0.0, dustAlpha: 0.65,
  },
  {
    hour: 17.5, period: '黄昏', isNight: false,
    skyTop: [64, 78, 136], skyMid: [222, 122, 92], skyBot: [255, 184, 108],
    starAlpha: 0.12, moonAlpha: 0.10, sunAlpha: 0.85, cityLights: 0.25,
    sunbeamAlpha: 0.36, sunbeamColor: [255, 174, 96], sunAngle: 0.52,
    roomTint: [216, 104, 52, 0.20], brightness: 0.88, lampAuto: 0.55, dustAlpha: 0.55,
  },
  {
    hour: 20.5, period: '夜晚', isNight: true,
    skyTop: [15, 26, 62], skyMid: [28, 44, 92], skyBot: [48, 66, 118],
    starAlpha: 0.88, moonAlpha: 0.88, sunAlpha: 0.0, cityLights: 0.92,
    sunbeamAlpha: 0.0, sunbeamColor: [182, 208, 255], sunAngle: 0.35,
    roomTint: [22, 32, 64, 0.38], brightness: 0.72, lampAuto: 0.95, dustAlpha: 0.12,
  },
  {
    hour: 24.0, period: '深夜', isNight: true,
    skyTop: [7, 12, 28], skyMid: [14, 24, 52], skyBot: [26, 38, 68],
    starAlpha: 0.95, moonAlpha: 0.92, sunAlpha: 0.0, cityLights: 0.55,
    sunbeamAlpha: 0.0, sunbeamColor: [180, 208, 255], sunAngle: -0.35,
    roomTint: [14, 20, 42, 0.52], brightness: 0.56, lampAuto: 0.72, dustAlpha: 0.06,
  },
];

function lerp(a, b, t) {
  return a + (b - a) * t;
}

function lerpArr(a, b, t) {
  return a.map((v, i) => lerp(v, b[i], t));
}

function smoothstep(t) {
  const c = Math.max(0, Math.min(1, t));
  return c * c * (3 - 2 * c);
}

export function getPeriodLabel(hour) {
  const h = ((hour % 24) + 24) % 24;
  if (h >= 5 && h < 7) return '清晨';
  if (h >= 7 && h < 11) return '上午';
  if (h >= 11 && h < 16) return '午后';
  if (h >= 16 && h < 19) return '黄昏';
  if (h >= 19 && h < 23) return '夜晚';
  return '深夜';
}

export function getCurrentHour(timePreview) {
  if (timePreview !== 'auto' && typeof timePreview === 'number' && isFinite(timePreview)) {
    return ((timePreview % 24) + 24) % 24;
  }
  const now = new Date();
  return now.getHours() + now.getMinutes() / 60 + now.getSeconds() / 3600;
}

export function sampleDayNight(hour, weatherCondition = 'clear') {
  const h = ((hour % 24) + 24) % 24;
  let k0 = KEYFRAMES[0];
  let k1 = KEYFRAMES[KEYFRAMES.length - 1];
  for (let i = 0; i < KEYFRAMES.length - 1; i++) {
    if (h >= KEYFRAMES[i].hour && h <= KEYFRAMES[i + 1].hour) {
      k0 = KEYFRAMES[i];
      k1 = KEYFRAMES[i + 1];
      break;
    }
  }
  const span = Math.max(0.001, k1.hour - k0.hour);
  const t = smoothstep((h - k0.hour) / span);

  const skyTop = lerpArr(k0.skyTop, k1.skyTop, t);
  const skyMid = lerpArr(k0.skyMid, k1.skyMid, t);
  const skyBot = lerpArr(k0.skyBot, k1.skyBot, t);
  const roomTint = lerpArr(k0.roomTint, k1.roomTint, t);
  let sunbeamAlpha = lerp(k0.sunbeamAlpha, k1.sunbeamAlpha, t);
  let brightness = lerp(k0.brightness, k1.brightness, t);
  let starAlpha = lerp(k0.starAlpha, k1.starAlpha, t);
  let moonAlpha = lerp(k0.moonAlpha, k1.moonAlpha, t);
  let sunAlpha = lerp(k0.sunAlpha, k1.sunAlpha, t);
  let lampAuto = lerp(k0.lampAuto, k1.lampAuto, t);
  let dustAlpha = lerp(k0.dustAlpha, k1.dustAlpha, t);

  // Weather modulates ambient indoor/outdoor lighting naturally
  if (weatherCondition === 'cloudy') {
    sunbeamAlpha *= 0.22;
    sunAlpha *= 0.25;
    starAlpha *= 0.25;
    brightness *= 0.93;
    roomTint[0] = lerp(roomTint[0], 110, 0.35);
    roomTint[1] = lerp(roomTint[1], 128, 0.35);
    roomTint[2] = lerp(roomTint[2], 150, 0.35);
    roomTint[3] = Math.min(0.62, roomTint[3] + 0.08);
  } else if (weatherCondition === 'rain_light') {
    sunbeamAlpha = 0;
    sunAlpha = 0;
    starAlpha *= 0.1;
    brightness *= 0.87;
    lampAuto = Math.max(lampAuto, 0.45);
    roomTint[0] = lerp(roomTint[0], 56, 0.45);
    roomTint[1] = lerp(roomTint[1], 78, 0.45);
    roomTint[2] = lerp(roomTint[2], 108, 0.45);
    roomTint[3] = Math.min(0.64, roomTint[3] + 0.14);
  } else if (weatherCondition === 'rain_heavy' || weatherCondition === 'thunder') {
    sunbeamAlpha = 0;
    sunAlpha = 0;
    starAlpha = 0;
    moonAlpha *= 0.15;
    brightness *= weatherCondition === 'thunder' ? 0.76 : 0.80;
    lampAuto = Math.max(lampAuto, 0.72);
    roomTint[0] = lerp(roomTint[0], 34, 0.55);
    roomTint[1] = lerp(roomTint[1], 48, 0.55);
    roomTint[2] = lerp(roomTint[2], 74, 0.55);
    roomTint[3] = Math.min(0.68, roomTint[3] + 0.22);
  } else if (weatherCondition === 'snow') {
    sunbeamAlpha *= 0.35;
    starAlpha *= 0.35;
    brightness *= 0.96;
    roomTint[0] = lerp(roomTint[0], 185, 0.25);
    roomTint[1] = lerp(roomTint[1], 208, 0.25);
    roomTint[2] = lerp(roomTint[2], 235, 0.25);
    roomTint[3] = Math.min(0.56, roomTint[3] + 0.06);
  } else if (weatherCondition === 'fog') {
    sunbeamAlpha *= 0.15;
    sunAlpha *= 0.2;
    starAlpha *= 0.1;
    brightness *= 0.90;
    roomTint[0] = lerp(roomTint[0], 170, 0.35);
    roomTint[1] = lerp(roomTint[1], 182, 0.35);
    roomTint[2] = lerp(roomTint[2], 194, 0.35);
    roomTint[3] = Math.min(0.58, roomTint[3] + 0.10);
  }

  return {
    hour: h,
    period: getPeriodLabel(h),
    isNight: h >= 19 || h < 5.5,
    isLateNight: h >= 23 || h < 5,
    skyTop: skyTop.map(Math.round),
    skyMid: skyMid.map(Math.round),
    skyBot: skyBot.map(Math.round),
    starAlpha,
    moonAlpha,
    sunAlpha,
    cityLights: lerp(k0.cityLights, k1.cityLights, t),
    sunbeamAlpha,
    sunbeamColor: lerpArr(k0.sunbeamColor, k1.sunbeamColor, t).map(Math.round),
    sunAngle: lerp(k0.sunAngle, k1.sunAngle, t),
    roomTint,
    brightness,
    lampAuto,
    dustAlpha: sunbeamAlpha > 0.05 ? dustAlpha : 0.05,
  };
}
