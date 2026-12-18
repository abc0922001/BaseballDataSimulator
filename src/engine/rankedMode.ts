import type {
  BatterConfig,
  BatterCountingStats,
  BatterStats,
  EloTrajectoryPoint,
  GameRulesConfig,
  LeagueAverages,
  MonteCarloResult,
  RankedArchetype,
  RankedDistributionBin,
  RankedModeConfig,
  RankedSimulationSummary,
  RankedTeamSummary,
  RuleImpactSummary,
  TeamConfig,
  TeamMonteCarloSummary,
} from './types.ts';
import type { PRNG } from './prng.ts';
import { createPRNG } from './prng.ts';
import { WOBA_WEIGHTS, createBaselineLineup } from './constants.ts';
import { INITIAL_ELO, computeGameEloUpdate } from './elo.ts';
import { estimateLineupElo } from './eloEstimator.ts';
import { cloneGameRules, normalizeGameRules } from './gameRules.ts';
import {
  applyPAOutcomeToBases,
  createEmptyCountingStats,
  simulateGame,
  type BasesState,
} from './gameSimulator.ts';
import {
  clamp,
  computePAProbabilities,
  resolvePlateAppearanceFromProbabilities,
} from './probability.ts';
import { computeBatterDerivedStats, computePythagoreanWinPct } from './seasonSimulator.ts';

export const DEFAULT_RANKED_CONFIG: RankedModeConfig = {
  opponentCount: 99,
  eloMean: 1500,
  eloStdDev: 130,
  eloMin: 1200,
  eloMax: 1900,
  gamesPerSeason: 1000,
};

export const DEFAULT_RANKED_SEASONS = 100;
export const RANKED_TRAJECTORY_STEP = 5;
export const RANKED_MATCHMAKING_WINDOW = 40;

const SHELL_GAPS = [57, 23, 10, 4, 1] as const;

function sortMatchOrderByKeyDesc(order: Int32Array, keys: Float64Array): void {
  const n = order.length;
  for (let g = 0; g < SHELL_GAPS.length; g++) {
    const gap = SHELL_GAPS[g];
    for (let i = gap; i < n; i++) {
      const temp = order[i];
      const tempKey = keys[temp];
      let j = i;
      while (j >= gap && keys[order[j - gap]] < tempKey) {
        order[j] = order[j - gap];
        j -= gap;
      }
      order[j] = temp;
    }
  }
}

const ROSTER_SEED_XOR = 0x9e3779b9;
const NPC_POOL_SAMPLE_GAMES = 300;
const DIST_BIN_WIDTH = 50;

/**
 * Calibrated piecewise-linear anchor table mapping target hidden Elo (1200..1900)
 * to uniform 4-attribute team rating (0..100), calibrated against all-50 baseline.
 */
const ELO_TO_ATTR_ANCHORS: readonly [number, number][] = [
  [1200, 23.8],
  [1275, 30.0],
  [1335, 35.0],
  [1393, 40.0],
  [1446, 45.0],
  [1500, 50.0],
  [1580, 55.0],
  [1660, 60.0],
  [1740, 65.0],
  [1815, 70.0],
  [1900, 75.2],
];

const ARCHETYPES: readonly RankedArchetype[] = [
  'balanced',
  'slugger',
  'contact',
  'speed',
  'patient',
];

const CITY_PREFIXES: readonly string[] = [
  '台北', '台中', '台南', '高雄', '桃園', '新竹', '新北', '基隆', '嘉義', '花蓮',
  '東京', '大阪', '橫濱', '札幌', '福岡', '名古屋', '神戶', '仙台', '廣島', '千葉',
  '首爾', '釜山', '仁川', '大邱', '紐約', '波士頓', '芝加哥', '洛杉磯', '舊金山', '西雅圖',
  '休士頓', '亞特蘭大', '費城', '聖地牙哥', '丹佛', '多倫多', '邁阿密', '巴爾的摩', '克里夫蘭', '明尼蘇達',
  '底特律', '堪薩斯', '奧克蘭', '德州', '聖路易', '密爾瓦基', '辛辛那提', '匹茲堡', '亞利桑那', '科羅拉多',
];

const TEAM_SUFFIXES: readonly string[] = [
  '獅隊', '象隊', '鷹隊', '龍隊', '悍將', '桃猿', '巨砲', '遊騎兵', '水手', '藍鳥',
  '紅襪', '太空人', '道奇', '勇士', '教士', '運動家', '光芒', '皇家', '雙城', '紅人',
];

export interface RankedOpponentTeam extends TeamConfig {
  hiddenElo: number;
  archetype: RankedArchetype;
}

export interface RankedSimulationOptions {
  userLineup?: BatterConfig[];
  userTeamName?: string;
  seasons?: number;
  seed: number;
  gameRules?: GameRulesConfig;
  rankedConfig?: Partial<RankedModeConfig>;
  onProgress?: (completedSeasons: number, totalSeasons: number) => void;
}

interface NpcScorePool {
  reg9: Uint8Array;
  extra1: Uint8Array;
}

export function normalizeRankedConfig(
  config?: Partial<RankedModeConfig>
): RankedModeConfig {
  const opponentCount = Math.max(
    1,
    Math.round(config?.opponentCount ?? DEFAULT_RANKED_CONFIG.opponentCount)
  );
  const eloMin = Math.round(config?.eloMin ?? DEFAULT_RANKED_CONFIG.eloMin);
  const eloMax = Math.max(
    eloMin + 50,
    Math.round(config?.eloMax ?? DEFAULT_RANKED_CONFIG.eloMax)
  );
  const eloMean = clamp(
    config?.eloMean ?? DEFAULT_RANKED_CONFIG.eloMean,
    eloMin,
    eloMax
  );
  const eloStdDev = Math.max(
    10,
    config?.eloStdDev ?? DEFAULT_RANKED_CONFIG.eloStdDev
  );
  const gamesPerSeason = Math.max(
    10,
    Math.round(config?.gamesPerSeason ?? DEFAULT_RANKED_CONFIG.gamesPerSeason)
  );

  return {
    opponentCount,
    eloMean,
    eloStdDev,
    eloMin,
    eloMax,
    gamesPerSeason,
  };
}

