import type {
  BatterConfig,
  BatterCountingStats,
  BatterStats,
  EloTrajectoryPoint,
  GameRulesConfig,
  HeadToHeadSummary,
  HeadToHeadTeamSummary,
  LeagueAverages,
  MonteCarloResult,
  RuleImpactSummary,
  TeamConfig,
  TeamMonteCarloSummary,
} from './types.ts';
import {
  WOBA_WEIGHTS,
  calculateLineupTotalCost,
  createBaselineLineup,
} from './constants.ts';
import {
  INITIAL_ELO,
  computeExpectedWinProb,
  computeGameEloUpdate,
} from './elo.ts';
import { estimateLineupElo } from './eloEstimator.ts';
import { cloneGameRules, normalizeGameRules } from './gameRules.ts';
import { createEmptyCountingStats, simulateGame } from './gameSimulator.ts';
import { createPRNG } from './prng.ts';
import { clamp } from './probability.ts';
import {
  computeBatterDerivedStats,
  computePythagoreanWinPct,
} from './seasonSimulator.ts';

export const DEFAULT_H2H_GAMES_PER_SEASON = 162;
export const DEFAULT_H2H_SEASONS = 30;
export const H2H_GAME_OPTIONS = [7, 162, 1000] as const;

export interface HeadToHeadSimulationOptions {
  teamALineup: BatterConfig[];
  teamBLineup: BatterConfig[];
  teamAName?: string;
  teamBName?: string;
  seasons: number;
  gamesPerSeason?: number;
  seed: number;
  gameRules?: GameRulesConfig;
  onProgress?: (completedSeasons: number, totalSeasons: number) => void;
}

/**
 * Exact analytical Best-of-7 series win probability for a team with single-game win% p:
 * P(win 4 before losing 4) = p^4 * (1 + 4q + 10q^2 + 20q^3), where q = 1 - p.
 */
export function computeBestOfSevenWinProb(singleGameWinPct: number): number {
  const p = clamp(singleGameWinPct, 0, 1);
  const q = 1 - p;
  const p4 = p * p * p * p;
  return p4 * (1 + 4 * q + 10 * q * q + 20 * q * q * q);
}

export function createOpponentBaselineLineup(): BatterConfig[] {
  return createBaselineLineup('H2H-B', false).map((b, idx) => ({
    ...b,
    id: `H2H-B-B${idx + 1}`,
    name: `對手第 ${idx + 1} 棒`,
    slot: idx + 1,
    attributes: { ...b.attributes },
  }));
}

function normalizeTeamLineup(
  rawLineup: readonly BatterConfig[],
  teamId: string,
  defaultPrefix: string
): BatterConfig[] {
  const sorted = [...rawLineup].sort((a, b) => a.slot - b.slot);
  return Array.from({ length: 9 }, (_, i) => {
    const src = sorted[i];
    return {
      id: `${teamId}-B${i + 1}`,
      name: src?.name || `${defaultPrefix}第 ${i + 1} 棒`,
      slot: i + 1,
      attributes: src
        ? {
            contact: clamp(Math.round(src.attributes.contact), 0, 100),
            power: clamp(Math.round(src.attributes.power), 0, 100),
            speed: clamp(Math.round(src.attributes.speed), 0, 100),
            eye: clamp(Math.round(src.attributes.eye), 0, 100),
          }
        : { contact: 50, power: 50, speed: 50, eye: 50 },
    };
  });
}

function computeMeanAndSD(values: readonly number[]): {
  mean: number;
  stdDev: number;
  min: number;
  max: number;
} {
  const n = values.length;
  if (n === 0) {
    return { mean: 0, stdDev: 0, min: 0, max: 0 };
  }
  let sum = 0;
  let min = values[0];
  let max = values[0];
  for (let i = 0; i < n; i++) {
    const v = values[i];
    sum += v;
    if (v < min) min = v;
    if (v > max) max = v;
  }
  const mean = sum / n;
  if (n <= 1) {
    return { mean, stdDev: 0, min, max };
  }
  let sqDiff = 0;
  for (let i = 0; i < n; i++) {
    const d = values[i] - mean;
    sqDiff += d * d;
  }
  return {
    mean,
    stdDev: Math.sqrt(sqDiff / (n - 1)),
    min,
    max,
  };
}

