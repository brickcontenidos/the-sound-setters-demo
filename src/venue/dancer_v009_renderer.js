/**
 * Faithful Canvas 2D implementation of the approved Bailarina v009 rig
 * (`PUBLICO BAILARINES/DESARROLLO_v009_CABEZA_Y_PASOS/crear_bailarina_v009.jsx`).
 * Uses the exact untouched v007 legs/skirt + v009 torsos (rebuilt neck) + v009 heads
 * and exact 3.0s Monkey Ska pose/expression timing without regenerating a single pixel.
 */

const POSE_IDS = [
  '01_erguida',
  '02_intermedia_1',
  '03_intermedia_2',
  '04_baja',
  '05_apoyo_der_izq_arriba',
  '06_cruce_toque_punta',
  '07_push_pull'
];

const EXPR_IDS = [
  'CABEZA_01_sonrisa_abierta',
  'CABEZA_02_sonrisa_suave',
  'CABEZA_03_ojos_cerrados'
];

// Approved 3.0 s Monkey Ska cycle from crear_bailarina_v009.jsx
const CYC = 3.0;
const T_STATE = [0.00, 0.36, 0.48, 0.90, 1.40, 1.64, 1.84, 2.32, 2.86, 3.00];
const STATES = [4, 1, 3, 5, 2, 1, 0, 6, 4, 4];
const TORSO_TILTS = [3.0, -1.2, -5.5, -3.5, -2.0, -0.8, 0.5, -6.5, 3.0, 3.0];

const T_EXPR = [0.00, 0.90, 1.64, 2.32, 2.88, 3.00];
const E_STATE = [0, 1, 0, 2, 0, 0];

function sampleHold(times, values, t) {
  for (let i = times.length - 1; i >= 0; i--) {
    if (t >= times[i]) return values[i];
  }
  return values[0];
}

function sampleSmooth(times, values, t) {
  for (let i = 0; i < times.length - 1; i++) {
    if (t >= times[i] && t <= times[i + 1]) {
      const span = Math.max(0.0001, times[i + 1] - times[i]);
      const u = (t - times[i]) / span;
      const e = u * u * (3 - 2 * u);
      return values[i] + (values[i + 1] - values[i]) * e;
    }
  }
  return values[0];
}

export class DancerV009Renderer {
  constructor(cat7, align9, imageMap) {
    this.cat7 = cat7;
    this.align9 = align9;
    this.images = imageMap;
    // Reference rig canvas from crear_bailarina_v009.jsx: 600x900, foot anchor [300, 820], visible height ~540px
    this.rigFootX = 300;
    this.rigFootY = 820;
    this.rigNaturalHeight = 540;
  }

  static collectImageUrls(cat7, align9) {
    const urls = [];
    for (const pid of POSE_IDS) {
      urls.push(`./assets/bailarina_v007/${cat7[`PIERNA_DER_${pid}`].archivo}`);
      urls.push(`./assets/bailarina_v007/${cat7[`PIERNA_IZQ_${pid}`].archivo}`);
      urls.push(`./assets/bailarina_v007/${cat7[`FALDA_${pid}`].archivo}`);
      urls.push(`./assets/bailarina_v009/${align9.torsos[`TORSO_${pid}`].archivo}`);
    }
    for (const eid of EXPR_IDS) {
      urls.push(`./assets/bailarina_v009/${align9.heads[eid].archivo}`);
    }
    return urls;
  }