export function eloToTargetAttribute(targetElo: number): number {
  if (targetElo <= ELO_TO_ATTR_ANCHORS[0][0]) {
    return ELO_TO_ATTR_ANCHORS[0][1];
  }
  const last = ELO_TO_ATTR_ANCHORS[ELO_TO_ATTR_ANCHORS.length - 1];
  if (targetElo >= last[0]) {
    return last[1];
  }
  for (let i = 0; i < ELO_TO_ATTR_ANCHORS.length - 1; i++) {
    const [e0, a0] = ELO_TO_ATTR_ANCHORS[i];
    const [e1, a1] = ELO_TO_ATTR_ANCHORS[i + 1];
    if (targetElo >= e0 && targetElo <= e1) {
      return a0 + ((targetElo - e0) / (e1 - e0)) * (a1 - a0);
    }
  }
  return 50;
}

/**
 * Samples a value from a truncated normal distribution N(mean, stdDev^2) in [min, max]
 * using Box-Muller transform with rejection sampling.
 */
export function sampleTruncatedNormal(
  rng: PRNG,
  mean: number,
  stdDev: number,
  min: number,
  max: number
): number {
  for (let attempt = 0; attempt < 256; attempt++) {
    let u1 = rng();
    while (u1 <= 1e-12) {
      u1 = rng();
    }
    const u2 = rng();
    const z = Math.sqrt(-2 * Math.log(u1)) * Math.cos(2 * Math.PI * u2);
    const val = mean + stdDev * z;
    if (val >= min && val <= max) {
      return val;
    }
  }
  return clamp(mean, min, max);
}

/**
 * Generates deterministic opponent teams whose hiddenElo is drawn from a truncated normal
 * distribution in [1200, 1900], independent of user lineup edits for controlled A/B tests.
 */
export function generateRankedOpponents(
  seed: number,
  config?: Partial<RankedModeConfig>
): RankedOpponentTeam[] {
  const cfg = normalizeRankedConfig(config);
  const rosterRng = createPRNG((seed ^ ROSTER_SEED_XOR) >>> 0);
  const opponents: RankedOpponentTeam[] = [];
  const usedNames = new Set<string>();

  for (let i = 0; i < cfg.opponentCount; i++) {
    const hiddenElo = sampleTruncatedNormal(
      rosterRng,
      cfg.eloMean,
      cfg.eloStdDev,
      cfg.eloMin,
      cfg.eloMax
    );
    const archetype = ARCHETYPES[Math.floor(rosterRng() * ARCHETYPES.length)];

    let name = '';
    for (let tryIdx = 0; tryIdx < 32; tryIdx++) {
      const city = CITY_PREFIXES[Math.floor(rosterRng() * CITY_PREFIXES.length)];
      const suffix = TEAM_SUFFIXES[Math.floor(rosterRng() * TEAM_SUFFIXES.length)];
      const candidate = `${city}${suffix}`;
      if (!usedNames.has(candidate)) {
        name = candidate;
        usedNames.add(candidate);
        break;
      }
    }
    if (!name) {
      name = `挑戰者 #${String(i + 1).padStart(2, '0')}`;
    }

    const teamId = `RANK-NPC-${String(i + 1).padStart(2, '0')}`;
    const abbrev = `R${String(i + 1).padStart(2, '0')}`;
    const targetAttr = eloToTargetAttribute(hiddenElo);
    const baseFloor = Math.floor(targetAttr);
    const ceilCount = Math.round((targetAttr - baseFloor) * 9);

    const lineup = createBaselineLineup(teamId, false).map((b, slotIdx) => {
      const val = clamp(Math.round(baseFloor + (slotIdx < ceilCount ? 1 : 0)), 0, 100);
      return {
        ...b,
        attributes: {
          contact: val,
          power: val,
          speed: val,
          eye: val,
        },
      };
    });

    opponents.push({
      id: teamId,
      name,
      abbrev,
      league: i % 2 === 0 ? 'AL' : 'NL',
      division: i % 3 === 0 ? 'East' : i % 3 === 1 ? 'Central' : 'West',
      isUserTeam: false,
      hiddenElo,
      archetype,
      lineup,
    });
  }

  return opponents;
}

