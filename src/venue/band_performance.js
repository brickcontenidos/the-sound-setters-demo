/**
 * Audio-driven musical interpretation evaluator for Yami (drums) and Ramiro (vocals/guitar).
 * - Uses REAL measured WAV timestamps from `musical_excerpt_v001.json` (zero invented periodicity).
 * - Shared accents fire simultaneously across Yami and Ramiro (zero arbitrary offset on real hits).
 * - Enforces strict joint safety on existing v004 pieces:
 *     * Ramiro: body, guitar, and mic remain locked together (`rot=0, dx=0, dy=0`) so the vertical
 *       mic-stand cutout never opens and the fretting hand never detaches from the guitar neck;
 *       head pivots strictly at neck `[89, 220]` with `dy=0` (no neck stretch or skull shift).
 *     * Yami: drum kit stays rock-solid grounded; torso stays within ±1.4° (`dy=0`) so the cutout
 *       behind the left cymbal never opens; right stick aims at snare (`+θ`), left stick aims at
 *       hi-hat / right crash (`+θ`), and cymbals shimmer ONLY on real hits/accents.
 */

/**
 * Strike envelope around an event time `tEvent`:
 *  - Anticipation lift in [-windup, 0)
 *  - Crisp impact peak at t = 0
 *  - Rebound decay in (0, decay]
 * Returns { lift: 0..1, strike: 0..1 }
 */
function strikeEnvelope(tNow, tEvent, windup = 0.085, decay = 0.14) {
  const dt = tNow - tEvent;
  if (dt < -windup || dt > decay) return { lift: 0, strike: 0 };
  if (dt < 0) {
    // Smooth rise to anticipation peak around -0.03s, then drop into impact
    const u = (dt + windup) / windup; // 0..1
    const lift = Math.sin(u * Math.PI);
    const preHit = u > 0.72 ? (u - 0.72) / 0.28 : 0;
    return { lift: lift * (1 - preHit), strike: preHit * 0.45 };
  }
  const strike = Math.pow(1 - dt / decay, 1.8);
  return { lift: 0, strike };
}

function maxStrikeAcrossEvents(tNow, events, windup, decay) {
  let maxLift = 0;
  let maxStrike = 0;
  for (let i = 0; i < events.length; i++) {
    const ev = events[i];
    const dt = tNow - ev.t;
    if (dt < -windup - 0.02 || dt > decay + 0.02) continue;
    const s = ev.s ?? ev.strength ?? 1.0;
    const env = strikeEnvelope(tNow, ev.t, windup, decay);
    if (env.lift * s > maxLift) maxLift = env.lift * s;
    if (env.strike * s > maxStrike) maxStrike = env.strike * s;
  }
  return { lift: maxLift, strike: maxStrike };
}

function cymbalShimmer(tNow, events, filterSide = null) {
  let angle = 0;
  for (let i = 0; i < events.length; i++) {
    const ev = events[i];
    if (filterSide && ev.cymbal && ev.cymbal !== filterSide && ev.cymbal !== 'both') continue;
    const dt = tNow - ev.t;
    if (dt < 0 || dt > 0.75) continue;
    const strength = ev.strength ?? ev.s ?? 0.6;
    const amp = (ev.cymbal ? 3.8 : 1.1) * strength;
    angle += amp * Math.exp(-5.2 * dt) * Math.sin(dt * 34.0);
  }
  return Math.max(-4.5, Math.min(4.5, angle));
}

function getActiveVocalPhrase(tNow, phrases) {
  for (const p of phrases) {
    if (tNow >= p.start && tNow <= p.end) {
      const fadeIn = Math.min(1, (tNow - p.start) / 0.16);
      const fadeOut = Math.min(1, (p.end - tNow) / 0.18);
      return { active: true, weight: Math.min(fadeIn, fadeOut), text: p.text };
    }
  }
  return { active: false, weight: 0, text: null };
}

/**
 * Maps any playback time outside [excerpt_start_s, excerpt_end_s] cleanly into the
 * excerpt's measured beat pattern when running inside the 2-round demo sequence,
 * while using exact raw WAV timestamps whenever `songTimeSec` is inside the excerpt!
 */
export function resolveExcerptTime(songTimeSec, excerpt) {
  const s0 = excerpt.excerpt_start_s;
  const s1 = excerpt.excerpt_end_s;
  if (songTimeSec >= s0 - 0.15 && songTimeSec <= s1 + 0.15) {
    return songTimeSec;
  }
  const dur = s1 - s0;
  const mod = ((songTimeSec % dur) + dur) % dur;
  return s0 + mod;
}