  drawDancer(ctx, screenX, screenY, screenHeight, tSec, shadowStyle = 'legacy_oval') {
    const tMod = ((tSec % CYC) + CYC) % CYC;
    const poseIdx = sampleHold(T_STATE, STATES, tMod);
    const exprIdx = sampleHold(T_EXPR, E_STATE, tMod);
    const pid = POSE_IDS[poseIdx];
    const eid = EXPR_IDS[exprIdx];

    const torsoRot = sampleSmooth(T_STATE, TORSO_TILTS, tMod);
    const tLag = ((tMod - 0.06) + CYC) % CYC;
    const torsoLag = sampleSmooth(T_STATE, TORSO_TILTS, tLag);
    const headRot = Math.max(-4.5, Math.min(4.5, (torsoLag - torsoRot) * 0.55 - torsoLag * 0.25));

    const unitScale = screenHeight / this.rigNaturalHeight;

    ctx.save();
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';

    if (shadowStyle === 'grounded_discrete') {
      // Discrete soft contact shadows directly under shoes (no big detached oval)
      for (const [ox, oy, rx, ry] of [[-0.048, -0.002, 0.044, 0.010], [0.052, -0.004, 0.044, 0.010]]) {
        const cx = screenX + ox * screenHeight;
        const cy = screenY + oy * screenHeight;
        const rrx = rx * screenHeight;
        const rry = ry * screenHeight;
        ctx.save();
        ctx.translate(cx, cy);
        ctx.scale(1, rry / rrx);
        const g = ctx.createRadialGradient(0, 0, rrx * 0.15, 0, 0, rrx);
        g.addColorStop(0, 'rgba(14, 11, 8, 0.26)');
        g.addColorStop(0.65, 'rgba(14, 11, 8, 0.11)');
        g.addColorStop(1, 'rgba(14, 11, 8, 0)');
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.arc(0, 0, rrx, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }
    } else {
      // Variant A legacy single oval
      ctx.fillStyle = 'rgba(12, 10, 8, 0.34)';
      ctx.beginPath();
      ctx.ellipse(screenX, screenY + 3, 95 * unitScale, 15 * unitScale, 0, 0, Math.PI * 2);
      ctx.fill();
    }

    // Map rig canvas [300, 820] directly to (screenX, screenY)
    ctx.translate(screenX, screenY);
    ctx.scale(unitScale, unitScale);
    ctx.translate(-this.rigFootX, -this.rigFootY);

    // 1. Legs & Skirt (v007)
    const drawCat7Part = (key, rotDeg = 0) => {
      const meta = this.cat7[key];
      const img = this.images.get(`./assets/bailarina_v007/${meta.archivo}`);
      if (!meta || !img) return;
      ctx.save();
      ctx.translate(meta.pivote_canvas[0], meta.pivote_canvas[1]);
      if (rotDeg !== 0) ctx.rotate((rotDeg * Math.PI) / 180);
      ctx.drawImage(img, -meta.pivote_local[0], -meta.pivote_local[1]);
      ctx.restore();
    };

    drawCat7Part(`PIERNA_DER_${pid}`);
    drawCat7Part(`PIERNA_IZQ_${pid}`);
    drawCat7Part(`FALDA_${pid}`, -torsoRot * 0.45);

    // 2. CTRL_TORSO_MAESTRO -> TORSO_v009 (with rebuilt neck) -> CTRL_UNION_CUELLO -> CABEZA_v009 (on top)
    const tm = this.align9.torsos[`TORSO_${pid}`];
    const hm = this.align9.heads[eid];
    const torsoImg = this.images.get(`./assets/bailarina_v009/${tm.archivo}`);
    const headImg = this.images.get(`./assets/bailarina_v009/${hm.archivo}`);

    ctx.save();
    ctx.translate(tm.pivote_cintura_canvas[0], tm.pivote_cintura_canvas[1]);
    ctx.rotate((torsoRot * Math.PI) / 180);

    if (torsoImg) {
      ctx.drawImage(torsoImg, -tm.pivote_cintura_local[0], -tm.pivote_cintura_local[1]);
    }

    // Head parented cleanly to neck union
    ctx.translate(tm.offset_cuello_desde_cintura[0], tm.offset_cuello_desde_cintura[1]);
    ctx.rotate((headRot * Math.PI) / 180);
    if (headImg) {
      ctx.drawImage(headImg, -hm.pivote_union_local[0], -hm.pivote_union_local[1]);
    }

    ctx.restore();
    ctx.restore();
  }
}
