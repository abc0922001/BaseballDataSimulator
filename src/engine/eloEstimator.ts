import type { BatterConfig } from './types.ts';
import {
  PROGRESSIVE_COST_MULTIPLIER,
  PROGRESSIVE_COST_THRESHOLD,
  calculateLineupTotalCost,
} from './constants.ts';
import {
  clamp,
  computePAProbabilities,
  get1stTo3rdOn1BProb,
  get1stToHomeOn2BProb,
  get2ndTo3rdOnOutProb,
  get2ndToHomeOn1BProb,
  get3rdToHomeOnOutProb,
  getGIDPProb,
  getSteal2BAttemptProb,
  getSteal2BSuccessProb,
  getSteal3BAttemptProb,
  getSteal3BSuccessProb,
} from './probability.ts';

export interface LineupEloEstimate {
  estimatedElo: number;
  expectedRunsPerGame: number;
  pointBaselineElo: number;
  allocationEfficiencyDelta: number;
  totalBudgetUsed: number;
}

/**
 * Uniform-attribute to Elo anchor table aligned with rankedMode opponents (1200..1900)
 * and extended across the full [0, 100] attribute span.
 */
export const ATTR_TO_ELO_ANCHORS: readonly [number, number][] = [
  [0, 955],
  [23.8, 1200],
  [30, 1275],
  [35, 1335],
  [40, 1393],
  [45, 1446],
  [50, 1500],
  [55, 1580],
  [60, 1660],
  [65, 1740],
  [70, 1815],
  [75.2, 1900],
  [85, 2135],
  [100, 2380],
];

/**
 * Calibrated 24-state Markov expected R/G to Elo anchor table derived from ATTR_TO_ELO_ANCHORS.
 * Baseline all-50 (4.4101 R/G) anchors strictly at 1500 Elo.
 */
export const RPG_TO_ELO_ANCHORS: readonly [number, number][] = [
  [0.1910, 955],
  [1.3853, 1200],
  [1.9193, 1275],
  [2.4276, 1335],
  [3.0093, 1393],
  [3.6681, 1446],
  [4.4101, 1500],
  [5.8442, 1580],
  [7.4863, 1660],
  [9.2968, 1740],
  [11.3705, 1815],
  [13.7942, 1900],
  [19.1985, 2135],
  [30.1258, 2380],
];

const SLOT_PA_WEIGHTS: readonly number[] = [
  1.055, 1.036, 1.018, 1.005, 0.992, 0.980, 0.970, 0.960, 0.950,
];
const SLOT_PA_WEIGHT_SUM = SLOT_PA_WEIGHTS.reduce((acc, w) => acc + w, 0);

/**
 * Computes analytical expected Runs/Game (9 innings) for a 9-batter lineup
 * using a 24-state (8 base states x 3 outs) Markov value-iteration model.
 */
