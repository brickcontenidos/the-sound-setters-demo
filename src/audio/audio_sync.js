/**
 * Explicit dual-clock synchronization controller:
 *  - presentationTimeSec: total timeline time starting at 0.000 s (includes preroll_s)
 *  - songTimeSec: presentationTimeSec - preroll_s (WAV begins at sample 0 when songTimeSec === 0)
 *
 * Policies implemented explicitly:
 *  1. Window hidden (`onVisibilityChange(true)`): auto-pauses both simulation and WAV audio,
 *     preventing background drift or tick bursts when returning to the tab.
 *  2. Lag / frame drops (`dt > maxFrameDtSec`): clamps per-frame dt and caps ticks per render
 *     (`maxTicksPerRender`), incrementing telemetry counters (`lagClampCount`).
 *  3. Audio drift (`songTime >= 0` at 1.0x):
 *     - |drift| <= 25 ms: normal simulation cadence.
 *     - 25 ms < |drift| <= 120 ms: soft catch-up via extra simulation ticks (within cap).
 *     - |drift| > 120 ms: hard audio resync (`audio.seek(simSongTime)`) + logged `resyncCount`.
 */

export const SYNC_POLICY = {
  MAX_FRAME_DT_SEC: 0.1,
  MAX_TICKS_PER_RENDER: 12,
  SOFT_DRIFT_THRESHOLD_SEC: 0.025,
  HARD_DRIFT_THRESHOLD_SEC: 0.12
};

export class HtmlAudioAdapter {
  constructor(url) {
    this.url = url;
    this.el = new Audio(url);
    this.el.preload = 'auto';
    this.loaded = false;
    this.error = null;
    this.muted = false;
    this.volume = 0.85;
    this.el.volume = 0.85;
    this.autoplayBlocked = false;
    this.el.addEventListener('canplaythrough', () => {
      this.loaded = true;
    });
    this.el.addEventListener('loadedmetadata', () => {
      this.loaded = true;
    });
    this.el.addEventListener('error', () => {
      this.error = 'Error al cargar el archivo WAV.';
    });
  }

  get currentTime() {
    return this.el.currentTime || 0;
  }

  get duration() {
    return Number.isFinite(this.el.duration) ? this.el.duration : 246.0;
  }

  get paused() {
    return this.el.paused;
  }

  setMuted(muted) {
    this.muted = Boolean(muted);
    this.el.muted = this.muted;
  }

  setVolume(vol) {
    const clamped = Math.max(0, Math.min(1, Number(vol)));
    this.volume = clamped;
    this.el.volume = clamped;
  }

  setPlaybackRate(rate) {
    const safeRate = Math.max(0.25, Math.min(2.0, rate));
    if (Math.abs(this.el.playbackRate - safeRate) > 0.001) {
      this.el.playbackRate = safeRate;
    }
  }

  seek(timeSec) {
    const clamped = Math.max(0, Math.min(this.duration, timeSec));
    if (Math.abs((this.el.currentTime || 0) - clamped) > 0.002) {
      try {
        this.el.currentTime = clamped;
      } catch (_) {
        // Ignore seek before metadata ready
      }
    }
  }

  async play() {
    if (this.el.paused) {
      try {
        await this.el.play();
        this.autoplayBlocked = false;
      } catch (_) {
        this.autoplayBlocked = true;
      }
    }
  }

  pause() {
    if (!this.el.paused) {
      this.el.pause();
    }
  }
}

export class SimulationClockController {
  constructor({ simHz = 120, prerollSec = 3.0, audioAdapter = null } = {}) {
    this.simHz = simHz;
    this.fixedDt = 1 / simHz;
    this.prerollSec = prerollSec;
    this.audio = audioAdapter;

    this.playing = false;
    this.speed = 1.0; // 1.0, 0.5, 0.25
    this.accumulatorSec = 0;
    this.lastFrameMs = null;

    this.telemetry = {
      driftMs: 0,
      maxAbsDriftMs: 0,
      resyncCount: 0,
      lagClampCount: 0,
      autoPauseHiddenCount: 0,
      lastNotice: 'Listo.'
    };
  }

  setPrerollSec(sec) {
    this.prerollSec = Math.max(0, Number(sec) || 0);
  }

  setSpeed(speed) {
    this.speed = Math.max(0.25, Math.min(1.0, Number(speed) || 1.0));
    if (this.audio) {
      this.audio.setPlaybackRate(this.speed);
    }
  }

  resetTelemetry() {
    this.telemetry = {
      driftMs: 0,
      maxAbsDriftMs: 0,
      resyncCount: 0,
      lagClampCount: 0,
      autoPauseHiddenCount: 0,
      lastNotice: 'Reiniciado.'
    };
    this.accumulatorSec = 0;
    this.lastFrameMs = null;
  }

  play(currentSimTick) {
    this.playing = true;
    this.lastFrameMs = null;
    this.telemetry.lastNotice = 'En reproducción.';
    this._syncAudioToTick(currentSimTick, true);
  }

