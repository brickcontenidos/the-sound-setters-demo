import { CombatEngine, createNeutralInput } from '../sim/engine.js';
import {
  buildNormalizedInputTimeline,
  ReplayRecorder,
  ReplayInputStream
} from '../sim/replay.js';
import { evaluateCamera } from './camera25d.js';

/**
 * Unified Demo Web Controller (120 Hz deterministic clock):
 * Supports three modes using the exact existing CombatEngine & Venue cameras:
 *  - 'DEMO'    : Directed 2-round showcase (Ring -> Band -> Ring -> Band, 30.5 s)
 *  - 'PLAY'    : Live 2-player local keyboard combat in CAM_RING (+ replay recording + clean band celebration on round end)
 *  - 'EXCERPT' : WAV/MP3-synced musical review loop (38.40..48.00 s, Yami & Ramiro)
 */

const ROUND1_COMMANDS = [
  { actor: 'JACKIE', start_tick: 45, duration_ticks: 65, cmd: 'MOVE_FWD' },
  { actor: 'KEN', start_tick: 50, duration_ticks: 60, cmd: 'MOVE_FWD' },
  { actor: 'KEN', start_tick: 135, duration_ticks: 55, cmd: 'BLOCK_HIGH' },
  { actor: 'JACKIE', start_tick: 145, duration_ticks: 5, cmd: 'JAB' },
  { actor: 'KEN', start_tick: 230, duration_ticks: 5, cmd: 'JAB' },
  { actor: 'JACKIE', start_tick: 320, duration_ticks: 35, cmd: 'MOVE_FWD' },
  { actor: 'JACKIE', start_tick: 365, duration_ticks: 5, cmd: 'JAB' },
  { actor: 'JACKIE', start_tick: 445, duration_ticks: 24, cmd: 'MOVE_FWD' },
  { actor: 'JACKIE', start_tick: 472, duration_ticks: 5, cmd: 'RECTO' },
  { actor: 'KEN', start_tick: 565, duration_ticks: 22, cmd: 'MOVE_FWD' },
  { actor: 'JACKIE', start_tick: 585, duration_ticks: 45, cmd: 'BLOCK_HIGH' },
  { actor: 'KEN', start_tick: 595, duration_ticks: 5, cmd: 'JAB' },
  { actor: 'JACKIE', start_tick: 655, duration_ticks: 5, cmd: 'RECTO' }
];

const ROUND2_COMMANDS = [
  { actor: 'KEN', start_tick: 40, duration_ticks: 68, cmd: 'MOVE_FWD' },
  { actor: 'JACKIE', start_tick: 45, duration_ticks: 62, cmd: 'MOVE_FWD' },
  { actor: 'JACKIE', start_tick: 130, duration_ticks: 55, cmd: 'BLOCK_HIGH' },
  { actor: 'KEN', start_tick: 142, duration_ticks: 5, cmd: 'JAB' },
  { actor: 'JACKIE', start_tick: 235, duration_ticks: 5, cmd: 'JAB' },
  { actor: 'KEN', start_tick: 315, duration_ticks: 30, cmd: 'MOVE_FWD' },
  { actor: 'KEN', start_tick: 352, duration_ticks: 5, cmd: 'JAB' },
  { actor: 'KEN', start_tick: 430, duration_ticks: 28, cmd: 'MOVE_FWD' },
  { actor: 'KEN', start_tick: 462, duration_ticks: 5, cmd: 'RECTO' },
  { actor: 'JACKIE', start_tick: 555, duration_ticks: 30, cmd: 'MOVE_BACK' },
  { actor: 'KEN', start_tick: 565, duration_ticks: 58, cmd: 'MOVE_FWD' },
  { actor: 'KEN', start_tick: 632, duration_ticks: 5, cmd: 'JAB' },
  { actor: 'KEN', start_tick: 675, duration_ticks: 5, cmd: 'RECTO' }
];

function makeRoundStream(commands, totalTicks = 800) {
  const replay = {
    total_ticks: totalTicks,
    command_blocks: commands,
    input_events: []
  };
  replay.input_events = buildNormalizedInputTimeline(replay);
  return new ReplayInputStream(replay);
}

