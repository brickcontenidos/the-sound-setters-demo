import { evaluateYamiAudioPerformance, evaluateRamiroAudioPerformance } from './band_performance.js';

/**
 * Articulated 7-musician renderer reusing existing v004 despieces & pivotes_7_musicos_v004.json.
 * Zero new images generated.
 * Supports two selectable animation modes for Yami & Ramiro:
 *  - 'audio_v2': real WAV-timestamped rhythmic hits, shared accents & vocal phrasing (default)
 *  - 'legacy_osc': previous periodic oscillation preserved for A/B comparison
 */

const MUSICIAN_DRAW_ORDER = {
  RAMIRO: [
    { key: '01_cuerpo_base', motion: 'groove_body' },
    { key: '03_guitarra', motion: 'guitar_sway' },
    { key: '04_antebrazo_rasgueo', motion: 'strum' },
    { key: '02_cabeza', motion: 'head_bob' },
    { key: '05_microfono_fijo', motion: 'static' }
  ],
  YAMI: [
    { key: '02_torso_cabeza', motion: 'drum_torso' },
    { key: '04_brazo_izq_baqueta', motion: 'drum_left' },
    { key: '03_brazo_der_baqueta', motion: 'drum_right' },
    { key: '01_bateria_fija', motion: 'static' },
    { key: '05_platillo_izq', motion: 'cymbal_left' },
    { key: '06_platillo_der', motion: 'cymbal_right' }
  ],
  YUNI: [
    { key: '01_cuerpo_bajo_base', motion: 'groove_body' },
    { key: '02_mano_pulsacion', motion: 'bass_pluck' }
  ],
  CHIQUI: [
    { key: '02_torso_cabeza', motion: 'keys_torso' },
    { key: '03_brazo_izq', motion: 'keys_left' },
    { key: '04_brazo_der', motion: 'keys_right' },
    { key: '01_teclado_piernas_fijo', motion: 'static' }
  ],
  NACHO: [
    { key: '02_torso_cabeza', motion: 'keys_torso_alt' },
    { key: '03_brazo_izq', motion: 'keys_right' },
    { key: '04_brazo_der', motion: 'keys_left' },
    { key: '01_teclado_piernas_fijo', motion: 'static' }
  ],
  CHICHO: [
    { key: '01_piernas_fijas', motion: 'static' },
    { key: '02_torso_trompeta', motion: 'horn_trumpet' }
  ],
  DANILO: [
    { key: '01_piernas_fijas', motion: 'static' },
    { key: '02_torso_saxo', motion: 'horn_sax' }
  ]
};

// Measured bottom foot & instrument-stand contact points relative to (footX, footY) / naturalHeight
const MUSICIAN_CONTACTS = {
  RAMIRO: [
    { cx: -0.189, dy: -0.014, rx: 0.055, ry: 0.011 },
    { cx: 0.048, dy: -0.004, rx: 0.088, ry: 0.012 }
  ],
  YAMI: [
    { cx: -0.459, dy: -0.026, rx: 0.052, ry: 0.011 },
    { cx: -0.185, dy: -0.010, rx: 0.075, ry: 0.012 },
    { cx: 0.025, dy: -0.004, rx: 0.145, ry: 0.015 },
    { cx: 0.433, dy: -0.042, rx: 0.048, ry: 0.011 }
  ],
  YUNI: [
    { cx: -0.151, dy: -0.004, rx: 0.050, ry: 0.011 },
    { cx: 0.088, dy: -0.020, rx: 0.068, ry: 0.011 }
  ],
  CHIQUI: [
    { cx: -0.180, dy: -0.056, rx: 0.055, ry: 0.011 },
    { cx: 0.132, dy: -0.004, rx: 0.075, ry: 0.012 }
  ],
  NACHO: [
    { cx: -0.184, dy: -0.056, rx: 0.055, ry: 0.011 },
    { cx: 0.130, dy: -0.004, rx: 0.075, ry: 0.012 }
  ],
  CHICHO: [
    { cx: -0.174, dy: -0.004, rx: 0.058, ry: 0.011 },
    { cx: 0.065, dy: -0.038, rx: 0.072, ry: 0.011 }
  ],
  DANILO: [
    { cx: -0.083, dy: -0.004, rx: 0.048, ry: 0.011 },
    { cx: 0.148, dy: -0.020, rx: 0.065, ry: 0.011 }
  ]
};

