import { normalizeSeed, nextUint32 } from './rng.js';
import { hashSimulationState } from './hash.js';
import {
  getActionTiming,
  getFighterBoxes,
  boxesIntersect,
  boxIntersectionCenter
} from './actions.js';

export const SUBPIXEL_SCALE = 100;

export function createNeutralInput() {
  return { move: 0, jab: false, recto: false, block: false };
}

function clonePlain(obj) {
  return JSON.parse(JSON.stringify(obj));
}

function createFighterState(id, facing, xPx, maxHp) {
  return {
    id,
    facing,
    xSub: Math.round(xPx * SUBPIXEL_SCALE),
    hp: maxHp,
    maxHp,
    action: 'guardia_viva',
    actionTick: 0,
    frameIndex: 0,
    hitAppliedThisAttack: false,
    trailSpawnedThisAttack: false,
    hitsLanded: 0,
    hitsBlocked: 0,
    damageTakenTotal: 0,
    prevInput: createNeutralInput()
  };
}

/**
 * Pure deterministic 120 Hz side-view boxing simulation engine.
 * Independent of display refresh rate, DOM, Canvas, and Web Audio.
 */
export class CombatEngine {
  constructor(rules, options = {}) {
    this.rules = clonePlain(rules);
    this.seed = normalizeSeed(options.seed ?? 196608);
    this.initialOverrides = options.initialState ? clonePlain(options.initialState) : null;
    this.reset();
  }

  get prerollTicks() {
    return Math.max(0, Math.round((this.rules.presentation.preroll_s || 0) * this.rules.sim_hz));
  }

  reset(options = {}) {
    if (options.rules) {
      this.rules = clonePlain(options.rules);
    }
    if (options.seed !== undefined) {
      this.seed = normalizeSeed(options.seed);
    }
    if (options.initialState !== undefined) {
      this.initialOverrides = options.initialState ? clonePlain(options.initialState) : null;
    }

    const maxHp = this.rules.combat.max_hp;
    const initPos = this.rules.combat.initial_positions;
    const jx = this.initialOverrides?.jackie_x ?? initPos.JACKIE;
    const kx = this.initialOverrides?.ken_x ?? initPos.KEN;
    const jhp = this.initialOverrides?.jackie_hp ?? maxHp;
    const khp = this.initialOverrides?.ken_hp ?? maxHp;

    const hasPreroll = this.prerollTicks > 0;

    this.state = {
      tick: 0,
      rngState: this.seed,
      phase: hasPreroll ? 'PREROLL' : 'FIGHT',
      hitstopTicks: 0,
      fighters: {
        JACKIE: createFighterState('JACKIE', 1, jx, maxHp),
        KEN: createFighterState('KEN', -1, kx, maxHp)
      },
      vfx: [],
      nextVfxId: 1,
      events: [],
      eventSeq: 0
    };

    this.state.fighters.JACKIE.hp = jhp;
    this.state.fighters.KEN.hp = khp;
    this._enforceRingAndSeparation();
  }

  getPresentationTimeSec() {
    return this.state.tick / this.rules.sim_hz;
  }

  getSongTimeSec() {
    return (this.state.tick - this.prerollTicks) / this.rules.sim_hz;
  }

  getVideoFrame24fps() {
    return Math.floor(this.state.tick / this.rules.ticks_per_video_frame);
  }

  getSnapshot() {
    return clonePlain(this.state);
  }

  restoreSnapshot(snapshot) {
    this.state = clonePlain(snapshot);
  }

  getStateHash() {
    return hashSimulationState(this.state);
  }

  _pushEvent(type, payload = {}) {
    this.state.eventSeq += 1;
    this.state.events.push({
      seq: this.state.eventSeq,
      tick: this.state.tick,
      songTimeSec: Number(this.getSongTimeSec().toFixed(4)),
      type,
      ...payload
    });
    if (this.state.events.length > 64) {
      this.state.events.shift();
    }
  }