function buildTrajectoryPoints(
  checkpoints: readonly number[],
  seasonHistory: readonly number[][]
): EloTrajectoryPoint[] {
  const seasons = seasonHistory.length;
  return checkpoints.map((game, idx) => {
    const vals: number[] = [];
    for (let s = 0; s < seasons; s++) {
      vals.push(seasonHistory[s][idx]);
    }
    const stats = computeMeanAndSD(vals);
    return {
      game,
      meanElo: stats.mean,
      stdDevElo: stats.stdDev,
      minElo: stats.min,
      maxElo: stats.max,
    };
  });
}

function buildLeagueAveragesFromBatters(
  avgBattersA: readonly BatterCountingStats[],
  avgBattersB: readonly BatterCountingStats[],
  avgRunsA: number,
  avgRunsB: number,
  gamesPerSeason: number
): LeagueAverages {
  const all = [...avgBattersA, ...avgBattersB];
  let pa = 0;
  let ab = 0;
  let h = 0;
  let single = 0;
  let double = 0;
  let triple = 0;
  let hr = 0;
  let tb = 0;
  let bb = 0;
  let k = 0;
  let sb = 0;
  let cs = 0;
  let gidp = 0;

  for (const b of all) {
    pa += b.pa;
    ab += b.ab;
    h += b.h;
    single += b.single;
    double += b.double;
    triple += b.triple;
    hr += b.hr;
    tb += b.tb;
    bb += b.bb;
    k += b.k;
    sb += b.sb;
    cs += b.cs;
    gidp += b.gidp;
  }

  const totalRuns = avgRunsA + avgRunsB;
  const avg = ab > 0 ? h / ab : 0.25;
  const obp = pa > 0 ? (h + bb) / pa : 0.32;
  const slg = ab > 0 ? tb / ab : 0.4;
  const ops = obp + slg;
  const woba =
    pa > 0
      ? (WOBA_WEIGHTS.bb * bb +
          WOBA_WEIGHTS.single * single +
          WOBA_WEIGHTS.double * double +
          WOBA_WEIGHTS.triple * triple +
          WOBA_WEIGHTS.hr * hr) /
        pa
      : 0.32;

  return {
    pa,
    ab,
    r: totalRuns,
    h,
    single,
    double,
    triple,
    hr,
    tb,
    bb,
    k,
    avg,
    obp,
    slg,
    ops,
    woba,
    runsPerGame: gamesPerSeason > 0 ? totalRuns / (2 * gamesPerSeason) : 4.5,
    runsPerPA: pa > 0 ? totalRuns / pa : 0.115,
    hrPerTeamSeason: hr / 2,
    sb,
    cs,
    gidp,
  };
}

/**
 * Runs a two-team (1v1) head-to-head Monte Carlo simulation across N seasons
 * with strict home/away alternation and zero-sum Elo tracking.
 */