  pause(reason = 'Pausado.') {
    this.playing = false;
    this.lastFrameMs = null;
    this.accumulatorSec = 0;
    this.telemetry.lastNotice = reason;
    if (this.audio) {
      this.audio.pause();
    }
  }

  /**
   * Explicit policy when browser tab/window is hidden:
   * auto-pause simulation and WAV to prevent background drift or tick spikes.
   */
  onVisibilityChange(isHidden) {
    if (isHidden && this.playing) {
      this.telemetry.autoPauseHiddenCount += 1;
      this.pause('Pausado automáticamente al ocultar la ventana (política anti-deriva).');
      return true;
    }
    return false;
  }

  onSeek(targetSimTick) {
    this.accumulatorSec = 0;
    this.lastFrameMs = null;
    this._syncAudioToTick(targetSimTick, this.playing);
  }

  _syncAudioToTick(simTick, shouldPlay) {
    if (!this.audio) return;
    const songTime = simTick / this.simHz - this.prerollSec;
    this.audio.setPlaybackRate(this.speed);
    if (songTime < 0) {
      this.audio.pause();
      this.audio.seek(0);
    } else {
      this.audio.seek(songTime);
      if (shouldPlay) {
        this.audio.play();
      } else {
        this.audio.pause();
      }
    }
  }

  /**
   * Computes how many fixed 120 Hz simulation ticks to advance for this render frame.
   * Independent of display refresh rate (24, 30, 60, 75, 144 Hz, or variable).
   */
  computeTicksForRenderFrame(nowMs, currentSimTick) {
    if (!this.playing) {
      this.lastFrameMs = nowMs;
      return 0;
    }

    if (this.lastFrameMs === null) {
      this.lastFrameMs = nowMs;
      this._syncAudioToTick(currentSimTick, true);
      return 0;
    }

    let rawDtSec = (nowMs - this.lastFrameMs) / 1000;
    this.lastFrameMs = nowMs;

    if (rawDtSec < 0) rawDtSec = 0;
    if (rawDtSec > SYNC_POLICY.MAX_FRAME_DT_SEC) {
      rawDtSec = SYNC_POLICY.MAX_FRAME_DT_SEC;
      this.telemetry.lagClampCount += 1;
      this.telemetry.lastNotice = `Retraso detectado (>100 ms): delta acotado para evitar saltos.`;
    }

    this.accumulatorSec += rawDtSec * this.speed;
    let ticksToRun = Math.floor(this.accumulatorSec / this.fixedDt);
    this.accumulatorSec -= ticksToRun * this.fixedDt;

    // Audio sync supervision once past preroll
    if (this.audio) {
      const projectedSimSongSec = (currentSimTick + ticksToRun) / this.simHz - this.prerollSec;
      const prevSimSongSec = currentSimTick / this.simHz - this.prerollSec;

      if (prevSimSongSec < 0 && projectedSimSongSec >= 0) {
        // Exact preroll -> song boundary: start WAV cleanly from sample 0
        this.audio.setPlaybackRate(this.speed);
        this.audio.seek(Math.max(0, projectedSimSongSec));
        this.audio.play();
      } else if (projectedSimSongSec >= 0) {
        if (this.audio.paused) {
          if (!this.audio.autoplayBlocked) {
            this.audio.seek(projectedSimSongSec);
            this.audio.play();
          } else {
            this.telemetry.lastNotice = 'Audio WAV bloqueado por autoplay del navegador: pulsá Reproducir.';
          }
        } else {
          const audioTime = this.audio.currentTime;
          const driftSec = audioTime - projectedSimSongSec;
          const driftMs = Math.round(driftSec * 1000);
          this.telemetry.driftMs = driftMs;
          if (Math.abs(driftMs) > this.telemetry.maxAbsDriftMs) {
            this.telemetry.maxAbsDriftMs = Math.abs(driftMs);
          }

          if (Math.abs(driftSec) > SYNC_POLICY.HARD_DRIFT_THRESHOLD_SEC) {
            // Hard resync audio to deterministic simulation timeline
            this.audio.seek(projectedSimSongSec);
            this.telemetry.resyncCount += 1;
            this.telemetry.lastNotice = `Resync duro de audio aplicado (deriva ${driftMs} ms).`;
          } else if (driftSec > SYNC_POLICY.SOFT_DRIFT_THRESHOLD_SEC) {
            // Soft catch-up: run extra ticks to match audio clock
            const extra = Math.min(4, Math.floor(driftSec / this.fixedDt));
            ticksToRun += extra;
          } else if (driftSec < -SYNC_POLICY.SOFT_DRIFT_THRESHOLD_SEC && ticksToRun > 0) {
            // Audio slightly behind simulation: hold 1 tick to converge smoothly
            ticksToRun = Math.max(0, ticksToRun - 1);
          }
        }
      } else {
        this.telemetry.driftMs = 0;
      }
    }

    if (ticksToRun > SYNC_POLICY.MAX_TICKS_PER_RENDER) {
      ticksToRun = SYNC_POLICY.MAX_TICKS_PER_RENDER;
      this.telemetry.lagClampCount += 1;
    }

    return ticksToRun;
  }
}
