import type {
  BatterConfig,
  BatterCountingStats,
  BatterStats,
  EloTrajectoryPoint,
  GameRulesConfig,
  LeagueAverages,
  MonteCarloResult,
  RuleImpactSummary,
  TeamMonteCarloSummary,
} from './types.ts';
import { WOBA_WEIGHTS, createLeagueTeams } from './constants.ts';
import { INITIAL_ELO } from './elo.ts';
import { estimateLineupElo } from './eloEstimator.ts';
import { cloneGameRules, normalizeGameRules } from './gameRules.ts';
import { createEmptyCountingStats } from './gameSimulator.ts';
import { createPRNG } from './prng.ts';
import { generateMLBSchedule } from './scheduleGenerator.ts';
import {
  computeBatterDerivedStats,
  computePythagoreanWinPct,
  simulateSeason,
} from './seasonSimulator.ts';

export interface MonteCarloOptions {
  userLineup?: BatterConfig[];
  userTeamId?: string;
  seasons: number;
  seed: number;
  gameRules?: GameRulesConfig;
  onProgress?: (completedSeasons: number, totalSeasons: number) => void;
}

export function runMonteCarloSimulation(options: MonteCarloOptions): MonteCarloResult {
  const {
    userLineup,
    userTeamId = 'AL-E-1',
    seasons,
    seed,
    gameRules,
    onProgress,
  } = options;

  const activeRules = normalizeGameRules(gameRules);
  const startTime = performance.now();
  const nSeasons = Math.max(1, Math.round(seasons));
  const rng = createPRNG(seed);
  const teams = createLeagueTeams(userLineup, userTeamId);
  const schedule = generateMLBSchedule(teams);

  const TRAJECTORY_LEN = 163;
  const trajSumDelta = new Float64Array(TRAJECTORY_LEN);
  const trajSumSqDelta = new Float64Array(TRAJECTORY_LEN);
  const trajMin = new Float64Array(TRAJECTORY_LEN).fill(Infinity);
  const trajMax = new Float64Array(TRAJECTORY_LEN).fill(-Infinity);

  // Per-team accumulators across N seasons
  const teamAccMap = new Map<
    string,
    {
      wList: number[];
      eloList: number[];
      totalG: number;
      totalW: number;
      totalL: number;
      totalR: number;
      totalRA: number;
      totalElo: number;
      peakElo: number;
      valleyElo: number;
      divTitles: number;
      wildCards: number;
      postseasonBerths: number;
    }
  >();

  // Per-batter counting accumulators across N seasons (keyed by playerId)
  const batterAccMap = new Map<string, BatterCountingStats>();

  for (const t of teams) {
    teamAccMap.set(t.id, {
      wList: [],
      eloList: [],
      totalG: 0,
      totalW: 0,
      totalL: 0,
      totalR: 0,
      totalRA: 0,
      totalElo: 0,
      peakElo: -Infinity,
      valleyElo: Infinity,
      divTitles: 0,
      wildCards: 0,
      postseasonBerths: 0,
    });
    for (const b of t.lineup) {
      batterAccMap.set(b.id, createEmptyCountingStats());
    }
  }

  let totalLgPA = 0;
  let totalLgAB = 0;
  let totalLgR = 0;
  let totalLgH = 0;
  let totalLg1B = 0;
  let totalLg2B = 0;
  let totalLg3B = 0;
  let totalLgHR = 0;
  let totalLgTB = 0;
  let totalLgBB = 0;
  let totalLgK = 0;
  let totalLgSB = 0;
  let totalLgCS = 0;
  let totalLgGIDP = 0;

  let totalExtraInningGames = 0;
  let totalTwelfthInningGames = 0;
  let totalGuaranteedWalkOffGames = 0;
  let maxInningsObserved = 9;
  let totalUserCooledPA = 0;
  let totalUserFullShutoffPA = 0;
  let totalUserCooledPAPct = 0;
  let totalUserBlowoutGames = 0;
  let totalLeagueCooledPAPct = 0;

  for (let s = 0; s < nSeasons; s++) {
    const seasonRes = simulateSeason(s + 1, teams, rng, schedule, activeRules);

    const ri = seasonRes.ruleImpact;
    totalExtraInningGames += ri.extraInningGames;
    totalTwelfthInningGames += ri.twelfthInningGames;
    totalGuaranteedWalkOffGames += ri.guaranteedWalkOffGames;
    if (ri.maxInningsObserved > maxInningsObserved) maxInningsObserved = ri.maxInningsObserved;
    totalUserCooledPA += ri.userTeamCooledPA;
    totalUserFullShutoffPA += ri.userTeamFullShutoffPA;
    totalUserCooledPAPct += ri.userTeamCooledPAPct;
    totalUserBlowoutGames += ri.userTeamBlowoutGames;
    totalLeagueCooledPAPct += ri.leagueCooledPAPct;

    for (const tSum of seasonRes.teams) {
      const acc = teamAccMap.get(tSum.teamId)!;
      acc.wList.push(tSum.w);
      acc.eloList.push(tSum.elo);
      acc.totalG += tSum.g;
      acc.totalW += tSum.w;
      acc.totalL += tSum.l;
      acc.totalR += tSum.r;
      acc.totalRA += tSum.ra;
      acc.totalElo += tSum.elo;
      if (tSum.peakElo > acc.peakElo) acc.peakElo = tSum.peakElo;
      if (tSum.valleyElo < acc.valleyElo) acc.valleyElo = tSum.valleyElo;
      if (tSum.isDivisionChampion) acc.divTitles += 1;
      if (tSum.isWildCard) acc.wildCards += 1;
      if (tSum.madePostseason) acc.postseasonBerths += 1;
    }

    for (let g = 0; g < TRAJECTORY_LEN; g++) {
      const val = seasonRes.userEloHistory[g] ?? INITIAL_ELO;
      const d = val - INITIAL_ELO;
      trajSumDelta[g] += d;
      trajSumSqDelta[g] += d * d;
      if (val < trajMin[g]) trajMin[g] = val;
      if (val > trajMax[g]) trajMax[g] = val;
    }

    for (const bStat of seasonRes.batters) {
      const bAcc = batterAccMap.get(bStat.playerId)!;
      bAcc.g += bStat.g;
      bAcc.pa += bStat.pa;
      bAcc.ab += bStat.ab;
      bAcc.r += bStat.r;
      bAcc.h += bStat.h;
      bAcc.single += bStat.single;
      bAcc.double += bStat.double;
      bAcc.triple += bStat.triple;
      bAcc.hr += bStat.hr;
      bAcc.tb += bStat.tb;
      bAcc.rbi += bStat.rbi;
      bAcc.bb += bStat.bb;
      bAcc.k += bStat.k;
      bAcc.sb += bStat.sb;
      bAcc.cs += bStat.cs;
      bAcc.gidp += bStat.gidp;
      bAcc.re24 += bStat.re24;
      bAcc.wpa += bStat.wpa;
    }

    const lg = seasonRes.leagueAverages;
    totalLgPA += lg.pa;
    totalLgAB += lg.ab;
    totalLgR += lg.r;
    totalLgH += lg.h;
    totalLg1B += lg.single;
    totalLg2B += lg.double;
    totalLg3B += lg.triple;
    totalLgHR += lg.hr;
    totalLgTB += lg.tb;
    totalLgBB += lg.bb;
    totalLgK += lg.k;
    totalLgSB += lg.sb ?? 0;
    totalLgCS += lg.cs ?? 0;
    totalLgGIDP += lg.gidp ?? 0;

    if (onProgress) {
      onProgress(s + 1, nSeasons);
    }
  }

  // Compute aggregated multi-season league averages (per season basis for counting, overall for rates)
  const lgAVG = totalLgAB > 0 ? totalLgH / totalLgAB : 0.250;
  const lgOBP = totalLgPA > 0 ? (totalLgH + totalLgBB) / totalLgPA : 0.320;
  const lgSLG = totalLgAB > 0 ? totalLgTB / totalLgAB : 0.400;
  const lgOPS = lgOBP + lgSLG;
  const lgWOBA =
    totalLgPA > 0
      ? (WOBA_WEIGHTS.bb * totalLgBB +
          WOBA_WEIGHTS.single * totalLg1B +
          WOBA_WEIGHTS.double * totalLg2B +
          WOBA_WEIGHTS.triple * totalLg3B +
          WOBA_WEIGHTS.hr * totalLgHR) /
        totalLgPA
      : 0.315;

  const totalTeamGamesAcrossSeasons = nSeasons * schedule.length * 2;
  const leagueAverages: LeagueAverages = {
    pa: totalLgPA / nSeasons,
    ab: totalLgAB / nSeasons,
    r: totalLgR / nSeasons,
    h: totalLgH / nSeasons,
    single: totalLg1B / nSeasons,
    double: totalLg2B / nSeasons,
    triple: totalLg3B / nSeasons,
    hr: totalLgHR / nSeasons,
    tb: totalLgTB / nSeasons,
    bb: totalLgBB / nSeasons,
    k: totalLgK / nSeasons,
    avg: lgAVG,
    obp: lgOBP,
    slg: lgSLG,
    ops: lgOPS,
    woba: lgWOBA,
    runsPerGame: totalTeamGamesAcrossSeasons > 0 ? totalLgR / totalTeamGamesAcrossSeasons : 4.5,
    runsPerPA: totalLgPA > 0 ? totalLgR / totalLgPA : 0.118,
    hrPerTeamSeason: totalLgHR / (nSeasons * teams.length),
    sb: totalLgSB / nSeasons,
    cs: totalLgCS / nSeasons,
    gidp: totalLgGIDP / nSeasons,
  };

  // Build TeamMonteCarloSummary list
  const teamSummaries: TeamMonteCarloSummary[] = [];
  for (const t of teams) {
    const acc = teamAccMap.get(t.id)!;
    const avgG = acc.totalG / nSeasons;
    const avgW = acc.totalW / nSeasons;
    const avgL = acc.totalL / nSeasons;
    const avgWinPct = acc.totalG > 0 ? acc.totalW / acc.totalG : 0.5;
    const avgR = acc.totalR / nSeasons;
    const avgRA = acc.totalRA / nSeasons;
    const avgRunDiff = avgR - avgRA;
    const avgRunsPerGame = acc.totalG > 0 ? acc.totalR / acc.totalG : 4.5;
    const avgPythWinPct = computePythagoreanWinPct(acc.totalR, acc.totalRA);
    const avgPythW = avgG * avgPythWinPct;

    let varianceW = 0;
    let minW = Infinity;
    let maxW = -Infinity;
    for (const w of acc.wList) {
      if (w < minW) minW = w;
      if (w > maxW) maxW = w;
      varianceW += (w - avgW) * (w - avgW);
    }
    const stdDevW = nSeasons > 1 ? Math.sqrt(varianceW / (nSeasons - 1)) : 0;
    const margin95 = nSeasons > 1 ? 1.96 * (stdDevW / Math.sqrt(nSeasons)) : 0;

    const avgElo = acc.totalElo / nSeasons;
    const deltaElo = avgElo - INITIAL_ELO;
    let varianceElo = 0;
    let minElo = Infinity;
    let maxElo = -Infinity;
    for (const e of acc.eloList) {
      if (e < minElo) minElo = e;
      if (e > maxElo) maxElo = e;
      varianceElo += (e - avgElo) * (e - avgElo);
    }
    const stdDevElo = nSeasons > 1 ? Math.sqrt(varianceElo / (nSeasons - 1)) : 0;

    teamSummaries.push({
      teamId: t.id,
      teamName: t.name,
      teamAbbrev: t.abbrev,
      league: t.league,
      division: t.division,
      isUserTeam: t.isUserTeam,
      seasons: nSeasons,
      avgG,
      avgW,
      avgL,
      stdDevW,
      ci95W: [avgW - margin95, avgW + margin95],
      minW: minW === Infinity ? 0 : minW,
      maxW: maxW === -Infinity ? 0 : maxW,
      avgWinPct,
      avgR,
      avgRA,
      avgRunDiff,
      avgRunsPerGame,
      avgPythWinPct,
      avgPythW,
      divisionTitlePct: (acc.divTitles / nSeasons) * 100,
      wildCardPct: (acc.wildCards / nSeasons) * 100,
      postseasonBerthPct: (acc.postseasonBerths / nSeasons) * 100,
      avgElo,
      deltaElo,
      stdDevElo,
      minElo: minElo === Infinity ? INITIAL_ELO : minElo,
      maxElo: maxElo === -Infinity ? INITIAL_ELO : maxElo,
      peakElo: acc.peakElo === -Infinity ? INITIAL_ELO : acc.peakElo,
      valleyElo: acc.valleyElo === Infinity ? INITIAL_ELO : acc.valleyElo,
    });
  }

  // Build per-season average BatterStats for all 270 batters
  const allBatters: BatterStats[] = [];
  for (const t of teams) {
    for (const cfg of t.lineup) {
      const totalB = batterAccMap.get(cfg.id)!;
      const avgCounting: BatterCountingStats = {
        g: totalB.g / nSeasons,
        pa: totalB.pa / nSeasons,
        ab: totalB.ab / nSeasons,
        r: totalB.r / nSeasons,
        h: totalB.h / nSeasons,
        single: totalB.single / nSeasons,
        double: totalB.double / nSeasons,
        triple: totalB.triple / nSeasons,
        hr: totalB.hr / nSeasons,
        tb: totalB.tb / nSeasons,
        rbi: totalB.rbi / nSeasons,
        bb: totalB.bb / nSeasons,
        k: totalB.k / nSeasons,
        sb: totalB.sb / nSeasons,
        cs: totalB.cs / nSeasons,
        gidp: totalB.gidp / nSeasons,
        re24: totalB.re24 / nSeasons,
        wpa: totalB.wpa / nSeasons,
      };
      allBatters.push(
        computeBatterDerivedStats(
          avgCounting,
          cfg.id,
          cfg.name,
          t.id,
          t.abbrev,
          t.isUserTeam,
          cfg.slot,
          cfg.attributes,
          leagueAverages
        )
      );
    }
  }

  const userTeamSummary =
    teamSummaries.find((t) => t.teamId === userTeamId) ?? teamSummaries[0];
  const userBatters = allBatters
    .filter((b) => b.teamId === userTeamId)
    .sort((a, b) => a.slot - b.slot);

  const userEloTrajectory: EloTrajectoryPoint[] = [];
  for (let g = 0; g < TRAJECTORY_LEN; g++) {
    const meanDelta = trajSumDelta[g] / nSeasons;
    const meanElo = INITIAL_ELO + meanDelta;
    const variance =
      nSeasons > 1
        ? Math.max(0, (trajSumSqDelta[g] - nSeasons * meanDelta * meanDelta) / (nSeasons - 1))
        : 0;
    userEloTrajectory.push({
      game: g,
      meanElo,
      stdDevElo: Math.sqrt(variance),
      minElo: trajMin[g] === Infinity ? INITIAL_ELO : trajMin[g],
      maxElo: trajMax[g] === -Infinity ? INITIAL_ELO : trajMax[g],
    });
  }

  const elapsedMs = performance.now() - startTime;

  const ruleImpact: RuleImpactSummary = {
    extraInningGames: totalExtraInningGames / nSeasons,
    twelfthInningGames: totalTwelfthInningGames / nSeasons,
    guaranteedWalkOffGames: totalGuaranteedWalkOffGames / nSeasons,
    maxInningsObserved,
    userTeamCooledPA: totalUserCooledPA / nSeasons,
    userTeamFullShutoffPA: totalUserFullShutoffPA / nSeasons,
    userTeamCooledPAPct: totalUserCooledPAPct / nSeasons,
    userTeamBlowoutGames: totalUserBlowoutGames / nSeasons,
    leagueCooledPAPct: totalLeagueCooledPAPct / nSeasons,
  };

  const userTeam = teams.find((t) => t.id === userTeamId) ?? teams[0];
  const userEloEstimate = estimateLineupElo(userTeam.lineup);

  return {
    seasons: nSeasons,
    seed,
    elapsedMs,
    userTeamId,
    userTeamSummary,
    teamSummaries,
    userBatters,
    allBatters,
    leagueAverages,
    userEloTrajectory,
    userEstimatedElo: userEloEstimate.estimatedElo,
    userPointBaselineElo: userEloEstimate.pointBaselineElo,
    gameRules: cloneGameRules(activeRules),
    ruleImpact,
  };
}
