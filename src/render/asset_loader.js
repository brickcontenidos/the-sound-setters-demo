/**
 * Atlas-ready, resolution-independent image asset loader.
 * Supports arbitrary sheet sizes, packed rects, trim offsets, and per-frame pivots.
 * Never regenerates or upscales source assets.
 */

function loadImage(url) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.decoding = 'async';
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error(`No se pudo cargar imagen: ${url}`));
    img.src = url;
  });
}

export class AssetStore {
  constructor(manifest) {
    this.manifest = manifest;
    this.images = new Map();
    this.errors = [];
  }

  async loadAll(onProgress = null) {
    const urls = new Set();

    for (const layer of this.manifest.stage.layers) {
      urls.add(layer.url);
    }
    for (const key of Object.keys(this.manifest.presentation)) {
      const entry = this.manifest.presentation[key];
      if (entry?.url) urls.add(entry.url);
    }
    for (const vfxKey of Object.keys(this.manifest.vfx)) {
      urls.add(this.manifest.vfx[vfxKey].sheet_url);
    }
    for (const fighterKey of Object.keys(this.manifest.fighters)) {
      const actions = this.manifest.fighters[fighterKey].actions;
      for (const actionKey of Object.keys(actions)) {
        urls.add(actions[actionKey].sheet_url);
      }
    }

    const list = Array.from(urls);
    let done = 0;
    const tasks = list.map(async (url) => {
      try {
        const img = await loadImage(url);
        this.images.set(url, img);
      } catch (err) {
        this.errors.push(err.message);
      } finally {
        done += 1;
        if (onProgress) onProgress(done, list.length, url);
      }
    });

    await Promise.all(tasks);
    return { loaded: this.images.size, total: list.length, errors: this.errors };
  }

  getImage(url) {
    return this.images.get(url) || null;
  }
}

/**
 * Draw a single frame from a packed or strip spritesheet using explicit rect,
 * trim offset, and pivot coordinates. Preserves smooth vintage engraving rendering.
 */
export function drawAtlasFrame(
  ctx,
  sheetImg,
  frameDef,
  worldX,
  worldY,
  scale = 1.0,
  flipX = false
) {
  if (!sheetImg || !frameDef) return;
  const trimX = frameDef.trim_offset_x || 0;
  const trimY = frameDef.trim_offset_y || 0;
  const pivotX = frameDef.pivot_x || 0;
  const pivotY = frameDef.pivot_y || 0;

  const drawX = (trimX - pivotX) * scale;
  const drawY = (trimY - pivotY) * scale;
  const drawW = frameDef.w * scale;
  const drawH = frameDef.h * scale;

  ctx.save();
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.translate(worldX, worldY);
  if (flipX) {
    ctx.scale(-1, 1);
  }
  ctx.drawImage(
    sheetImg,
    frameDef.x,
    frameDef.y,
    frameDef.w,
    frameDef.h,
    drawX,
    drawY,
    drawW,
    drawH
  );
  ctx.restore();
}