export function estimateLineupExpectedRPG(lineup: readonly BatterConfig[]): number {
  if (lineup.length === 0) return 4.4101;

  let pBB = 0;
  let p1B = 0;
  let p2B = 0;
  let p3B = 0;
  let pHR = 0;
  let pK = 0;
  let pOut = 0;
  let spd = 0;
  let totalW = 0;

  for (let i = 0; i < lineup.length; i++) {
    const w = (i < SLOT_PA_WEIGHTS.length ? SLOT_PA_WEIGHTS[i] : 1.0) / SLOT_PA_WEIGHT_SUM;
    const pr = computePAProbabilities(lineup[i].attributes);
    const hit = (1 - pr.pBB) * pr.pHitGivenAB;
    const out = (1 - pr.pBB) * (1 - pr.pHitGivenAB);

    pBB += w * pr.pBB;
    p1B += w * hit * pr.p1BGivenHit;
    p2B += w * hit * pr.p2BGivenHit;
    p3B += w * hit * pr.p3BGivenHit;
    pHR += w * hit * pr.pHRGivenHit;
    pK += w * out * pr.pKGivenABOut;
    pOut += w * out * (1 - pr.pKGivenABOut);
    spd += w * lineup[i].attributes.speed;
    totalW += w;
  }

  if (totalW > 0 && Math.abs(totalW - 1) > 1e-9) {
    pBB /= totalW;
    p1B /= totalW;
    p2B /= totalW;
    p3B /= totalW;
    pHR /= totalW;
    pK /= totalW;
    pOut /= totalW;
    spd /= totalW;
  }

  const p1to3 = get1stTo3rdOn1BProb(spd);
  const p2toH0 = get2ndToHomeOn1BProb(spd, 0);
  const p2toH2 = get2ndToHomeOn1BProb(spd, 2);
  const p1toH0 = get1stToHomeOn2BProb(spd, 0);
  const p1toH2 = get1stToHomeOn2BProb(spd, 2);
  const pGIDP = getGIDPProb(spd);
  const p3toHOut = get3rdToHomeOnOutProb(spd);
  const p2to3Out = get2ndTo3rdOnOutProb(spd);
  const sb2Att = getSteal2BAttemptProb(spd);
  const sb2Succ = getSteal2BSuccessProb(spd);
  const sb3Att = getSteal3BAttemptProb(spd);
  const sb3Succ = getSteal3BSuccessProb(spd);

  const R = new Float64Array(24);
  const idx = (m: number, o: number) => o * 8 + m;
  const getR = (nm: number, no: number) => (no >= 3 ? 0 : R[idx(nm, no)]);

  for (let iter = 0; iter < 120; iter++) {
    for (let o = 2; o >= 0; o--) {
      const p2toH = o === 2 ? p2toH2 : p2toH0;
      const p1toH = o === 2 ? p1toH2 : p1toH0;

      for (let m = 0; m < 8; m++) {
        const r1 = m & 1;
        const r2 = (m >> 1) & 1;
        const r3 = (m >> 2) & 1;
        let val = 0;

        // BB
        let bbM = m | 1;
        let bbRuns = 0;
        if (r1) {
          if (r2) {
            if (r3) bbRuns = 1;
            bbM = 7;
          } else {
            bbM = (r3 ? 4 : 0) | 3;
          }
        }
        val += pBB * (bbRuns + getR(bbM, o));

        // HR & 3B
        val += pHR * (1 + r1 + r2 + r3 + getR(0, o));
        val += p3B * (r1 + r2 + r3 + getR(4, o));

        // 2B
        const baseRuns2B = r2 + r3;
        if (r1) {
          val +=
            p2B *
            (p1toH * (baseRuns2B + 1 + getR(2, o)) +
              (1 - p1toH) * (baseRuns2B + getR(6, o)));
        } else {
          val += p2B * (baseRuns2B + getR(2, o));
        }

        // 1B
        const baseRuns1B = r3;
        if (r2 && r1) {
          val +=
            p1B *
            (p2toH *
              (p1to3 * (baseRuns1B + 1 + getR(5, o)) +
                (1 - p1to3) * (baseRuns1B + 1 + getR(3, o))) +
              (1 - p2toH) * (baseRuns1B + getR(7, o)));
        } else if (r2) {
          val +=
            p1B *
            (p2toH * (baseRuns1B + 1 + getR(1, o)) +
              (1 - p2toH) * (baseRuns1B + getR(5, o)));
        } else if (r1) {
          val +=
            p1B *
            (p1to3 * (baseRuns1B + getR(5, o)) +
              (1 - p1to3) * (baseRuns1B + getR(3, o)));
        } else {
          val += p1B * (baseRuns1B + getR(1, o));
        }

        // Strikeout
        val += pK * getR(m, o + 1);

        // In-play Out (GIDP & Productive Outs)
        if (o < 2 && r1) {
          const dpRuns = o === 0 && r3 ? 1 : 0;
          const dpM = o === 0 ? (r2 ? 4 : 0) : 0;
          val += pOut * pGIDP * (dpRuns + getR(dpM, o + 2));

          const nonDp = pOut * (1 - pGIDP);
          if (r3) {
            const mNo3 = m & 3;
            const mAdv2 = r2 ? (mNo3 & 1) | 4 : mNo3;
            val +=
              nonDp *
              p3toHOut *
              (1 +
                (r2
                  ? p2to3Out * getR(mAdv2, o + 1) + (1 - p2to3Out) * getR(mNo3, o + 1)
                  : getR(mNo3, o + 1)));
            val += nonDp * (1 - p3toHOut) * getR(m, o + 1);
          } else if (r2) {
            const mAdv = (m & 1) | 4;
            val += nonDp * (p2to3Out * getR(mAdv, o + 1) + (1 - p2to3Out) * getR(m, o + 1));
          } else {
            val += nonDp * getR(m, o + 1);
          }
        } else if (o < 2 && r3) {
          const mNo3 = m & 3;
          const mAdv2 = r2 ? (mNo3 & 1) | 4 : mNo3;
          val +=
            pOut *
            p3toHOut *
            (1 +
              (r2
                ? p2to3Out * getR(mAdv2, o + 1) + (1 - p2to3Out) * getR(mNo3, o + 1)
                : getR(mNo3, o + 1)));
          val += pOut * (1 - p3toHOut) * getR(m, o + 1);
        } else if (o < 2 && r2) {
          const mAdv = (m & 1) | 4;
          val += pOut * (p2to3Out * getR(mAdv, o + 1) + (1 - p2to3Out) * getR(m, o + 1));
        } else {
          val += pOut * getR(m, o + 1);
        }

        // Pre-PA steal transition
        if (r1 && !r2 && sb2Att > 0) {
          val =
            (1 - sb2Att) * val +
            sb2Att *
              (sb2Succ * getR((m & 4) | 2, o) + (1 - sb2Succ) * getR(m & 4, o + 1));
        } else if (r2 && !r3 && sb3Att > 0) {
          val =
            (1 - sb3Att) * val +
            sb3Att *
              (sb3Succ * getR((m & 1) | 4, o) + (1 - sb3Succ) * getR(m & 1, o + 1));
        }

        R[idx(m, o)] = val;
      }
    }
  }

  return R[0] * 9;
}