export function runHeadToHeadSimulation(
  options: HeadToHeadSimulationOptions
): MonteCarloResult {
  const startTime =
    typeof performance !== 'undefined' ? performance.now() : Date.now();

  const seasons = Math.max(1, Math.round(options.seasons));
  const gamesPerSeason = Math.max(
    1,
    Math.round(options.gamesPerSeason ?? DEFAULT_H2H_GAMES_PER_SEASON)
  );
  const activeRules = normalizeGameRules(options.gameRules);
  const teamAName = options.teamAName?.trim() || 'A 隊 (我方打線)';
  const teamBName = options.teamBName?.trim() || 'B 隊 (對手打線)';

  const teamALineup = normalizeTeamLineup(options.teamALineup, 'H2H-A', 'A隊');
  const teamBLineup = normalizeTeamLineup(options.teamBLineup, 'H2H-B', 'B隊');

  const teamAConfig: TeamConfig = {
    id: 'H2H-A',
    name: teamAName,
    abbrev: 'TMA',
    league: 'AL',
    division: 'East',
    isUserTeam: true,
    lineup: teamALineup,
  };

  const teamBConfig: TeamConfig = {
    id: 'H2H-B',
    name: teamBName,
    abbrev: 'TMB',
    league: 'NL',
    division: 'East',
    isUserTeam: false,
    lineup: teamBLineup,
  };

  const estA = estimateLineupElo(teamALineup);
  const estB = estimateLineupElo(teamBLineup);
  const budgetA = calculateLineupTotalCost(teamALineup);
  const budgetB = calculateLineupTotalCost(teamBLineup);

  const step = gamesPerSeason <= 200 ? 1 : 5;
  const checkpoints: number[] = [0];
  for (let g = step; g <= gamesPerSeason; g += step) {
    checkpoints.push(g);
  }
  if (checkpoints[checkpoints.length - 1] !== gamesPerSeason) {
    checkpoints.push(gamesPerSeason);
  }

  const totalBatterA: BatterCountingStats[] = Array.from({ length: 9 }, () =>
    createEmptyCountingStats()
  );
  const totalBatterB: BatterCountingStats[] = Array.from({ length: 9 }, () =>
    createEmptyCountingStats()
  );

  const winsAHist: number[] = [];
  const winsBHist: number[] = [];
  const runsAHist: number[] = [];
  const runsBHist: number[] = [];
  const endEloAHist: number[] = [];
  const endEloBHist: number[] = [];
  const eloTrajAHist: number[][] = [];
  const eloTrajBHist: number[][] = [];

  let peakEloA = INITIAL_ELO;
  let valleyEloA = INITIAL_ELO;
  let peakEloB = INITIAL_ELO;
  let valleyEloB = INITIAL_ELO;

  let seasonWinsA = 0;
  let seasonWinsB = 0;
  let seasonTies = 0;

  let totalOneRunGames = 0;
  let totalOneRunWinsA = 0;
  let totalExtraInningGames = 0;
  let totalExtraInningWinsA = 0;
  let totalShutoutWinsA = 0;
  let totalShutoutWinsB = 0;

  let totalTwelfthInningGames = 0;
  let totalGuaranteedWalkOffGames = 0;
  let maxInningsObserved = 9;
  let totalUserCooledPA = 0;
  let totalUserFullShutoffPA = 0;
  let totalUserBlowoutGames = 0;
  let totalLeagueCooledPA = 0;

  for (let s = 0; s < seasons; s++) {
    const seasonSeed = (options.seed ^ ((s + 1) * 0x9e3779b1)) >>> 0;
    const rng = createPRNG(seasonSeed);

    const statsA = Array.from({ length: 9 }, () => createEmptyCountingStats());
    const statsB = Array.from({ length: 9 }, () => createEmptyCountingStats());

    let eloA = INITIAL_ELO;
    let eloB = INITIAL_ELO;
    const trajA: number[] = [INITIAL_ELO];
    const trajB: number[] = [INITIAL_ELO];

    let wA = 0;
    let wB = 0;
    let rA = 0;
    let rB = 0;

    for (let g = 0; g < gamesPerSeason; g++) {
      const teamAIsHome = (s + g) % 2 === 0;
      const awayTeam = teamAIsHome ? teamBConfig : teamAConfig;
      const homeTeam = teamAIsHome ? teamAConfig : teamBConfig;
      const awayStats = teamAIsHome ? statsB : statsA;
      const homeStats = teamAIsHome ? statsA : statsB;

      const res = simulateGame(
        g + 1,
        awayTeam,
        homeTeam,
        awayStats,
        homeStats,
        rng,
        undefined,
        activeRules
      );

      const gameRunsA = teamAIsHome ? res.homeRuns : res.awayRuns;
      const gameRunsB = teamAIsHome ? res.awayRuns : res.homeRuns;
      const aWon = gameRunsA > gameRunsB;

      rA += gameRunsA;
      rB += gameRunsB;
      if (aWon) {
        wA += 1;
      } else {
        wB += 1;
      }

      if (Math.abs(gameRunsA - gameRunsB) === 1) {
        totalOneRunGames += 1;
        if (aWon) totalOneRunWinsA += 1;
      }
      if (res.innings > 9) {
        totalExtraInningGames += 1;
        if (aWon) totalExtraInningWinsA += 1;
      }
      if (aWon && gameRunsB === 0) {
        totalShutoutWinsA += 1;
      } else if (!aWon && gameRunsA === 0) {
        totalShutoutWinsB += 1;
      }

      if (res.innings > maxInningsObserved) {
        maxInningsObserved = res.innings;
      }
      if (activeRules.mode === 'mlbProGame' && res.innings >= activeRules.decider12th.maxInnings) {
        totalTwelfthInningGames += 1;
      }
      if (res.triggeredGuaranteedWalkOff) {
        totalGuaranteedWalkOffGames += 1;
      }

      const aCooled = teamAIsHome ? (res.homeCooledPA ?? 0) : (res.awayCooledPA ?? 0);
      const bCooled = teamAIsHome ? (res.awayCooledPA ?? 0) : (res.homeCooledPA ?? 0);
      const aFull = teamAIsHome ? (res.homeFullShutoffPA ?? 0) : (res.awayFullShutoffPA ?? 0);
      const aBlowout = teamAIsHome ? res.homeHadBlowoutLead : res.awayHadBlowoutLead;

      totalUserCooledPA += aCooled;
      totalUserFullShutoffPA += aFull;
      if (aBlowout) totalUserBlowoutGames += 1;
      totalLeagueCooledPA += aCooled + bCooled;

      const awayEloBefore = teamAIsHome ? eloB : eloA;
      const homeEloBefore = teamAIsHome ? eloA : eloB;
      const eloUpdate = computeGameEloUpdate(
        awayEloBefore,
        homeEloBefore,
        res.awayRuns,
        res.homeRuns
      );
      eloA = teamAIsHome ? eloUpdate.newHomeElo : eloUpdate.newAwayElo;
      eloB = teamAIsHome ? eloUpdate.newAwayElo : eloUpdate.newHomeElo;

      if (eloA > peakEloA) peakEloA = eloA;
      if (eloA < valleyEloA) valleyEloA = eloA;
      if (eloB > peakEloB) peakEloB = eloB;
      if (eloB < valleyEloB) valleyEloB = eloB;

      const gameNum = g + 1;
      if (gameNum % step === 0 || gameNum === gamesPerSeason) {
        trajA.push(eloA);
        trajB.push(eloB);
      }
    }

    if (wA > wB) {
      seasonWinsA += 1;
    } else if (wB > wA) {
      seasonWinsB += 1;
    } else {
      seasonTies += 1;
    }

    winsAHist.push(wA);
    winsBHist.push(wB);
    runsAHist.push(rA);
    runsBHist.push(rB);
    endEloAHist.push(eloA);
    endEloBHist.push(eloB);
    eloTrajAHist.push(trajA);
    eloTrajBHist.push(trajB);

    for (let i = 0; i < 9; i++) {
      const dstA = totalBatterA[i];
      const srcA = statsA[i];
      dstA.g += srcA.g;
      dstA.pa += srcA.pa;
      dstA.ab += srcA.ab;
      dstA.r += srcA.r;
      dstA.h += srcA.h;
      dstA.single += srcA.single;
      dstA.double += srcA.double;
      dstA.triple += srcA.triple;
      dstA.hr += srcA.hr;
      dstA.tb += srcA.tb;
      dstA.rbi += srcA.rbi;
      dstA.bb += srcA.bb;
      dstA.k += srcA.k;
      dstA.sb += srcA.sb;
      dstA.cs += srcA.cs;
      dstA.gidp += srcA.gidp;
      dstA.re24 += srcA.re24;
      dstA.wpa += srcA.wpa;

      const dstB = totalBatterB[i];
      const srcB = statsB[i];
      dstB.g += srcB.g;
      dstB.pa += srcB.pa;
      dstB.ab += srcB.ab;
      dstB.r += srcB.r;
      dstB.h += srcB.h;
      dstB.single += srcB.single;
      dstB.double += srcB.double;
      dstB.triple += srcB.triple;
      dstB.hr += srcB.hr;
      dstB.tb += srcB.tb;
      dstB.rbi += srcB.rbi;
      dstB.bb += srcB.bb;
      dstB.k += srcB.k;
      dstB.sb += srcB.sb;
      dstB.cs += srcB.cs;
      dstB.gidp += srcB.gidp;
      dstB.re24 += srcB.re24;
      dstB.wpa += srcB.wpa;
    }

    options.onProgress?.(s + 1, seasons);
  }

  const avgCounting = (totals: readonly BatterCountingStats[]): BatterCountingStats[] =>
    totals.map((t) => ({
      g: t.g / seasons,
      pa: t.pa / seasons,
      ab: t.ab / seasons,
      r: t.r / seasons,
      h: t.h / seasons,
      single: t.single / seasons,
      double: t.double / seasons,
      triple: t.triple / seasons,
      hr: t.hr / seasons,
      tb: t.tb / seasons,
      rbi: t.rbi / seasons,
      bb: t.bb / seasons,
      k: t.k / seasons,
      sb: t.sb / seasons,
      cs: t.cs / seasons,
      gidp: t.gidp / seasons,
      re24: t.re24 / seasons,
      wpa: t.wpa / seasons,
    }));

  const avgBattersA = avgCounting(totalBatterA);
  const avgBattersB = avgCounting(totalBatterB);

  const winStatsA = computeMeanAndSD(winsAHist);
  const winStatsB = computeMeanAndSD(winsBHist);
  const runsStatsA = computeMeanAndSD(runsAHist);
  const runsStatsB = computeMeanAndSD(runsBHist);
  const eloStatsA = computeMeanAndSD(endEloAHist);
  const eloStatsB = computeMeanAndSD(endEloBHist);

  const leagueAverages = buildLeagueAveragesFromBatters(
    avgBattersA,
    avgBattersB,
    runsStatsA.mean,
    runsStatsB.mean,
    gamesPerSeason
  );

  const teamABatters: BatterStats[] = avgBattersA.map((c, idx) =>
    computeBatterDerivedStats(
      c,
      teamALineup[idx].id,
      teamALineup[idx].name,
      teamAConfig.id,
      teamAConfig.abbrev,
      true,
      idx + 1,
      teamALineup[idx].attributes,
      leagueAverages
    )
  );

  const teamBBatters: BatterStats[] = avgBattersB.map((c, idx) =>
    computeBatterDerivedStats(
      c,
      teamBLineup[idx].id,
      teamBLineup[idx].name,
      teamBConfig.id,
      teamBConfig.abbrev,
      false,
      idx + 1,
      teamBLineup[idx].attributes,
      leagueAverages
    )
  );

  const avgWinPctA = gamesPerSeason > 0 ? winStatsA.mean / gamesPerSeason : 0.5;
  const avgWinPctB = gamesPerSeason > 0 ? winStatsB.mean / gamesPerSeason : 0.5;
  const pythWinPctA = computePythagoreanWinPct(runsStatsA.mean, runsStatsB.mean);
  const pythWinPctB = computePythagoreanWinPct(runsStatsB.mean, runsStatsA.mean);

  const seWA = seasons > 1 ? winStatsA.stdDev / Math.sqrt(seasons) : 0;
  const seWB = seasons > 1 ? winStatsB.stdDev / Math.sqrt(seasons) : 0;

  const h2hTeamA: HeadToHeadTeamSummary = {
    teamId: teamAConfig.id,
    teamName: teamAConfig.name,
    teamAbbrev: teamAConfig.abbrev,
    isTeamA: true,
    totalBudgetUsed: budgetA,
    estimatedElo: estA.estimatedElo,
    expectedRunsPerGame: estA.expectedRunsPerGame,
    pointBaselineElo: estA.pointBaselineElo,
    avgG: gamesPerSeason,
    avgW: winStatsA.mean,
    avgL: gamesPerSeason - winStatsA.mean,
    stdDevW: winStatsA.stdDev,
    ci95W: [winStatsA.mean - 1.96 * seWA, winStatsA.mean + 1.96 * seWA],
    minW: winStatsA.min,
    maxW: winStatsA.max,
    avgWinPct: avgWinPctA,
    avgR: runsStatsA.mean,
    avgRA: runsStatsB.mean,
    avgRunDiff: runsStatsA.mean - runsStatsB.mean,
    avgRunsPerGame: runsStatsA.mean / gamesPerSeason,
    avgRunsAllowedPerGame: runsStatsB.mean / gamesPerSeason,
    avgPythWinPct: pythWinPctA,
    avgPythW: pythWinPctA * gamesPerSeason,
    avgElo: eloStatsA.mean,
    deltaElo: eloStatsA.mean - INITIAL_ELO,
    stdDevElo: eloStatsA.stdDev,
    minElo: eloStatsA.min,
    maxElo: eloStatsA.max,
    peakElo: peakEloA,
    valleyElo: valleyEloA,
    seasonWinPct: (seasonWinsA / seasons) * 100,
    bestOfSevenWinPct: computeBestOfSevenWinProb(avgWinPctA) * 100,
    oneRunW: totalOneRunWinsA / seasons,
    oneRunL: (totalOneRunGames - totalOneRunWinsA) / seasons,
    extraInningW: totalExtraInningWinsA / seasons,
    extraInningL: (totalExtraInningGames - totalExtraInningWinsA) / seasons,
    shutoutW: totalShutoutWinsA / seasons,
  };

  const h2hTeamB: HeadToHeadTeamSummary = {
    teamId: teamBConfig.id,
    teamName: teamBConfig.name,
    teamAbbrev: teamBConfig.abbrev,
    isTeamA: false,
    totalBudgetUsed: budgetB,
    estimatedElo: estB.estimatedElo,
    expectedRunsPerGame: estB.expectedRunsPerGame,
    pointBaselineElo: estB.pointBaselineElo,
    avgG: gamesPerSeason,
    avgW: winStatsB.mean,
    avgL: gamesPerSeason - winStatsB.mean,
    stdDevW: winStatsB.stdDev,
    ci95W: [winStatsB.mean - 1.96 * seWB, winStatsB.mean + 1.96 * seWB],
    minW: winStatsB.min,
    maxW: winStatsB.max,
    avgWinPct: avgWinPctB,
    avgR: runsStatsB.mean,
    avgRA: runsStatsA.mean,
    avgRunDiff: runsStatsB.mean - runsStatsA.mean,
    avgRunsPerGame: runsStatsB.mean / gamesPerSeason,
    avgRunsAllowedPerGame: runsStatsA.mean / gamesPerSeason,
    avgPythWinPct: pythWinPctB,
    avgPythW: pythWinPctB * gamesPerSeason,
    avgElo: eloStatsB.mean,
    deltaElo: eloStatsB.mean - INITIAL_ELO,
    stdDevElo: eloStatsB.stdDev,
    minElo: eloStatsB.min,
    maxElo: eloStatsB.max,
    peakElo: peakEloB,
    valleyElo: valleyEloB,
    seasonWinPct: (seasonWinsB / seasons) * 100,
    bestOfSevenWinPct: computeBestOfSevenWinProb(avgWinPctB) * 100,
    oneRunW: (totalOneRunGames - totalOneRunWinsA) / seasons,
    oneRunL: totalOneRunWinsA / seasons,
    extraInningW: (totalExtraInningGames - totalExtraInningWinsA) / seasons,
    extraInningL: totalExtraInningWinsA / seasons,
    shutoutW: totalShutoutWinsB / seasons,
  };

  const toTeamMonteCarloSummary = (
    t: HeadToHeadTeamSummary,
    league: 'AL' | 'NL',
    isUserTeam: boolean
  ): TeamMonteCarloSummary => ({
    teamId: t.teamId,
    teamName: t.teamName,
    teamAbbrev: t.teamAbbrev,
    league,
    division: 'East',
    isUserTeam,
    seasons,
    avgG: t.avgG,
    avgW: t.avgW,
    avgL: t.avgL,
    stdDevW: t.stdDevW,
    ci95W: t.ci95W,
    minW: t.minW,
    maxW: t.maxW,
    avgWinPct: t.avgWinPct,
    avgR: t.avgR,
    avgRA: t.avgRA,
    avgRunDiff: t.avgRunDiff,
    avgRunsPerGame: t.avgRunsPerGame,
    avgPythWinPct: t.avgPythWinPct,
    avgPythW: t.avgPythW,
    divisionTitlePct: t.seasonWinPct,
    wildCardPct: 0,
    postseasonBerthPct: t.bestOfSevenWinPct,
    avgElo: t.avgElo,
    deltaElo: t.deltaElo,
    stdDevElo: t.stdDevElo,
    minElo: t.minElo,
    maxElo: t.maxElo,
    peakElo: t.peakElo,
    valleyElo: t.valleyElo,
  });

  const teamAEloTrajectory = buildTrajectoryPoints(checkpoints, eloTrajAHist);
  const teamBEloTrajectory = buildTrajectoryPoints(checkpoints, eloTrajBHist);

  const userTeamSummary = toTeamMonteCarloSummary(h2hTeamA, 'AL', true);
  const oppTeamSummary = toTeamMonteCarloSummary(h2hTeamB, 'NL', false);

  const totalUserPA = avgBattersA.reduce((acc, b) => acc + b.pa, 0);
  const totalTeamBPA = avgBattersB.reduce((acc, b) => acc + b.pa, 0);
  const totalLeaguePA = totalUserPA + totalTeamBPA;

  const ruleImpact: RuleImpactSummary = {
    extraInningGames: totalExtraInningGames / seasons,
    twelfthInningGames: totalTwelfthInningGames / seasons,
    guaranteedWalkOffGames: totalGuaranteedWalkOffGames / seasons,
    maxInningsObserved,
    userTeamCooledPA: totalUserCooledPA / seasons,
    userTeamFullShutoffPA: totalUserFullShutoffPA / seasons,
    userTeamCooledPAPct:
      totalUserPA > 0 ? ((totalUserCooledPA / seasons) / totalUserPA) * 100 : 0,
    userTeamBlowoutGames: totalUserBlowoutGames / seasons,
    leagueCooledPAPct:
      totalLeaguePA > 0
        ? ((totalLeagueCooledPA / seasons) / totalLeaguePA) * 100
        : 0,
  };

  const headToHeadSummary: HeadToHeadSummary = {
    gamesPerSeason,
    totalGamesSimulated: seasons * gamesPerSeason,
    teamA: h2hTeamA,
    teamB: h2hTeamB,
    seasonTiePct: (seasonTies / seasons) * 100,
    avgOneRunGames: totalOneRunGames / seasons,
    avgExtraInningGames: totalExtraInningGames / seasons,
    avgShutoutGames: (totalShutoutWinsA + totalShutoutWinsB) / seasons,
    preMatchEstimatedEloDiff: estA.estimatedElo - estB.estimatedElo,
    preMatchExpectedWinPctA: computeExpectedWinProb(
      estA.estimatedElo,
      estB.estimatedElo
    ),
    teamAEloTrajectory,
    teamBEloTrajectory,
    teamABatters,
    teamBBatters,
  };

  const endTime =
    typeof performance !== 'undefined' ? performance.now() : Date.now();

  return {
    seasons,
    seed: options.seed,
    elapsedMs: Math.max(0, endTime - startTime),
    competitionMode: 'headToHead',
    gamesPerSeason,
    userTeamId: teamAConfig.id,
    userTeamSummary,
    teamSummaries: [userTeamSummary, oppTeamSummary],
    userBatters: teamABatters,
    allBatters: [...teamABatters, ...teamBBatters],
    leagueAverages,
    userEloTrajectory: teamAEloTrajectory,
    userEstimatedElo: estA.estimatedElo,
    userPointBaselineElo: estA.pointBaselineElo,
    gameRules: cloneGameRules(activeRules),
    ruleImpact,
    headToHeadSummary,
  };
}
