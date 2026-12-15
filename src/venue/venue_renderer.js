import { drawAtlasFrame } from '../render/asset_loader.js';
import { SUBPIXEL_SCALE } from '../sim/engine.js';
import { projectWorldPoint } from './camera25d.js';

/**
 * Unified 2.5D Venue Renderer:
 * Renders a single continuous hall containing the elevated boxing ring (with explicit
 * occlusion layers), Jackie & Ken (using KEN_JAB_v006 packed atlas), continuity crowd
 * at multiple depths, continuous perspective floor, 7 articulated musicians, approved
 * Bailarina v009, foreground lateral silhouettes, screen-locked HUD, and optional guides.
 */
export class VenueRenderer {
  constructor(canvas, { venueConfig, combatManifest, imageMap, bandRenderer, dancerRenderer, musicalExcerpt = null }) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.config = venueConfig;
    this.combatManifest = combatManifest;
    this.images = imageMap;
    this.bandRenderer = bandRenderer;
    this.dancerRenderer = dancerRenderer;
    this.musicalExcerpt = musicalExcerpt;
    this.bandPerformanceMode = 'audio_v2'; // 'audio_v2' (WAV accents) | 'legacy_osc' (previous oscillation)

    this.showGuides = false;
    this.showHud = true;
    this.directionMode = false; // false = Modo Presentación limpio; true = Modo Dirección (guías + etiquetas técnicas)
  }

  setConfig(venueConfig) {
    this.config = venueConfig;
  }

  render(seq) {
    const ctx = this.ctx;
    const vp = this.config.viewport;
    const W = vp.width;
    const H = vp.height;
    const cam = seq.getActiveCamera();
    const tSec = seq.getTimeSec();
    const nearClip = this.config.cameras.transition?.near_clip_dz ?? 140;

    ctx.save();
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.fillStyle = '#14110c';
    ctx.fillRect(0, 0, W, H);

    // 1. Continuous vintage yellow sunburst hall backdrop (slight parallax, zero seam)
    this._renderContinuousBackdrop(ctx, W, H, cam);

    // 2. Build explicit depth-sorted render queue (back to front, largest wz first)
    const drawList = [];

    // 2a. Continuous far-hall crowd silhouette extending seamlessly left & right behind ring (prevents vertical rectangular cuts on 03_publico.png)
    drawList.push({
      z: 1935,
      order: 0,
      draw: () => this._renderWideCrowdWall(ctx, cam, vp, nearClip, tSec)
    });

    // 2a-2. Ring background layers (publico_fondo, luces, cuerdas_traseras, postes, lona)
    const ring = this.config.ring;
    for (const layer of ring.layers) {
      if (layer.id === 'cuerdas_delanteras') continue; // explicitly drawn AFTER boxers!
      drawList.push({
        z: layer.z,
        order: 1,
        draw: () => this._renderRingLayer(ctx, layer, cam, vp, nearClip)
      });
    }

    // 2b. Ring vertical wooden/ink apron skirt grounding the ring platform onto common floor wy=0
    drawList.push({
      z: ring.base_z - 12,
      order: 1,
      draw: () => this._renderRingApron(ctx, cam, vp, nearClip)
    });

    // 2c. Boxers (Jackie & Ken) + Combat VFX inside ring (strictly BETWEEN cuerdas_traseras & cuerdas_delanteras!)
    drawList.push({
      z: ring.base_z - 22,
      order: 2,
      draw: () => this._renderBoxersAndVfx(ctx, seq, cam, vp, nearClip)
    });

    // 2d. Ring front ropes (EXPLICIT OCCLUSION LAYER in front of boxers!)
    const frontRopes = ring.layers.find((l) => l.id === 'cuerdas_delanteras');
    if (frontRopes) {
      drawList.push({
        z: frontRopes.z,
        order: 3,
        draw: () => this._renderRingLayer(ctx, frontRopes, cam, vp, nearClip)
      });
    }

    // 2e. Ring bell at corner
    if (ring.bell) {
      drawList.push({
        z: ring.bell.wz,
        order: 4,
        draw: () => this._renderWorldSprite(ctx, ring.bell.url, ring.bell.wx, ring.bell.wy, ring.bell.wz, ring.bell.world_height, cam, vp, nearClip)
      });
    }

    // 2f. Continuous hall perspective floor (starts right in front of dark crowd horizon at z=1460 so waist-cut spectators stay naturally tucked behind!)
    drawList.push({
      z: 1460,
      order: 0,
      draw: () => this._renderHallFloor(ctx, cam, vp, nearClip)
    });

    // 2g. Hall continuity crowd rows (far row behind animated spectators, mid silhouette row cleanly occluding their lower waist edge!)
    const ch = this.config.crowd_horizon || { far_wy: -10, mid_wy: -14, far_h: 250, mid_h: 210 };
    drawList.push({
      z: 1600,
      order: 1,
      draw: () => this._renderCrowdStrip(ctx, './assets/recinto_capas/02_publico_fila_trasera.png', 0, ch.far_wy, 1600, 4400, ch.far_h, cam, vp, nearClip, tSec, 0.0)
    });
    drawList.push({
      z: 1480,
      order: 3,
      draw: () => this._renderCrowdStrip(ctx, './assets/recinto_capas/03_publico_fila_media.png', 0, ch.mid_wy, 1480, 4400, ch.mid_h, cam, vp, nearClip, tSec, 0.45)
    });

    // 2h. Animated spectator clusters (publico_01..04) with staggered phase offsets across depths
    const isBandCelebration =
      seq.stageMode === 'BAND_1' || seq.stageMode === 'BAND_2' || seq.stageMode === 'BAND_EXCERPT_LOOP';
    for (const grp of this.config.crowd_groups) {
      drawList.push({
        z: grp.wz,
        order: 2,
        draw: () => this._renderAnimatedCrowdCluster(ctx, grp, cam, vp, nearClip, tSec, isBandCelebration)
      });
    }

    // 2i. 7 Articulated Musicians (depth-sorted cleanly by wz on common floor wy=0)
    const bandEnergy = isBandCelebration ? 1.25 : 0.9;
    const shadowStyle = this.config.shadow_style || 'legacy_oval';
    const perfOptions = {
      mode: this.bandPerformanceMode,
      excerpt: this.musicalExcerpt,
      songTimeSec: seq.getSongTimeSec ? seq.getSongTimeSec() : tSec
    };
    for (const m of this.config.band) {
      drawList.push({
        z: m.wz,
        order: 3,
        draw: () => {
          const p = projectWorldPoint(m.wx, m.wy, m.wz, cam, vp, nearClip);
          if (!p) return;
          const screenH = m.world_height * p.scale;
          if (screenH < 12 || p.screenX < -500 || p.screenX > W + 500) return;
          this.bandRenderer.drawMusician(ctx, m.id, p.screenX, p.screenY, screenH, tSec, bandEnergy, shadowStyle, perfOptions);
        }
      });
    }

    // 2j. Approved Bailarina v009 (clear central space in front of band)
    const dancer = this.config.dancer_v009;
    drawList.push({
      z: dancer.wz,
      order: 4,
      draw: () => {
        const p = projectWorldPoint(dancer.wx, dancer.wy, dancer.wz, cam, vp, nearClip);
        if (!p) return;
        const screenH = dancer.world_height * p.scale;
        if (screenH < 12) return;
        this.dancerRenderer.drawDancer(ctx, p.screenX, p.screenY, screenH, tSec, shadowStyle);
      }
    });

    // 2k. Foreground lateral silhouettes (only visible as camera pulls back to band)
    drawList.push({
      z: -140,
      order: 5,
      draw: () => this._renderForegroundSilhouettes(ctx, cam, vp)
    });

    // Sort strictly back-to-front (descending wz; tie-break by explicit layer order)
    drawList.sort((a, b) => b.z - a.z || a.order - b.order);
    for (const item of drawList) {
      item.draw();
    }

    // 3. Floor / Depth / Name Guides (ONLY in Direction Mode or explicit toggle)
    if (this.directionMode || this.showGuides) {
      this._renderGuidesOverlay(ctx, seq, cam, vp, nearClip);
    }

    // 4. Screen-bound Combat HUD (recedes cleanly when visiting band, returns at ring)
    if (this.showHud && seq.hudAlpha > 0.02) {
      this._renderCombatHud(ctx, seq, W, seq.hudAlpha);
    }

    // 5. Round signal & Round-end Result Banner (shows briefly on ring & fades out BEFORE camera departs)
    if (seq.roundEndTitle && seq.roundEndBannerAlpha > 0.01) {
      this._renderBanner(ctx, W, 195, seq.roundEndTitle, seq.roundEndWinnerLabel, '#efcc35', seq.roundEndBannerAlpha);
    } else if (seq.nextRoundBannerText && cam.u < 0.35) {
      this._renderRoundSign(ctx, W, seq.roundNumber, seq.nextRoundBannerText);
    }

    // 6. Technical camera & zone chip ONLY in Direction Mode (never in clean Presentation Mode!)
    if (this.directionMode) {
      this._renderZoneChip(ctx, seq, cam, W, H);
    }

    ctx.restore();
  }

  _renderContinuousBackdrop(ctx, W, H, cam) {
    const bg = this.images.get('./assets/ring/01_fondo.png');
    if (!bg) return;
    // Gentle parallax scaling so the vintage sunburst yellow hall fills the viewport at all depths
    const extraScale = 1.06 + cam.u * 0.14;
    const dw = W * extraScale;
    const dh = H * extraScale;
    const dx = (W - dw) * 0.5 - cam.x * 0.04;
    const dy = (H - dh) * 0.5 + (cam.y - 450) * 0.12;
    ctx.drawImage(bg, dx, dy, dw, dh);
  }

  _renderRingLayer(ctx, layer, cam, vp, nearClip) {
    const img = this.images.get(layer.url);
    if (!img) return;
    const ring = this.config.ring;
    // Reference center of ring artwork is at (wx=0, wy=platform_y + 360) so at CAM_RING (camY=520, dz=1180)
    // it maps cleanly to screen center (960, 540) at exact 1920x1080!
    const centerWy = ring.platform_y + 360;
    const p = projectWorldPoint(ring.wx, centerWy, layer.z, cam, vp, nearClip);
    if (!p) return;

    const mul = layer.scale_mul || 1.0;
    const w = vp.width * p.scale * mul;
    const h = vp.height * p.scale * mul;
    ctx.drawImage(img, p.screenX - w * 0.5, p.screenY - h * 0.5, w, h);
  }

  _renderRingApron(ctx, cam, vp, nearClip) {
    // Connects the bottom of the elevated ring canvas (wy=platform_y) down to common floor (wy=0)
    // so the ring looks physically planted on the hall floor from every camera distance!
    const z = this.config.ring.base_z - 12;
    const topL = projectWorldPoint(-980, this.config.ring.platform_y + 35, z, cam, vp, nearClip);
    const topR = projectWorldPoint(980, this.config.ring.platform_y + 35, z, cam, vp, nearClip);
    const botL = projectWorldPoint(-980, 0, z, cam, vp, nearClip);
    const botR = projectWorldPoint(980, 0, z, cam, vp, nearClip);
    if (!topL || !topR || !botL || !botR) return;

    ctx.save();
    const grad = ctx.createLinearGradient(0, topL.screenY, 0, botL.screenY);
    grad.addColorStop(0, '#2a241c');
    grad.addColorStop(1, '#120f0b');
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.moveTo(topL.screenX, topL.screenY);
    ctx.lineTo(topR.screenX, topR.screenY);
    ctx.lineTo(botR.screenX, botR.screenY);
    ctx.lineTo(botL.screenX, botL.screenY);
    ctx.closePath();
    ctx.fill();

    ctx.strokeStyle = '#d4a63a';
    ctx.lineWidth = Math.max(1.5, 3 * topL.scale);
    ctx.beginPath();
    ctx.moveTo(topL.screenX, topL.screenY);
    ctx.lineTo(topR.screenX, topR.screenY);
    ctx.stroke();
    ctx.restore();
  }

  _renderBoxersAndVfx(ctx, seq, cam, vp, nearClip) {
    const state = seq.engine.state;
    const ring = this.config.ring;
    const rules = seq.combatRules;
    const zFighters = ring.base_z - 22;

    // Project ring canvas floor center so fighter (960, 918) in combat space maps cleanly into ring world coords
    const ringFloorWy = ring.platform_y + 20;
    const baseProj = projectWorldPoint(ring.wx, ringFloorWy, zFighters, cam, vp, nearClip);
    if (!baseProj) return;

    const order = ['JACKIE', 'KEN'];
    if (state.fighters.JACKIE.action === 'jab' || state.fighters.JACKIE.action === 'recto') {
      order.reverse();
    }

    for (const id of order) {
      const f = state.fighters[id];
      const fManifest = this.combatManifest.fighters[id];
      // Use approved-for-stage KEN_JAB_v006 packed atlas when Ken throws a jab!
      const actionKey = id === 'KEN' && f.action === 'jab' && fManifest.actions.jab_v006_candidato
        ? 'jab_v006_candidato'
        : f.action;
      const actManifest = fManifest?.actions?.[actionKey] || fManifest?.actions?.guardia_viva;
      if (!actManifest) continue;

      const sheet = this.images.get(actManifest.sheet_url);
      if (!sheet) continue;

      // Map fighter xSub (combat 0..1920, center 960) to world wx relative to ring center
      const fighterWx = ring.wx + (f.xSub / SUBPIXEL_SCALE - 960);
      const fp = projectWorldPoint(fighterWx, ringFloorWy, zFighters, cam, vp, nearClip);
      if (!fp) continue;

      const scale = rules.stage.sprite_scale * fp.scale;
      const frameIdx = Math.min(f.frameIndex, actManifest.frames.length - 1);
      const frameDef = actManifest.frames[frameIdx];

      // Subtle grounded shadow on ring canvas
      const shadowStyle = this.config.shadow_style || 'legacy_oval';
      ctx.save();
      if (shadowStyle === 'grounded_discrete') {
        // Two discrete soft sole shadows directly under planted front & rear boots
        const boots = id === 'JACKIE'
          ? [[-128, 0, 48, 8], [28, -2, 48, 8]]
          : [[-24, 0, 50, 8], [132, -22, 42, 7]];
        for (const [bx, by, rx, ry] of boots) {
          const cx = fp.screenX + bx * fp.scale;
          const cy = fp.screenY + by * fp.scale;
          const rrx = rx * fp.scale;
          const rry = ry * fp.scale;
          ctx.save();
          ctx.translate(cx, cy);
          ctx.scale(1, rry / rrx);
          const g = ctx.createRadialGradient(0, 0, rrx * 0.15, 0, 0, rrx);
          g.addColorStop(0, 'rgba(12, 10, 8, 0.25)');
          g.addColorStop(0.65, 'rgba(12, 10, 8, 0.10)');
          g.addColorStop(1, 'rgba(12, 10, 8, 0)');
          ctx.fillStyle = g;
          ctx.beginPath();
          ctx.arc(0, 0, rrx, 0, Math.PI * 2);
          ctx.fill();
          ctx.restore();
        }
      } else {
        ctx.fillStyle = 'rgba(10, 8, 6, 0.34)';
        ctx.beginPath();
        ctx.ellipse(fp.screenX + (f.facing > 0 ? -36 : 36) * fp.scale, fp.screenY + 2 * fp.scale, 122 * fp.scale, 16 * fp.scale, 0, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();

      drawAtlasFrame(ctx, sheet, frameDef, fp.screenX, fp.screenY, scale, false);
    }

    // Active combat VFX inside ring plane
    const tpf = rules.ticks_per_video_frame;
    for (const v of state.vfx) {
      const vManifest = this.combatManifest.vfx[v.type];
      if (!vManifest) continue;
      const sheet = this.images.get(vManifest.sheet_url);
      if (!sheet) continue;

      const elapsedFrames24 = Math.floor((state.tick - v.startTick) / tpf);
      let acc = 0;
      let frameDef = vManifest.frames[vManifest.frames.length - 1];
      for (const fr of vManifest.frames) {
        acc += fr.duration_24fps;
        if (elapsedFrames24 < acc) {
          frameDef = fr;
          break;
        }
      }

      const vWx = ring.wx + (v.xSub / SUBPIXEL_SCALE - 960);
      const vWy = ringFloorWy + (rules.stage.floor_y - v.ySub / SUBPIXEL_SCALE);
      const vpnt = projectWorldPoint(vWx, vWy, zFighters - 4, cam, vp, nearClip);
      if (!vpnt) continue;
      drawAtlasFrame(ctx, sheet, frameDef, vpnt.screenX, vpnt.screenY, 0.72 * vpnt.scale, v.flipX);
    }
  }

  _renderWideCrowdWall(ctx, cam, vp, nearClip, tSec) {
    // Extends dark engraved crowd silhouettes seamlessly across the entire hall width behind the ring
    // so 03_publico.png never shows vertical black rectangular edges when zoomed out!
    const img = this.images.get('./assets/recinto_capas/02_publico_fila_trasera.png');
    if (!img) return;
    const z = 1935;
    const sy = 494;
    const sh = 669 - sy;
    const bob = Math.sin(tSec * Math.PI * 2 * 0.7) * 3;
    const pTop = projectWorldPoint(0, 445 + bob, z, cam, vp, nearClip);
    const pBot = projectWorldPoint(0, 0, z, cam, vp, nearClip);
    if (!pTop || !pBot) return;

    const tileW = 2400 * pTop.scale * 1.15;
    const dh = Math.max(120, (pBot.screenY - pTop.screenY) * 0.62);
    // Solid dark silhouette fill below the crowd tops down to floor horizon
    ctx.save();
    ctx.fillStyle = '#0c0b09';
    ctx.fillRect(0, pTop.screenY + dh * 0.68, vp.width, Math.max(0, pBot.screenY - (pTop.screenY + dh * 0.68) + 20));
    for (const offset of [-1, 0, 1]) {
      const dx = pTop.screenX + offset * tileW - tileW * 0.5;
      ctx.drawImage(img, 0, sy, img.width, sh, dx, pTop.screenY, tileW + 2, dh);
    }
    ctx.restore();
  }

  _renderHallFloor(ctx, cam, vp, nearClip) {
    // True perspective venue floor plane on wy=0 spanning wz=1460 (in front of dark crowd horizon) to near camera
    const zFar = 1460;
    const zNear = Math.max(-320, cam.z + nearClip + 10);
    if (zNear >= zFar) return;

    const farL = projectWorldPoint(-1900, 0, zFar, cam, vp, nearClip);
    const farR = projectWorldPoint(1900, 0, zFar, cam, vp, nearClip);
    const nearL = projectWorldPoint(-1900, 0, zNear, cam, vp, nearClip);
    const nearR = projectWorldPoint(1900, 0, zNear, cam, vp, nearClip);
    if (!farL || !farR || !nearL || !nearR) return;

    ctx.save();
    // Dark crowd-horizon skirting strip right behind floor edge (prevents tiny yellow gap under 03_publico_fila_media)
    ctx.fillStyle = '#0e0c09';
    ctx.fillRect(0, farL.screenY - Math.max(10, 26 * farL.scale), vp.width, Math.max(12, 30 * farL.scale));

    // Base vintage ivory/parchment wooden hall floor gradient (matches 04_piso_perspectiva.png palette)
    const grad = ctx.createLinearGradient(0, farL.screenY, 0, vp.height);
    grad.addColorStop(0, '#c7bb9a');
    grad.addColorStop(0.45, '#d8cca9');
    grad.addColorStop(1, '#b8aa86');
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.moveTo(farL.screenX, farL.screenY);
    ctx.lineTo(farR.screenX, farR.screenY);
    ctx.lineTo(nearR.screenX, Math.max(vp.height + 40, nearR.screenY));
    ctx.lineTo(nearL.screenX, Math.max(vp.height + 40, nearL.screenY));
    ctx.closePath();
    ctx.fill();

    // Overlay existing engraved perspective floor texture clipped to the floor quad
    const floorImg = this.images.get('./assets/recinto_capas/04_piso_perspectiva.png');
    if (floorImg) {
      ctx.save();
      ctx.clip();
      ctx.globalAlpha = 0.62;
      const sy = 613;
      const sh = floorImg.height - sy;
      ctx.drawImage(
        floorImg,
        0,
        sy,
        floorImg.width,
        sh,
        Math.min(0, farL.screenX),
        farL.screenY,
        Math.max(vp.width, farR.screenX - farL.screenX),
        Math.max(120, vp.height - farL.screenY + 40)
      );
      ctx.restore();
    }

    // Crisp vintage ink perspective floorboards converging toward the ring
    ctx.strokeStyle = 'rgba(42, 34, 24, 0.24)';
    ctx.lineWidth = 1.5;
    for (let x = -1400; x <= 1400; x += 200) {
      const a = projectWorldPoint(x, 0, zFar, cam, vp, nearClip);
      const b = projectWorldPoint(x, 0, zNear, cam, vp, nearClip);
      if (a && b) {
        ctx.beginPath();
        ctx.moveTo(a.screenX, a.screenY);
        ctx.lineTo(b.screenX, b.screenY);
        ctx.stroke();
      }
    }
    for (let z = 200; z <= 1600; z += 200) {
      const a = projectWorldPoint(-1600, 0, z, cam, vp, nearClip);
      const b = projectWorldPoint(1600, 0, z, cam, vp, nearClip);
      if (a && b && a.screenY <= vp.height + 20) {
        ctx.beginPath();
        ctx.moveTo(a.screenX, a.screenY);
        ctx.lineTo(b.screenX, b.screenY);
        ctx.stroke();
      }
    }

    // Subtle dark ink horizon line at base of ring
    ctx.strokeStyle = 'rgba(20, 17, 13, 0.55)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(farL.screenX, farL.screenY);
    ctx.lineTo(farR.screenX, farR.screenY);
    ctx.stroke();

    ctx.restore();
  }

  _renderCrowdStrip(ctx, url, wx, wy, wz, worldW, worldH, cam, vp, nearClip, tSec, phaseOffset) {
    const img = this.images.get(url);
    if (!img) return;
    // Source alpha region of 02_publico_fila_trasera / 03_publico_fila_media
    const isRear = url.includes('trasera');
    const sy = isRear ? 494 : 570;
    const sh = (isRear ? 669 : 674) - sy;
    const bob = Math.sin((tSec + phaseOffset) * Math.PI * 2 * 1.0) * 5;
    const p = projectWorldPoint(wx, wy + bob, wz, cam, vp, nearClip);
    if (!p) return;

    const dw = worldW * p.scale;
    const dh = worldH * p.scale;
    ctx.drawImage(img, 0, sy, img.width, sh, p.screenX - dw * 0.5, p.screenY - dh, dw, dh);
  }

  _renderAnimatedCrowdCluster(ctx, grp, cam, vp, nearClip, tSec, isCelebration) {
    // Reuses existing 4-frame crowd cycle (publico_01_reposo .. publico_04_celebracion) with staggered offsets
    const cycle = isCelebration
      ? ['publico_02_balanceo.png', 'publico_03_brazos_elevados.png', 'publico_04_celebracion.png', 'publico_03_brazos_elevados.png']
      : ['publico_01_reposo.png', 'publico_02_balanceo.png', 'publico_01_reposo.png', 'publico_03_brazos_elevados.png'];
    const idx = Math.floor((tSec * 2.2 + grp.phase_offset_s * 4) % cycle.length);
    const img = this.images.get(`./assets/publico_ciclo/${cycle[idx]}`);
    if (!img) return;

    const bob = Math.sin((tSec * 2.0 + grp.phase_offset_s) * Math.PI * 2) * 4;
    const p = projectWorldPoint(grp.wx, grp.wy + bob, grp.wz, cam, vp, nearClip);
    if (!p) return;

    // Crop clean sub-groups from publico_01..04 to avoid obvious mirrored repetition
    const crops = {
      full: [295, 564, 432, 335],
      left_pair: [295, 564, 290, 335],
      right_pair: [440, 564, 287, 335]
    };
    const [sx, sy, sw, sh] = crops[grp.crop_slot] || crops.full;
    const dh = grp.world_height * p.scale;
    const dw = dh * (sw / sh);
    if (p.screenX + dw < -100 || p.screenX - dw > vp.width + 100) return;

    ctx.save();
    ctx.translate(p.screenX, p.screenY);
    if (grp.flip_x) ctx.scale(-1, 1);
    ctx.drawImage(img, sx, sy, sw, sh, -dw * 0.5, -dh, dw, dh);
    ctx.restore();
  }

  _renderForegroundSilhouettes(ctx, cam, vp) {
    // Subtle dark foreground silhouettes along lower corners when pulled back toward CAM_BANDA
    if (cam.u < 0.25 || cam.hideForegroundSilhouettes) return;
    const img = this.images.get('./assets/recinto_capas/05_siluetas_primer_termino_laterales.png');
    if (!img) return;
    const alpha = Math.min(0.88, (cam.u - 0.25) / 0.55);
    const sy = 1020;
    const sh = img.height - sy;
    const dh = sh * 1.45;
    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.drawImage(img, 0, sy, img.width, sh, -60, vp.height - dh + 6, vp.width + 120, dh);
    ctx.restore();
  }

  _renderWorldSprite(ctx, url, wx, wy, wz, worldHeight, cam, vp, nearClip) {
    const img = this.images.get(url);
    if (!img) return;
    const p = projectWorldPoint(wx, wy, wz, cam, vp, nearClip);
    if (!p) return;
    const dh = worldHeight * p.scale;
    const dw = dh * (img.width / img.height);
    ctx.drawImage(img, p.screenX - dw * 0.5, p.screenY - dh, dw, dh);
  }

  _renderCombatHud(ctx, seq, W, alpha) {
    const pres = this.combatManifest.presentation;
    const frameImg = this.images.get(pres.hud_marco.url);
    const fillJ = this.images.get(pres.hud_fill_jackie.url);
    const fillK = this.images.get(pres.hud_fill_ken.url);
    const state = seq.engine.state;

    ctx.save();
    ctx.globalAlpha = alpha;

    if (frameImg) {
      ctx.drawImage(frameImg, 0, 0, W, pres.hud_marco.native_size[1]);
    }
    const slotJ = pres.hud_marco.slots.JACKIE;
    const ratioJ = Math.max(0, Math.min(1, state.fighters.JACKIE.hp / state.fighters.JACKIE.maxHp));
    if (fillJ && ratioJ > 0) {
      const w = Math.round(slotJ.w * ratioJ);
      ctx.drawImage(fillJ, 0, 0, w, slotJ.h, slotJ.x, slotJ.y, w, slotJ.h);
    }

    const slotK = pres.hud_marco.slots.KEN;
    const ratioK = Math.max(0, Math.min(1, state.fighters.KEN.hp / state.fighters.KEN.maxHp));
    if (fillK && ratioK > 0) {
      const w = Math.round(slotK.w * ratioK);
      const sx = slotK.w - w;
      ctx.drawImage(fillK, sx, 0, w, slotK.h, slotK.x + sx, slotK.y, w, slotK.h);
    }

    ctx.font = 'bold 20px "Consolas", monospace';
    ctx.fillStyle = '#f2ead7';
    ctx.strokeStyle = '#111';
    ctx.lineWidth = 4;

    ctx.textAlign = 'left';
    const txtJ = `JACKIE OPEL ${state.fighters.JACKIE.hp}/${state.fighters.JACKIE.maxHp}`;
    ctx.strokeText(txtJ, slotJ.x, slotJ.y + 60);
    ctx.fillText(txtJ, slotJ.x, slotJ.y + 60);

    ctx.textAlign = 'right';
    const txtK = `${state.fighters.KEN.hp}/${state.fighters.KEN.maxHp} KEN BOOTHE`;
    ctx.strokeText(txtK, slotK.x + slotK.w, slotK.y + 60);
    ctx.fillText(txtK, slotK.x + slotK.w, slotK.y + 60);

    // Center round badge
    ctx.textAlign = 'center';
    ctx.fillStyle = '#efcc35';
    const rTxt = `ROUND ${seq.roundNumber}`;
    ctx.strokeText(rTxt, W * 0.5, 96);
    ctx.fillText(rTxt, W * 0.5, 96);

    ctx.restore();
  }

  _renderRoundSign(ctx, W, roundNum, label) {
    const baseImg = this.images.get('./assets/presentacion/05_cartel_round_base_v005.png');
    const digitImg = this.images.get(`./assets/presentacion/05_round_digito_${Math.min(3, Math.max(1, roundNum))}_v005.png`);
    ctx.save();
    if (baseImg) {
      const bw = 320;
      const bh = bw * (baseImg.height / baseImg.width);
      ctx.drawImage(baseImg, W * 0.5 - bw * 0.5, 175, bw, bh);
      if (digitImg) {
        const dw = 105;
        const dh = dw * (digitImg.height / digitImg.width);
        ctx.drawImage(digitImg, W * 0.5 - dw * 0.5, 175 + bh * 0.44, dw, dh);
      }
    } else {
      this._renderBanner(ctx, W, 195, label, 'Combate lateral en curso', '#efcc35');
    }
    ctx.restore();
  }

  _renderBanner(ctx, W, y, title, subtitle, borderCol, alpha = 1.0) {
    ctx.save();
    ctx.globalAlpha = Math.max(0, Math.min(1, alpha));
    ctx.fillStyle = 'rgba(14, 12, 10, 0.90)';
    ctx.fillRect(W * 0.5 - 380, y, 760, 106);
    ctx.strokeStyle = borderCol;
    ctx.lineWidth = 3;
    ctx.strokeRect(W * 0.5 - 380, y, 760, 106);
    ctx.textAlign = 'center';
    ctx.fillStyle = '#f6eed9';
    ctx.font = 'bold 34px Georgia, serif';
    ctx.fillText(title, W * 0.5, y + 46);
    if (subtitle) {
      ctx.fillStyle = '#efcc35';
      ctx.font = 'bold 24px Georgia, serif';
      ctx.fillText(subtitle, W * 0.5, y + 84);
    }
    ctx.restore();
  }

  _renderGuidesOverlay(ctx, seq, cam, vp, nearClip) {
    ctx.save();
    // Depth contour lines on common floor wy=0
    ctx.font = 'bold 14px "Consolas", monospace';
    for (let z = 200; z <= 1800; z += 200) {
      const l = projectWorldPoint(-1100, 0, z, cam, vp, nearClip);
      const r = projectWorldPoint(1100, 0, z, cam, vp, nearClip);
      if (!l || !r || l.screenY > vp.height) continue;
      ctx.strokeStyle = z === 1800 ? 'rgba(239, 68, 68, 0.8)' : 'rgba(250, 204, 21, 0.55)';
      ctx.lineWidth = z === 1800 ? 2.5 : 1.5;
      ctx.setLineDash([8, 6]);
      ctx.beginPath();
      ctx.moveTo(l.screenX, l.screenY);
      ctx.lineTo(r.screenX, r.screenY);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.fillStyle = '#fde68a';
      ctx.textAlign = 'left';
      ctx.fillText(`Z=${z}`, Math.max(24, l.screenX + 10), l.screenY - 4);
    }

    // Mark every musician & dancer with ground crosshair + name + world height + wz
    const entities = [
      ...this.config.band.map((m) => ({ ...m, color: '#38bdf8' })),
      { ...this.config.dancer_v009, name: 'Bailarina v009', color: '#4ade80' }
    ];
    for (const ent of entities) {
      const p = projectWorldPoint(ent.wx, ent.wy, ent.wz, cam, vp, nearClip);
      const top = projectWorldPoint(ent.wx, ent.wy + ent.world_height, ent.wz, cam, vp, nearClip);
      if (!p || !top) continue;

      ctx.strokeStyle = ent.color;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(p.screenX - 12, p.screenY);
      ctx.lineTo(p.screenX + 12, p.screenY);
      ctx.moveTo(p.screenX, p.screenY - 12);
      ctx.lineTo(p.screenX, p.screenY + 12);
      ctx.stroke();

      // Head height tick
      ctx.beginPath();
      ctx.moveTo(top.screenX - 18, top.screenY);
      ctx.lineTo(top.screenX + 18, top.screenY);
      ctx.stroke();

      const lbl = `${ent.name} (z=${ent.wz}, h=${ent.world_height})`;
      ctx.fillStyle = 'rgba(10, 9, 8, 0.82)';
      ctx.fillRect(p.screenX - 115, p.screenY + 8, 230, 22);
      ctx.fillStyle = ent.color;
      ctx.textAlign = 'center';
      ctx.fillText(lbl, p.screenX, p.screenY + 24);
    }

    // Mark continuity crowd groups
    for (const g of this.config.crowd_groups) {
      const p = projectWorldPoint(g.wx, 0, g.wz, cam, vp, nearClip);
      if (!p || p.screenX < 0 || p.screenX > vp.width || p.screenY > vp.height) continue;
      ctx.fillStyle = g.visible_in_both ? 'rgba(250, 204, 21, 0.85)' : 'rgba(168, 162, 158, 0.75)';
      ctx.beginPath();
      ctx.arc(p.screenX, p.screenY, 5, 0, Math.PI * 2);
      ctx.fill();
      ctx.textAlign = 'center';
      ctx.fillText(`${g.id} (z=${g.wz})`, p.screenX, p.screenY - 8);
    }
    ctx.restore();
  }

  _renderZoneChip(ctx, seq, cam, W, H) {
    const camName = cam.reviewLabel
      ? cam.reviewLabel
      : cam.u <= 0.02
      ? 'CAM_RING'
      : cam.u >= 0.98
      ? cam.bandPushU > 0.05
        ? `CAM_BANDA (Acerc. ${(cam.bandPushU * 100).toFixed(0)}%)`
        : 'CAM_BANDA (General)'
      : `TRANSICIÓN ${(cam.u * 100).toFixed(0)}%`;
    const varLbl = this.config.variant_id === 'v2_composicion' ? 'VARIANTE B' : 'VARIANTE A';
    const animLbl = this.bandPerformanceMode === 'audio_v2' ? 'ANIM: AUDIO WAV' : 'ANIM: ANTERIOR (OSC)';
    ctx.save();
    ctx.fillStyle = 'rgba(12, 11, 9, 0.82)';
    ctx.fillRect(18, H - 46, 1120, 30);
    ctx.strokeStyle = '#c89b3c';
    ctx.lineWidth = 1.2;
    ctx.strokeRect(18, H - 46, 1120, 30);
    ctx.font = 'bold 14px "Consolas", monospace';
    ctx.fillStyle = '#fde68a';
    ctx.textAlign = 'left';
    ctx.fillText(
      `MODO DIRECCIÓN · ${varLbl} | ${camName} | ${animLbl} | ${seq.stageMode} | t=${seq.getTimeSec().toFixed(2)}s`,
      30,
      H - 26
    );
    ctx.restore();
  }
}
