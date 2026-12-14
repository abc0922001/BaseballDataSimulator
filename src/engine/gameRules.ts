import type { PRNG } from './prng.ts';
import type { PAProbabilities } from './probability.ts';
import { clamp } from './probability.ts';
import type {
  BlowoutCoolingConfig,
  GameRulesConfig,
  PAOutcome,
  TwelfthInningDeciderConfig,
} from './types.ts';

export const DEFAULT_BLOWOUT_COOLING: BlowoutCoolingConfig = {
  startLead: 8,
  fullLead: 10,
  minOffenseMultiplier: 0.15,
  disableStealsWhenCooling: true,
};

export const DEFAULT_TWELFTH_DECIDER: TwelfthInningDeciderConfig = {
  maxInnings: 12,
  twelfthInningOffenseBoost: 1.5,
  guaranteeWalkOffAtTwoOuts: true,
};

export const DEFAULT_STANDARD_RULES: GameRulesConfig = {
  mode: 'standard',
  blowoutCooling: { ...DEFAULT_BLOWOUT_COOLING },
  decider12th: { ...DEFAULT_TWELFTH_DECIDER },
};

export const DEFAULT_MLB_PRO_GAME_RULES: GameRulesConfig = {
  mode: 'mlbProGame',
  blowoutCooling: { ...DEFAULT_BLOWOUT_COOLING },
  decider12th: { ...DEFAULT_TWELFTH_DECIDER },
};

export function cloneGameRules(rules?: GameRulesConfig): GameRulesConfig {
  if (!rules) {
    return {
      mode: 'standard',
      blowoutCooling: { ...DEFAULT_BLOWOUT_COOLING },
      decider12th: { ...DEFAULT_TWELFTH_DECIDER },
    };
  }
  return {
    mode: rules.mode,
    blowoutCooling: { ...rules.blowoutCooling },
    decider12th: { ...rules.decider12th },
  };
}

function finiteOr(value: number | undefined, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
}

/**
 * Validates and clamps GameRulesConfig once at the engine boundary.
 */
export function normalizeGameRules(rules?: GameRulesConfig): GameRulesConfig {
  const mode = rules?.mode === 'mlbProGame' ? 'mlbProGame' : 'standard';

  const startLead = Math.round(
    clamp(finiteOr(rules?.blowoutCooling?.startLead, DEFAULT_BLOWOUT_COOLING.startLead), 1, 25)
  );
  const fullLead = Math.round(
    clamp(
      finiteOr(rules?.blowoutCooling?.fullLead, Math.max(startLead, DEFAULT_BLOWOUT_COOLING.fullLead)),
      startLead,
      25
    )
  );
  const minOffenseMultiplier = clamp(
    finiteOr(rules?.blowoutCooling?.minOffenseMultiplier, DEFAULT_BLOWOUT_COOLING.minOffenseMultiplier),
    0.05,
    1.0
  );
  const disableStealsWhenCooling =
    rules?.blowoutCooling?.disableStealsWhenCooling ?? DEFAULT_BLOWOUT_COOLING.disableStealsWhenCooling;

  const maxInnings = Math.round(
    clamp(finiteOr(rules?.decider12th?.maxInnings, DEFAULT_TWELFTH_DECIDER.maxInnings), 9, 20)
  );
  const twelfthInningOffenseBoost = clamp(
    finiteOr(
      rules?.decider12th?.twelfthInningOffenseBoost,
      DEFAULT_TWELFTH_DECIDER.twelfthInningOffenseBoost
    ),
    1.0,
    3.0
  );
  // Upkeep 100% no-tie guarantee whenever MLB Pro Game mode is active
  const guaranteeWalkOffAtTwoOuts =
    mode === 'mlbProGame'
      ? true
      : (rules?.decider12th?.guaranteeWalkOffAtTwoOuts ?? DEFAULT_TWELFTH_DECIDER.guaranteeWalkOffAtTwoOuts);

  return {
    mode,
    blowoutCooling: {
      startLead,
      fullLead,
      minOffenseMultiplier,
      disableStealsWhenCooling,
    },
    decider12th: {
      maxInnings,
      twelfthInningOffenseBoost,
      guaranteeWalkOffAtTwoOuts,
    },
  };
}

