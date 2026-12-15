import { CombatEngine, createNeutralInput } from './engine.js';
import { canonicalStateExtract, hashSimulationState } from './hash.js';

export const REPLAY_SCHEMA_VERSION = '1.0.0';

function clonePlain(obj) {
  return JSON.parse(JSON.stringify(obj));
}

function inputsEqual(a, b) {
  return (
    (a?.move || 0) === (b?.move || 0) &&
    Boolean(a?.jab) === Boolean(b?.jab) &&
    Boolean(a?.recto) === Boolean(b?.recto) &&
    Boolean(a?.block) === Boolean(b?.block)
  );
}

/**
 * Records sparse per-tick input transitions + full metadata required for
 * deterministic replay reproduction.
 */
export class ReplayRecorder {
  constructor({ rules, manifestVersion, seed, initialState, name = 'combate_grabado' }) {
    this.reset({ rules, manifestVersion, seed, initialState, name });
  }

  reset({ rules, manifestVersion, seed, initialState, name = 'combate_grabado' }) {
    this.replay = {
      schema_version: REPLAY_SCHEMA_VERSION,
      name,
      created_at_iso: new Date().toISOString(),
      ruleset_version: rules.ruleset_version,
      assets_manifest_version: manifestVersion,
      seed,
      sim_hz: rules.sim_hz,
      video_fps: rules.video_fps,
      presentation: {
        preroll_s: rules.presentation.preroll_s,
        audio_wav_workspace_path: rules.presentation.audio_wav_workspace_path,
        markers_provisional: clonePlain(rules.presentation.markers_provisional || [])
      },
      rules_snapshot: clonePlain(rules),
      initial_state: clonePlain(
        initialState || {
          jackie_x: rules.combat.initial_positions.JACKIE,
          ken_x: rules.combat.initial_positions.KEN,
          jackie_hp: rules.combat.max_hp,
          ken_hp: rules.combat.max_hp
        }
      ),
      total_ticks: 0,
      input_events: [],
      checkpoints: []
    };
    this._last = {
      JACKIE: createNeutralInput(),
      KEN: createNeutralInput()
    };
  }

  recordTickInputs(tick, frameInputs) {
    for (const actor of ['JACKIE', 'KEN']) {
      const curr = frameInputs?.[actor] || createNeutralInput();
      if (!inputsEqual(curr, this._last[actor])) {
        const clean = {
          move: curr.move < 0 ? -1 : curr.move > 0 ? 1 : 0,
          jab: Boolean(curr.jab),
          recto: Boolean(curr.recto),
          block: Boolean(curr.block)
        };
        this.replay.input_events.push({ tick, actor, input: clean });
        this._last[actor] = clean;
      }
    }
    if (tick > this.replay.total_ticks) {
      this.replay.total_ticks = tick;
    }
  }

  finalize(engine, checkpointIntervalTicks = 240) {
    this.replay.total_ticks = Math.max(this.replay.total_ticks, engine.state.tick);
    this.replay.checkpoints = computeReplayCheckpoints(this.replay, checkpointIntervalTicks);
    return clonePlain(this.replay);
  }
}

/**
 * Resolves exact per-tick input state for a replay (handles both sparse
 * input_events and high-level command_blocks for authored demos).
 */
export class ReplayInputStream {
  constructor(replay) {
    this.replay = replay;
    this.events = buildNormalizedInputTimeline(replay);
    this.reset();
  }

  reset() {
    this.cursor = 0;
    this.current = {
      JACKIE: createNeutralInput(),
      KEN: createNeutralInput()
    };
  }

  /**
   * Returns input state for `tick` (1-indexed step tick, i.e., before step() increments tick to `tick`).
   */
  getInputsForTick(tick) {
    while (this.cursor < this.events.length && this.events[this.cursor].tick <= tick) {
      const ev = this.events[this.cursor];
      this.current[ev.actor] = { ...ev.input };
      this.cursor += 1;
    }
    return {
      JACKIE: { ...this.current.JACKIE },
      KEN: { ...this.current.KEN }
    };
  }

  seekToTick(tick) {
    this.reset();
    // Advance cursor up to tick - 1 so next call getInputsForTick(tick) starts cleanly
    while (this.cursor < this.events.length && this.events[this.cursor].tick < tick) {
      const ev = this.events[this.cursor];
      this.current[ev.actor] = { ...ev.input };
      this.cursor += 1;
    }
  }
}

/**
 * Supports replays authored with sparse `input_events` OR human-readable `command_blocks`.
 */