export class VenueSequenceController {
  constructor(venueConfig, combatRules, combatManifest) {
    this.config = venueConfig;
    this.combatRules = JSON.parse(JSON.stringify(combatRules));
    this.combatRules.presentation.preroll_s = 0.0;
    this.combatManifest = combatManifest;

    this.engine = new CombatEngine(this.combatRules, { seed: 196608 });
    this.appMode = 'DEMO'; // 'DEMO' | 'PLAY'
    this.reset();
  }

  setConfig(newConfig) {
    this.config = newConfig;
  }

  get simHz() {
    return this.config.sequence.sim_hz || 120;
  }

  get totalTicks() {
    return Math.round((this.config.sequence.total_duration_s || 30.5) * this.simHz);
  }

  reset(mode = null) {
    if (mode) this.appMode = mode;
    this.tick = 0;
    this.roundNumber = 1;
    this.stageMode = this.appMode === 'PLAY' ? 'PLAY_FIGHT' : 'ROUND_1_FIGHT';
    this.roundEndWinner = null;
    this.roundEndTitle = null;
    this.roundEndWinnerLabel = null;
    this.roundEndBannerAlpha = 0.0;
    this.nextRoundBannerText = 'ROUND 1';
    this.combatFrozen = false;
    this.playRoundEndTick = null;

    this.firedRoundEvents = new Set();
    this.eventLog = [];

    // Playable replay recording (sparse events + deterministic checkpoints)
    this.recorder = new ReplayRecorder({
      rules: this.combatRules,
      manifestVersion: this.combatManifest?.manifest_version || 'assets_proto_0.1.0',
      seed: 196608,
      name: `demo_web_v001_round${this.roundNumber}`
    });

    // Camera control
    this.cameraOverrideMode = 'AUTO';
    this.cameraU = 0.0;
    this.bandPushU = 0.0;
    this.customCamera = null;
    this.manualTransitionTarget = null;
    this.hudAlpha = 1.0;

    // Musical excerpt loop state
    this.excerptLoop = {
      active: false,
      startSec: 38.40,
      endSec: 48.00,
      startTick: Math.round(38.40 * this.simHz),
      endTick: Math.round(48.00 * this.simHz),
      tick: Math.round(38.40 * this.simHz)
    };

    // Round combat streams (DEMO mode)
    this.roundTick = 0;
    this.round1Stream = makeRoundStream(ROUND1_COMMANDS);
    this.round2Stream = makeRoundStream(ROUND2_COMMANDS);
    this.engine.reset({ rules: this.combatRules, seed: 196608 });
  }

  startNextPlayRound() {
    if (this.appMode !== 'PLAY') return;
    this.roundNumber += 1;
    this.roundTick = 0;
    this.combatFrozen = false;
    this.playRoundEndTick = null;
    this.roundEndWinner = null;
    this.roundEndTitle = null;
    this.roundEndWinnerLabel = null;
    this.roundEndBannerAlpha = 0.0;
    this.nextRoundBannerText = `ROUND ${this.roundNumber}`;
    this.stageMode = 'PLAY_FIGHT';
    this.customCamera = null;
    this.cameraOverrideMode = 'AUTO';
    this.cameraU = 0.0;
    this.bandPushU = 0.0;
    this.engine.reset({ rules: this.combatRules, seed: 196608 + this.roundNumber });
    this.recorder.reset({
      rules: this.combatRules,
      manifestVersion: this.combatManifest?.manifest_version || 'assets_proto_0.1.0',
      seed: 196608 + this.roundNumber,
      name: `demo_web_v001_round${this.roundNumber}`
    });
    this._updateHudAlpha();
  }

  exportPlayReplay() {
    return this.recorder.finalize(this.engine, 240);
  }

  getTimeSec() {
    return this.excerptLoop.active ? this.excerptLoop.tick / this.simHz : this.tick / this.simHz;
  }

  getSongTimeSec() {
    return this.getTimeSec();
  }

  getAudioSyncTick() {
    return this.excerptLoop.active ? this.excerptLoop.tick : this.tick;
  }

  getVideoFrame24fps() {
    return Math.floor(this.getAudioSyncTick() / 5);
  }

  getActiveCamera() {
    if (this.cameraOverrideMode === 'CUSTOM_REVIEW' && this.customCamera) {
      return {
        x: this.customCamera.x,
        y: this.customCamera.y,
        z: this.customCamera.z,
        focal: this.customCamera.focal,
        horizonY: this.customCamera.horizon_y ?? this.config.viewport.horizon_y,
        u: 1.0,
        bandPushU: 0.0,
        reviewKey: this.customCamera.key || 'CUSTOM_REVIEW',
        reviewLabel: this.customCamera.label || 'Encuadre Revisión',
        hideForegroundSilhouettes: Boolean(this.customCamera.hideForegroundSilhouettes)
      };
    }
    return evaluateCamera(this.config, this.cameraU, this.bandPushU);
  }

