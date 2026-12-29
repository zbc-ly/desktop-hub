/**
 * Room Walkmesh, Furniture Zones & Aisle-Aware Waypoint Pathfinding.
 * Prevents characters from sliding through the solid wooden desk or clipping into walls.
 */

export const ZONES = {
  deskLocal: {
    id: 'deskLocal', label: '主力机工位', kind: 'desk',
    x: 0.435, y: 0.675, behindDesk: true, inBeanbag: false,
    aisle: { x: 0.365, y: 0.75 },
    highlight: { x: 0.405, y: 0.535, w: 0.105, h: 0.145 },
    dropAction: 'work_desk',
  },
  deskRemote: {
    id: 'deskRemote', label: '副机工位', kind: 'desk',
    x: 0.545, y: 0.675, behindDesk: true, inBeanbag: false,
    aisle: { x: 0.66, y: 0.755 },
    highlight: { x: 0.515, y: 0.535, w: 0.105, h: 0.145 },
    dropAction: 'work_desk',
  },
  deskCodex: {
    id: 'deskCodex', label: 'Codex 工位', kind: 'desk',
    x: 0.605, y: 0.68, behindDesk: true, inBeanbag: false,
    aisle: { x: 0.665, y: 0.755 },
    highlight: { x: 0.565, y: 0.535, w: 0.10, h: 0.145 },
    dropAction: 'work_desk',
  },
  windowSpot: {
    id: 'windowSpot', label: '窗台观景区', kind: 'window',
    x: 0.49, y: 0.675, behindDesk: true, inBeanbag: false,
    aisle: { x: 0.365, y: 0.75 },
    highlight: { x: 0.36, y: 0.10, w: 0.46, h: 0.40 },
    dropAction: 'look_window',
  },
  bookshelf: {
    id: 'bookshelf', label: '左侧书架', kind: 'bookshelf',
    x: 0.145, y: 0.745, behindDesk: false, inBeanbag: false,
    highlight: { x: 0.015, y: 0.36, w: 0.175, h: 0.42 },
    dropAction: 'read_book',
  },
  plantLeft: {
    id: 'plantLeft', label: '绿植角', kind: 'plant',
    x: 0.295, y: 0.755, behindDesk: false, inBeanbag: false,
    highlight: { x: 0.265, y: 0.51, w: 0.095, h: 0.26 },
    dropAction: 'water_plant',
  },
  rugLeft: {
    id: 'rugLeft', label: '地毯活动区', kind: 'rug',
    x: 0.22, y: 0.835, behindDesk: false, inBeanbag: false,
    highlight: { x: 0.12, y: 0.74, w: 0.28, h: 0.16 },
    dropAction: 'stretch_coffee',
  },
  rugMid: {
    id: 'rugMid', label: '地毯中央', kind: 'rug',
    x: 0.35, y: 0.84, behindDesk: false, inBeanbag: false,
    highlight: { x: 0.24, y: 0.75, w: 0.26, h: 0.15 },
    dropAction: 'idle_sit',
  },
  catSpot: {
    id: 'catSpot', label: '逗猫区', kind: 'cat',
    x: 0.485, y: 0.845, behindDesk: false, inBeanbag: false,
    highlight: { x: 0.43, y: 0.73, w: 0.12, h: 0.14 },
    dropAction: 'pet_cat',
  },
  beanbag: {
    id: 'beanbag', label: '懒人沙发', kind: 'sofa',
    x: 0.78, y: 0.81, behindDesk: false, inBeanbag: true,
    highlight: { x: 0.675, y: 0.555, w: 0.225, h: 0.285 },
    dropAction: 'sofa_rest',
  },
};

export const FLOOR_BOUNDS = {
  minX: 0.11,
  maxX: 0.83,
  minY: 0.67,
  maxY: 0.865,
};

export function clampFloor(x, y) {
  return {
    x: Math.max(FLOOR_BOUNDS.minX, Math.min(FLOOR_BOUNDS.maxX, x)),
    y: Math.max(FLOOR_BOUNDS.minY, Math.min(FLOOR_BOUNDS.maxY, y)),
  };
}

/**
 * Build an obstacle-aware list of waypoints so characters walk AROUND the wooden desk
 * instead of clipping straight across its surface.
 */
export function buildPath(fromX, fromY, fromBehind, toX, toY, toBehind, toInBeanbag = false) {
  const waypoints = [];
  const dest = clampFloor(toX, toY);
  const pickAisle = (refX) => (refX < 0.50 ? { x: 0.355, y: 0.765 } : { x: 0.665, y: 0.77 });

  if (fromBehind && !toBehind) {
    // Step sideways out from behind desk through nearest desk aisle first
    const aisle = pickAisle(dest.x);
    waypoints.push({ x: aisle.x, y: 0.685, behindDesk: true, inBeanbag: false });
    waypoints.push({ x: aisle.x, y: aisle.y, behindDesk: false, inBeanbag: false });
  } else if (!fromBehind && toBehind) {
    // Walk to desk aisle in front of desk, then slip smoothly behind desk
    const aisle = pickAisle(fromX);
    waypoints.push({ x: aisle.x, y: aisle.y, behindDesk: false, inBeanbag: false });
    waypoints.push({ x: aisle.x, y: 0.685, behindDesk: true, inBeanbag: false });
  }

  waypoints.push({
    x: dest.x,
    y: dest.y,
    behindDesk: !!toBehind,
    inBeanbag: !!toInBeanbag,
  });
  return waypoints;
}

/**
 * Find the closest interactive furniture zone for drag-and-drop highlight & landing.
 */
export function findNearestZone(x, y, maxDist = 0.17) {
  let best = null;
  let bestDist = maxDist;
  for (const z of Object.values(ZONES)) {
    const d = Math.hypot(z.x - x, z.y - y);
    if (d < bestDist) {
      bestDist = d;
      best = z;
    }
  }
  return best;
}