function buildNpcScorePools(
  opponents: RankedOpponentTeam[],
  rng: PRNG,
  sampleGames = NPC_POOL_SAMPLE_GAMES
): NpcScorePool[] {
  const dummyStats = Array.from({ length: 9 }, () => createEmptyCountingStats());
  const pools: NpcScorePool[] = [];

  for (const team of opponents) {
    const reg9 = new Uint8Array(sampleGames);
    const extra1 = new Uint8Array(sampleGames * 2);
    const probs = team.lineup.map((b) => computePAProbabilities(b.attributes));

    const simHalfInning = (startIdx: number): { runs: number; nextIdx: number } => {
      const bases: BasesState = { first: null, second: null, third: null };
      let outs = 0;
      let runs = 0;
      let bIdx = startIdx;
      while (outs < 3) {
        const outcome = resolvePlateAppearanceFromProbabilities(probs[bIdx], rng);
        const res = applyPAOutcomeToBases(
          outcome,
          bIdx,
          team.lineup[bIdx],
          bases,
          outs,
          dummyStats,
          rng
        );
        runs += res.runsScored;
        outs += res.outsAdded;
        bIdx = (bIdx + 1) % 9;
      }
      return { runs, nextIdx: bIdx };
    };

    for (let g = 0; g < sampleGames; g++) {
      let total = 0;
      let bIdx = 0;
      for (let inn = 0; inn < 9; inn++) {
        const half = simHalfInning(bIdx);
        total += half.runs;
        bIdx = half.nextIdx;
      }
      reg9[g] = Math.min(255, total);

      const ex1 = simHalfInning(bIdx);
      extra1[g * 2] = Math.min(255, ex1.runs);
      const ex2 = simHalfInning(ex1.nextIdx);
      extra1[g * 2 + 1] = Math.min(255, ex2.runs);
    }

    pools.push({ reg9, extra1 });
  }

  return pools;
}

function simulateNpcMatchup(
  poolA: NpcScorePool,
  poolH: NpcScorePool,
  rng: PRNG,
  rules: GameRulesConfig
): { awayRuns: number; homeRuns: number; innings: number; triggeredGuaranteedWalkOff: boolean } {
  let awayRuns = poolA.reg9[Math.floor(rng() * poolA.reg9.length)];
  let homeRuns = poolH.reg9[Math.floor(rng() * poolH.reg9.length)];
  let innings = 9;
  let triggeredGuaranteedWalkOff = false;

  if (rules.mode === 'mlbProGame') {
    const startLead = rules.blowoutCooling.startLead;
    const floor = rules.blowoutCooling.minOffenseMultiplier;
    const diff = Math.abs(awayRuns - homeRuns);
    if (diff > startLead) {
      const cooledExcess = Math.round((diff - startLead) * (0.35 + 0.65 * floor));
      if (awayRuns > homeRuns) {
        awayRuns = homeRuns + startLead + cooledExcess;
      } else {
        homeRuns = awayRuns + startLead + cooledExcess;
      }
    }
  }

  const maxExtraInnings =
    rules.mode === 'mlbProGame' ? Math.max(9, rules.decider12th.maxInnings) : 29;

  while (awayRuns === homeRuns && innings < maxExtraInnings) {
    innings += 1;
    awayRuns += poolA.extra1[Math.floor(rng() * poolA.extra1.length)];
    homeRuns += poolH.extra1[Math.floor(rng() * poolH.extra1.length)];
  }

  if (awayRuns === homeRuns) {
    if (rules.mode === 'mlbProGame') {
      homeRuns += 1;
      triggeredGuaranteedWalkOff = true;
    } else if (rng() < 0.5) {
      awayRuns += 1;
    } else {
      homeRuns += 1;
    }
  }

  return { awayRuns, homeRuns, innings, triggeredGuaranteedWalkOff };
}

interface SeasonStandingRow {
  idx: number;
  teamId: string;
  elo: number;
  winPct: number;
  runDiff: number;
  runs: number;
}

function compareByEloRank(a: SeasonStandingRow, b: SeasonStandingRow): number {
  if (Math.abs(b.elo - a.elo) > 1e-9) return b.elo - a.elo;
  if (Math.abs(b.winPct - a.winPct) > 1e-9) return b.winPct - a.winPct;
  if (b.runDiff !== a.runDiff) return b.runDiff - a.runDiff;
  if (b.runs !== a.runs) return b.runs - a.runs;
  return a.teamId.localeCompare(b.teamId);
}

function compareByRecordRank(a: SeasonStandingRow, b: SeasonStandingRow): number {
  if (Math.abs(b.winPct - a.winPct) > 1e-9) return b.winPct - a.winPct;
  if (b.runDiff !== a.runDiff) return b.runDiff - a.runDiff;
  if (b.runs !== a.runs) return b.runs - a.runs;
  if (Math.abs(b.elo - a.elo) > 1e-9) return b.elo - a.elo;
  return a.teamId.localeCompare(b.teamId);
}

function buildDistributionBins(
  opponents: RankedOpponentTeam[],
  eloMin: number,
  eloMax: number
): RankedDistributionBin[] {
  const bins: RankedDistributionBin[] = [];
  for (let start = eloMin; start < eloMax; start += DIST_BIN_WIDTH) {
    bins.push({
      minElo: start,
      maxElo: Math.min(eloMax, start + DIST_BIN_WIDTH),
      count: 0,
    });
  }

  for (const opp of opponents) {
    const rawIdx = Math.floor((opp.hiddenElo - eloMin) / DIST_BIN_WIDTH);
    const binIdx = Math.max(0, Math.min(bins.length - 1, rawIdx));
    bins[binIdx].count += 1;
  }

  return bins;
}

/**
 * Executes the 100-team Ranked Ladder Monte Carlo simulation:
 * - 99 opponents with hiddenElo ~ TruncatedNormal(1500, 130, [1200, 1900])
 * - 1 user team (hiddenElo = null, lineup controlled by user)
 * - All 100 teams initialize display Elo at 1500 each season and play 1,000 random-paired games/season
 */