/**
 * Maps expected R/G to estimated Elo via piecewise log-linear interpolation.
 */
export function rpgToEstimatedElo(expectedRPG: number): number {
  const safeR = Math.max(0.05, expectedRPG);
  if (safeR <= RPG_TO_ELO_ANCHORS[0][0]) {
    return RPG_TO_ELO_ANCHORS[0][1];
  }
  const last = RPG_TO_ELO_ANCHORS[RPG_TO_ELO_ANCHORS.length - 1];
  if (safeR >= last[0]) {
    return last[1];
  }

  const logR = Math.log(safeR);
  for (let i = 0; i < RPG_TO_ELO_ANCHORS.length - 1; i++) {
    const [r0, e0] = RPG_TO_ELO_ANCHORS[i];
    const [r1, e1] = RPG_TO_ELO_ANCHORS[i + 1];
    if (safeR >= r0 && safeR <= r1) {
      const t = (logR - Math.log(r0)) / (Math.log(r1) - Math.log(r0));
      return e0 + t * (e1 - e0);
    }
  }
  return 1500;
}

/**
 * Converts a total 9-batter budget cost (0..4320) to the Elo of a uniform-attribute lineup
 * with the exact same total point budget.
 */
export function budgetCostToBaselineElo(totalBudgetCost: number): number {
  const maxCostPerAttr =
    PROGRESSIVE_COST_THRESHOLD + PROGRESSIVE_COST_MULTIPLIER * (100 - PROGRESSIVE_COST_THRESHOLD);
  const costPerAttr = clamp(totalBudgetCost / 36, 0, maxCostPerAttr);
  const uniformAttr =
    costPerAttr <= PROGRESSIVE_COST_THRESHOLD
      ? costPerAttr
      : PROGRESSIVE_COST_THRESHOLD +
        (costPerAttr - PROGRESSIVE_COST_THRESHOLD) / PROGRESSIVE_COST_MULTIPLIER;

  if (uniformAttr <= ATTR_TO_ELO_ANCHORS[0][0]) {
    return ATTR_TO_ELO_ANCHORS[0][1];
  }
  const last = ATTR_TO_ELO_ANCHORS[ATTR_TO_ELO_ANCHORS.length - 1];
  if (uniformAttr >= last[0]) {
    return last[1];
  }

  for (let i = 0; i < ATTR_TO_ELO_ANCHORS.length - 1; i++) {
    const [a0, e0] = ATTR_TO_ELO_ANCHORS[i];
    const [a1, e1] = ATTR_TO_ELO_ANCHORS[i + 1];
    if (uniformAttr >= a0 && uniformAttr <= a1) {
      const t = (uniformAttr - a0) / (a1 - a0);
      return e0 + t * (e1 - e0);
    }
  }
  return 1500;
}

/**
 * Estimates a lineup's theoretical Elo, expected R/G, point-equivalent baseline Elo,
 * and point allocation efficiency delta without running a simulation.
 */
export function estimateLineupElo(lineup: readonly BatterConfig[]): LineupEloEstimate {
  const totalBudgetUsed = calculateLineupTotalCost([...lineup]);
  const expectedRunsPerGame = estimateLineupExpectedRPG(lineup);
  const estimatedElo = rpgToEstimatedElo(expectedRunsPerGame);
  const pointBaselineElo = budgetCostToBaselineElo(totalBudgetUsed);

  return {
    estimatedElo,
    expectedRunsPerGame,
    pointBaselineElo,
    allocationEfficiencyDelta: estimatedElo - pointBaselineElo,
    totalBudgetUsed,
  };
}