  setReviewCamera(camKey, camObj) {
    if (!camObj) {
      this.customCamera = null;
      this.cameraOverrideMode = 'AUTO';
      this._updateHudAlpha();
      return;
    }
    this.customCamera = {
      ...camObj,
      key: camKey,
      hideForegroundSilhouettes: camKey === 'REVIEW_YAMI' || camKey === 'REVIEW_RAMIRO'
    };
    this.cameraOverrideMode = 'CUSTOM_REVIEW';
    this.manualTransitionTarget = null;
    this.cameraU = 1.0;
    this.bandPushU = 0.0;
    this._updateHudAlpha();
  }

  startExcerptLoop(startSec = 38.40, endSec = 48.00, reviewKey = null, reviewCam = null) {
    this.excerptLoop.active = true;
    this.excerptLoop.startSec = startSec;
    this.excerptLoop.endSec = endSec;
    this.excerptLoop.startTick = Math.round(startSec * this.simHz);
    this.excerptLoop.endTick = Math.round(endSec * this.simHz);
    this.excerptLoop.tick = this.excerptLoop.startTick;
    this.stageMode = 'BAND_EXCERPT_LOOP';
    this.roundEndBannerAlpha = 0.0;
    this.nextRoundBannerText = null;
    if (reviewCam) {
      this.setReviewCamera(reviewKey || 'BAND_GENERAL', reviewCam);
    } else if (this.cameraOverrideMode !== 'CUSTOM_REVIEW') {
      this.setCameraPreset('MANUAL_BAND');
    }
    this.hudAlpha = 0.0;
  }

  stopExcerptLoop() {
    this.excerptLoop.active = false;
    this.customCamera = null;
    this.cameraOverrideMode = 'AUTO';
    this._updateHudAlpha();
  }

  seekExcerptToSec(sec) {
    if (!this.excerptLoop.active) return;
    const clamped = Math.max(this.excerptLoop.startSec, Math.min(this.excerptLoop.endSec, sec));
    this.excerptLoop.tick = Math.round(clamped * this.simHz);
  }

  setCameraPreset(mode, scrubU = null) {
    this.customCamera = null;
    this.cameraOverrideMode = mode;
    this.manualTransitionTarget = null;
    if (mode === 'MANUAL_RING') {
      this.cameraU = 0.0;
      this.bandPushU = 0.0;
    } else if (mode === 'MANUAL_BAND') {
      this.cameraU = 1.0;
      this.bandPushU = 0.0;
    } else if (mode === 'MANUAL_BAND_CLOSE') {
      this.cameraU = 1.0;
      this.bandPushU = 1.0;
    } else if (mode === 'MANUAL_SCRUB' && scrubU !== null) {
      this.cameraU = Math.max(0, Math.min(1, scrubU));
      this.bandPushU = 0.0;
    }
    this._updateHudAlpha();
  }

  triggerSmoothCameraTo(targetU) {
    this.customCamera = null;
    this.cameraOverrideMode = 'MANUAL_TRANSITION';
    this.manualTransitionTarget = targetU >= 0.5 ? 1.0 : 0.0;
    if (targetU < 0.5) this.bandPushU = 0.0;
  }

  triggerManualRoundEnd(winner) {
    const key = `MANUAL_ROUND_${this.roundNumber}_END`;
    if (this.firedRoundEvents.has(key) || this.firedRoundEvents.has(`AUTO_ROUND_${this.roundNumber}_END`)) {
      return false;
    }
    this.firedRoundEvents.add(key);
    this._enterRoundResult(winner, `MANUAL_ROUND_${this.roundNumber}`);
    if (this.appMode === 'PLAY') {
      this.playRoundEndTick = this.tick;
      this.stageMode = 'PLAY_RESULT';
    } else {
      this.roundEndBannerAlpha = 1.0;
      this.triggerSmoothCameraTo(1.0);
    }
    return true;
  }

