/**
 * Pure 2.5D perspective camera and crane trajectory math.
 * Separates world coordinates (wx, wy, wz) on a common floor (wy = 0)
 * from projected screen pixels (screenX, screenY, scale).
 */

export function smoothstep01(t) {
  const c = Math.max(0, Math.min(1, t));
  return c * c * (3 - 2 * c);
}

export function easeInOutCubic(t) {
  const c = Math.max(0, Math.min(1, t));
  return c < 0.5 ? 4 * c * c * c : 1 - Math.pow(-2 * c + 2, 3) / 2;
}

/**
 * Evaluate camera pose along transition u in [0, 1]:
 *   u = 0 -> CAM_RING
 *   u = 1 -> CAM_BANDA
 * Uses a gentle crane arc (`arc_lift_y * sin(pi * e)`) so the camera passes strictly
 * ABOVE musicians, instruments, and the dancer without clipping through bodies or ropes.
 */
export function evaluateCamera(config, transitionU, bandPushU = 0) {
  const cRing = config.cameras.CAM_RING;
  const cBandBase = config.cameras.CAM_BANDA;
  const cBandClose = config.cameras.CAM_BANDA_CLOSE || cBandBase;
  const arcLift = config.cameras.transition?.arc_lift_y ?? 145;
  const defaultHor = config.viewport?.horizon_y ?? 540;

  // Contained push-in within the band zone (0 = general arrival, 1 = gentle push-in)
  const bp = easeInOutCubic(Math.max(0, Math.min(1, bandPushU || 0)));
  const cBand = {
    x: cBandBase.x + (cBandClose.x - cBandBase.x) * bp,
    y: cBandBase.y + (cBandClose.y - cBandBase.y) * bp,
    z: cBandBase.z + (cBandClose.z - cBandBase.z) * bp,
    focal: cBandBase.focal + (cBandClose.focal - cBandBase.focal) * bp,
    horizon_y: (cBandBase.horizon_y ?? defaultHor) + ((cBandClose.horizon_y ?? cBandBase.horizon_y ?? defaultHor) - (cBandBase.horizon_y ?? defaultHor)) * bp
  };

  const hRing = cRing.horizon_y ?? defaultHor;
  const hBand = cBand.horizon_y ?? defaultHor;
  const e = easeInOutCubic(transitionU);

  const x = cRing.x + (cBand.x - cRing.x) * e;
  const z = cRing.z + (cBand.z - cRing.z) * e;
  const yBase = cRing.y + (cBand.y - cRing.y) * e;
  const y = yBase + Math.sin(Math.PI * e) * arcLift;
  const focal = cRing.focal + (cBand.focal - cRing.focal) * e;
  const horizonY = hRing + (hBand - hRing) * e;

  return { x, y, z, focal, horizonY, u: Math.max(0, Math.min(1, transitionU)), bandPushU: Math.max(0, Math.min(1, bandPushU || 0)) };
}

/**
 * Project a 3D world point (wx, wy, wz) to 1920x1080 screen coordinates.
 * Returns null if behind or closer than nearClipDz.
 */
export function projectWorldPoint(wx, wy, wz, cam, viewport, nearClipDz = 140) {
  const dz = wz - cam.z;
  if (dz <= nearClipDz) return null;
  const scale = cam.focal / dz;
  const hy = cam.horizonY ?? viewport.horizon_y;
  const screenX = viewport.width * 0.5 + (wx - cam.x) * scale;
  const screenY = hy + (cam.y - wy) * scale;
  return { screenX, screenY, scale, dz };
}

/**
 * Verify that the crane camera trajectory [0..1] never passes through any musician,
 * dancer, or ring corner post / rope bounding volume.
 */
export function auditCameraClearance(config, samples = 48) {
  const violations = [];
  const obstacles = [];

  for (const m of config.band) {
    obstacles.push({
      id: m.id,
      xMin: m.wx - (m.footprint_w || 180) * 0.5,
      xMax: m.wx + (m.footprint_w || 180) * 0.5,
      yMin: m.wy,
      yMax: m.wy + m.world_height,
      zMin: m.wz - 65,
      zMax: m.wz + 65
    });
  }

  const d = config.dancer_v009;
  obstacles.push({
    id: d.id,
    xMin: d.wx - (d.clearance_radius || 100),
    xMax: d.wx + (d.clearance_radius || 100),
    yMin: d.wy,
    yMax: d.wy + d.world_height,
    zMin: d.wz - 60,
    zMax: d.wz + 60
  });

  // Ring front ropes barrier
  obstacles.push({
    id: 'RING_FRONT_ROPES',
    xMin: -960,
    xMax: 960,
    yMin: config.ring.platform_y,
    yMax: config.ring.platform_y + 420,
    zMin: config.ring.base_z - 60,
    zMax: config.ring.base_z + 60
  });

  let minVerticalClearance = Infinity;

  for (let i = 0; i <= samples; i++) {
    const u = i / samples;
    const cam = evaluateCamera(config, u);
    for (const ob of obstacles) {
      const inX = cam.x >= ob.xMin && cam.x <= ob.xMax;
      const inZ = cam.z >= ob.zMin && cam.z <= ob.zMax;
      if (inX && inZ) {
        const clearanceY = cam.y - ob.yMax;
        if (clearanceY < minVerticalClearance) {
          minVerticalClearance = clearanceY;
        }
        if (cam.y >= ob.yMin && cam.y <= ob.yMax + 25) {
          violations.push({ u: Number(u.toFixed(3)), obstacle: ob.id, camY: Math.round(cam.y), obTopY: ob.yMax });
        }
      }
    }
  }

  return {
    ok: violations.length === 0,
    minVerticalClearance: Number.isFinite(minVerticalClearance) ? Math.round(minVerticalClearance) : null,
    violations
  };
}