export function runRankedSimulation(options: RankedSimulationOptions): MonteCarloResult {
  const {
    userLineup,
    userTeamName = '主角隊 (User Lab)',
    seasons = DEFAULT_RANKED_SEASONS,
    seed,
    gameRules,
    rankedConfig,
    onProgress,
  } = options;

  const activeRules = normalizeGameRules(gameRules);
  const cfg = normalizeRankedConfig(rankedConfig);
  const nSeasons = Math.max(1, Math.round(seasons));
  const startTime = performance.now();

  const userTeamId = 'RANK-USER';
  const normalizedUserLineup: BatterConfig[] = (
    userLineup && userLineup.length === 9
      ? userLineup
      : createBaselineLineup(userTeamId, true)
  ).map((b, idx) => ({
    id: `${userTeamId}-B${idx + 1}`,
    name: b.name || `主角隊第 ${idx + 1} 棒`,
    slot: idx + 1,
    attributes: { ...b.attributes },
  }));

  const userTeam: TeamConfig = {
    id: userTeamId,
    name: userTeamName,
    abbrev: 'USER',
    league: 'AL',
    division: 'East',
    isUserTeam: true,
    lineup: normalizedUserLineup,
  };
  const userEloEstimate = estimateLineupElo(normalizedUserLineup);

  const opponents = generateRankedOpponents(seed, cfg);
  const poolRng = createPRNG((seed ^ 0x517cc1b7) >>> 0);
  const npcPools = buildNpcScorePools(opponents, poolRng);

  const allTeams: TeamConfig[] = [userTeam, ...opponents];
  const nTeams = allTeams.length; // 100
  const simRng = createPRNG(seed);

  // Trajectory sampling every RANKED_TRAJECTORY_STEP games (0, 5, ..., 1000)
  const samplePointsCount = Math.floor(cfg.gamesPerSeason / RANKED_TRAJECTORY_STEP) + 1;
  const trajSumDelta = new Float64Array(samplePointsCount);
  const trajSumSqDelta = new Float64Array(samplePointsCount);
  const trajMin = new Float64Array(samplePointsCount).fill(Infinity);
  const trajMax = new Float64Array(samplePointsCount).fill(-Infinity);

  // Per-team accumulators across N seasons
  const totalG = new Float64Array(nTeams);
  const totalW = new Float64Array(nTeams);
  const totalL = new Float64Array(nTeams);
  const totalR = new Float64Array(nTeams);
  const totalRA = new Float64Array(nTeams);
  const totalElo = new Float64Array(nTeams);
  const sumSqW = new Float64Array(nTeams);
  const sumSqElo = new Float64Array(nTeams);
  const minEloArr = new Float64Array(nTeams).fill(Infinity);
  const maxEloArr = new Float64Array(nTeams).fill(-Infinity);
  const peakEloArr = new Float64Array(nTeams).fill(-Infinity);
  const valleyEloArr = new Float64Array(nTeams).fill(Infinity);

  const eloRanksPerTeam: number[][] = Array.from({ length: nTeams }, () => []);
  const recordRanksPerTeam: number[][] = Array.from({ length: nTeams }, () => []);
  const totalEloRank = new Float64Array(nTeams);
  const totalRecordRank = new Float64Array(nTeams);
  const rank1Count = new Int32Array(nTeams);
  const top10Count = new Int32Array(nTeams);
  const top25Count = new Int32Array(nTeams);
  const top50Count = new Int32Array(nTeams);

  // User team batters & opponent-vs-user batters accumulators for accurate OPS+/wRC+/WAR
  const userBatterAcc: BatterCountingStats[] = Array.from({ length: 9 }, () =>
    createEmptyCountingStats()
  );
  const oppBatterAccTotal: BatterCountingStats = createEmptyCountingStats();

  let totalExtraInningGames = 0;
  let totalTwelfthInningGames = 0;
  let totalGuaranteedWalkOffGames = 0;
  let maxInningsObserved = 9;
  let totalUserCooledPA = 0;
  let totalUserFullShutoffPA = 0;
  let totalUserBlowoutGames = 0;
  let totalLeagueCooledPA = 0;
  let totalLeaguePAAll = 0;

  const matchKeys = new Float64Array(nTeams);
  const matchOrder = new Int32Array(nTeams);

  for (let s = 0; s < nSeasons; s++) {
    // Every season, ALL 100 teams initialize display Elo to INITIAL_ELO (1500)
    const elos = new Float64Array(nTeams).fill(INITIAL_ELO);
    const seasonPeak = new Float64Array(nTeams).fill(INITIAL_ELO);
    const seasonValley = new Float64Array(nTeams).fill(INITIAL_ELO);
    const wins = new Int32Array(nTeams);
    const losses = new Int32Array(nTeams);
    const rFor = new Int32Array(nTeams);
    const rAg = new Int32Array(nTeams);

    const seasonUserStats = Array.from({ length: 9 }, () => createEmptyCountingStats());
    const seasonOppStats = Array.from({ length: 9 }, () => createEmptyCountingStats());

    // Game 0 trajectory point = 1500
    trajMin[0] = Math.min(trajMin[0], INITIAL_ELO);
    trajMax[0] = Math.max(trajMax[0], INITIAL_ELO);

    for (let round = 0; round < cfg.gamesPerSeason; round++) {
      // Elo-based ladder matchmaking (noisy Elo sort pairing within +/- RANKED_MATCHMAKING_WINDOW)
      for (let i = 0; i < nTeams; i++) {
        matchKeys[i] = elos[i] + (simRng() * 2 - 1) * RANKED_MATCHMAKING_WINDOW;
        matchOrder[i] = i;
      }
      sortMatchOrderByKeyDesc(matchOrder, matchKeys);

      for (let m = 0; m + 1 < nTeams; m += 2) {
        const flip = simRng() < 0.5;
        const awayIdx = flip ? matchOrder[m] : matchOrder[m + 1];
        const homeIdx = flip ? matchOrder[m + 1] : matchOrder[m];
        let awayRuns: number;
        let homeRuns: number;

        if (awayIdx === 0 || homeIdx === 0) {
          const res = simulateGame(
            round * (nTeams >> 1) + (m >> 1),
            allTeams[awayIdx],
            allTeams[homeIdx],
            awayIdx === 0 ? seasonUserStats : seasonOppStats,
            homeIdx === 0 ? seasonUserStats : seasonOppStats,
            simRng,
            undefined,
            activeRules
          );
          awayRuns = res.awayRuns;
          homeRuns = res.homeRuns;

          if (res.innings >= 10) totalExtraInningGames += 1;
          if (res.innings >= activeRules.decider12th.maxInnings) totalTwelfthInningGames += 1;
          if (res.triggeredGuaranteedWalkOff) totalGuaranteedWalkOffGames += 1;
          if (res.innings > maxInningsObserved) maxInningsObserved = res.innings;

          const awayCooled = res.awayCooledPA ?? 0;
          const homeCooled = res.homeCooledPA ?? 0;
          totalLeagueCooledPA += awayCooled + homeCooled;

          if (awayIdx === 0) {
            totalUserCooledPA += awayCooled;
            totalUserFullShutoffPA += res.awayFullShutoffPA ?? 0;
            if (res.awayHadBlowoutLead) totalUserBlowoutGames += 1;
          } else {
            totalUserCooledPA += homeCooled;
            totalUserFullShutoffPA += res.homeFullShutoffPA ?? 0;
            if (res.homeHadBlowoutLead) totalUserBlowoutGames += 1;
          }
        } else {
          const npcRes = simulateNpcMatchup(
            npcPools[awayIdx - 1],
            npcPools[homeIdx - 1],
            simRng,
            activeRules
          );
          awayRuns = npcRes.awayRuns;
          homeRuns = npcRes.homeRuns;
          if (npcRes.innings >= 10) totalExtraInningGames += 1;
          if (npcRes.innings >= activeRules.decider12th.maxInnings) totalTwelfthInningGames += 1;
          if (npcRes.triggeredGuaranteedWalkOff) totalGuaranteedWalkOffGames += 1;
          if (npcRes.innings > maxInningsObserved) maxInningsObserved = npcRes.innings;
        }

        rFor[awayIdx] += awayRuns;
        rAg[awayIdx] += homeRuns;
        rFor[homeIdx] += homeRuns;
        rAg[homeIdx] += awayRuns;

        if (awayRuns > homeRuns) {
          wins[awayIdx] += 1;
          losses[homeIdx] += 1;
        } else {
          wins[homeIdx] += 1;
          losses[awayIdx] += 1;
        }

        const eloUpd = computeGameEloUpdate(
          elos[awayIdx],
          elos[homeIdx],
          awayRuns,
          homeRuns
        );
        elos[awayIdx] = eloUpd.newAwayElo;
        elos[homeIdx] = eloUpd.newHomeElo;

        if (elos[awayIdx] > seasonPeak[awayIdx]) seasonPeak[awayIdx] = elos[awayIdx];
        if (elos[awayIdx] < seasonValley[awayIdx]) seasonValley[awayIdx] = elos[awayIdx];
        if (elos[homeIdx] > seasonPeak[homeIdx]) seasonPeak[homeIdx] = elos[homeIdx];
        if (elos[homeIdx] < seasonValley[homeIdx]) seasonValley[homeIdx] = elos[homeIdx];
      }

      const gameNum = round + 1;
      if (gameNum % RANKED_TRAJECTORY_STEP === 0) {
        const ptIdx = gameNum / RANKED_TRAJECTORY_STEP;
        const val = elos[0];
        const d = val - INITIAL_ELO;
        trajSumDelta[ptIdx] += d;
        trajSumSqDelta[ptIdx] += d * d;
        if (val < trajMin[ptIdx]) trajMin[ptIdx] = val;
        if (val > trajMax[ptIdx]) trajMax[ptIdx] = val;
      }
    }

    // Aggregate user & opponent-vs-user batting stats
    for (let b = 0; b < 9; b++) {
      const ub = seasonUserStats[b];
      const uAcc = userBatterAcc[b];
      uAcc.g += ub.g;
      uAcc.pa += ub.pa;
      uAcc.ab += ub.ab;
      uAcc.r += ub.r;
      uAcc.h += ub.h;
      uAcc.single += ub.single;
      uAcc.double += ub.double;
      uAcc.triple += ub.triple;
      uAcc.hr += ub.hr;
      uAcc.tb += ub.tb;
      uAcc.rbi += ub.rbi;
      uAcc.bb += ub.bb;
      uAcc.k += ub.k;
      uAcc.sb += ub.sb;
      uAcc.cs += ub.cs;
      uAcc.gidp += ub.gidp;
      uAcc.re24 += ub.re24;
      uAcc.wpa += ub.wpa;

      const ob = seasonOppStats[b];
      oppBatterAccTotal.g += ob.g;
      oppBatterAccTotal.pa += ob.pa;
      oppBatterAccTotal.ab += ob.ab;
      oppBatterAccTotal.r += ob.r;
      oppBatterAccTotal.h += ob.h;
      oppBatterAccTotal.single += ob.single;
      oppBatterAccTotal.double += ob.double;
      oppBatterAccTotal.triple += ob.triple;
      oppBatterAccTotal.hr += ob.hr;
      oppBatterAccTotal.tb += ob.tb;
      oppBatterAccTotal.bb += ob.bb;
      oppBatterAccTotal.k += ob.k;
      oppBatterAccTotal.sb += ob.sb;
      oppBatterAccTotal.cs += ob.cs;
      oppBatterAccTotal.gidp += ob.gidp;
      totalLeaguePAAll += ub.pa + ob.pa;
    }

    // End-of-season standings (Elo rank + Record rank)
    const seasonRows: SeasonStandingRow[] = [];
    for (let i = 0; i < nTeams; i++) {
      const g = wins[i] + losses[i];
      seasonRows.push({
        idx: i,
        teamId: allTeams[i].id,
        elo: elos[i],
        winPct: g > 0 ? wins[i] / g : 0.5,
        runDiff: rFor[i] - rAg[i],
        runs: rFor[i],
      });

      totalG[i] += g;
      totalW[i] += wins[i];
      totalL[i] += losses[i];
      totalR[i] += rFor[i];
      totalRA[i] += rAg[i];
      totalElo[i] += elos[i];
      sumSqW[i] += wins[i] * wins[i];
      sumSqElo[i] += elos[i] * elos[i];
      if (elos[i] < minEloArr[i]) minEloArr[i] = elos[i];
      if (elos[i] > maxEloArr[i]) maxEloArr[i] = elos[i];
      if (seasonPeak[i] > peakEloArr[i]) peakEloArr[i] = seasonPeak[i];
      if (seasonValley[i] < valleyEloArr[i]) valleyEloArr[i] = seasonValley[i];
    }

    const byElo = [...seasonRows].sort(compareByEloRank);
    for (let r = 0; r < nTeams; r++) {
      const rank = r + 1;
      const idx = byElo[r].idx;
      eloRanksPerTeam[idx].push(rank);
      totalEloRank[idx] += rank;
      if (rank === 1) rank1Count[idx] += 1;
      if (rank <= 10) top10Count[idx] += 1;
      if (rank <= 25) top25Count[idx] += 1;
      if (rank <= 50) top50Count[idx] += 1;
    }

    const byRecord = [...seasonRows].sort(compareByRecordRank);
    for (let r = 0; r < nTeams; r++) {
      const rank = r + 1;
      const idx = byRecord[r].idx;
      recordRanksPerTeam[idx].push(rank);
      totalRecordRank[idx] += rank;
    }

    if (onProgress) {
      onProgress(s + 1, nSeasons);
    }
  }

  // Build RankedTeamSummary for all 100 teams
  const rawSummaries: RankedTeamSummary[] = [];
  for (let i = 0; i < nTeams; i++) {
    const t = allTeams[i];
    const isUser = i === 0;
    const avgG = totalG[i] / nSeasons;
    const avgW = totalW[i] / nSeasons;
    const avgL = totalL[i] / nSeasons;
    const avgWinPct = avgG > 0 ? avgW / avgG : 0.5;
    const avgR = totalR[i] / nSeasons;
    const avgRA = totalRA[i] / nSeasons;
    const avgRunDiff = avgR - avgRA;
    const avgRunsPerGame = avgG > 0 ? avgR / avgG : 4.5;
    const avgRunsAllowedPerGame = avgG > 0 ? avgRA / avgG : 4.5;
    const avgPythWinPct = computePythagoreanWinPct(totalR[i], totalRA[i]);
    const avgPythW = avgG * avgPythWinPct;

    const varW =
      nSeasons > 1
        ? Math.max(0, (sumSqW[i] - nSeasons * avgW * avgW) / (nSeasons - 1))
        : 0;
    const stdDevW = Math.sqrt(varW);

    const avgElo = totalElo[i] / nSeasons;
    const deltaElo = avgElo - INITIAL_ELO;
    const varElo =
      nSeasons > 1
        ? Math.max(0, (sumSqElo[i] - nSeasons * avgElo * avgElo) / (nSeasons - 1))
        : 0;
    const stdDevElo = Math.sqrt(varElo);

    const sortedEloRanks = [...eloRanksPerTeam[i]].sort((a, b) => a - b);
    const mid = Math.floor(sortedEloRanks.length / 2);
    const medianEloRank =
      sortedEloRanks.length % 2 === 1
        ? sortedEloRanks[mid]
        : (sortedEloRanks[mid - 1] + sortedEloRanks[mid]) / 2;

    const sortedRecRanks = [...recordRanksPerTeam[i]].sort((a, b) => a - b);

    rawSummaries.push({
      teamId: t.id,
      teamName: t.name,
      teamAbbrev: t.abbrev,
      isUserTeam: isUser,
      archetype: isUser ? 'custom' : opponents[i - 1].archetype,
      hiddenElo: isUser ? null : opponents[i - 1].hiddenElo,
      estimatedElo: isUser ? userEloEstimate.estimatedElo : null,
      eloRank: 1,
      recordRank: 1,
      avgEloRank: totalEloRank[i] / nSeasons,
      medianEloRank,
      bestEloRank: sortedEloRanks[0] ?? 1,
      worstEloRank: sortedEloRanks[sortedEloRanks.length - 1] ?? nTeams,
      avgRecordRank: totalRecordRank[i] / nSeasons,
      bestRecordRank: sortedRecRanks[0] ?? 1,
      worstRecordRank: sortedRecRanks[sortedRecRanks.length - 1] ?? nTeams,
      avgG,
      avgW,
      avgL,
      stdDevW,
      avgWinPct,
      avgR,
      avgRA,
      avgRunDiff,
      avgRunsPerGame,
      avgRunsAllowedPerGame,
      avgPythWinPct,
      avgPythW,
      avgElo,
      deltaElo,
      stdDevElo,
      minElo: minEloArr[i],
      maxElo: maxEloArr[i],
      peakElo: peakEloArr[i],
      valleyElo: valleyEloArr[i],
      rank1Pct: (rank1Count[i] / nSeasons) * 100,
      top10Pct: (top10Count[i] / nSeasons) * 100,
      top25Pct: (top25Count[i] / nSeasons) * 100,
      top50Pct: (top50Count[i] / nSeasons) * 100,
    });
  }

  // Assign overall cross-season Record Rank
  const byRecordOverall = [...rawSummaries].sort(
    (a, b) =>
      b.avgWinPct - a.avgWinPct ||
      b.avgRunDiff - a.avgRunDiff ||
      b.avgR - a.avgR ||
      b.avgElo - a.avgElo ||
      a.teamId.localeCompare(b.teamId)
  );
  byRecordOverall.forEach((team, idx) => {
    team.recordRank = idx + 1;
  });

  // Assign overall cross-season Elo Rank (primary leaderboard order)
  const standings = [...rawSummaries].sort(
    (a, b) =>
      b.avgElo - a.avgElo ||
      b.avgWinPct - a.avgWinPct ||
      b.avgRunDiff - a.avgRunDiff ||
      b.avgR - a.avgR ||
      a.teamId.localeCompare(b.teamId)
  );
  standings.forEach((team, idx) => {
    team.eloRank = idx + 1;
  });

  const userRankedSummary = standings.find((t) => t.isUserTeam) ?? standings[0];

  // Opponent hidden Elo statistics
  const oppHiddenElos = opponents.map((o) => o.hiddenElo);
  const opponentHiddenEloMean =
    oppHiddenElos.reduce((acc, v) => acc + v, 0) / Math.max(1, oppHiddenElos.length);
  const oppVar =
    oppHiddenElos.length > 1
      ? oppHiddenElos.reduce(
          (acc, v) => acc + (v - opponentHiddenEloMean) * (v - opponentHiddenEloMean),
          0
        ) /
        (oppHiddenElos.length - 1)
      : 0;
  const opponentHiddenEloStdDev = Math.sqrt(oppVar);
  const opponentHiddenEloMin = Math.min(...oppHiddenElos);
  const opponentHiddenEloMax = Math.max(...oppHiddenElos);

  const rankedSummary: RankedSimulationSummary = {
    config: cfg,
    totalTeams: nTeams,
    opponentHiddenEloMean,
    opponentHiddenEloStdDev,
    opponentHiddenEloMin,
    opponentHiddenEloMax,
    distributionBins: buildDistributionBins(opponents, cfg.eloMin, cfg.eloMax),
    userTeam: userRankedSummary,
    standings,
  };

  // Compute League Averages from user + opponents-vs-user full PA environment
  let lgPA = oppBatterAccTotal.pa;
  let lgAB = oppBatterAccTotal.ab;
  let lgR = oppBatterAccTotal.r;
  let lgH = oppBatterAccTotal.h;
  let lg1B = oppBatterAccTotal.single;
  let lg2B = oppBatterAccTotal.double;
  let lg3B = oppBatterAccTotal.triple;
  let lgHR = oppBatterAccTotal.hr;
  let lgTB = oppBatterAccTotal.tb;
  let lgBB = oppBatterAccTotal.bb;
  let lgK = oppBatterAccTotal.k;
  let lgSB = oppBatterAccTotal.sb;
  let lgCS = oppBatterAccTotal.cs;
  let lgGIDP = oppBatterAccTotal.gidp;

  for (const ub of userBatterAcc) {
    lgPA += ub.pa;
    lgAB += ub.ab;
    lgR += ub.r;
    lgH += ub.h;
    lg1B += ub.single;
    lg2B += ub.double;
    lg3B += ub.triple;
    lgHR += ub.hr;
    lgTB += ub.tb;
    lgBB += ub.bb;
    lgK += ub.k;
    lgSB += ub.sb;
    lgCS += ub.cs;
    lgGIDP += ub.gidp;
  }

  const lgAVG = lgAB > 0 ? lgH / lgAB : 0.25;
  const lgOBP = lgPA > 0 ? (lgH + lgBB) / lgPA : 0.32;
  const lgSLG = lgAB > 0 ? lgTB / lgAB : 0.4;
  const lgOPS = lgOBP + lgSLG;
  const lgWOBA =
    lgPA > 0
      ? (WOBA_WEIGHTS.bb * lgBB +
          WOBA_WEIGHTS.single * lg1B +
          WOBA_WEIGHTS.double * lg2B +
          WOBA_WEIGHTS.triple * lg3B +
          WOBA_WEIGHTS.hr * lgHR) /
        lgPA
      : 0.315;
  const totalUserAndOppTeamGames = nSeasons * cfg.gamesPerSeason * 2;
  const leagueAverages: LeagueAverages = {
    pa: lgPA / (nSeasons * 2),
    ab: lgAB / (nSeasons * 2),
    r: lgR / (nSeasons * 2),
    h: lgH / (nSeasons * 2),
    single: lg1B / (nSeasons * 2),
    double: lg2B / (nSeasons * 2),
    triple: lg3B / (nSeasons * 2),
    hr: lgHR / (nSeasons * 2),
    tb: lgTB / (nSeasons * 2),
    bb: lgBB / (nSeasons * 2),
    k: lgK / (nSeasons * 2),
    avg: lgAVG,
    obp: lgOBP,
    slg: lgSLG,
    ops: lgOPS,
    woba: lgWOBA,
    runsPerGame:
      totalUserAndOppTeamGames > 0 ? lgR / totalUserAndOppTeamGames : 4.5,
    runsPerPA: lgPA > 0 ? lgR / lgPA : 0.118,
    hrPerTeamSeason: lgHR / (nSeasons * 2),
    sb: lgSB / (nSeasons * 2),
    cs: lgCS / (nSeasons * 2),
    gidp: lgGIDP / (nSeasons * 2),
  };

  // User 1..9 batters per-season (1,000 games) average stats
  const userBatters: BatterStats[] = normalizedUserLineup.map((cfgB, idx) => {
    const tot = userBatterAcc[idx];
    const avgCounting: BatterCountingStats = {
      g: tot.g / nSeasons,
      pa: tot.pa / nSeasons,
      ab: tot.ab / nSeasons,
      r: tot.r / nSeasons,
      h: tot.h / nSeasons,
      single: tot.single / nSeasons,
      double: tot.double / nSeasons,
      triple: tot.triple / nSeasons,
      hr: tot.hr / nSeasons,
      tb: tot.tb / nSeasons,
      rbi: tot.rbi / nSeasons,
      bb: tot.bb / nSeasons,
      k: tot.k / nSeasons,
      sb: tot.sb / nSeasons,
      cs: tot.cs / nSeasons,
      gidp: tot.gidp / nSeasons,
      re24: tot.re24 / nSeasons,
      wpa: tot.wpa / nSeasons,
    };
    return computeBatterDerivedStats(
      avgCounting,
      cfgB.id,
      cfgB.name,
      userTeam.id,
      userTeam.abbrev,
      true,
      cfgB.slot,
      cfgB.attributes,
      leagueAverages
    );
  });

  // User Elo Trajectory (0, 5, ..., 1000)
  const userEloTrajectory: EloTrajectoryPoint[] = [];
  for (let p = 0; p < samplePointsCount; p++) {
    const meanDelta = trajSumDelta[p] / nSeasons;
    const meanElo = INITIAL_ELO + meanDelta;
    const variance =
      nSeasons > 1
        ? Math.max(
            0,
            (trajSumSqDelta[p] - nSeasons * meanDelta * meanDelta) / (nSeasons - 1)
          )
        : 0;
    userEloTrajectory.push({
      game: p * RANKED_TRAJECTORY_STEP,
      meanElo,
      stdDevElo: Math.sqrt(variance),
      minElo: trajMin[p] === Infinity ? INITIAL_ELO : trajMin[p],
      maxElo: trajMax[p] === -Infinity ? INITIAL_ELO : trajMax[p],
    });
  }

  // Compatible TeamMonteCarloSummary mapping for SnapshotCompare & shared UI
  const teamSummaries: TeamMonteCarloSummary[] = standings.map((rt) => {
    const margin95 = nSeasons > 1 ? 1.96 * (rt.stdDevW / Math.sqrt(nSeasons)) : 0;
    return {
      teamId: rt.teamId,
      teamName: rt.teamName,
      teamAbbrev: rt.teamAbbrev,
      league: 'AL',
      division: 'East',
      isUserTeam: rt.isUserTeam,
      seasons: nSeasons,
      avgG: rt.avgG,
      avgW: rt.avgW,
      avgL: rt.avgL,
      stdDevW: rt.stdDevW,
      ci95W: [rt.avgW - margin95, rt.avgW + margin95],
      minW: rt.avgW,
      maxW: rt.avgW,
      avgWinPct: rt.avgWinPct,
      avgR: rt.avgR,
      avgRA: rt.avgRA,
      avgRunDiff: rt.avgRunDiff,
      avgRunsPerGame: rt.avgRunsPerGame,
      avgPythWinPct: rt.avgPythWinPct,
      avgPythW: rt.avgPythW,
      divisionTitlePct: rt.rank1Pct,
      wildCardPct: rt.top10Pct,
      postseasonBerthPct: rt.top25Pct,
      avgElo: rt.avgElo,
      deltaElo: rt.deltaElo,
      stdDevElo: rt.stdDevElo,
      minElo: rt.minElo,
      maxElo: rt.maxElo,
      peakElo: rt.peakElo,
      valleyElo: rt.valleyElo,
    };
  });

  const userTeamSummary =
    teamSummaries.find((t) => t.isUserTeam) ?? teamSummaries[0];

  const userTotalPA = userBatterAcc.reduce((acc, b) => acc + b.pa, 0);
  const ruleImpact: RuleImpactSummary = {
    extraInningGames: totalExtraInningGames / nSeasons,
    twelfthInningGames: totalTwelfthInningGames / nSeasons,
    guaranteedWalkOffGames: totalGuaranteedWalkOffGames / nSeasons,
    maxInningsObserved,
    userTeamCooledPA: totalUserCooledPA / nSeasons,
    userTeamFullShutoffPA: totalUserFullShutoffPA / nSeasons,
    userTeamCooledPAPct: userTotalPA > 0 ? (totalUserCooledPA / userTotalPA) * 100 : 0,
    userTeamBlowoutGames: totalUserBlowoutGames / nSeasons,
    leagueCooledPAPct:
      totalLeaguePAAll > 0 ? (totalLeagueCooledPA / totalLeaguePAAll) * 100 : 0,
  };

  const elapsedMs = performance.now() - startTime;

  return {
    seasons: nSeasons,
    seed,
    elapsedMs,
    competitionMode: 'ranked100',
    gamesPerSeason: cfg.gamesPerSeason,
    userTeamId,
    userTeamSummary,
    teamSummaries,
    userBatters,
    allBatters: userBatters,
    leagueAverages,
    userEloTrajectory,
    userEstimatedElo: userEloEstimate.estimatedElo,
    userPointBaselineElo: userEloEstimate.pointBaselineElo,
    gameRules: cloneGameRules(activeRules),
    ruleImpact,
    rankedSummary,
  };
}

export function getRankedScaleFactor(
  statScale: 'raw1000' | 'per162',
  gamesPerSeason = DEFAULT_RANKED_CONFIG.gamesPerSeason
): number {
  if (statScale === 'per162' && gamesPerSeason > 0) {
    return 162 / gamesPerSeason;
  }
  return 1;
}