  _enterRoundResult(winner, sourceTag) {
    this.combatFrozen = true;
    this.roundEndWinner = winner;
    this.nextRoundBannerText = null;
    const winnerFull = winner === 'JACKIE' ? 'JACKIE OPEL' : 'KEN BOOTHE';
    this.roundEndTitle = `FIN DEL ROUND ${this.roundNumber}`;
    this.roundEndWinnerLabel = `GANA ${winnerFull}`;
    this.roundEndBannerAlpha = 1.0;

    // Coherent upright poses (never fake knockdown by rotating guardia)
    this.engine.state.vfx = [];
    const loser = winner === 'JACKIE' ? 'KEN' : 'JACKIE';
    this.engine.state.fighters[winner].action = 'guardia_viva';
    this.engine.state.fighters[winner].frameIndex = 0;
    this.engine.state.fighters[loser].action = 'reaccion_golpe';
    this.engine.state.fighters[loser].frameIndex = 2;

    this.eventLog.push({
      tick: this.tick,
      timeSec: Number(this.getTimeSec().toFixed(3)),
      type: 'ROUND_END',
      round: this.roundNumber,
      winner,
      source: sourceTag,
      preservedState: {
        jackieX: Math.round(this.engine.state.fighters.JACKIE.xSub / 100),
        kenX: Math.round(this.engine.state.fighters.KEN.xSub / 100),
        jackieHp: this.engine.state.fighters.JACKIE.hp,
        kenHp: this.engine.state.fighters.KEN.hp
      }
    });
  }

  _startRound2() {
    if (this.firedRoundEvents.has('ROUND_2_START')) return;
    this.firedRoundEvents.add('ROUND_2_START');
    this.roundNumber = 2;
    this.roundTick = 0;
    this.combatFrozen = false;
    this.roundEndWinner = null;
    this.roundEndTitle = null;
    this.roundEndWinnerLabel = null;
    this.roundEndBannerAlpha = 0.0;
    this.nextRoundBannerText = 'ROUND 2';
    this.engine.reset({ rules: this.combatRules, seed: 196609 });
    this.round2Stream.reset();
    this.eventLog.push({
      tick: this.tick,
      timeSec: Number(this.getTimeSec().toFixed(3)),
      type: 'ROUND_START',
      round: 2
    });
  }

  _updateHudAlpha() {
    this.hudAlpha = Math.max(0, Math.min(1, 1 - this.cameraU * 1.45));
  }