function drawSoftContactShadow(ctx, cx, cy, rx, ry, alpha = 0.24) {
  if (rx <= 1 || ry <= 0.5) return;
  ctx.save();
  ctx.translate(cx, cy);
  ctx.scale(1, ry / rx);
  const g = ctx.createRadialGradient(0, 0, rx * 0.15, 0, 0, rx);
  g.addColorStop(0, `rgba(14, 11, 8, ${alpha})`);
  g.addColorStop(0.65, `rgba(14, 11, 8, ${alpha * 0.45})`);
  g.addColorStop(1, 'rgba(14, 11, 8, 0)');
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.arc(0, 0, rx, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

// Individual musical phase offsets (in seconds) so the 7 musicians never oscillate in robotic unison
const MUSICIAN_PHASE_OFFSETS = {
  YAMI: 0.00,
  RAMIRO: 0.19,
  YUNI: 0.43,
  CHIQUI: 0.68,
  NACHO: 1.14,
  CHICHO: 0.31,
  DANILO: 0.87
};

export class BandRenderer {
  constructor(pivotsJson, imageMap) {
    this.pivots = pivotsJson;
    this.images = imageMap;
    this.bounds = this._computeNaturalBounds();
  }

  _computeNaturalBounds() {
    const out = {};
    for (const id of Object.keys(MUSICIAN_DRAW_ORDER)) {
      const m = this.pivots[id];
      if (!m) continue;
      let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
      for (const piece of Object.values(m)) {
        const [x1, y1, x2, y2] = piece.bbox;
        if (x1 < minX) minX = x1;
        if (y1 < minY) minY = y1;
        if (x2 > maxX) maxX = x2;
        if (y2 > maxY) maxY = y2;
      }
      out[id] = {
        minX,
        minY,
        maxX,
        maxY,
        width: Math.max(1, maxX - minX),
        height: Math.max(1, maxY - minY),
        footX: (minX + maxX) * 0.5,
        footY: maxY
      };
    }
    return out;
  }

  static collectImageUrls(pivotsJson) {
    const urls = [];
    for (const [id, parts] of Object.entries(pivotsJson)) {
      for (const part of Object.values(parts)) {
        urls.push(`./assets/banda_despieces/${id}/${part.archivo}`);
      }
    }
    return urls;
  }

  _evalMotion(musicianId, motion, tSec, energyBoost = 1.0) {
    // Contact-safe instrumental micro-animation:
    // - Zero vertical `dy` detachment on waist/shoulder/wrist joints so hands, necks & instruments stay locked.
    // - Tight angular ranges so rigid v004 pieces never break silhouette or float off keys/strings.
    // - Staggered phase offsets per musician.
    const w = Math.PI * 2;
    const t = tSec + (MUSICIAN_PHASE_OFFSETS[musicianId] || 0);
    const e = Math.min(1.15, energyBoost);

    switch (motion) {
      case 'static':
        return { rotDeg: 0, dx: 0, dy: 0 };
      case 'groove_body':
        // Subtle grounded sway around foot pivot (dy=0 keeps boots locked to floor and wrists attached)
        return { rotDeg: Math.sin(t * w * 0.95) * 0.85 * e, dx: 0, dy: 0 };
      case 'head_bob':
        return { rotDeg: Math.sin(t * w * 1.9 + 0.35) * 2.4 * e, dx: 0, dy: 0 };
      case 'guitar_sway':
        return { rotDeg: Math.sin(t * w * 0.95) * 0.9 * e, dx: 0, dy: 0 };
      case 'strum':
        // Contained ska offbeat skank keeping elbow attached to torso and hand over guitar strings
        return { rotDeg: Math.sin(t * w * 3.8) * 6.5 * e, dx: 0, dy: 0 };
      case 'drum_torso':
        return { rotDeg: Math.sin(t * w * 1.9) * 1.6 * e, dx: 0, dy: 0 };
      case 'drum_right':
        // Steady 8th-note hi-hat/ride stroke anchored at shoulder
        return { rotDeg: Math.sin(t * w * 3.8) * 7.2 * e, dx: 0, dy: 0 };
      case 'drum_left':
        // Snare backbeat stroke staggered against right hand
        return { rotDeg: Math.sin(t * w * 1.9 + 1.55) * 8.0 * e, dx: 0, dy: 0 };
      case 'cymbal_left':
        return { rotDeg: Math.sin(t * w * 3.8 + 0.4) * 2.1 * e, dx: 0, dy: 0 };
      case 'cymbal_right':
        return { rotDeg: Math.sin(t * w * 1.9 + 2.0) * 2.4 * e, dx: 0, dy: 0 };
      case 'bass_pluck':
        // Tight wrist pluck keeping fingers directly on bass strings (dy=0, zero wrist separation)
        return { rotDeg: Math.sin(t * w * 3.6 + 0.3) * 3.6 * e, dx: 0, dy: 0 };
      case 'keys_torso':
        return { rotDeg: Math.sin(t * w * 0.92 + 0.5) * 1.6 * e, dx: 0, dy: 0 };
      case 'keys_torso_alt':
        return { rotDeg: Math.sin(t * w * 0.88 + 1.9) * 1.6 * e, dx: 0, dy: 0 };
      case 'keys_left':
        // Subtle hand pulse keeping fingertips planted on keys
        return { rotDeg: Math.sin(t * w * 3.5) * 3.0 * e, dx: 0, dy: 0 };
      case 'keys_right':
        return { rotDeg: Math.sin(t * w * 3.5 + 1.35) * 3.0 * e, dx: 0, dy: 0 };
      case 'horn_trumpet':
        // Pure waist pivot rotation (dy=0 eliminates any gap between torso and legs)
        return { rotDeg: Math.sin(t * w * 0.95) * 2.5 * e, dx: 0, dy: 0 };
      case 'horn_sax':
        return { rotDeg: Math.sin(t * w * 0.85) * 2.1 * e, dx: 0, dy: 0 };
      default:
        return { rotDeg: 0, dx: 0, dy: 0 };
    }
  }

  /**
   * Draw musician grounded cleanly at (screenX, screenY) with target pixel height `screenHeight`.
   * Optional `perfOptions`: { mode: 'audio_v2' | 'legacy_osc', excerpt: object|null, songTimeSec: number }
   */
  drawMusician(ctx, musicianId, screenX, screenY, screenHeight, tSec, energyBoost = 1.0, shadowStyle = 'legacy_oval', perfOptions = null) {
    const parts = this.pivots[musicianId];
    const b = this.bounds[musicianId];
    const order = MUSICIAN_DRAW_ORDER[musicianId];
    if (!parts || !b || !order) return;

    const unitScale = screenHeight / b.height;

    // Evaluate real audio-driven poses for Yami & Ramiro when enabled (with legacy_osc preserved for A/B)
    let audioPose = null;
    if (perfOptions && perfOptions.mode === 'audio_v2' && perfOptions.excerpt) {
      const songT = perfOptions.songTimeSec ?? tSec;
      if (musicianId === 'YAMI') {
        audioPose = evaluateYamiAudioPerformance(songT, perfOptions.excerpt);
      } else if (musicianId === 'RAMIRO') {
        audioPose = evaluateRamiroAudioPerformance(songT, perfOptions.excerpt);
      }
    }

    ctx.save();
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';

    if (shadowStyle === 'grounded_discrete') {
      const contacts = MUSICIAN_CONTACTS[musicianId] || [{ cx: 0, dy: -0.005, rx: 0.12, ry: 0.014 }];
      for (const c of contacts) {
        drawSoftContactShadow(
          ctx,
          screenX + c.cx * screenHeight,
          screenY + c.dy * screenHeight,
          c.rx * screenHeight,
          c.ry * screenHeight,
          0.26
        );
      }
    } else {
      // Variant A legacy single oval (preserved for side-by-side comparison)
      ctx.fillStyle = 'rgba(12, 10, 8, 0.34)';
      ctx.beginPath();
      ctx.ellipse(screenX, screenY + 2, b.width * unitScale * 0.42, Math.max(5, 14 * unitScale * 2.2), 0, 0, Math.PI * 2);
      ctx.fill();
    }

    // Transform so local canvas foot (b.footX, b.footY) maps to (screenX, screenY)
    ctx.translate(screenX, screenY);
    ctx.scale(unitScale, unitScale);
    ctx.translate(-b.footX, -b.footY);

    for (const item of order) {
      const meta = parts[item.key];
      if (!meta) continue;
      const url = `./assets/banda_despieces/${musicianId}/${meta.archivo}`;
      const img = this.images.get(url);
      if (!img) continue;

      const m = audioPose && audioPose[item.key]
        ? audioPose[item.key]
        : this._evalMotion(musicianId, item.motion, tSec, energyBoost);
      ctx.save();
      ctx.translate(meta.pivote_canvas[0] + m.dx, meta.pivote_canvas[1] + m.dy);
      if (m.rotDeg !== 0) {
        ctx.rotate((m.rotDeg * Math.PI) / 180);
      }
      ctx.drawImage(img, -meta.pivote_local[0], -meta.pivote_local[1]);
      ctx.restore();
    }

    ctx.restore();
  }
}