  _spawnVfx(type, xPx, yPx, flipX, duration24fps = 8) {
    const durationTicks = duration24fps * this.rules.ticks_per_video_frame;
    const id = this.state.nextVfxId++;
    this.state.vfx.push({
      id,
      type,
      xSub: Math.round(xPx * SUBPIXEL_SCALE),
      ySub: Math.round(yPx * SUBPIXEL_SCALE),
      flipX: Boolean(flipX),
      startTick: this.state.tick,
      durationTicks
    });
  }

  _setAction(fighter, actionName) {
    fighter.action = actionName;
    fighter.actionTick = 0;
    fighter.frameIndex = 0;
    fighter.hitAppliedThisAttack = false;
    fighter.trailSpawnedThisAttack = false;
  }

  _enforceRingAndSeparation() {
    const j = this.state.fighters.JACKIE;
    const k = this.state.fighters.KEN;
    const leftSub = Math.round(this.rules.stage.ring_left_x * SUBPIXEL_SCALE);
    const rightSub = Math.round(this.rules.stage.ring_right_x * SUBPIXEL_SCALE);
    const minSepSub = Math.round(this.rules.stage.min_separation_px * SUBPIXEL_SCALE);

    // Clamp individually first
    if (j.xSub < leftSub) j.xSub = leftSub;
    if (j.xSub > rightSub) j.xSub = rightSub;
    if (k.xSub < leftSub) k.xSub = leftSub;
    if (k.xSub > rightSub) k.xSub = rightSub;

    // Enforce minimum separation (Jackie always on left, Ken on right)
    const dist = k.xSub - j.xSub;
    if (dist < minSepSub) {
      const deficit = minSepSub - dist;
      const halfLeft = Math.floor(deficit / 2);
      const halfRight = deficit - halfLeft;
      j.xSub -= halfLeft;
      k.xSub += halfRight;

      if (j.xSub < leftSub) {
        const overflow = leftSub - j.xSub;
        j.xSub = leftSub;
        k.xSub = Math.min(rightSub, k.xSub + overflow);
      }
      if (k.xSub > rightSub) {
        const overflow = k.xSub - rightSub;
        k.xSub = rightSub;
        j.xSub = Math.max(leftSub, j.xSub - overflow);
      }
    }
  }