  /**
   * Advance 1 deterministic tick (1/120 s).
   * Optional `liveInputs` used when `appMode === 'PLAY'`.
   */
  step(liveInputs = null) {
    if (this.excerptLoop.active) {
      this.excerptLoop.tick += 1;
      let wrapped = false;
      if (this.excerptLoop.tick >= this.excerptLoop.endTick) {
        this.excerptLoop.tick = this.excerptLoop.startTick;
        wrapped = true;
      }
      this.stageMode = 'BAND_EXCERPT_LOOP';
      this.roundEndBannerAlpha = 0.0;
      this.nextRoundBannerText = null;
      this.hudAlpha = 0.0;
      return { wrapped };
    }

    this.tick += 1;
    const transDur = Math.max(0.4, this.config.cameras.transition?.duration_s || 2.0);

    // PLAY MODE: Live 2-player local combat using the combat engine
    if (this.appMode === 'PLAY') {
      if (!this.combatFrozen) {
        this.stageMode = 'PLAY_FIGHT';
        this.roundTick += 1;
        this.nextRoundBannerText = this.roundTick < 130 ? `ROUND ${this.roundNumber}` : null;
        this.roundEndBannerAlpha = 0.0;
        if (this.cameraOverrideMode === 'AUTO') {
          this.cameraU = 0.0;
          this.bandPushU = 0.0;
        }
        const frameIn = liveInputs || {
          JACKIE: createNeutralInput(),
          KEN: createNeutralInput()
        };
        this.recorder.recordTickInputs(this.roundTick, frameIn);
        this.engine.step(frameIn);

        const jHp = this.engine.state.fighters.JACKIE.hp;
        const kHp = this.engine.state.fighters.KEN.hp;
        if (jHp <= 0 || kHp <= 0) {
          const winner = kHp <= 0 ? 'JACKIE' : 'KEN';
          this.firedRoundEvents.add(`AUTO_ROUND_${this.roundNumber}_END`);
          this._enterRoundResult(winner, `KO_ROUND_${this.roundNumber}`);
          this.playRoundEndTick = this.tick;
          this.stageMode = 'PLAY_RESULT';
        }
      } else if (this.playRoundEndTick !== null) {
        // Show result briefly on ring -> fade out -> smooth camera to band celebration
        const dtEnd = (this.tick - this.playRoundEndTick) / this.simHz;
        if (dtEnd < 1.1) {
          this.stageMode = 'PLAY_RESULT';
          this.roundEndBannerAlpha = dtEnd < 0.8 ? 1.0 : Math.max(0, (1.1 - dtEnd) / 0.3);
          if (this.cameraOverrideMode === 'AUTO') {
            this.cameraU = 0.0;
            this.bandPushU = 0.0;
          }
        } else if (dtEnd < 1.2 + transDur) {
          this.stageMode = 'PLAY_TO_BAND';
          this.roundEndBannerAlpha = 0.0;
          if (this.cameraOverrideMode === 'AUTO') {
            this.cameraU = Math.min(1, (dtEnd - 1.2) / transDur);
            this.bandPushU = 0.0;
          }
        } else {
          this.stageMode = 'BAND_1';
          this.roundEndBannerAlpha = 0.0;
          if (this.cameraOverrideMode === 'AUTO') {
            this.cameraU = 1.0;
            this.bandPushU = Math.min(1, Math.max(0, (dtEnd - (1.2 + transDur) - 0.7) / 1.6));
          }
        }
      }

      this._stepManualTransition(transDur);
      this._updateHudAlpha();
      return { wrapped: false };
    }

    // DEMO MODE: Directed 2-round venue sequence (A -> G)
    const t = this.getTimeSec();
    const tR1End = 6.0;
    const tR1BannerFadeEnd = 7.1;
    const tToBand1Start = 7.2;
    const tToBand1End = tToBand1Start + transDur;
    const tToRing2Start = 14.4;
    const tToRing2End = tToRing2Start + transDur;
    const tR2Start = 16.8;
    const tR2End = 22.4;
    const tR2BannerFadeEnd = 23.5;
    const tToBand2Start = 23.6;
    const tToBand2End = tToBand2Start + transDur;

    const evalBannerAlpha = (tStart, tEnd) => {
      if (t < tStart || t >= tEnd) return 0.0;
      const fadeIn = 0.14;
      const fadeOut = 0.30;
      if (t < tStart + fadeIn) return (t - tStart) / fadeIn;
      if (t > tEnd - fadeOut) return Math.max(0, (tEnd - t) / fadeOut);
      return 1.0;
    };

    const evalBandPush = (tStayStart, tStayEnd, easeOutBeforeReturn) => {
      const elapsed = t - tStayStart;
      if (elapsed < 0.75) return 0.0;
      if (elapsed < 2.35) return (elapsed - 0.75) / 1.6;
      if (easeOutBeforeReturn) {
        const rem = tStayEnd - t;
        if (rem < 0.95) return Math.max(0, rem / 0.95);
      }
      return 1.0;
    };

    if (t < tR1End) {
      this.stageMode = 'ROUND_1_FIGHT';
      this.nextRoundBannerText = t < 1.2 ? 'ROUND 1' : null;
      this.roundEndBannerAlpha = 0.0;
      if (this.cameraOverrideMode === 'AUTO') {
        this.cameraU = 0.0;
        this.bandPushU = 0.0;
      }
      if (!this.combatFrozen) {
        this.roundTick += 1;
        this.engine.step(this.round1Stream.getInputsForTick(this.roundTick));
      }
    } else if (t < tToBand1Start) {
      this.stageMode = 'ROUND_1_RESULT';
      if (!this.firedRoundEvents.has('AUTO_ROUND_1_END') && !this.firedRoundEvents.has('MANUAL_ROUND_1_END')) {
        this.firedRoundEvents.add('AUTO_ROUND_1_END');
        this._enterRoundResult('JACKIE', 'AUTO_ROUND_1');
      }
      this.roundEndBannerAlpha = evalBannerAlpha(tR1End, tR1BannerFadeEnd);
      if (this.cameraOverrideMode === 'AUTO') {
        this.cameraU = 0.0;
        this.bandPushU = 0.0;
      }
    } else if (t < tToBand1End) {
      this.stageMode = 'TO_BAND_1';
      this.roundEndBannerAlpha = 0.0;
      if (this.cameraOverrideMode === 'AUTO') {
        this.cameraU = (t - tToBand1Start) / transDur;
        this.bandPushU = 0.0;
      }
    } else if (t < tToRing2Start) {
      this.stageMode = 'BAND_1';
      this.roundEndBannerAlpha = 0.0;
      if (this.cameraOverrideMode === 'AUTO') {
        this.cameraU = 1.0;
        this.bandPushU = evalBandPush(tToBand1End, tToRing2Start, true);
      }
    } else if (t < tToRing2End) {
      this.stageMode = 'TO_RING_2';
      this.roundEndBannerAlpha = 0.0;
      if (this.cameraOverrideMode === 'AUTO') {
        this.cameraU = 1.0 - (t - tToRing2Start) / transDur;
        this.bandPushU = 0.0;
      }
    } else if (t < tR2Start) {
      this.stageMode = 'ROUND_2_BANNER';
      this.roundEndBannerAlpha = 0.0;
      if (this.cameraOverrideMode === 'AUTO') {
        this.cameraU = 0.0;
        this.bandPushU = 0.0;
      }
      this._startRound2();
    } else if (t < tR2End) {
      this.stageMode = 'ROUND_2_FIGHT';
      this._startRound2();
      this.nextRoundBannerText = t < tR2Start + 0.9 ? 'ROUND 2' : null;
      this.roundEndBannerAlpha = 0.0;
      if (this.cameraOverrideMode === 'AUTO') {
        this.cameraU = 0.0;
        this.bandPushU = 0.0;
      }
      if (!this.combatFrozen) {
        this.roundTick += 1;
        this.engine.step(this.round2Stream.getInputsForTick(this.roundTick));
      }
    } else if (t < tToBand2Start) {
      this.stageMode = 'ROUND_2_RESULT';
      if (!this.firedRoundEvents.has('AUTO_ROUND_2_END') && !this.firedRoundEvents.has('MANUAL_ROUND_2_END')) {
        this.firedRoundEvents.add('AUTO_ROUND_2_END');
        this._enterRoundResult('KEN', 'AUTO_ROUND_2');
      }
      this.roundEndBannerAlpha = evalBannerAlpha(tR2End, tR2BannerFadeEnd);
      if (this.cameraOverrideMode === 'AUTO') {
        this.cameraU = 0.0;
        this.bandPushU = 0.0;
      }
    } else if (t < tToBand2End) {
      this.stageMode = 'TO_BAND_2';
      this.roundEndBannerAlpha = 0.0;
      if (this.cameraOverrideMode === 'AUTO') {
        this.cameraU = (t - tToBand2Start) / transDur;
        this.bandPushU = 0.0;
      }
    } else {
      this.stageMode = 'BAND_2';
      this.roundEndBannerAlpha = 0.0;
      if (this.cameraOverrideMode === 'AUTO') {
        this.cameraU = 1.0;
        this.bandPushU = evalBandPush(tToBand2End, this.totalTicks / this.simHz, false);
      }
    }

    this._stepManualTransition(transDur);
    this._updateHudAlpha();
    return { wrapped: false };
  }