export function evaluateYamiAudioPerformance(songTimeSec, excerpt) {
  const t = resolveExcerptTime(songTimeSec, excerpt);
  const snare = maxStrikeAcrossEvents(t, excerpt.yami.snare_hits, 0.085, 0.135);
  const hat = maxStrikeAcrossEvents(t, excerpt.yami.hat_hits, 0.075, 0.125);
  const accent = maxStrikeAcrossEvents(t, excerpt.yami.drum_accents, 0.11, 0.19);
  const shared = maxStrikeAcrossEvents(t, excerpt.shared_accents, 0.09, 0.16);

  // Right arm/stick (`03_yami_brazo_der_baqueta`, viewer left -> drives clockwise down onto snare head)
  // Lift strictly capped at -2.8° so dark vest patch under forearm never detaches; crisp downstroke up to +13.5°
  const rightStickRot =
    -snare.lift * 2.2 - accent.lift * 1.4 + snare.strike * 10.5 + accent.strike * 3.0;

  // Left arm/stick (`04_yami_brazo_izq_baqueta`, viewer right -> drives clockwise onto hi-hat / right crash)
  // Clean cutout allows crisp [-6.5°, +14.5°] articulation
  const leftStickRot =
    -hat.lift * 4.0 - accent.lift * 5.0 + hat.strike * 8.8 + accent.strike * 5.7;

  // Cymbals respond ONLY to real hat/crash hits (zero phantom periodic wobble!)
  const cymDerRot =
    cymbalShimmer(t, excerpt.yami.drum_accents, 'der') +
    cymbalShimmer(t, excerpt.yami.hat_hits) * 0.55;
  const cymIzqRot = cymbalShimmer(t, excerpt.yami.drum_accents, 'izq');

  // Torso/head grounded (`dy = 0`) with subtle nod strictly on real snare/shared accents (clamped ±1.4° to protect cutout behind left cymbal)
  const torsoRot = Math.max(-1.3, Math.min(1.5, -accent.lift * 1.0 + shared.strike * 1.4 + snare.strike * 0.6));

  return {
    '01_bateria_fija': { rotDeg: 0, dx: 0, dy: 0 },
    '02_torso_cabeza': { rotDeg: torsoRot, dx: 0, dy: 0 },
    '03_brazo_der_baqueta': { rotDeg: Math.max(-2.8, Math.min(13.5, rightStickRot)), dx: 0, dy: 0 },
    '04_brazo_izq_baqueta': { rotDeg: Math.max(-6.8, Math.min(14.5, leftStickRot)), dx: 0, dy: 0 },
    '05_platillo_izq': { rotDeg: cymIzqRot, dx: 0, dy: 0 },
    '06_platillo_der': { rotDeg: cymDerRot, dx: 0, dy: 0 },
    _cue: accent.strike > 0.35 ? 'ACENTO BATERÍA / CRASH' : shared.strike > 0.35 ? 'ACENTO COMPARTIDO' : snare.strike > 0.4 ? 'REDOBLANTE' : hat.strike > 0.4 ? 'HI-HAT' : ''
  };
}

export function evaluateRamiroAudioPerformance(songTimeSec, excerpt) {
  const t = resolveExcerptTime(songTimeSec, excerpt);
  const strum = maxStrikeAcrossEvents(t, excerpt.ramiro.strums, 0.075, 0.13);
  const shared = maxStrikeAcrossEvents(t, excerpt.shared_accents, 0.09, 0.16);
  const vocal = getActiveVocalPhrase(t, excerpt.ramiro.vocal_phrases);

  // Strumming forearm (`04_ramiro_antebrazo_rasgueo`):
  // Crisp ska upstroke anticipation (-4.6°) -> downstroke across strings (+5.2°, +6.8° on shared accent)
  // Tight downstroke cap keeps the inpainted pickguard region cleanly covered!
  const strumRot =
    -strum.lift * 3.8 - shared.lift * 1.5 + strum.strike * 5.0 + shared.strike * 1.8;

  // Contained vocal head phrasing anchored strictly at neck pivot [89, 220] (`dx=0, dy=0`):
  // Ramiro faces RIGHT toward the mic: clockwise (+θ) leans mouth toward mic during singing phrases,
  // counterclockwise (-θ) relaxes subtly back/upright during the vocal breathing gap (45.46..46.92s)!
  const syllablePulse = vocal.active ? Math.sin(t * Math.PI * 2 * 3.2) * 0.45 : 0;
  const headRot = vocal.active
    ? (1.55 + syllablePulse + shared.strike * 0.95) * vocal.weight
    : -1.35 + shared.strike * 0.85;

  return {
    // Locked together so fretting hand NEVER detaches from guitar neck and vertical mic cutout NEVER opens!
    '01_cuerpo_base': { rotDeg: 0, dx: 0, dy: 0 },
    '03_guitarra': { rotDeg: 0, dx: 0, dy: 0 },
    '05_microfono_fijo': { rotDeg: 0, dx: 0, dy: 0 },
    '04_antebrazo_rasgueo': { rotDeg: Math.max(-4.8, Math.min(6.8, strumRot)), dx: 0, dy: 0 },
    '02_cabeza': { rotDeg: Math.max(-1.8, Math.min(2.8, headRot)), dx: 0, dy: 0 },
    _cue: shared.strike > 0.35
      ? `ACENTO COMPARTIDO${vocal.active ? ` · VOZ` : ''}`
      : vocal.active
      ? `VOZ: ${vocal.text}`
      : strum.strike > 0.4
      ? 'RASGUEO SKA'
      : 'RESPIRACIÓN VOCAL'
  };
}