  _updateFighterControlAndAction(fighter, rawInput) {
    const input = rawInput || createNeutralInput();
    const move = input.move < 0 ? -1 : input.move > 0 ? 1 : 0;
    const jabPressed = Boolean(input.jab) && !fighter.prevInput.jab;
    const rectoPressed = Boolean(input.recto) && !fighter.prevInput.recto;
    const blockHeld = Boolean(input.block);

    const prevAction = fighter.action;
    const timingBefore = getActionTiming(fighter.action, fighter.actionTick, this.rules);

    const isLocked =
      fighter.action === 'jab' ||
      fighter.action === 'recto' ||
      fighter.action === 'reaccion_golpe';

    if (this.state.phase === 'FIGHT') {
      if (!isLocked) {
        if (rectoPressed) {
          this._setAction(fighter, 'recto');
        } else if (jabPressed) {
          this._setAction(fighter, 'jab');
        } else if (blockHeld) {
          if (fighter.action !== 'bloqueo_alto') {
            this._setAction(fighter, 'bloqueo_alto');
          }
        } else {
          // If releasing block, let return frame finish unless moving/attacking
          if (fighter.action === 'bloqueo_alto' && !timingBefore.ended) {
            // Advance naturally to end of return frame
          } else if (move !== 0) {
            const isForward = move === fighter.facing;
            const targetAct = isForward ? 'avance' : 'retroceso';
            if (fighter.action !== targetAct) {
              this._setAction(fighter, targetAct);
            }
          } else if (fighter.action !== 'guardia_viva') {
            this._setAction(fighter, 'guardia_viva');
          }
        }
      }
    } else {
      // PREROLL or KO: keep deterministic non-attack animation
      if (this.state.phase === 'PREROLL' && fighter.action !== 'guardia_viva') {
        this._setAction(fighter, 'guardia_viva');
      }
    }

    // Advance actionTick
    const currentTiming = getActionTiming(fighter.action, fighter.actionTick, this.rules);
    const tpf = this.rules.ticks_per_video_frame;

    if (fighter.action === 'bloqueo_alto' && blockHeld && this.state.phase === 'FIGHT') {
      // Hold at absorption frame while block button stays pressed
      const holdFrameIdx = currentTiming.spec.holdFrameIndex ?? 1;
      let holdStartTick = 0;
      for (let i = 0; i < holdFrameIdx; i++) {
        holdStartTick += currentTiming.spec.durations24fps[i] * tpf;
      }
      const holdEndTick = holdStartTick + currentTiming.spec.durations24fps[holdFrameIdx] * tpf - 1;
      if (fighter.actionTick < holdEndTick) {
        fighter.actionTick += 1;
      } else {
        fighter.actionTick = holdEndTick;
      }
    } else if (fighter.action === prevAction) {
      fighter.actionTick += 1;
    }

    // Horizontal locomotion only during avance / retroceso in FIGHT phase
    if (this.state.phase === 'FIGHT') {
      const simHz = this.rules.sim_hz;
      if (fighter.action === 'avance') {
        const deltaSub = Math.round((this.rules.combat.walk_forward_px_per_s * SUBPIXEL_SCALE) / simHz);
        fighter.xSub += fighter.facing * deltaSub;
      } else if (fighter.action === 'retroceso') {
        const deltaSub = Math.round((this.rules.combat.walk_backward_px_per_s * SUBPIXEL_SCALE) / simHz);
        fighter.xSub -= fighter.facing * deltaSub;
      }
    }

    // Recompute frameIndex and handle non-looping action completion
    let afterTiming = getActionTiming(fighter.action, fighter.actionTick, this.rules);
    if (!afterTiming.spec.loop && afterTiming.ended) {
      if (this.state.phase === 'KO' && fighter.hp <= 0 && fighter.action === 'reaccion_golpe') {
        // Hold final reaction frame on KO (do NOT tilt guardia into a fake knockdown)
        fighter.frameIndex = afterTiming.frameIndex;
      } else {
        this._setAction(fighter, 'guardia_viva');
        afterTiming = getActionTiming(fighter.action, fighter.actionTick, this.rules);
      }
    }
    fighter.frameIndex = afterTiming.frameIndex;

    // Spawn punch trail VFX once when entering active attack phase
    if (
      afterTiming.isActiveAttack &&
      !fighter.trailSpawnedThisAttack &&
      afterTiming.spec.attack?.vfx_trail
    ) {
      fighter.trailSpawnedThisAttack = true;
      const xPx = fighter.xSub / SUBPIXEL_SCALE + fighter.facing * 135;
      const yPx = this.rules.stage.floor_y - 465;
      this._spawnVfx(afterTiming.spec.attack.vfx_trail, xPx, yPx, fighter.facing < 0, 6);
    }

    fighter.prevInput = {
      move,
      jab: Boolean(input.jab),
      recto: Boolean(input.recto),
      block: blockHeld
    };
  }

