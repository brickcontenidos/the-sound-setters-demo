/**
 * Pure action timing, frame index resolution, and hitbox/hurtbox geometry.
 * Zero DOM/Canvas dependencies. Shared by simulation engine and debug renderer.
 */

export const PROTOTYPE_ACTIONS = [
  'guardia_viva',
  'avance',
  'retroceso',
  'jab',
  'recto',
  'bloqueo_alto',
  'reaccion_golpe'
];

export function getActionSpec(actionName, rules) {
  if (rules.combat.attacks[actionName]) {
    const atk = rules.combat.attacks[actionName];
    return {
      kind: 'attack',
      loop: false,
      holdFrameIndex: null,
      durations24fps: atk.duration_frames_24fps,
      activeFrameIndices: atk.active_frame_indices || [],
      attack: atk
    };
  }
  const act = rules.combat.actions[actionName] || rules.combat.actions.guardia_viva;
  return {
    kind: actionName === 'bloqueo_alto' ? 'block' : actionName === 'reaccion_golpe' ? 'reaction' : 'movement',
    loop: Boolean(act.loop),
    holdFrameIndex: Number.isInteger(act.hold_frame_index) ? act.hold_frame_index : null,
    durations24fps: act.duration_frames_24fps,
    activeFrameIndices: [],
    attack: null
  };
}

export function getActionTiming(actionName, actionTick, rules) {
  const spec = getActionSpec(actionName, rules);
  const tpf = rules.ticks_per_video_frame;
  const durationsTicks = spec.durations24fps.map((f) => f * tpf);
  const totalTicks = durationsTicks.reduce((acc, v) => acc + v, 0);

  let localTick = actionTick;
  let ended = false;

  if (spec.loop) {
    localTick = totalTicks > 0 ? ((actionTick % totalTicks) + totalTicks) % totalTicks : 0;
  } else if (actionTick >= totalTicks) {
    localTick = Math.max(0, totalTicks - 1);
    ended = true;
  }

  let acc = 0;
  let frameIndex = 0;
  for (let i = 0; i < durationsTicks.length; i++) {
    const nextAcc = acc + durationsTicks[i];
    if (localTick < nextAcc || i === durationsTicks.length - 1) {
      frameIndex = i;
      break;
    }
    acc = nextAcc;
  }

  const isActiveAttack =
    spec.kind === 'attack' &&
    !ended &&
    spec.activeFrameIndices.includes(frameIndex);

  return {
    spec,
    frameIndex,
    totalTicks,
    isActiveAttack,
    ended
  };
}

/**
 * Transform a local box defined for facing=+1 into world stage coordinates (1920x1080).
 */
export function localBoxToWorld(localBox, xPx, floorY, facing) {
  if (!localBox) return null;
  if (facing >= 0) {
    return {
      x1: Math.round(xPx + localBox.x1),
      y1: Math.round(floorY + localBox.y1),
      x2: Math.round(xPx + localBox.x2),
      y2: Math.round(floorY + localBox.y2)
    };
  }
  return {
    x1: Math.round(xPx - localBox.x2),
    y1: Math.round(floorY + localBox.y1),
    x2: Math.round(xPx - localBox.x1),
    y2: Math.round(floorY + localBox.y2)
  };
}

export function getFighterBoxes(fighter, rules) {
  const xPx = fighter.xSub / 100;
  const floorY = rules.stage.floor_y;
  const facing = fighter.facing;

  const head = localBoxToWorld(rules.combat.hurtboxes_local.head, xPx, floorY, facing);
  const body = localBoxToWorld(rules.combat.hurtboxes_local.body, xPx, floorY, facing);
  const pushHalf = rules.combat.pushbox_half_width;
  const push = {
    x1: Math.round(xPx - pushHalf),
    y1: Math.round(floorY - 620),
    x2: Math.round(xPx + pushHalf),
    y2: Math.round(floorY)
  };

  let attack = null;
  const timing = getActionTiming(fighter.action, fighter.actionTick, rules);
  if (timing.isActiveAttack && timing.spec.attack) {
    attack = localBoxToWorld(timing.spec.attack.hitbox_local, xPx, floorY, facing);
  }

  return { head, body, push, attack, timing };
}

export function boxesIntersect(a, b) {
  if (!a || !b) return false;
  return a.x1 < b.x2 && a.x2 > b.x1 && a.y1 < b.y2 && a.y2 > b.y1;
}

export function boxIntersectionCenter(a, b) {
  const x1 = Math.max(a.x1, b.x1);
  const y1 = Math.max(a.y1, b.y1);
  const x2 = Math.min(a.x2, b.x2);
  const y2 = Math.min(a.y2, b.y2);
  return {
    x: Math.round((x1 + x2) / 2),
    y: Math.round((y1 + y2) / 2)
  };
}