export function buildNormalizedInputTimeline(replay) {
  if (Array.isArray(replay.input_events) && replay.input_events.length > 0) {
    return [...replay.input_events].sort((a, b) => a.tick - b.tick);
  }
  if (!Array.isArray(replay.command_blocks)) return [];

  // Expand command_blocks into sparse input_events
  const maxTick = replay.total_ticks || 1560;
  const perActor = {
    JACKIE: Array.from({ length: maxTick + 2 }, () => createNeutralInput()),
    KEN: Array.from({ length: maxTick + 2 }, () => createNeutralInput())
  };

  for (const block of replay.command_blocks) {
    const actorArr = perActor[block.actor];
    if (!actorArr) continue;
    const start = Math.max(1, Math.round(block.start_tick));
    const end = Math.min(maxTick, start + Math.max(1, Math.round(block.duration_ticks || 1)) - 1);
    for (let t = start; t <= end; t++) {
      if (block.cmd === 'MOVE_LEFT') actorArr[t].move = -1;
      else if (block.cmd === 'MOVE_RIGHT') actorArr[t].move = 1;
      else if (block.cmd === 'MOVE_FWD') actorArr[t].move = block.actor === 'JACKIE' ? 1 : -1;
      else if (block.cmd === 'MOVE_BACK') actorArr[t].move = block.actor === 'JACKIE' ? -1 : 1;
      else if (block.cmd === 'BLOCK_HIGH') actorArr[t].block = true;
      else if (block.cmd === 'JAB') {
        if (t === start) actorArr[t].jab = true;
      } else if (block.cmd === 'RECTO') {
        if (t === start) actorArr[t].recto = true;
      }
    }
  }

  const events = [];
  for (const actor of ['JACKIE', 'KEN']) {
    let prev = createNeutralInput();
    for (let t = 1; t <= maxTick + 1; t++) {
      const curr = perActor[actor][t];
      if (!inputsEqual(curr, prev)) {
        events.push({ tick: t, actor, input: { ...curr } });
        prev = { ...curr };
      }
    }
  }
  events.sort((a, b) => a.tick - b.tick);
  return events;
}

/**
 * Snapshot bank for fast deterministic seeking (scrubbing / jump to saved point).
 */
export class SnapshotBank {
  constructor(intervalTicks = 120) {
    this.intervalTicks = intervalTicks;
    this.snapshots = new Map();
  }

  clear() {
    this.snapshots.clear();
  }

  captureIfDue(engine) {
    const tick = engine.state.tick;
    if (tick === 0 || tick % this.intervalTicks === 0) {
      this.snapshots.set(tick, engine.getSnapshot());
    }
  }

  captureForce(engine) {
    this.snapshots.set(engine.state.tick, engine.getSnapshot());
  }

  getNearestAtOrBefore(targetTick) {
    let bestTick = -1;
    for (const tick of this.snapshots.keys()) {
      if (tick <= targetTick && tick > bestTick) {
        bestTick = tick;
      }
    }
    return bestTick >= 0 ? { tick: bestTick, snapshot: this.snapshots.get(bestTick) } : null;
  }
}

/**
 * Deterministically seek `engine` to `targetTick` using a replay + optional snapshot bank.
 */
export function seekEngineWithReplay(engine, replay, targetTick, snapshotBank = null) {
  const clampedTarget = Math.max(0, Math.round(targetTick));
  const stream = new ReplayInputStream(replay);
  const nearest = snapshotBank ? snapshotBank.getNearestAtOrBefore(clampedTarget) : null;

  if (nearest) {
    engine.restoreSnapshot(nearest.snapshot);
    stream.seekToTick(nearest.tick + 1);
  } else {
    engine.reset({
      rules: replay.rules_snapshot,
      seed: replay.seed,
      initialState: replay.initial_state
    });
    if (snapshotBank) snapshotBank.captureForce(engine);
  }

  while (engine.state.tick < clampedTarget) {
    const nextTick = engine.state.tick + 1;
    const inputs = stream.getInputsForTick(nextTick);
    engine.step(inputs);
    if (snapshotBank) snapshotBank.captureIfDue(engine);
  }

  return stream;
}

/**
 * Compute full checkpoint table (multiple timestamps, NOT just final hash) for verification.
 */
export function computeReplayCheckpoints(replay, checkpointTicksOrInterval = 240) {
  const engine = new CombatEngine(replay.rules_snapshot, {
    seed: replay.seed,
    initialState: replay.initial_state
  });
  const stream = new ReplayInputStream(replay);
  const totalTicks = replay.total_ticks;

  const targetSet = new Set([0, totalTicks]);
  if (Array.isArray(checkpointTicksOrInterval)) {
    for (const t of checkpointTicksOrInterval) {
      if (t >= 0 && t <= totalTicks) targetSet.add(t);
    }
  } else {
    const step = Math.max(1, checkpointTicksOrInterval);
    for (let t = 0; t <= totalTicks; t += step) targetSet.add(t);
  }

  const checkpoints = [];
  const capture = () => {
    checkpoints.push({
      tick: engine.state.tick,
      presentation_s: Number(engine.getPresentationTimeSec().toFixed(4)),
      song_s: Number(engine.getSongTimeSec().toFixed(4)),
      hash: hashSimulationState(engine.state),
      state: canonicalStateExtract(engine.state)
    });
  };

  if (targetSet.has(0)) capture();

  for (let t = 1; t <= totalTicks; t++) {
    const inputs = stream.getInputsForTick(t);
    engine.step(inputs);
    if (targetSet.has(t)) capture();
  }

  return checkpoints;
}

export function validateReplayObject(obj) {
  const errors = [];
  if (!obj || typeof obj !== 'object') return ['El replay no es un objeto JSON válido.'];
  if (!obj.schema_version) errors.push('Falta schema_version.');
  if (!obj.ruleset_version) errors.push('Falta ruleset_version.');
  if (!obj.rules_snapshot) errors.push('Falta rules_snapshot.');
  if (typeof obj.seed !== 'number') errors.push('Falta seed numérico.');
  if (typeof obj.total_ticks !== 'number' || obj.total_ticks < 0) errors.push('total_ticks inválido.');
  if (!Array.isArray(obj.input_events) && !Array.isArray(obj.command_blocks)) {
    errors.push('Falta input_events o command_blocks.');
  }
  return errors;
}
