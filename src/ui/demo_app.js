import { HtmlAudioAdapter, SimulationClockController } from '../audio/audio_sync.js';
import { InputManager, formatKeyCode } from './input_manager.js';
import { VenueSequenceController } from '../venue/sequence_controller.js';
import { BandRenderer } from '../venue/band_renderer.js';
import { DancerV009Renderer } from '../venue/dancer_v009_renderer.js';
import { VenueRenderer } from '../venue/venue_renderer.js';

const $ = (id) => document.getElementById(id);

function loadImage(url) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.decoding = 'async';
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error(`Error cargando imagen: ${url}`));
    img.src = url;
  });
}

function downloadJson(filename, data) {
  const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

class DemoWebApp {
  constructor() {
    this.variants = {};
    this.activeVariantKey = 'v2_composicion';
    this.config = null;
    this.musicalExcerpt = null;
    this.combatRules = null;
    this.combatManifest = null;
    this.images = new Map();
    this.assetErrors = [];
    this.ready = false;

    this.started = false;
    this.activeReviewCameraKey = null;
    this.seq = null;
    this.audio = null;
    this.clock = null;
    this.input = new InputManager();
    this.renderer = null;
  }

  async init() {
    const [cfgARes, cfgBRes, excerptRes, rulesRes, manRes, pivotsRes, cat7Res, align9Res] = await Promise.all([
      fetch('./data/venue_config.json'),
      fetch('./data/venue_config_v2.json'),
      fetch('./data/musical_excerpt_v001.json'),
      fetch('./data/rules_default.json'),
      fetch('./data/assets_manifest.json'),
      fetch('./assets/banda_despieces/pivotes_7_musicos_v004.json'),
      fetch('./assets/bailarina_v007/catalogo_v007.json'),
      fetch('./assets/bailarina_v009/alineacion_v009.json')
    ]);

    this.variants.v1_base = await cfgARes.json();
    this.variants.v2_composicion = await cfgBRes.json();
    this.musicalExcerpt = await excerptRes.json();
    this.combatRules = await rulesRes.json();
    this.combatManifest = await manRes.json();
    const pivotsBand = await pivotsRes.json();
    const cat7 = await cat7Res.json();
    const align9 = await align9Res.json();

    // Variant B + Modo Presentación as default primary view
    this.activeVariantKey = 'v2_composicion';
    this.config = this.variants[this.activeVariantKey];

    const urls = new Set([
      './assets/ring/01_fondo.png',
      ...this.config.ring.layers.map((l) => l.url),
      this.config.ring.bell.url,
      './assets/recinto_capas/02_publico_fila_trasera.png',
      './assets/recinto_capas/03_publico_fila_media.png',
      './assets/recinto_capas/04_piso_perspectiva.png',
      './assets/recinto_capas/05_siluetas_primer_termino_laterales.png',
      './assets/publico_ciclo/publico_01_reposo.png',
      './assets/publico_ciclo/publico_02_balanceo.png',
      './assets/publico_ciclo/publico_03_brazos_elevados.png',
      './assets/publico_ciclo/publico_04_celebracion.png',
      './assets/presentacion/05_cartel_round_base_v005.png',
      './assets/presentacion/05_round_digito_1_v005.png',
      './assets/presentacion/05_round_digito_2_v005.png',
      './assets/presentacion/05_round_digito_3_v005.png',
      ...BandRenderer.collectImageUrls(pivotsBand),
      ...DancerV009Renderer.collectImageUrls(cat7, align9)
    ]);

    for (const e of Object.values(this.combatManifest.presentation)) {
      if (e?.url) urls.add(e.url);
    }
    for (const v of Object.values(this.combatManifest.vfx)) {
      if (v?.sheet_url) urls.add(v.sheet_url);
    }
    for (const f of Object.values(this.combatManifest.fighters)) {
      for (const a of Object.values(f.actions)) {
        if (a?.sheet_url) urls.add(a.sheet_url);
      }
    }

    const list = Array.from(urls);
    let done = 0;
    const overlay = $('loadingOverlay');
    await Promise.all(
      list.map(async (u) => {
        try {
          const img = await loadImage(u);
          this.images.set(u, img);
        } catch (err) {
          this.assetErrors.push(err.message);
        } finally {
          done += 1;
          overlay.textContent = `Cargando The Sound Setters (${done}/${list.length})...`;
        }
      })
    );

    if (this.assetErrors.length > 0) {
      overlay.textContent = `Error cargando ${this.assetErrors.length} recursos.`;
      console.error('Asset errors:', this.assetErrors);
    } else {
      overlay.classList.add('hidden');
    }

    const bandRenderer = new BandRenderer(pivotsBand, this.images);
    const dancerRenderer = new DancerV009Renderer(cat7, align9, this.images);

    this.seq = new VenueSequenceController(this.config, this.combatRules, this.combatManifest);
    this.audio = new HtmlAudioAdapter(this.config.sequence.audio_wav_url);
    this.audio.setVolume(0.85);
    this.clock = new SimulationClockController({
      simHz: this.seq.simHz,
      prerollSec: 0.0,
      audioAdapter: this.audio
    });

    this.renderer = new VenueRenderer($('venueCanvas'), {
      venueConfig: this.config,
      combatManifest: this.combatManifest,
      imageMap: this.images,
      bandRenderer,
      dancerRenderer,
      musicalExcerpt: this.musicalExcerpt
    });
    this.renderer.directionMode = false;
    this.renderer.showGuides = false;

    this.input.attach();
    this._bindEvents();
    this._renderKeyLegend();
    this._renderKeybindEditor();
    this._syncModeUi();
    this._updateReadouts();

    document.addEventListener('visibilitychange', () => {
      if (this.clock.onVisibilityChange(document.hidden)) {
        this._updatePlayPauseButton();
        this._updateReadouts();
      }
    });

    this.ready = true;
    window.__DEMO_APP__ = this;

    // Render initial clean frame behind splash screen
    this.renderer.render(this.seq);
    requestAnimationFrame((t) => this._loop(t));
  }

  startMode(mode) {
    this.started = true;
    $('splashOverlay').classList.add('hidden');
    this.activeReviewCameraKey = null;
    this.seq.stopExcerptLoop();
    this.seq.reset(mode);
    this._syncTimelineBounds();
    this._syncModeUi();
    // Unlock audio strictly inside the user click handler
    this.clock.play(this.seq.getAudioSyncTick());
    this.clock.telemetry.lastNotice =
      mode === 'PLAY'
        ? 'Modo Jugar activo: Jackie (A/D, F, G, S) vs Ken (←/→, J, K, L).'
        : 'Demo automática en curso (Ring → Banda → Ring → Banda).';
    this._updatePlayPauseButton();
    this._renderNow();
  }

  selectVariant(variantKey) {
    if (!this.variants[variantKey]) return;
    this.activeVariantKey = variantKey;
    this.config = this.variants[variantKey];
    this.seq.setConfig(this.config);
    this.renderer.setConfig(this.config);
    $('btnVariantB').classList.toggle('primary', variantKey === 'v2_composicion');
    $('btnVariantA').classList.toggle('primary', variantKey === 'v1_base');
    this._renderNow();
  }

  setBandPerformanceMode(mode) {
    this.renderer.bandPerformanceMode = mode === 'legacy_osc' ? 'legacy_osc' : 'audio_v2';
    $('btnAnimAudio').classList.toggle('primary', this.renderer.bandPerformanceMode === 'audio_v2');
    $('btnAnimLegacy').classList.toggle('primary', this.renderer.bandPerformanceMode === 'legacy_osc');
    this._renderNow();
  }

  selectReviewCamera(camKey) {
    const cams = this.musicalExcerpt?.review_cameras;
    if (!cams || !cams[camKey]) return;
    this.started = true;
    $('splashOverlay').classList.add('hidden');
    this.seq.appMode = 'DEMO';
    this.activeReviewCameraKey = camKey;
    if (!this.seq.excerptLoop.active) {
      this.seq.startExcerptLoop(
        this.musicalExcerpt.excerpt_start_s,
        this.musicalExcerpt.excerpt_end_s,
        camKey,
        cams[camKey]
      );
      this._syncTimelineBounds();
      this.clock.play(this.seq.getAudioSyncTick());
    } else {
      this.seq.setReviewCamera(camKey, cams[camKey]);
    }
    this._syncModeUi();
    this._updatePlayPauseButton();
    this._renderNow();
  }

  _bindEvents() {
    // Splash screen buttons (explicit user click starts sound!)
    $('btnSplashPlay').addEventListener('click', () => this.startMode('PLAY'));
    $('btnSplashDemo').addEventListener('click', () => this.startMode('DEMO'));

    // Topbar mode buttons
    $('btnModePlay').addEventListener('click', () => this.startMode('PLAY'));
    $('btnModeDemo').addEventListener('click', () => this.startMode('DEMO'));

    // Restart
    $('btnReset').addEventListener('click', () => {
      if (this.seq.excerptLoop.active) {
        this.seq.seekExcerptToSec(this.seq.excerptLoop.startSec);
        this.clock.onSeek(this.seq.getAudioSyncTick());
        this.clock.telemetry.lastNotice = 'Tramo musical reiniciado a 38.40 s.';
      } else {
        const mode = this.seq.appMode;
        this.seq.reset(mode);
        this._syncTimelineBounds();
        this.clock.onSeek(0);
        if (this.started && !this.clock.playing) {
          this.clock.play(0);
        }
        this.clock.telemetry.lastNotice = mode === 'PLAY' ? 'Combate reiniciado.' : 'Demo reiniciada.';
      }
      this._syncModeUi();
      this._updatePlayPauseButton();
      this._renderNow();
    });

    // Audio volume & mute
    $('rngVolume').addEventListener('input', (e) => {
      const pct = Number(e.target.value);
      this.audio.setVolume(pct / 100);
      if (pct > 0 && this.audio.muted) {
        this.audio.setMuted(false);
        $('btnMute').textContent = '🔊';
      }
      $('lblVolume').textContent = `${pct}%`;
    });

    $('btnMute').addEventListener('click', () => {
      const next = !this.audio.muted;
      this.audio.setMuted(next);
      $('btnMute').textContent = next ? '🔇' : '🔊';
    });

    $('btnToggleDrawer').addEventListener('click', () => {
      $('optionsDrawer').classList.toggle('hidden');
    });

    // Play mode actions
    $('btnNextRound').addEventListener('click', () => {
      this.seq.startNextPlayRound();
      this._syncModeUi();
      this._renderNow();
    });

    const handleDownloadReplay = () => {
      const replay = this.seq.exportPlayReplay();
      downloadJson(`sound_setters_replay_r${this.seq.roundNumber}.json`, replay);
      this.clock.telemetry.lastNotice = `Replay exportado (${replay.total_ticks} ticks).`;
      this._updateReadouts();
    };
    $('btnDownloadReplay').addEventListener('click', handleDownloadReplay);
    $('btnDownloadReplaySide').addEventListener('click', handleDownloadReplay);

    $('btnDownloadConfig').addEventListener('click', () => {
      downloadJson('venue_config_demo_web.json', this.config);
      this.clock.telemetry.lastNotice = 'Configuración exportada en JSON.';
      this._updateReadouts();
    });

    // Demo transport & camera buttons
    $('btnPlayPause').addEventListener('click', () => {
      if (this.clock.playing) {
        this.clock.pause('Pausado.');
      } else {
        this.started = true;
        $('splashOverlay').classList.add('hidden');
        if (!this.seq.excerptLoop.active && this.seq.appMode === 'DEMO' && this.seq.tick >= this.seq.totalTicks) {
          this.seq.reset('DEMO');
        }
        this.clock.play(this.seq.getAudioSyncTick());
      }
      this._updatePlayPauseButton();
      this._updateReadouts();
    });

    $('btnCamAuto').addEventListener('click', () => {
      this.activeReviewCameraKey = null;
      this.seq.stopExcerptLoop();
      this.seq.setCameraPreset('AUTO');
      this._syncTimelineBounds();
      this._syncModeUi();
      this._renderNow();
    });

    $('btnCamRing').addEventListener('click', () => {
      this.activeReviewCameraKey = null;
      this.seq.stopExcerptLoop();
      this.seq.setCameraPreset('MANUAL_RING');
      this._syncTimelineBounds();
      this._syncModeUi();
      this._renderNow();
    });

    $('btnCamBand').addEventListener('click', () => {
      this.activeReviewCameraKey = null;
      this.seq.stopExcerptLoop();
      this.seq.setCameraPreset('MANUAL_BAND');
      this._syncTimelineBounds();
      this._syncModeUi();
      this._renderNow();
    });

    $('btnExcerptLoop').addEventListener('click', () => {
      if (this.seq.excerptLoop.active) {
        this.activeReviewCameraKey = null;
        this.seq.stopExcerptLoop();
        this.seq.reset('DEMO');
        this._syncTimelineBounds();
        this.clock.onSeek(0);
        this._syncModeUi();
        this._renderNow();
      } else {
        this.selectReviewCamera('BAND_GENERAL');
      }
    });

    $('btnRevYami').addEventListener('click', () => this.selectReviewCamera('REVIEW_YAMI'));
    $('btnRevRamiro').addEventListener('click', () => this.selectReviewCamera('REVIEW_RAMIRO'));

    $('seekTimeline').addEventListener('input', (e) => {
      const targetTick = Number(e.target.value);
      if (this.seq.excerptLoop.active) {
        this.seq.excerptLoop.tick = Math.max(
          this.seq.excerptLoop.startTick,
          Math.min(this.seq.excerptLoop.endTick, targetTick)
        );
      } else {
        this.seq.seekToTick(targetTick);
      }
      this.clock.onSeek(this.seq.getAudioSyncTick());
      this._renderNow();
    });

    // Options drawer controls
    $('btnVariantB').addEventListener('click', () => this.selectVariant('v2_composicion'));
    $('btnVariantA').addEventListener('click', () => this.selectVariant('v1_base'));
    $('btnAnimAudio').addEventListener('click', () => this.setBandPerformanceMode('audio_v2'));
    $('btnAnimLegacy').addEventListener('click', () => this.setBandPerformanceMode('legacy_osc'));

    $('chkGuides').addEventListener('change', (e) => {
      this.renderer.directionMode = e.target.checked;
      this.renderer.showGuides = e.target.checked;
      this._renderNow();
    });

    $('chkHud').addEventListener('change', (e) => {
      this.renderer.showHud = e.target.checked;
      this._renderNow();
    });

    $('btnStepBack').addEventListener('click', () => {
      this.clock.pause('Paso −1f @24fps.');
      if (this.seq.excerptLoop.active) {
        this.seq.excerptLoop.tick = Math.max(this.seq.excerptLoop.startTick, this.seq.excerptLoop.tick - 5);
      } else if (this.seq.appMode === 'DEMO') {
        this.seq.seekToTick(Math.max(0, this.seq.tick - 5));
      }
      this.clock.onSeek(this.seq.getAudioSyncTick());
      this._updatePlayPauseButton();
      this._renderNow();
    });

    $('btnStepFwd').addEventListener('click', () => {
      this.clock.pause('Paso +1f @24fps.');
      for (let i = 0; i < 5; i++) {
        if (!this.seq.excerptLoop.active && this.seq.appMode === 'DEMO' && this.seq.tick >= this.seq.totalTicks) break;
        this.seq.step(this.seq.appMode === 'PLAY' ? this.input.sampleInputs() : null);
      }
      this.clock.onSeek(this.seq.getAudioSyncTick());
      this._updatePlayPauseButton();
      this._renderNow();
    });

    $('selSpeed').addEventListener('change', (e) => {
      this.clock.setSpeed(Number(e.target.value));
    });

    $('btnResetKeys').addEventListener('click', () => {
      this.input.resetDefaults();
      this._renderKeyLegend();
      this._renderKeybindEditor();
    });
  }

  _syncModeUi() {
    const isPlay = this.seq.appMode === 'PLAY' && !this.seq.excerptLoop.active;
    $('btnModePlay').classList.toggle('primary', isPlay);
    $('btnModeDemo').classList.toggle('primary', !isPlay);
    $('playControlsBar').classList.toggle('hidden', !isPlay);
    $('demoControlsBar').classList.toggle('hidden', isPlay);

    $('btnNextRound').classList.toggle('hidden', !(isPlay && this.seq.combatFrozen));
    $('btnCamAuto').classList.toggle('primary', !this.seq.excerptLoop.active && this.seq.cameraOverrideMode === 'AUTO');
    $('btnCamRing').classList.toggle('primary', !this.seq.excerptLoop.active && this.seq.cameraOverrideMode === 'MANUAL_RING');
    $('btnCamBand').classList.toggle('primary', !this.seq.excerptLoop.active && this.seq.cameraOverrideMode === 'MANUAL_BAND');
    $('btnExcerptLoop').classList.toggle('primary', this.seq.excerptLoop.active);
    $('btnRevYami').classList.toggle('primary', this.activeReviewCameraKey === 'REVIEW_YAMI');
    $('btnRevRamiro').classList.toggle('primary', this.activeReviewCameraKey === 'REVIEW_RAMIRO');
  }

  _syncTimelineBounds() {
    const slider = $('seekTimeline');
    if (this.seq.excerptLoop.active) {
      slider.min = String(this.seq.excerptLoop.startTick);
      slider.max = String(this.seq.excerptLoop.endTick);
      slider.value = String(this.seq.excerptLoop.tick);
    } else {
      slider.min = '0';
      slider.max = String(this.seq.totalTicks);
      slider.value = String(Math.min(this.seq.totalTicks, this.seq.tick));
    }
  }

  _renderKeyLegend() {
    const b = this.input.bindings;
    $('kJLeft').textContent = formatKeyCode(b.JACKIE.left);
    $('kJRight').textContent = formatKeyCode(b.JACKIE.right);
    $('kJJab').textContent = formatKeyCode(b.JACKIE.jab);
    $('kJRecto').textContent = formatKeyCode(b.JACKIE.recto);
    $('kJBlock').textContent = formatKeyCode(b.JACKIE.block);

    $('kKLeft').textContent = formatKeyCode(b.KEN.left);
    $('kKRight').textContent = formatKeyCode(b.KEN.right);
    $('kKJab').textContent = formatKeyCode(b.KEN.jab);
    $('kKRecto').textContent = formatKeyCode(b.KEN.recto);
    $('kKBlock').textContent = formatKeyCode(b.KEN.block);
  }

  _renderKeybindEditor() {
    const box = $('keybindBox');
    box.innerHTML = '';
    const labels = [
      ['left', 'Izq.'],
      ['right', 'Der.'],
      ['jab', 'Jab'],
      ['recto', 'Recto'],
      ['block', 'Bloq.']
    ];
    for (const actor of ['JACKIE', 'KEN']) {
      const col = document.createElement('div');
      col.className = 'kb-col';
      col.innerHTML = `<h4>${actor === 'JACKIE' ? 'Jackie' : 'Ken'}</h4>`;
      for (const [act, lbl] of labels) {
        const row = document.createElement('div');
        row.className = 'kb-row';
        const span = document.createElement('span');
        span.textContent = lbl;
        const btn = document.createElement('button');
        btn.className = 'btn xs';
        btn.textContent = formatKeyCode(this.input.bindings[actor][act]);
        btn.addEventListener('click', () => {
          btn.textContent = '...';
          this.input.startRebind(actor, act, () => {
            this._renderKeyLegend();
            this._renderKeybindEditor();
          });
        });
        row.appendChild(span);
        row.appendChild(btn);
        col.appendChild(row);
      }
      box.appendChild(col);
    }
  }

  _updatePlayPauseButton() {
    $('btnPlayPause').textContent = this.clock.playing ? '⏸ Pausar' : '▶ Reproducir';
  }

  _renderNow() {
    this.renderer.render(this.seq);
    this._updateReadouts();
  }

  _updateReadouts() {
    $('lblTime').textContent = `${this.seq.getTimeSec().toFixed(2)} s`;
    $('lblStageMode').textContent = this.seq.excerptLoop.active
      ? 'Tramo musical 38.4–48.0 s'
      : this.seq.appMode === 'PLAY'
      ? `Combate R${this.seq.roundNumber}`
      : this.seq.stageMode;
    $('lblNotice').textContent = this.clock.telemetry.lastNotice;
    $('seekTimeline').value = this.seq.excerptLoop.active
      ? this.seq.excerptLoop.tick
      : Math.min(this.seq.totalTicks, this.seq.tick);
    $('btnNextRound').classList.toggle('hidden', !(this.seq.appMode === 'PLAY' && !this.seq.excerptLoop.active && this.seq.combatFrozen));
  }

  _loop(nowMs) {
    const ticks = this.clock.computeTicksForRenderFrame(nowMs, this.seq.getAudioSyncTick());
    let wrapped = false;
    for (let i = 0; i < ticks; i++) {
      if (!this.seq.excerptLoop.active && this.seq.appMode === 'DEMO' && this.seq.tick >= this.seq.totalTicks) {
        this.clock.pause('Fin de la demo (30.5 s). Pulsá Reiniciar para volver a verla.');
        this._updatePlayPauseButton();
        break;
      }
      const liveIn = this.seq.appMode === 'PLAY' && !this.seq.excerptLoop.active ? this.input.sampleInputs() : null;
      const res = this.seq.step(liveIn);
      if (res && res.wrapped) wrapped = true;
    }
    if (wrapped) {
      this.clock.onSeek(this.seq.getAudioSyncTick());
    }

    this.renderer.render(this.seq);
    this._updateReadouts();
    requestAnimationFrame((t) => this._loop(t));
  }
}

window.addEventListener('DOMContentLoaded', () => {
  const app = new DemoWebApp();
  app.init();
});