  _resolveCombatHits() {
    if (this.state.phase !== 'FIGHT') return;

    const pairs = [
      ['JACKIE', 'KEN'],
      ['KEN', 'JACKIE']
    ];

    const pendingHits = [];

    for (const [atkId, defId] of pairs) {
      const attacker = this.state.fighters[atkId];
      const defender = this.state.fighters[defId];
      if (attacker.hitAppliedThisAttack) continue;

      const atkBoxes = getFighterBoxes(attacker, this.rules);
      if (!atkBoxes.attack) continue;

      const defBoxes = getFighterBoxes(defender, this.rules);
      const hitHead = boxesIntersect(atkBoxes.attack, defBoxes.head);
      const hitBody = !hitHead && boxesIntersect(atkBoxes.attack, defBoxes.body);
      if (!hitHead && !hitBody) continue;

      const targetBox = hitHead ? defBoxes.head : defBoxes.body;
      const contact = boxIntersectionCenter(atkBoxes.attack, targetBox);
      const attackSpec = atkBoxes.timing.spec.attack;
      const isBlocked = defender.action === 'bloqueo_alto';

      pendingHits.push({
        atkId,
        defId,
        attackName: attacker.action,
        attackSpec,
        isBlocked,
        contact
      });
    }

    let maxHitstop = 0;

    for (const hit of pendingHits) {
      const attacker = this.state.fighters[hit.atkId];
      const defender = this.state.fighters[hit.defId];
      attacker.hitAppliedThisAttack = true;

      // Consume deterministic RNG step for future micro-variation (keeps PRNG exercised)
      const rngStep = nextUint32(this.state.rngState);
      this.state.rngState = rngStep.state;

      const key = `${hit.attackName}_${hit.isBlocked ? 'blocked' : 'clean'}`;
      const knockbackPx = this.rules.combat.knockback_px[key] ?? 24;
      const hitstopFrames = this.rules.combat.hitstop_frames_24fps[key] ?? 2;
      const hitstopTicks = hitstopFrames * this.rules.ticks_per_video_frame;
      if (hitstopTicks > maxHitstop) maxHitstop = hitstopTicks;

      const dmg = hit.isBlocked ? hit.attackSpec.blocked_damage : hit.attackSpec.damage;
      defender.hp = Math.max(0, defender.hp - dmg);
      defender.damageTakenTotal += dmg;
      defender.xSub += attacker.facing * Math.round(knockbackPx * SUBPIXEL_SCALE);

      if (hit.isBlocked) {
        defender.hitsBlocked += 1;
        this._spawnVfx(hit.attackSpec.vfx_block, hit.contact.x, hit.contact.y, attacker.facing < 0, 8);
        this._pushEvent('HIT_BLOCKED', {
          attacker: hit.atkId,
          defender: hit.defId,
          attack: hit.attackName,
          damage: dmg,
          contact: hit.contact
        });
      } else {
        attacker.hitsLanded += 1;
        this._setAction(defender, 'reaccion_golpe');
        this._spawnVfx(hit.attackSpec.vfx_hit, hit.contact.x, hit.contact.y, attacker.facing < 0, 10);
        this._pushEvent('HIT_CLEAN', {
          attacker: hit.atkId,
          defender: hit.defId,
          attack: hit.attackName,
          damage: dmg,
          contact: hit.contact
        });
      }
    }

    if (maxHitstop > 0) {
      this.state.hitstopTicks = Math.max(this.state.hitstopTicks, maxHitstop);
    }

    this._enforceRingAndSeparation();

    // Check KO condition
    const j = this.state.fighters.JACKIE;
    const k = this.state.fighters.KEN;
    if (j.hp <= 0 || k.hp <= 0) {
      this.state.phase = 'KO';
      this._pushEvent('KO', {
        winner: j.hp > k.hp ? 'JACKIE' : k.hp > j.hp ? 'KEN' : 'DRAW',
        jackieHp: j.hp,
        kenHp: k.hp
      });
    }
  }

  _pruneExpiredVfx() {
    this.state.vfx = this.state.vfx.filter(
      (v) => this.state.tick - v.startTick < v.durationTicks
    );
  }

  /**
   * Advance simulation by exactly 1 fixed tick (1/120 s).
   * @param {{ JACKIE?: object, KEN?: object }} frameInputs
   */
  step(frameInputs = {}) {
    this.state.tick += 1;

    // Transition from PREROLL to FIGHT at exact prerollTicks boundary
    if (this.state.phase === 'PREROLL' && this.state.tick >= this.prerollTicks) {
      this.state.phase = 'FIGHT';
      this._pushEvent('PREROLL_END', { prerollTicks: this.prerollTicks });
    }

    this._pruneExpiredVfx();

    // Hitstop freezes fighter progression cleanly while preserving deterministic clock
    if (this.state.hitstopTicks > 0) {
      this.state.hitstopTicks -= 1;
      return;
    }

    this._updateFighterControlAndAction(this.state.fighters.JACKIE, frameInputs.JACKIE);
    this._updateFighterControlAndAction(this.state.fighters.KEN, frameInputs.KEN);
    this._enforceRingAndSeparation();
    this._resolveCombatHits();
  }
}