/**
 * Computes the offensive multiplier for the leading team when leading by >= startLead runs.
 * Trailing or tied teams always remain at 1.0x.
 */
export function computeBlowoutOffenseMultiplier(
  battingLead: number,
  cfg: BlowoutCoolingConfig
): number {
  if (battingLead < cfg.startLead) {
    return 1.0;
  }
  const fullLead = Math.max(cfg.startLead, cfg.fullLead);
  const floor = clamp(cfg.minOffenseMultiplier, 0.05, 1.0);
  if (battingLead >= fullLead) {
    return floor;
  }
  const span = Math.max(1, fullLead - (cfg.startLead - 1));
  const t = clamp((battingLead - (cfg.startLead - 1)) / span, 0, 1);
  return 1 - (1 - floor) * Math.pow(t, 0.65);
}

/**
 * Scales PA probabilities by an offense multiplier while preserving normalized hit-type sums.
 */
export function applyOffenseMultiplierToPAProbabilities(
  base: PAProbabilities,
  mult: number
): PAProbabilities {
  if (Math.abs(mult - 1) < 1e-9) {
    return base;
  }

  const pBB = clamp(base.pBB * mult, 0.002, 0.55);
  const pHitGivenAB = clamp(base.pHitGivenAB * mult, 0.015, 0.85);
  const hrScale = mult < 1 ? 0.35 + 0.65 * mult : 1 + 0.7 * (mult - 1);
  const pHRGivenHit = clamp(base.pHRGivenHit * hrScale, 0.005, 0.85);

  const remainingHitDenom = Math.max(1e-9, 1 - base.pHRGivenHit);
  const remainingHitScale = (1 - pHRGivenHit) / remainingHitDenom;
  const p3BGivenHit = clamp(base.p3BGivenHit * remainingHitScale, 0, 1 - pHRGivenHit);
  const p2BGivenHit = clamp(
    base.p2BGivenHit * remainingHitScale,
    0,
    Math.max(0, 1 - pHRGivenHit - p3BGivenHit)
  );
  const p1BGivenHit = Math.max(0, 1 - pHRGivenHit - p3BGivenHit - p2BGivenHit);

  return {
    pBB,
    pHitGivenAB,
    pKGivenABOut: base.pKGivenABOut,
    pHRGivenHit,
    p3BGivenHit,
    p2BGivenHit,
    p1BGivenHit,
  };
}

/**
 * Resolves a guaranteed on-base Plate Appearance (used at Bottom 12th, 2 outs, tied)
 * by normalizing the batter's own {BB, HR, 3B, 2B, 1B} distribution.
 * Guarantees game termination within at most 4 PAs without any ties.
 */
export function resolveGuaranteedOnBasePA(probs: PAProbabilities, rng: PRNG): PAOutcome {
  const wBB = Math.max(0, probs.pBB);
  const wHit = Math.max(0, (1 - probs.pBB) * probs.pHitGivenAB);
  const wHR = wHit * Math.max(0, probs.pHRGivenHit);
  const w3B = wHit * Math.max(0, probs.p3BGivenHit);
  const w2B = wHit * Math.max(0, probs.p2BGivenHit);
  const w1B = wHit * Math.max(0, probs.p1BGivenHit);

  const total = wBB + wHR + w3B + w2B + w1B;
  if (total <= 0) {
    return '1B';
  }

  let r = rng() * total;
  if (r < wBB) return 'BB';
  r -= wBB;
  if (r < wHR) return 'HR';
  r -= wHR;
  if (r < w3B) return '3B';
  r -= w3B;
  if (r < w2B) return '2B';
  return '1B';
}

export function formatGameRulesShortLabel(rules?: GameRulesConfig): string {
  if (!rules || rules.mode !== 'mlbProGame') {
    return '標準 MLB 規則';
  }
  const { startLead, fullLead } = rules.blowoutCooling;
  const { maxInnings } = rules.decider12th;
  return `MLB 遊戲規則 (${maxInnings}局 / ≥${startLead}~${fullLead}分降溫)`;
}