  _stepManualTransition(transDur) {
    if (this.cameraOverrideMode === 'MANUAL_TRANSITION' && this.manualTransitionTarget !== null) {
      const stepDelta = 1 / (transDur * this.simHz);
      if (this.cameraU < this.manualTransitionTarget) {
        this.cameraU = Math.min(this.manualTransitionTarget, this.cameraU + stepDelta);
      } else if (this.cameraU > this.manualTransitionTarget) {
        this.cameraU = Math.max(this.manualTransitionTarget, this.cameraU - stepDelta);
      }
      if (this.cameraU > 0.05) {
        this.roundEndBannerAlpha = Math.max(0, 1 - (this.cameraU - 0.05) / 0.15);
      }
    }
  }

  seekToTick(targetTick) {
    if (this.appMode !== 'DEMO') return;
    const clamped = Math.max(0, Math.min(this.totalTicks, Math.round(targetTick)));
    const savedOverride = this.cameraOverrideMode;
    const savedU = this.cameraU;
    this.reset('DEMO');
    for (let i = 0; i < clamped; i++) {
      this.step();
    }
    if (savedOverride !== 'AUTO') {
      this.cameraOverrideMode = savedOverride;
      this.cameraU = savedU;
      this._updateHudAlpha();
    }
  }
}
