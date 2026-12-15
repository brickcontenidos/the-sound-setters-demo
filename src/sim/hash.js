/**
 * Canonical deterministic state serializer and FNV-1a 32-bit checksum.
 * Produces identical hashes across runs, FPS rates, pauses, resets, and seeks.
 */
export function canonicalStateExtract(state) {
  return {
    tick: state.tick,
    rngState: state.rngState,
    phase: state.phase,
    hitstopTicks: state.hitstopTicks,
    fighters: {
      JACKIE: {
        xSub: state.fighters.JACKIE.xSub,
        hp: state.fighters.JACKIE.hp,
        facing: state.fighters.JACKIE.facing,
        action: state.fighters.JACKIE.action,
        actionTick: state.fighters.JACKIE.actionTick,
        frameIndex: state.fighters.JACKIE.frameIndex,
        hitAppliedThisAttack: state.fighters.JACKIE.hitAppliedThisAttack,
        hitsLanded: state.fighters.JACKIE.hitsLanded,
        hitsBlocked: state.fighters.JACKIE.hitsBlocked,
        damageTakenTotal: state.fighters.JACKIE.damageTakenTotal
      },
      KEN: {
        xSub: state.fighters.KEN.xSub,
        hp: state.fighters.KEN.hp,
        facing: state.fighters.KEN.facing,
        action: state.fighters.KEN.action,
        actionTick: state.fighters.KEN.actionTick,
        frameIndex: state.fighters.KEN.frameIndex,
        hitAppliedThisAttack: state.fighters.KEN.hitAppliedThisAttack,
        hitsLanded: state.fighters.KEN.hitsLanded,
        hitsBlocked: state.fighters.KEN.hitsBlocked,
        damageTakenTotal: state.fighters.KEN.damageTakenTotal
      }
    },
    vfxCount: state.vfx.length,
    vfxIds: state.vfx.map((v) => [v.id, v.type, v.xSub, v.ySub, v.startTick]),
    eventSeq: state.eventSeq
  };
}

export function fnv1aHex(str) {
  let hash = 0x811c9dc5;
  for (let i = 0; i < str.length; i++) {
    hash ^= str.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return hash.toString(16).padStart(8, '0');
}

export function hashSimulationState(state) {
  const canonical = canonicalStateExtract(state);
  return fnv1aHex(JSON.stringify(canonical));
}
