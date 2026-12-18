import { describe, expect, it } from 'vitest';
import {
  SINGLE_PLAYER_BUDGET_LIMIT,
  TEAM_BUDGET_LIMIT,
  calculateAttributeCost,
  calculateLineupTotalCost,
  calculatePlayerCost,
  createAll0Lineup,
  createAll100Lineup,
  createBaselineLineup,
  createLeagueTeams,
  createMinCostRank1Lineup,
  createModernBaseballLineup,
  createTacticalHaloLineup,
  validateLineupBudget,
} from '../src/engine/constants.ts';
import {
  INITIAL_ELO,
  computeExpectedWinProb,
  computeGameEloUpdate,
  computeMovMultiplier,
} from '../src/engine/elo.ts';
import {
  budgetCostToBaselineElo,
  estimateLineupElo,
  estimateLineupExpectedRPG,
  rpgToEstimatedElo,
} from '../src/engine/eloEstimator.ts';
import {
  DEFAULT_BLOWOUT_COOLING,
  DEFAULT_MLB_PRO_GAME_RULES,
  DEFAULT_STANDARD_RULES,
  applyOffenseMultiplierToPAProbabilities,
  computeBlowoutOffenseMultiplier,
  normalizeGameRules,
  resolveGuaranteedOnBasePA,
} from '../src/engine/gameRules.ts';
import {
  applyPAOutcomeToBases,
  createEmptyCountingStats,
  simulateGame,
} from '../src/engine/gameSimulator.ts';
import {
  computeBestOfSevenWinProb,
  createOpponentBaselineLineup,
  runHeadToHeadSimulation,
} from '../src/engine/headToHeadMode.ts';
import {
  collectExportEntries,
  escapeMarkdownCell,
  generateSimulationMarkdownReport,
  hasUnsimulatedEditorDraft,
} from '../src/engine/markdownExport.ts';
import { runMonteCarloSimulation } from '../src/engine/monteCarloRunner.ts';
import type { ExperimentSnapshot } from '../src/engine/types.ts';
import {
  DEFAULT_RANKED_CONFIG,
  generateRankedOpponents,
  getRankedScaleFactor,
  runRankedSimulation,
} from '../src/engine/rankedMode.ts';
import { createPRNG } from '../src/engine/prng.ts';
import {
  computePAProbabilities,
  estimateTheoreticalSlashLine,
} from '../src/engine/probability.ts';
import { generateMLBSchedule, getChronologicalGameOrder } from '../src/engine/scheduleGenerator.ts';
import {
  type HeadToHeadMap,
  resolveStandingsAndPostseason,
  simulateSeason,
} from '../src/engine/seasonSimulator.ts';
import type { TeamSeasonSummary } from '../src/engine/types.ts';

describe('1.1 Baseline 50 Calibration Suite (TC-BASE-01 ~ 06)', () => {
  // Run 30 seasons once and share across the baseline assertions
  const baseline30 = runMonteCarloSimulation({
    seasons: 30,
    seed: 2026,
  });
  const lg = baseline30.leagueAverages;

  it('TC-BASE-01: League AVG converges within [0.248, 0.252] (target .250)', () => {
    expect(lg.avg).toBeGreaterThanOrEqual(0.248);
    expect(lg.avg).toBeLessThanOrEqual(0.252);
  });

  it('TC-BASE-02: League OBP converges within [0.318, 0.322] (target .320)', () => {
    expect(lg.obp).toBeGreaterThanOrEqual(0.318);
    expect(lg.obp).toBeLessThanOrEqual(0.322);
  });

  it('TC-BASE-03: League SLG converges within [0.396, 0.404] (target .400)', () => {
    expect(lg.slg).toBeGreaterThanOrEqual(0.396);
    expect(lg.slg).toBeLessThanOrEqual(0.404);
  });

  it('TC-BASE-04: League OPS converges within [0.715, 0.725] (target .720)', () => {
    expect(lg.ops).toBeGreaterThanOrEqual(0.715);
    expect(lg.ops).toBeLessThanOrEqual(0.725);
  });

  it('TC-BASE-05: League R/G converges within [4.30, 4.70] (target ~4.50) and HR/team in [165, 190]', () => {
    expect(lg.runsPerGame).toBeGreaterThanOrEqual(4.30);
    expect(lg.runsPerGame).toBeLessThanOrEqual(4.70);
    expect(lg.hrPerTeamSeason).toBeGreaterThanOrEqual(165);
    expect(lg.hrPerTeamSeason).toBeLessThanOrEqual(190);
  });

  it('TC-BASE-06: Standardized OPS+ and wRC+ center at 100 (±1), mean RE24 near 0, and mean WAR in [2.1, 2.5]', () => {
    const batters = baseline30.allBatters;
    const meanOpsPlus =
      batters.reduce((sum, b) => sum + b.opsPlus, 0) / batters.length;
    const meanWrcPlus =
      batters.reduce((sum, b) => sum + b.wrcPlus, 0) / batters.length;
    const meanRe24 =
      batters.reduce((sum, b) => sum + b.re24, 0) / batters.length;
    const meanWar =
      batters.reduce((sum, b) => sum + b.war, 0) / batters.length;

    expect(meanOpsPlus).toBeGreaterThanOrEqual(99);
    expect(meanOpsPlus).toBeLessThanOrEqual(101);
    expect(meanWrcPlus).toBeGreaterThanOrEqual(99);
    expect(meanWrcPlus).toBeLessThanOrEqual(101);
    expect(Math.abs(meanRe24)).toBeLessThan(1.5);
    expect(meanWar).toBeGreaterThanOrEqual(2.1);
    expect(meanWar).toBeLessThanOrEqual(2.5);
  });
});

describe('1.2 Attribute Monotonicity & Extreme Value Suite (TC-EXT-01 ~ 04)', () => {
  // Put all 8 extreme test profiles into the user lineup simultaneously over 20 seasons for fast, high-sample verification:
  // Slot 1: Eye = 0
  // Slot 2: Eye = 100
  // Slot 3: Contact = 0
  // Slot 4: Contact = 100
  // Slot 5: Power = 0
  // Slot 6: Power = 100
  // Slot 7: Speed = 0
  // Slot 8: Speed = 100
  // Slot 9: All 50 baseline
  const lineup = createBaselineLineup();
  lineup[0].attributes = { contact: 50, power: 50, speed: 50, eye: 0 };
  lineup[1].attributes = { contact: 50, power: 50, speed: 50, eye: 100 };
  lineup[2].attributes = { contact: 0, power: 50, speed: 50, eye: 50 };
  lineup[3].attributes = { contact: 100, power: 50, speed: 50, eye: 50 };
  lineup[4].attributes = { contact: 50, power: 0, speed: 50, eye: 50 };
  lineup[5].attributes = { contact: 50, power: 100, speed: 50, eye: 50 };
  lineup[6].attributes = { contact: 50, power: 50, speed: 0, eye: 50 };
  lineup[7].attributes = { contact: 50, power: 50, speed: 100, eye: 50 };
  lineup[8].attributes = { contact: 50, power: 50, speed: 50, eye: 50 };

  const extResult = runMonteCarloSimulation({
    userLineup: lineup,
    seasons: 20,
    seed: 9999,
  });
  const b = extResult.userBatters;

  it('TC-EXT-01: Eye 0 vs 50 vs 100 monotonicity and extreme bounds', () => {
    const theoEye100 = estimateTheoreticalSlashLine({
      contact: 50,
      power: 50,
      speed: 50,
      eye: 100,
    });
    const theoEye0 = estimateTheoreticalSlashLine({
      contact: 50,
      power: 50,
      speed: 50,
      eye: 0,
    });
    expect(theoEye100.bbPct).toBeCloseTo(0.35, 6);
    expect(theoEye100.kPct).toBeCloseTo(0.05, 6);
    expect(theoEye0.bbPct).toBeCloseTo(0.025, 6);
    expect(theoEye0.kPct).toBeCloseTo(0.45, 6);

    const eye0 = b[0];
    const eye50 = b[8];
    const eye100 = b[1];

    expect(eye0.bbPct).toBeGreaterThanOrEqual(0.018);
    expect(eye0.bbPct).toBeLessThanOrEqual(0.032);
    expect(eye0.kPct).toBeGreaterThanOrEqual(0.425);
    expect(eye0.kPct).toBeLessThanOrEqual(0.475);
    expect(eye100.bbPct).toBeGreaterThanOrEqual(0.330);
    expect(eye100.bbPct).toBeLessThanOrEqual(0.370);
    expect(eye100.kPct).toBeGreaterThanOrEqual(0.038);
    expect(eye100.kPct).toBeLessThanOrEqual(0.062);
    expect(eye100.obp).toBeGreaterThan(0.490);
    expect(eye100.kPct).toBeLessThan(eye50.kPct);
    expect(eye50.kPct).toBeLessThan(eye0.kPct);
    expect(eye0.obp).toBeLessThan(eye50.obp);
    expect(eye50.obp).toBeLessThan(eye100.obp);
    expect(eye0.war).toBeLessThan(eye50.war);
    expect(eye50.war).toBeLessThan(eye100.war);
  });

  it('TC-EXT-02: Contact 0 vs 50 vs 100 monotonicity and extreme bounds', () => {
    const contact0 = b[2];
    const contact50 = b[8];
    const contact100 = b[3];

    expect(contact0.avg).toBeLessThan(0.140);
    expect(contact0.kPct).toBeGreaterThan(contact50.kPct);
    expect(contact100.avg).toBeGreaterThanOrEqual(0.385);
    expect(contact100.avg).toBeLessThanOrEqual(0.415);
    expect(contact100.kPct).toBeLessThan(0.080);
    expect(contact0.war).toBeLessThan(contact50.war);
    expect(contact50.war).toBeLessThan(contact100.war);
  });

  it('TC-EXT-03: Power 0 vs 50 vs 100 monotonicity and extreme bounds', () => {
    const power0 = b[4];
    const power50 = b[8];
    const power100 = b[5];

    expect(power0.hr).toBeLessThan(5);
    expect(power0.iso).toBeLessThan(0.050);
    expect(power100.hr).toBeGreaterThanOrEqual(70);
    expect(power100.hr).toBeLessThanOrEqual(85);
    expect(power100.slg).toBeGreaterThan(0.650);
    expect(power0.slg).toBeLessThan(power50.slg);
    expect(power50.slg).toBeLessThan(power100.slg);
    expect(power0.war).toBeLessThan(power50.war);
    expect(power50.war).toBeLessThan(power100.war);
  });

  it('TC-EXT-04: Speed 0 vs 50 vs 100 stolen bases, GIDP, and triples', () => {
    const speed0 = b[6];
    const speed50 = b[8];
    const speed100 = b[7];

    // Anti-suicide steal protection at Speed < 45
    expect(speed0.sb + speed0.cs).toBe(0);
    expect(speed100.sb).toBeGreaterThan(40);
    expect(speed100.sbPct).toBeGreaterThan(0.85);
    expect(speed100.gidp).toBeLessThan(3);
    expect(speed0.gidp).toBeGreaterThan(speed100.gidp);
    expect(speed100.triple).toBeGreaterThan(speed50.triple);
    expect(speed0.war).toBeLessThan(speed50.war);
    expect(speed50.war).toBeLessThan(speed100.war);
  });
});

describe('1.3 Baseball Rules & Blind Spot Protection Suite (TC-RULE-01 ~ 06)', () => {
  it('TC-RULE-01: 162-game MLB schedule completeness & home/away balance', () => {
    const teams = createLeagueTeams();
    const schedule = generateMLBSchedule(teams);
    expect(schedule.length).toBe(2430);

    const teamMap = new Map(teams.map((t) => [t.id, t]));
    const stats = new Map<
      string,
      { home: number; away: number; intraDiv: number; intraLg: number; interLg: number }
    >();
    for (const t of teams) {
      stats.set(t.id, { home: 0, away: 0, intraDiv: 0, intraLg: 0, interLg: 0 });
    }

    for (const g of schedule) {
      const away = teamMap.get(g.awayTeamId)!;
      const home = teamMap.get(g.homeTeamId)!;
      const sAway = stats.get(away.id)!;
      const sHome = stats.get(home.id)!;

      sAway.away += 1;
      sHome.home += 1;

      if (away.league === home.league && away.division === home.division) {
        sAway.intraDiv += 1;
        sHome.intraDiv += 1;
      } else if (away.league === home.league) {
        sAway.intraLg += 1;
        sHome.intraLg += 1;
      } else {
        sAway.interLg += 1;
        sHome.interLg += 1;
      }
    }

    for (const [, s] of stats) {
      expect(s.home).toBe(81);
      expect(s.away).toBe(81);
      expect(s.home + s.away).toBe(162);
      expect(s.intraDiv).toBe(52);
      expect(s.intraLg).toBe(64);
      expect(s.interLg).toBe(46);
    }

    // Verify full season wins === 2430 and losses === 2430
    const rng = createPRNG(101);
    const season = simulateSeason(1, teams, rng, schedule);
    const totalW = season.teams.reduce((acc, t) => acc + t.w, 0);
    const totalL = season.teams.reduce((acc, t) => acc + t.l, 0);
    expect(totalW).toBe(2430);
    expect(totalL).toBe(2430);
  });

  it('TC-RULE-02: Traditional extra innings have no ghost runner (bases 000 at start of 10th+)', () => {
    const teams = createLeagueTeams();
    const rng = createPRNG(777);
    let extraInningHalfStarts = 0;

    for (let i = 0; i < 60; i++) {
      const awayStats = Array.from({ length: 9 }, () => createEmptyCountingStats());
      const homeStats = Array.from({ length: 9 }, () => createEmptyCountingStats());
      simulateGame(
        i + 1,
        teams[0],
        teams[1],
        awayStats,
        homeStats,
        rng,
        (inning, _isBottom, bases) => {
          if (inning >= 10) {
            extraInningHalfStarts += 1;
            expect(bases.first).toBeNull();
            expect(bases.second).toBeNull();
            expect(bases.third).toBeNull();
          }
        }
      );
    }
    expect(extraInningHalfStarts).toBeGreaterThan(0);
  });

  it('TC-RULE-03: Productive out advances runner from 3rd with < 2 outs, while K never advances', () => {
    const batter = createBaselineLineup()[0];
    const rng = createPRNG(1234);
    let outRuns = 0;
    let outRBIs = 0;
    let kRuns = 0;

    for (let i = 0; i < 500; i++) {
      const statsOut = Array.from({ length: 9 }, () => createEmptyCountingStats());
      const basesOut = {
        first: null,
        second: null,
        third: { slotIndex: 1, speed: 50 },
      };
      const resOut = applyPAOutcomeToBases('Out', 0, batter, basesOut, 1, statsOut, rng);
      outRuns += resOut.runsScored;
      outRBIs += statsOut[0].rbi;

      const statsK = Array.from({ length: 9 }, () => createEmptyCountingStats());
      const basesK = {
        first: null,
        second: null,
        third: { slotIndex: 1, speed: 50 },
      };
      const resK = applyPAOutcomeToBases('K', 0, batter, basesK, 1, statsK, rng);
      kRuns += resK.runsScored;
    }

    expect(outRuns).toBeGreaterThan(100);
    expect(outRBIs).toBe(outRuns);
    expect(kRuns).toBe(0);
  });

  it('TC-RULE-04: Pure rule home/away without attribute buffs', () => {
    const teams = createLeagueTeams();
    const awayBatter = teams[0].lineup[0];
    const homeBatter = teams[1].lineup[0];

    const pAway = computePAProbabilities(awayBatter.attributes);
    const pHome = computePAProbabilities(homeBatter.attributes);
    expect(pAway).toEqual(pHome);
  });

  it('TC-RULE-05: Division Champions (3) and Wild Cards (3) per league & 4-step tiebreaker', () => {
    const teams = createLeagueTeams();
    const rng = createPRNG(555);
    const season = simulateSeason(1, teams, rng);

    for (const lg of ['AL', 'NL'] as const) {
      const lgTeams = season.teams.filter((t) => t.league === lg);
      const divChamps = lgTeams.filter((t) => t.isDivisionChampion);
      const wildCards = lgTeams.filter((t) => t.isWildCard);
      const postseason = lgTeams.filter((t) => t.madePostseason);

      expect(divChamps.length).toBe(3);
      expect(wildCards.length).toBe(3);
      expect(postseason.length).toBe(6);
    }

    // Explicit tiebreaker hierarchy test (H2H -> Intradivision -> RunDiff -> Runs)
    const mockTeams: TeamSeasonSummary[] = createLeagueTeams().map((t) => ({
      teamId: t.id,
      teamName: t.name,
      teamAbbrev: t.abbrev,
      league: t.league,
      division: t.division,
      isUserTeam: t.isUserTeam,
      g: 162,
      w: 80,
      l: 82,
      winPct: 80 / 162,
      r: 700,
      ra: 700,
      runDiff: 0,
      runsPerGame: 700 / 162,
      runsAllowedPerGame: 700 / 162,
      pythWinPct: 0.5,
      pythW: 81,
      divisionRank: 1,
      isDivisionChampion: false,
      isWildCard: false,
      madePostseason: false,
      intradivisionW: 26,
      intradivisionL: 26,
      elo: INITIAL_ELO,
      peakElo: INITIAL_ELO,
      valleyElo: INITIAL_ELO,
    }));

    // Tie in AL East at 95 wins between AL-E-1 and AL-E-2; AL-E-2 wins H2H 8-5
    mockTeams[0].w = 95;
    mockTeams[0].l = 67;
    mockTeams[0].winPct = 95 / 162;
    mockTeams[1].w = 95;
    mockTeams[1].l = 67;
    mockTeams[1].winPct = 95 / 162;

    const h2h: HeadToHeadMap = new Map();
    h2h.set('AL-E-2__vs__AL-E-1', { wins: 8, losses: 5 });
    h2h.set('AL-E-1__vs__AL-E-2', { wins: 5, losses: 8 });

    resolveStandingsAndPostseason(mockTeams, h2h);
    const alE1 = mockTeams.find((t) => t.teamId === 'AL-E-1')!;
    const alE2 = mockTeams.find((t) => t.teamId === 'AL-E-2')!;
    expect(alE2.isDivisionChampion).toBe(true);
    expect(alE2.divisionRank).toBe(1);
    expect(alE1.isDivisionChampion).toBe(false);
    expect(alE1.isWildCard).toBe(true);
  });

  it('TC-RULE-06: Deterministic PRNG Seed 100% reproducibility', () => {
    const lineup = createBaselineLineup();
    lineup[0].attributes.power = 100;

    const run1 = runMonteCarloSimulation({
      userLineup: lineup,
      seasons: 10,
      seed: 12345,
    });
    const run2 = runMonteCarloSimulation({
      userLineup: lineup,
      seasons: 10,
      seed: 12345,
    });

    expect(run1.userTeamSummary).toEqual(run2.userTeamSummary);
    expect(run1.userBatters).toEqual(run2.userBatters);
    expect(run1.teamSummaries).toEqual(run2.teamSummaries);
  });
});

describe('1.4 1,800-Point Budget & Progressive Cost Suite (TC-COST-01 ~ 06)', () => {
  it('TC-COST-01: Baseline all-50 team costs exactly 1,800 points (200 per player)', () => {
    expect(calculateAttributeCost(50)).toBe(50);
    const baseline = createBaselineLineup();
    expect(calculatePlayerCost(baseline[0].attributes)).toBe(200);
    expect(calculateLineupTotalCost(baseline)).toBe(TEAM_BUDGET_LIMIT);

    const validation = validateLineupBudget(baseline, true);
    expect(validation.isValid).toBe(true);
    expect(validation.remainingPoints).toBe(0);
  });

  it('TC-COST-02: 81-100 progressive cost calculation (2 points per level above 80)', () => {
    expect(calculateAttributeCost(0)).toBe(0);
    expect(calculateAttributeCost(80)).toBe(80);
    expect(calculateAttributeCost(81)).toBe(82);
    expect(calculateAttributeCost(90)).toBe(100);
    expect(calculateAttributeCost(100)).toBe(120);

    const all100Cost = calculatePlayerCost({
      contact: 100,
      power: 100,
      speed: 100,
      eye: 100,
    });
    expect(all100Cost).toBe(480);
  });

  it('TC-COST-03: Lock single player 200-point switch validation', () => {
    const lineup = createBaselineLineup();
    // Move 10 points from Batter 2 contact (50 -> 40) to Batter 1 contact (50 -> 60)
    lineup[0].attributes.contact = 60; // Batter 1 cost = 210
    lineup[1].attributes.contact = 40; // Batter 2 cost = 190

    const unlocked = validateLineupBudget(lineup, false);
    expect(unlocked.totalCost).toBe(1800);
    expect(unlocked.isValid).toBe(true);
    expect(unlocked.violatingSlots.length).toBe(0);

    const locked = validateLineupBudget(lineup, true);
    expect(locked.totalCost).toBe(1800);
    expect(locked.isValid).toBe(false);
    expect(locked.violatingSlots).toEqual([1]);
    expect(locked.playerCosts[0]).toBeGreaterThan(SINGLE_PLAYER_BUDGET_LIMIT);
  });

  it('TC-COST-04: [1800點]現代棒球打線 strictly costs 1,800 points and satisfies 1~9 sabermetric role hierarchy', () => {
    const modern = createModernBaseballLineup();
    const validation = validateLineupBudget(modern, false);
    expect(validation.totalCost).toBe(TEAM_BUDGET_LIMIT);
    expect(validation.remainingPoints).toBe(0);
    expect(validation.isValid).toBe(true);

    const slashes = modern.map((b) => estimateTheoreticalSlashLine(b.attributes));

    // #1 高率上壘: Top Eye (80), elite OBP (> .390) + HR power threat (> 30 HR/650PA)
    expect(modern[0].attributes.eye).toBe(80);
    expect(slashes[0].obp).toBeGreaterThan(0.390);
    expect(slashes[0].expectedHRPer650PA).toBeGreaterThan(30);

    // #2 全能王牌: Best overall hitter on team (highest OPS, OBP, SLG, WAR)
    for (let i = 0; i < 9; i++) {
      if (i !== 1) {
        expect(slashes[1].ops).toBeGreaterThan(slashes[i].ops);
        expect(slashes[1].obp).toBeGreaterThan(slashes[i].obp);
        expect(slashes[1].slg).toBeGreaterThan(slashes[i].slg);
      }
    }

    // #4 得點兌現: Top-3 hitter with elite SLG (> .540) and ISO (> .250)
    expect(slashes[3].slg).toBeGreaterThan(0.540);
    expect(slashes[3].iso).toBeGreaterThan(0.250);
    expect(slashes[3].obp).toBeGreaterThan(0.380);

    // #5 殘壘推進 vs #3 殘局一轟: #5 has higher overall OBP/OPS, while #3 specializes in pure HR/ISO
    expect(slashes[4].ops).toBeGreaterThan(slashes[2].ops);
    expect(slashes[4].obp).toBeGreaterThan(slashes[2].obp);
    expect(slashes[2].iso).toBeGreaterThan(slashes[4].iso);

    // #6 次級開路: Highest speed on team + above-average OBP
    expect(modern[5].attributes.speed).toBe(70);
    expect(slashes[5].obp).toBeGreaterThan(0.330);

    // #6 -> #7 -> #8 linear offensive decrease, #8 weakest bat
    expect(slashes[5].ops).toBeGreaterThan(slashes[6].ops);
    expect(slashes[6].ops).toBeGreaterThan(slashes[7].ops);

    // #9 第二先鋒: Higher OBP and Speed than #7 and #8 for lineup turnover to #1 & #2
    expect(slashes[8].obp).toBeGreaterThan(slashes[6].obp);
    expect(slashes[8].obp).toBeGreaterThan(slashes[7].obp);
    expect(modern[8].attributes.speed).toBeGreaterThan(modern[6].attributes.speed);
    expect(modern[8].attributes.speed).toBeGreaterThan(modern[7].attributes.speed);
  });

  it('TC-COST-05: All-100 (4,320 pts) and All-0 (0 pts) extreme benchmark lineups', () => {
    const all100 = createAll100Lineup();
    const all0 = createAll0Lineup();

    expect(all100.length).toBe(9);
    expect(all0.length).toBe(9);
    expect(calculateLineupTotalCost(all100)).toBe(4320);
    expect(calculateLineupTotalCost(all0)).toBe(0);

    for (const batter of all100) {
      expect(batter.attributes).toEqual({ contact: 100, power: 100, speed: 100, eye: 100 });
      expect(calculatePlayerCost(batter.attributes)).toBe(480);
    }
    for (const batter of all0) {
      expect(batter.attributes).toEqual({ contact: 0, power: 0, speed: 0, eye: 0 });
      expect(calculatePlayerCost(batter.attributes)).toBe(0);
    }
  });

  it('TC-COST-06: [1800點] 實戰戰術打線 (光環捕手) strictly costs 1,800 points and satisfies 9-slot roles', () => {
    const tactical = createTacticalHaloLineup();
    const validation = validateLineupBudget(tactical, false);
    expect(validation.totalCost).toBe(TEAM_BUDGET_LIMIT);
    expect(validation.remainingPoints).toBe(0);
    expect(validation.isValid).toBe(true);

    const slashes = tactical.map((b) => estimateTheoreticalSlashLine(b.attributes));

    // #1 造局＋盜壘: Team-best Speed + high OBP
    expect(tactical[0].attributes.speed).toBe(80);
    expect(slashes[0].obp).toBeGreaterThan(0.430);
    for (let i = 1; i < 9; i++) {
      expect(tactical[0].attributes.speed).toBeGreaterThan(tactical[i].attributes.speed);
    }

    // #2 高上壘破精神: Team-best Eye & OBP, ultra-low K%
    expect(tactical[1].attributes.eye).toBe(85);
    expect(slashes[1].obp).toBeGreaterThan(0.470);
    expect(slashes[1].kPct).toBeLessThan(0.070);
    for (let i = 0; i < 9; i++) {
      if (i !== 1) {
        expect(slashes[1].obp).toBeGreaterThan(slashes[i].obp);
      }
    }

    // #3 快腿防雙殺: Team-best AVG + high Speed (>= 75)
    expect(tactical[2].attributes.speed).toBeGreaterThanOrEqual(75);
    for (let i = 0; i < 9; i++) {
      if (i !== 2) {
        expect(slashes[2].avg).toBeGreaterThan(slashes[i].avg);
      }
    }

    // #4 絕對清壘核心: Team-best SLG, OPS, and HR projection
    for (let i = 0; i < 9; i++) {
      if (i !== 3) {
        expect(slashes[3].slg).toBeGreaterThan(slashes[i].slg);
        expect(slashes[3].ops).toBeGreaterThan(slashes[i].ops);
        expect(slashes[3].expectedHRPer650PA).toBeGreaterThan(slashes[i].expectedHRPer650PA);
      }
    }

    // #5 第二重砲清壘: Second-highest SLG & HR projection (behind #4)
    for (let i = 0; i < 9; i++) {
      if (i !== 3 && i !== 4) {
        expect(slashes[4].slg).toBeGreaterThan(slashes[i].slg);
        expect(slashes[4].expectedHRPer650PA).toBeGreaterThan(slashes[i].expectedHRPer650PA);
      }
    }

    // #8 光環捕手位: Lowest budget (50 pts) and lowest OPS
    expect(calculatePlayerCost(tactical[7].attributes)).toBe(50);
    for (let i = 0; i < 9; i++) {
      if (i !== 7) {
        expect(slashes[7].ops).toBeLessThan(slashes[i].ops);
      }
    }

    // #9 第二開路先鋒: Higher OBP & Speed than #7 and #8
    expect(slashes[8].obp).toBeGreaterThan(slashes[6].obp);
    expect(slashes[8].obp).toBeGreaterThan(slashes[7].obp);
    expect(tactical[8].attributes.speed).toBeGreaterThan(tactical[6].attributes.speed);
    expect(tactical[8].attributes.speed).toBeGreaterThan(tactical[7].attributes.speed);
  });
});

describe('2.1 Classic Experiment Verification: Baseline All-50 vs 1st Batter Power 100 (30 Seasons)', () => {
  it('QA-EXP-01: 1st Batter Power 100 significantly boosts HR, OPS+, wRC+, WPA, RE24, R/G and Team Wins over 30 seasons', () => {
    const seed = 2026;
    const baselineLineup = createBaselineLineup();
    const power1stLineup = createBaselineLineup();
    power1stLineup[0].attributes.power = 100;

    const baseRes = runMonteCarloSimulation({
      userLineup: baselineLineup,
      seasons: 30,
      seed,
    });
    const expRes = runMonteCarloSimulation({
      userLineup: power1stLineup,
      seasons: 30,
      seed,
    });

    const baseTeam = baseRes.userTeamSummary;
    const expTeam = expRes.userTeamSummary;
    const baseB1 = baseRes.userBatters[0];
    const expB1 = expRes.userBatters[0];

    console.log('=== [Classic Experiment Verification: 30 Seasons (Seed=2026)] ===');
    console.log(
      `Baseline (All 50) League Averages: AVG=${baseRes.leagueAverages.avg.toFixed(4)}, OBP=${baseRes.leagueAverages.obp.toFixed(4)}, SLG=${baseRes.leagueAverages.slg.toFixed(4)}, OPS=${baseRes.leagueAverages.ops.toFixed(4)}, R/G=${baseRes.leagueAverages.runsPerGame.toFixed(3)}, HR/Team=${baseRes.leagueAverages.hrPerTeamSeason.toFixed(1)}`
    );
    console.log(
      `Baseline Team: Avg W=${baseTeam.avgW.toFixed(2)}, Win%=${baseTeam.avgWinPct.toFixed(4)}, PythWin%=${baseTeam.avgPythWinPct.toFixed(4)}, R/G=${baseTeam.avgRunsPerGame.toFixed(2)}, DivTitle%=${baseTeam.divisionTitlePct.toFixed(1)}%, Postseason%=${baseTeam.postseasonBerthPct.toFixed(1)}%`
    );
    console.log(
      `1st Batter Power 100 Team: Avg W=${expTeam.avgW.toFixed(2)} (ΔW=${(expTeam.avgW - baseTeam.avgW >= 0 ? '+' : '') + (expTeam.avgW - baseTeam.avgW).toFixed(2)}), Win%=${expTeam.avgWinPct.toFixed(4)} (ΔWin%=${(expTeam.avgWinPct - baseTeam.avgWinPct >= 0 ? '+' : '') + ((expTeam.avgWinPct - baseTeam.avgWinPct) * 100).toFixed(2)}%), PythWin%=${expTeam.avgPythWinPct.toFixed(4)}, R/G=${expTeam.avgRunsPerGame.toFixed(2)}, DivTitle%=${expTeam.divisionTitlePct.toFixed(1)}%, Postseason%=${expTeam.postseasonBerthPct.toFixed(1)}%`
    );
    console.log(
      `1st Batter Baseline: HR=${baseB1.hr.toFixed(1)}, AVG=${baseB1.avg.toFixed(3)}, OBP=${baseB1.obp.toFixed(3)}, SLG=${baseB1.slg.toFixed(3)}, OPS+=${baseB1.opsPlus.toFixed(1)}, wRC+=${baseB1.wrcPlus.toFixed(1)}, WAR=${baseB1.war.toFixed(1)}, WPA=${baseB1.wpa.toFixed(2)}, RE24=${baseB1.re24.toFixed(1)}`
    );
    console.log(
      `1st Batter Power 100: HR=${expB1.hr.toFixed(1)}, AVG=${expB1.avg.toFixed(3)}, OBP=${expB1.obp.toFixed(3)}, SLG=${expB1.slg.toFixed(3)}, OPS+=${expB1.opsPlus.toFixed(1)}, wRC+=${expB1.wrcPlus.toFixed(1)}, WAR=${expB1.war.toFixed(1)}, WPA=${expB1.wpa.toFixed(2)}, RE24=${expB1.re24.toFixed(1)}`
    );

    expect(expB1.hr).toBeGreaterThan(70);
    expect(expB1.opsPlus).toBeGreaterThan(150);
    expect(expB1.wrcPlus).toBeGreaterThan(150);
    expect(expB1.war).toBeGreaterThan(6.5);
    expect(expB1.war).toBeGreaterThan(baseB1.war + 4.5);
    expect(expB1.wpa).toBeGreaterThan(baseB1.wpa + 2.0);
    expect(expB1.re24).toBeGreaterThan(baseB1.re24 + 35);
    expect(expTeam.avgW).toBeGreaterThan(baseTeam.avgW + 3.0);
    expect(expTeam.avgRunsPerGame).toBeGreaterThan(baseTeam.avgRunsPerGame + 0.25);
  });
});

describe('1.5 Team Elo Rating System Suite (TC-ELO-01 ~ 06)', () => {
  it('TC-ELO-01: Single-game & full 2,430-game season zero-sum conservation and 163-point trajectory', () => {
    const upd = computeGameEloUpdate(1520, 1480, 6, 3);
    expect(upd.awayDelta + upd.homeDelta).toBeCloseTo(0, 10);
    expect(upd.newAwayElo + upd.newHomeElo).toBeCloseTo(3000, 10);

    const teams = createLeagueTeams();
    const rng = createPRNG(2026);
    const season = simulateSeason(1, teams, rng);

    const meanElo =
      season.teams.reduce((sum, t) => sum + t.elo, 0) / season.teams.length;
    expect(meanElo).toBeCloseTo(INITIAL_ELO, 6);

    const userTeam = season.teams.find((t) => t.isUserTeam)!;
    expect(season.userEloHistory.length).toBe(163);
    expect(season.userEloHistory[0]).toBe(INITIAL_ELO);
    expect(season.userEloHistory[162]).toBeCloseTo(userTeam.elo, 10);
  });

  it('TC-ELO-02: MOV monotonicity, autocorrelation dampening, and extreme diff safety bound', () => {
    const upd1 = computeGameEloUpdate(1500, 1500, 4, 3);
    const upd4 = computeGameEloUpdate(1500, 1500, 7, 3);
    const upd10 = computeGameEloUpdate(1500, 1500, 12, 2);

    expect(upd4.awayDelta).toBeGreaterThan(upd1.awayDelta);
    expect(upd10.awayDelta).toBeGreaterThan(upd4.awayDelta);

    // Autocorrelation dampening: underdog 1400 beating 1600 by 5 runs has larger MOV than favorite 1600 beating 1400 by 5 runs
    const underdogWin = computeGameEloUpdate(1400, 1600, 7, 2);
    const favoriteWin = computeGameEloUpdate(1600, 1400, 7, 2);
    expect(underdogWin.movMultiplier).toBeGreaterThan(favoriteWin.movMultiplier);
    expect(underdogWin.awayDelta).toBeGreaterThan(favoriteWin.awayDelta);

    // Extreme rating difference safety bound (denominator >= 2.0, finite positive result)
    const extremeUpset = computeMovMultiplier(5, 1200 - 2200);
    expect(Number.isFinite(extremeUpset)).toBe(true);
    expect(extremeUpset).toBeGreaterThan(0);
  });

  it('TC-ELO-03: Pure rule home/away symmetry and schedule series synchronization', () => {
    expect(computeExpectedWinProb(1500, 1500)).toBe(0.5);

    const awayWin = computeGameEloUpdate(1500, 1500, 5, 2);
    const homeWin = computeGameEloUpdate(1500, 1500, 2, 5);
    expect(awayWin.awayDelta).toBeCloseTo(homeWin.homeDelta, 10);
    expect(awayWin.homeDelta).toBeCloseTo(homeWin.awayDelta, 10);

    const schedule = generateMLBSchedule();
    const order = getChronologicalGameOrder(schedule);
    const gp = new Map<string, number>();
    const teams = createLeagueTeams();
    for (const t of teams) gp.set(t.id, 0);

    for (let i = 0; i < order.length; i++) {
      const g = schedule[order[i]];
      gp.set(g.awayTeamId, gp.get(g.awayTeamId)! + 1);
      gp.set(g.homeTeamId, gp.get(g.homeTeamId)! + 1);

      if ((i + 1) % 300 === 0) {
        const counts = Array.from(gp.values());
        const spread = Math.max(...counts) - Math.min(...counts);
        expect(spread).toBeLessThanOrEqual(8);
      }
    }

    // Verify no team plays > 7 consecutive games against the exact same opponent
    const teamSchedules = new Map<string, string[]>();
    for (const t of teams) teamSchedules.set(t.id, []);
    for (let i = 0; i < order.length; i++) {
      const g = schedule[order[i]];
      teamSchedules.get(g.awayTeamId)!.push(g.homeTeamId);
      teamSchedules.get(g.homeTeamId)!.push(g.awayTeamId);
    }
    for (const [, opps] of teamSchedules) {
      let streak = 1;
      for (let i = 1; i < opps.length; i++) {
        streak = opps[i] === opps[i - 1] ? streak + 1 : 1;
        expect(streak).toBeLessThanOrEqual(7);
      }
    }
  });

  it('TC-ELO-04: Baseline all-50 30-season convergence and season-reset independence', () => {
    const res = runMonteCarloSimulation({
      seasons: 30,
      seed: 2026,
    });

    const meanAvgElo =
      res.teamSummaries.reduce((sum, t) => sum + t.avgElo, 0) /
      res.teamSummaries.length;
    expect(meanAvgElo).toBeCloseTo(INITIAL_ELO, 6);

    expect(res.userEloTrajectory.length).toBe(163);
    expect(res.userEloTrajectory[0].meanElo).toBe(INITIAL_ELO);
    expect(res.userEloTrajectory[0].stdDevElo).toBe(0);
    expect(res.userTeamSummary.avgElo).toBeGreaterThanOrEqual(1485);
    expect(res.userTeamSummary.avgElo).toBeLessThanOrEqual(1515);
  });

  it('TC-ELO-05: 1st Batter Power 100 significantly elevates team avgElo over 30 seasons', () => {
    const baseRes = runMonteCarloSimulation({
      userLineup: createBaselineLineup(),
      seasons: 30,
      seed: 2026,
    });

    const powerLineup = createBaselineLineup();
    powerLineup[0].attributes.power = 100;
    const expRes = runMonteCarloSimulation({
      userLineup: powerLineup,
      seasons: 30,
      seed: 2026,
    });

    expect(expRes.userTeamSummary.avgElo).toBeGreaterThan(1515);
    expect(expRes.userTeamSummary.avgElo - baseRes.userTeamSummary.avgElo).toBeGreaterThan(12);
  });

  it('TC-ELO-06: Analytical attribute-based Elo estimator calibrates baseline, monotonicity, and opponent hiddenElo', () => {
    const baselineEst = estimateLineupElo(createBaselineLineup());
    expect(baselineEst.expectedRunsPerGame).toBeGreaterThanOrEqual(4.35);
    expect(baselineEst.expectedRunsPerGame).toBeLessThanOrEqual(4.47);
    expect(baselineEst.estimatedElo).toBeCloseTo(INITIAL_ELO, 0);
    expect(baselineEst.pointBaselineElo).toBeCloseTo(INITIAL_ELO, 0);
    expect(Math.abs(baselineEst.allocationEfficiencyDelta)).toBeLessThan(0.5);

    const all0Est = estimateLineupElo(createAll0Lineup());
    const modernEst = estimateLineupElo(createModernBaseballLineup());
    const tacticalEst = estimateLineupElo(createTacticalHaloLineup());
    const minRank1Est = estimateLineupElo(createMinCostRank1Lineup());
    const all100Est = estimateLineupElo(createAll100Lineup());

    expect(all0Est.estimatedElo).toBeLessThan(baselineEst.estimatedElo);
    expect(baselineEst.estimatedElo).toBeLessThan(modernEst.estimatedElo);
    expect(modernEst.estimatedElo).toBeLessThan(tacticalEst.estimatedElo);
    expect(tacticalEst.estimatedElo).toBeLessThan(minRank1Est.estimatedElo);
    expect(minRank1Est.estimatedElo).toBeLessThan(all100Est.estimatedElo);

    // MinRank1 (1,650 pts) has sub-1500 point baseline but >1780 estimated Elo (+300 allocation efficiency)
    expect(minRank1Est.pointBaselineElo).toBeLessThan(INITIAL_ELO);
    expect(minRank1Est.estimatedElo).toBeGreaterThan(1780);
    expect(minRank1Est.allocationEfficiencyDelta).toBeGreaterThan(300);
    expect(budgetCostToBaselineElo(0)).toBeCloseTo(955, 4);
    expect(budgetCostToBaselineElo(4320)).toBeCloseTo(2380, 4);
    expect(rpgToEstimatedElo(estimateLineupExpectedRPG(createBaselineLineup()))).toBeCloseTo(
      INITIAL_ELO,
      0
    );

    // Aligns closely with the 99 ranked opponents' hiddenElo (MAE <= 10 Elo)
    const opponents = generateRankedOpponents(2026, DEFAULT_RANKED_CONFIG);
    let mae = 0;
    for (const opp of opponents) {
      const oppEst = estimateLineupElo(opp.lineup);
      mae += Math.abs(oppEst.estimatedElo - opp.hiddenElo);
    }
    mae /= opponents.length;
    expect(mae).toBeLessThanOrEqual(10);

    // Simulation outputs expose userEstimatedElo while keeping userTeam.hiddenElo strictly null
    const rankedRes = runRankedSimulation({
      userLineup: createTacticalHaloLineup(),
      seasons: 2,
      seed: 2026,
    });
    expect(rankedRes.userEstimatedElo).toBeCloseTo(tacticalEst.estimatedElo, 4);
    expect(rankedRes.userPointBaselineElo).toBeCloseTo(tacticalEst.pointBaselineElo, 4);
    expect(rankedRes.rankedSummary!.userTeam.hiddenElo).toBeNull();
    expect(rankedRes.rankedSummary!.userTeam.estimatedElo).toBeCloseTo(tacticalEst.estimatedElo, 4);

    const mlbRes = runMonteCarloSimulation({
      userLineup: createTacticalHaloLineup(),
      seasons: 2,
      seed: 2026,
    });
    expect(mlbRes.userEstimatedElo).toBeCloseTo(tacticalEst.estimatedElo, 4);
    expect(mlbRes.userPointBaselineElo).toBeCloseTo(tacticalEst.pointBaselineElo, 4);
  });
});

describe('1.6 MLB Pro Baseball Game Rules Suite (TC-GAME-01 ~ 06)', () => {
  it('TC-GAME-01: Enforces 12-inning cap, 0 ties, and 2,430 W/L conservation in full season', () => {
    const teams = createLeagueTeams();
    const rng = createPRNG(202602);
    const season = simulateSeason(1, teams, rng, undefined, DEFAULT_MLB_PRO_GAME_RULES);

    const totalW = season.teams.reduce((sum, t) => sum + t.w, 0);
    const totalL = season.teams.reduce((sum, t) => sum + t.l, 0);
    expect(totalW).toBe(2430);
    expect(totalL).toBe(2430);
    expect(season.ruleImpact.maxInningsObserved).toBeLessThanOrEqual(12);
    expect(season.ruleImpact.twelfthInningGames).toBeGreaterThan(0);

    // Also verify 400 individual games never exceed 12 innings and never end tied
    const awayStats = Array.from({ length: 9 }, () => createEmptyCountingStats());
    const homeStats = Array.from({ length: 9 }, () => createEmptyCountingStats());
    for (let i = 0; i < 400; i++) {
      const res = simulateGame(
        i + 1,
        teams[0],
        teams[1],
        awayStats,
        homeStats,
        rng,
        undefined,
        DEFAULT_MLB_PRO_GAME_RULES
      );
      expect(res.innings).toBeLessThanOrEqual(12);
      expect(res.awayRuns).not.toBe(res.homeRuns);
    }
  });

  it('TC-GAME-02: 12th inning 2-out guaranteed walk-off never produces outs and attributes valid stats', () => {
    const teams = createLeagueTeams();
    const rng = createPRNG(88888);
    let twelfthCount = 0;
    let guaranteedWalkOffCount = 0;

    const awayStats = Array.from({ length: 9 }, () => createEmptyCountingStats());
    const homeStats = Array.from({ length: 9 }, () => createEmptyCountingStats());

    for (let i = 0; i < 600; i++) {
      const res = simulateGame(
        i + 1,
        teams[0],
        teams[1],
        awayStats,
        homeStats,
        rng,
        undefined,
        DEFAULT_MLB_PRO_GAME_RULES
      );
      if (res.innings === 12) twelfthCount += 1;
      if (res.triggeredGuaranteedWalkOff) {
        guaranteedWalkOffCount += 1;
        expect(res.innings).toBe(12);
        expect(res.homeRuns).toBeGreaterThan(res.awayRuns);
      }
    }

    expect(twelfthCount).toBeGreaterThan(0);
    expect(guaranteedWalkOffCount).toBeGreaterThan(0);

    // Verify counting stat invariants & finite RE24/WPA across all batters
    for (const st of [...awayStats, ...homeStats]) {
      expect(st.pa).toBe(st.ab + st.bb);
      expect(st.h).toBeLessThanOrEqual(st.ab);
      expect(Number.isFinite(st.re24)).toBe(true);
      expect(Number.isFinite(st.wpa)).toBe(true);
    }

    // Verify resolveGuaranteedOnBasePA never emits K or Out
    const baseProbs = computePAProbabilities(teams[0].lineup[0].attributes);
    for (let i = 0; i < 200; i++) {
      const outcome = resolveGuaranteedOnBasePA(baseProbs, rng);
      expect(outcome).not.toBe('K');
      expect(outcome).not.toBe('Out');
    }
  });

  it('TC-GAME-03: Blowout cooling curve monotonicity, trailing-team immunity, and steal suppression', () => {
    expect(DEFAULT_BLOWOUT_COOLING.minOffenseMultiplier).toBe(0.05);
    expect(DEFAULT_MLB_PRO_GAME_RULES.blowoutCooling.minOffenseMultiplier).toBe(0.05);
    const cfg = DEFAULT_MLB_PRO_GAME_RULES.blowoutCooling;

    expect(computeBlowoutOffenseMultiplier(-10, cfg)).toBe(1.0);
    expect(computeBlowoutOffenseMultiplier(0, cfg)).toBe(1.0);
    expect(computeBlowoutOffenseMultiplier(7, cfg)).toBe(1.0);

    const m8 = computeBlowoutOffenseMultiplier(8, cfg);
    const m9 = computeBlowoutOffenseMultiplier(9, cfg);
    const m10 = computeBlowoutOffenseMultiplier(10, cfg);
    const m15 = computeBlowoutOffenseMultiplier(15, cfg);

    expect(m8).toBeLessThan(1.0);
    expect(m8).toBeGreaterThan(m9);
    expect(m9).toBeGreaterThan(m10);
    expect(m10).toBeCloseTo(cfg.minOffenseMultiplier, 8);
    expect(m15).toBeCloseTo(cfg.minOffenseMultiplier, 8);

    const baseProbs = computePAProbabilities({ contact: 50, power: 50, speed: 50, eye: 50 });
    const cooledProbs = applyOffenseMultiplierToPAProbabilities(baseProbs, m10);
    expect(cooledProbs.pBB).toBeLessThan(baseProbs.pBB);
    expect(cooledProbs.pHitGivenAB).toBeLessThan(baseProbs.pHitGivenAB);
    expect(cooledProbs.pHRGivenHit).toBeLessThan(baseProbs.pHRGivenHit);
    const hitSum =
      cooledProbs.pHRGivenHit +
      cooledProbs.p3BGivenHit +
      cooledProbs.p2BGivenHit +
      cooledProbs.p1BGivenHit;
    expect(hitSum).toBeCloseTo(1.0, 8);

    // Verify steal suppression when cooling is active by putting fast runners on a blowout-leading team
    const fastLineup = createBaselineLineup('FAST', true).map((b) => ({
      ...b,
      attributes: { contact: 90, power: 90, speed: 100, eye: 90 },
    }));
    const weakLineup = createBaselineLineup('WEAK', false).map((b) => ({
      ...b,
      attributes: { contact: 0, power: 0, speed: 0, eye: 0 },
    }));
    const teams = createLeagueTeams(fastLineup);
    teams[1].lineup = weakLineup;

    const rng = createPRNG(4242);
    const cooledRules = normalizeGameRules({
      ...DEFAULT_MLB_PRO_GAME_RULES,
      blowoutCooling: {
        startLead: 1,
        fullLead: 1,
        minOffenseMultiplier: 0.15,
        disableStealsWhenCooling: true,
      },
    });
    const fStats = Array.from({ length: 9 }, () => createEmptyCountingStats());
    const wStats = Array.from({ length: 9 }, () => createEmptyCountingStats());
    for (let g = 0; g < 30; g++) {
      simulateGame(g + 1, teams[0], teams[1], fStats, wStats, rng, undefined, cooledRules);
    }
    const totalCooledStealAttempts = fStats.reduce((s, b) => s + b.sb + b.cs, 0);
    // Once leading by >=1 run, steals are disabled; only tied-game steals can occur
    expect(totalCooledStealAttempts).toBeLessThan(25);
  });

  it('TC-GAME-04: Strong powerhouse lineup experiences significant cooling & stat compression vs Standard MLB', () => {
    const powerhouse = createBaselineLineup().map((b) => ({
      ...b,
      attributes: { contact: 75, power: 80, speed: 60, eye: 75 },
    }));

    const stdRes = runMonteCarloSimulation({
      userLineup: powerhouse,
      seasons: 15,
      seed: 2026,
      gameRules: DEFAULT_STANDARD_RULES,
    });

    const gameRes = runMonteCarloSimulation({
      userLineup: powerhouse,
      seasons: 15,
      seed: 2026,
      gameRules: DEFAULT_MLB_PRO_GAME_RULES,
    });

    expect(gameRes.ruleImpact.maxInningsObserved).toBeLessThanOrEqual(12);
    expect(gameRes.ruleImpact.userTeamCooledPA).toBeGreaterThan(100);
    expect(gameRes.ruleImpact.userTeamCooledPAPct).toBeGreaterThan(
      gameRes.ruleImpact.leagueCooledPAPct
    );

    // Strong lineup's R/G, OPS, and HR are compressed under blowout cooling
    expect(gameRes.userTeamSummary.avgRunsPerGame).toBeLessThan(
      stdRes.userTeamSummary.avgRunsPerGame - 0.30
    );

    const stdTeamOPS =
      stdRes.userBatters.reduce((s, b) => s + b.ops, 0) / stdRes.userBatters.length;
    const gameTeamOPS =
      gameRes.userBatters.reduce((s, b) => s + b.ops, 0) / gameRes.userBatters.length;
    const stdTeamHR = stdRes.userBatters.reduce((s, b) => s + b.hr, 0);
    const gameTeamHR = gameRes.userBatters.reduce((s, b) => s + b.hr, 0);

    expect(gameTeamOPS).toBeLessThan(stdTeamOPS);
    expect(gameTeamHR).toBeLessThan(stdTeamHR);
  });

  it('TC-GAME-05: Deterministic Seed reproducibility in mlbProGame & zero-drift in standard mode', () => {
    const lineup = createBaselineLineup();
    lineup[0].attributes.power = 90;

    const omitRes = runMonteCarloSimulation({
      userLineup: lineup,
      seasons: 5,
      seed: 31415,
    });
    const stdExplicitRes = runMonteCarloSimulation({
      userLineup: lineup,
      seasons: 5,
      seed: 31415,
      gameRules: DEFAULT_STANDARD_RULES,
    });

    expect(stdExplicitRes.userTeamSummary).toEqual(omitRes.userTeamSummary);
    expect(stdExplicitRes.userBatters).toEqual(omitRes.userBatters);

    const gameRun1 = runMonteCarloSimulation({
      userLineup: lineup,
      seasons: 5,
      seed: 31415,
      gameRules: DEFAULT_MLB_PRO_GAME_RULES,
    });
    const gameRun2 = runMonteCarloSimulation({
      userLineup: lineup,
      seasons: 5,
      seed: 31415,
      gameRules: DEFAULT_MLB_PRO_GAME_RULES,
    });

    expect(gameRun1.userTeamSummary).toEqual(gameRun2.userTeamSummary);
    expect(gameRun1.userBatters).toEqual(gameRun2.userBatters);
    expect(gameRun1.ruleImpact).toEqual(gameRun2.ruleImpact);
  });

  it('TC-GAME-06: Edge-case parameter normalization clamps invalid inputs safely', () => {
    const normalized = normalizeGameRules({
      mode: 'mlbProGame',
      blowoutCooling: {
        startLead: 12,
        fullLead: 6, // Inverted
        minOffenseMultiplier: 0, // Below floor
        disableStealsWhenCooling: true,
      },
      decider12th: {
        maxInnings: 5, // Below 9
        twelfthInningOffenseBoost: 10, // Above 3.0
        guaranteeWalkOffAtTwoOuts: false, // Must remain true in mlbProGame
      },
    });

    expect(normalized.blowoutCooling.startLead).toBe(12);
    expect(normalized.blowoutCooling.fullLead).toBe(12);
    expect(normalized.blowoutCooling.minOffenseMultiplier).toBe(0.05);
    expect(normalized.decider12th.maxInnings).toBe(9);
    expect(normalized.decider12th.twelfthInningOffenseBoost).toBe(3.0);
    expect(normalized.decider12th.guaranteeWalkOffAtTwoOuts).toBe(true);

    const mult = computeBlowoutOffenseMultiplier(12, normalized.blowoutCooling);
    expect(Number.isFinite(mult)).toBe(true);
    expect(mult).toBe(0.05);

    const probs = applyOffenseMultiplierToPAProbabilities(
      computePAProbabilities({ contact: 50, power: 50, speed: 50, eye: 50 }),
      mult
    );
    const sum = probs.pHRGivenHit + probs.p3BGivenHit + probs.p2BGivenHit + probs.p1BGivenHit;
    expect(Number.isFinite(sum)).toBe(true);
    expect(sum).toBeCloseTo(1.0, 8);
  });
});

describe('1.7 Ranked 100-Team Ladder Mode Suite (TC-RANK-01 ~ 08)', () => {
  it('TC-RANK-01: Generates 99 opponents with hiddenElo in [1200, 1900] around N(1500, 130)', () => {
    const opponents = generateRankedOpponents(2026, DEFAULT_RANKED_CONFIG);
    expect(opponents.length).toBe(99);

    let sum = 0;
    for (const opp of opponents) {
      expect(opp.hiddenElo).toBeGreaterThanOrEqual(1200);
      expect(opp.hiddenElo).toBeLessThanOrEqual(1900);
      expect(opp.lineup.length).toBe(9);
      sum += opp.hiddenElo;
    }

    const mean = sum / opponents.length;
    const variance =
      opponents.reduce((acc, o) => acc + (o.hiddenElo - mean) * (o.hiddenElo - mean), 0) /
      (opponents.length - 1);
    const stdDev = Math.sqrt(variance);

    expect(mean).toBeGreaterThanOrEqual(1455);
    expect(mean).toBeLessThanOrEqual(1545);
    expect(stdDev).toBeGreaterThanOrEqual(95);
    expect(stdDev).toBeLessThanOrEqual(165);
  });

  const rankedBase20 = runRankedSimulation({
    userLineup: createBaselineLineup(),
    seasons: 20,
    seed: 2026,
  });

  it('TC-RANK-02: All 100 teams start at 1500 display Elo, play 1000 games/season, and display Elo converges to hidden Elo (r >= 0.97, MAE <= 25)', () => {
    const ranked = rankedBase20.rankedSummary!;
    expect(ranked).toBeDefined();
    expect(ranked.totalTeams).toBe(100);
    expect(ranked.standings.length).toBe(100);
    expect(ranked.userTeam.hiddenElo).toBeNull();
    expect(rankedBase20.userEloTrajectory[0].game).toBe(0);
    expect(rankedBase20.userEloTrajectory[0].meanElo).toBe(INITIAL_ELO);
    expect(rankedBase20.userEloTrajectory[rankedBase20.userEloTrajectory.length - 1].game).toBe(1000);

    let totalAvgW = 0;
    let totalAvgL = 0;
    let sumDisplayElo = 0;
    const npcs = ranked.standings.filter((t) => !t.isUserTeam);
    expect(npcs.length).toBe(99);

    for (const t of ranked.standings) {
      expect(t.avgG).toBeCloseTo(1000, 6);
      totalAvgW += t.avgW;
      totalAvgL += t.avgL;
      sumDisplayElo += t.avgElo;
    }

    expect(totalAvgW).toBeCloseTo(50000, 4);
    expect(totalAvgL).toBeCloseTo(50000, 4);
    expect(sumDisplayElo / 100).toBeCloseTo(INITIAL_ELO, 1);

    const meanX = npcs.reduce((acc, t) => acc + (t.hiddenElo ?? 0), 0) / npcs.length;
    const meanY = npcs.reduce((acc, t) => acc + t.avgElo, 0) / npcs.length;
    let num = 0;
    let dx2 = 0;
    let dy2 = 0;
    let mae = 0;
    for (const t of npcs) {
      const x = t.hiddenElo ?? 1500;
      const y = t.avgElo;
      num += (x - meanX) * (y - meanY);
      dx2 += (x - meanX) * (x - meanX);
      dy2 += (y - meanY) * (y - meanY);
      mae += Math.abs(y - x);
    }
    const corr = num / Math.sqrt(dx2 * dy2);
    mae /= npcs.length;

    expect(corr).toBeGreaterThanOrEqual(0.97);
    expect(mae).toBeLessThanOrEqual(25);
    expect(getRankedScaleFactor('raw1000', 1000)).toBe(1);
    expect(getRankedScaleFactor('per162', 1000)).toBeCloseTo(0.162, 6);
  });

  it('TC-RANK-03: Standings sort strictly by display Elo descending with complete 1..100 Elo and Record ranks', () => {
    const standings = rankedBase20.rankedSummary!.standings;
    const eloRanks = new Set<number>();
    const recordRanks = new Set<number>();

    for (let i = 0; i < standings.length; i++) {
      expect(standings[i].eloRank).toBe(i + 1);
      eloRanks.add(standings[i].eloRank);
      recordRanks.add(standings[i].recordRank);
      if (i > 0) {
        expect(standings[i - 1].avgElo).toBeGreaterThanOrEqual(standings[i].avgElo);
      }
    }

    expect(eloRanks.size).toBe(100);
    expect(recordRanks.size).toBe(100);
  });

  it('TC-RANK-04: Stronger user lineups monotonically improve display Elo, Win%, and Elo rank', () => {
    const modernRes = runRankedSimulation({
      userLineup: createModernBaseballLineup(),
      seasons: 20,
      seed: 2026,
    });

    const strongLineup = createBaselineLineup().map((b) => ({
      ...b,
      attributes: { contact: 70, power: 70, speed: 70, eye: 70 },
    }));
    const strongRes = runRankedSimulation({
      userLineup: strongLineup,
      seasons: 20,
      seed: 2026,
    });

    const uBase = rankedBase20.rankedSummary!.userTeam;
    const uModern = modernRes.rankedSummary!.userTeam;
    const uStrong = strongRes.rankedSummary!.userTeam;

    expect(uModern.avgElo).toBeGreaterThan(uBase.avgElo + 30);
    expect(uModern.avgWinPct).toBeGreaterThan(uBase.avgWinPct);
    expect(uModern.avgWinPct).toBeGreaterThanOrEqual(0.495);
    expect(uModern.avgWinPct).toBeLessThanOrEqual(0.545);
    expect(uModern.avgEloRank).toBeLessThan(uBase.avgEloRank - 10);

    expect(uStrong.avgElo).toBeGreaterThan(uModern.avgElo + 100);
    expect(uStrong.avgWinPct).toBeGreaterThan(uModern.avgWinPct);
    expect(uStrong.avgEloRank).toBeLessThan(uModern.avgEloRank - 15);
  });

  it('TC-RANK-07: Elo-based ladder matchmaking drives mid-tier teams Win% toward .500', () => {
    const standings = rankedBase20.rankedSummary!.standings;
    const mid80 = standings.slice(10, 90);
    for (const t of mid80) {
      expect(t.avgWinPct).toBeGreaterThanOrEqual(0.44);
      expect(t.avgWinPct).toBeLessThanOrEqual(0.56);
    }

    const uBase = rankedBase20.rankedSummary!.userTeam;
    expect(uBase.avgWinPct).toBeGreaterThanOrEqual(0.48);
    expect(uBase.avgWinPct).toBeLessThanOrEqual(0.52);
  });

  it('TC-RANK-05: Same PRNG seed reproduces 100% identically and preserves exact 99 opponents across A/B lineups', () => {
    const runA = runRankedSimulation({
      userLineup: createBaselineLineup(),
      seasons: 3,
      seed: 9988,
    });
    const runB = runRankedSimulation({
      userLineup: createBaselineLineup(),
      seasons: 3,
      seed: 9988,
    });
    const runModern = runRankedSimulation({
      userLineup: createModernBaseballLineup(),
      seasons: 3,
      seed: 9988,
    });

    expect(runA.rankedSummary!.userTeam).toEqual(runB.rankedSummary!.userTeam);
    expect(runA.userBatters).toEqual(runB.userBatters);

    const oppMapA = new Map(
      runA.rankedSummary!.standings
        .filter((t) => !t.isUserTeam)
        .map((t) => [t.teamId, t.hiddenElo])
    );
    const oppMapModern = new Map(
      runModern.rankedSummary!.standings
        .filter((t) => !t.isUserTeam)
        .map((t) => [t.teamId, t.hiddenElo])
    );
    expect(oppMapA.size).toBe(99);
    expect(oppMapModern).toEqual(oppMapA);
  });

  it('TC-RANK-06: Compatible with mlbProGame rules (12-inning cap and zero ties)', () => {
    const proRes = runRankedSimulation({
      userLineup: createModernBaseballLineup(),
      seasons: 3,
      seed: 7777,
      gameRules: DEFAULT_MLB_PRO_GAME_RULES,
    });

    expect(proRes.gameRules.mode).toBe('mlbProGame');
    expect(proRes.ruleImpact.maxInningsObserved).toBeLessThanOrEqual(12);
    expect(proRes.rankedSummary!.userTeam.avgG).toBeCloseTo(1000, 6);
  });

  it('TC-RANK-08: [1650點] min-cost rank-1 lineup wins #1 under default ranked100 + mlbProGame mode', () => {
    const minCostLineup = createMinCostRank1Lineup();
    const budget = validateLineupBudget(minCostLineup, true);
    expect(budget.totalCost).toBe(1650);
    expect(budget.isValid).toBe(true);

    const res = runRankedSimulation({
      userLineup: minCostLineup,
      seasons: 100,
      seed: 2026,
      gameRules: DEFAULT_MLB_PRO_GAME_RULES,
    });

    expect(res.rankedSummary!.userTeam.eloRank).toBe(1);
    expect(res.rankedSummary!.userTeam.avgElo).toBeGreaterThan(
      res.rankedSummary!.standings[1].avgElo
    );
  });
});

describe('1.8 Markdown Export Suite (TC-EXPORT-01 ~ 05)', () => {
  const rankedSnapRes = runRankedSimulation({
    userLineup: createBaselineLineup(),
    seasons: 2,
    seed: 2026,
    gameRules: DEFAULT_MLB_PRO_GAME_RULES,
  });

  const rankedTacticalRes = runRankedSimulation({
    userLineup: createTacticalHaloLineup(),
    seasons: 2,
    seed: 2026,
    gameRules: DEFAULT_MLB_PRO_GAME_RULES,
  });

  const mlbUnsavedRes = runMonteCarloSimulation({
    userLineup: createModernBaseballLineup(),
    seasons: 2,
    seed: 3030,
    gameRules: DEFAULT_STANDARD_RULES,
  });

  const makeSnapshot = (
    id: string,
    name: string,
    mode: 'free' | 'budget',
    res: typeof rankedSnapRes,
    lineup = createBaselineLineup()
  ): ExperimentSnapshot => ({
    id,
    name,
    createdAt: '2026-12-18T12:00:00.000Z',
    mode,
    competitionMode: res.competitionMode ?? 'mlb30',
    gamesPerSeason: res.gamesPerSeason ?? 162,
    lockSinglePlayer200: false,
    seed: res.seed,
    seasons: res.seasons,
    totalBudgetUsed: calculateLineupTotalCost(lineup),
    userLineup: lineup,
    gameRules: res.gameRules,
    result: res,
  });

  it('TC-EXPORT-01: Handles empty input and produces complete AI-ready Markdown for a single run', () => {
    const emptyOut = generateSimulationMarkdownReport({
      competitionMode: 'ranked100',
      rankedStatScale: 'raw1000',
      currentMode: 'free',
      lockSinglePlayer200: false,
      currentLineup: createBaselineLineup(),
      rankedResult: null,
      mlbResult: null,
      snapshots: [],
      exportedAt: new Date('2026-12-18T12:00:00.000Z'),
    });
    expect(emptyOut.entryCount).toBe(0);
    expect(emptyOut.markdown).toContain('目前尚無任何已完成的模擬結果或實驗快照');

    const singleOut = generateSimulationMarkdownReport({
      competitionMode: 'ranked100',
      rankedStatScale: 'raw1000',
      currentMode: 'free',
      lockSinglePlayer200: false,
      currentLineup: createBaselineLineup(),
      rankedResult: rankedSnapRes,
      mlbResult: null,
      snapshots: [],
      exportedAt: new Date('2026-12-18T12:00:00.000Z'),
    });

    expect(singleOut.entryCount).toBe(1);
    expect(singleOut.unsavedRunCount).toBe(1);
    expect(singleOut.snapshotCount).toBe(0);
    expect(singleOut.hasUnsimulatedDraft).toBe(false);
    expect(singleOut.markdown).toContain('## 1. 模擬器規則與數學模型背景');
    expect(singleOut.markdown).toContain('## 2. 跨實驗總覽比較表');
    expect(singleOut.markdown).toContain('## 3. 各組實驗詳細數據');
    expect(singleOut.markdown).toContain('#### 主角隊 1～9 棒配點與打者數據');
    expect(singleOut.markdown).toContain('| #1 |');
    expect(singleOut.markdown).toContain('| #9 |');
    expect(singleOut.markdown).toContain('#### Elo 軌跡關鍵節點');
    expect(singleOut.markdown).toContain('#### 競爭排名上下文');
    expect(singleOut.markdown).not.toContain('相對於基準組 (#1) 之差異變化');
  });

  it('TC-EXPORT-02: Deduplicates active result already saved in snapshots while retaining unsaved cross-mode results', () => {
    const snap1 = makeSnapshot('s1', '基準全 50 對照組', 'free', rankedSnapRes);

    const entries = collectExportEntries({
      competitionMode: 'ranked100',
      rankedStatScale: 'raw1000',
      currentMode: 'free',
      lockSinglePlayer200: false,
      currentLineup: createBaselineLineup(),
      rankedResult: rankedSnapRes,
      mlbResult: mlbUnsavedRes,
      snapshots: [snap1],
    });

    expect(entries.length).toBe(2);
    expect(entries[0].source).toBe('current');
    expect(entries[0].competitionMode).toBe('mlb30');
    expect(entries[0].isActiveDisplay).toBe(false);
    expect(entries[1].source).toBe('snapshot');
    expect(entries[1].id).toBe('s1');
    expect(entries[1].isActiveDisplay).toBe(true);
  });

  it('TC-EXPORT-03: Renders multi-snapshot cross-mode overview, delta table, and mlbProGame ruleImpact', () => {
    const snap1 = makeSnapshot('s1', '基準全 50 (100隊)', 'free', rankedSnapRes);
    const snap2 = makeSnapshot(
      's2',
      '戰術光環打線 (100隊)',
      'budget',
      rankedTacticalRes,
      createTacticalHaloLineup()
    );
    const snap3 = makeSnapshot(
      's3',
      '現代棒球打線 (30隊)',
      'budget',
      mlbUnsavedRes,
      createModernBaseballLineup()
    );

    const out = generateSimulationMarkdownReport({
      competitionMode: 'ranked100',
      rankedStatScale: 'raw1000',
      currentMode: 'budget',
      lockSinglePlayer200: false,
      currentLineup: createTacticalHaloLineup(),
      rankedResult: rankedTacticalRes,
      mlbResult: mlbUnsavedRes,
      snapshots: [snap1, snap2, snap3],
    });

    expect(out.entryCount).toBe(3);
    expect(out.snapshotCount).toBe(3);
    expect(out.unsavedRunCount).toBe(0);
    expect(out.markdown).toContain('相對於基準組 (#1: 基準全 50 (100隊)) 之差異變化 (Δ vs #1)');
    expect(out.markdown).toContain('遊戲規則影響觀測 (每季平均)');
    expect(out.markdown).toContain('跨賽制比較');
    expect(out.markdown).toContain('戰術光環打線 (100隊)');
    expect(out.markdown).toContain('現代棒球打線 (30隊)');
  });

  it('TC-EXPORT-04: Respects rankedStatScale (raw1000 vs per162) and escapes Markdown table characters', () => {
    expect(escapeMarkdownCell('實驗 A | B\n第二行')).toBe('實驗 A \\| B 第二行');

    const snapSpecial = makeSnapshot(
      's-pipe',
      '測試 | 分隔\n換行名稱',
      'free',
      rankedSnapRes
    );

    const rawOut = generateSimulationMarkdownReport({
      competitionMode: 'ranked100',
      rankedStatScale: 'raw1000',
      currentMode: 'free',
      lockSinglePlayer200: false,
      currentLineup: createBaselineLineup(),
      rankedResult: rankedSnapRes,
      mlbResult: null,
      snapshots: [snapSpecial],
    });

    const per162Out = generateSimulationMarkdownReport({
      competitionMode: 'ranked100',
      rankedStatScale: 'per162',
      currentMode: 'free',
      lockSinglePlayer200: false,
      currentLineup: createBaselineLineup(),
      rankedResult: rankedSnapRes,
      mlbResult: null,
      snapshots: [snapSpecial],
    });

    expect(rawOut.markdown).toContain('測試 \\| 分隔 換行名稱');
    expect(rawOut.markdown).toContain('1,000 場原始尺度 (係數 1.000)');
    expect(per162Out.markdown).toContain('換算 162 場 MLB 單季尺度 (係數 0.162)');

    const slot1PA = rankedSnapRes.userBatters.find((b) => b.slot === 1)!.pa;
    expect(rawOut.markdown).toContain(`| ${slot1PA.toFixed(0)} |`);
    expect(per162Out.markdown).toContain(`| ${(slot1PA * 0.162).toFixed(0)} |`);
  });

  it('TC-EXPORT-05: Detects unsimulated editor draft and supports includeFullStandings option', () => {
    const draftLineup = createMinCostRank1Lineup();
    expect(hasUnsimulatedEditorDraft(draftLineup, rankedSnapRes)).toBe(true);
    expect(hasUnsimulatedEditorDraft(createBaselineLineup(), rankedSnapRes)).toBe(false);

    const fullOut = generateSimulationMarkdownReport({
      competitionMode: 'ranked100',
      rankedStatScale: 'raw1000',
      currentMode: 'free',
      lockSinglePlayer200: false,
      currentLineup: draftLineup,
      rankedResult: rankedSnapRes,
      mlbResult: null,
      snapshots: [],
      includeFullStandings: true,
    });

    expect(fullOut.hasUnsimulatedDraft).toBe(true);
    expect(fullOut.markdown).toContain('## 4. 目前編輯器未模擬草稿（尚未執行模擬）');
    expect(fullOut.markdown).toContain('**草稿總點數**: 1650 點');
    expect(fullOut.markdown).toContain('競爭排名上下文（全部 100 隊）');
    expect(fullOut.markdown).toContain('| #100 |');
  });
});

describe('1.9 Head-to-Head 1v1 Mode Suite (TC-H2H-01 ~ 06)', () => {
  it('TC-H2H-01: Baseline all-50 vs all-50 converges near .500 Win% and preserves strict zero-sum Elo', () => {
    const res = runHeadToHeadSimulation({
      teamALineup: createBaselineLineup(),
      teamBLineup: createOpponentBaselineLineup(),
      seasons: 20,
      gamesPerSeason: 162,
      seed: 2026,
      gameRules: DEFAULT_STANDARD_RULES,
    });

    const h2h = res.headToHeadSummary!;
    expect(res.competitionMode).toBe('headToHead');
    expect(h2h).toBeDefined();
    expect(h2h.gamesPerSeason).toBe(162);
    expect(h2h.totalGamesSimulated).toBe(20 * 162);
    expect(h2h.teamA.avgW + h2h.teamA.avgL).toBeCloseTo(162, 6);
    expect(h2h.teamA.avgWinPct).toBeGreaterThanOrEqual(0.47);
    expect(h2h.teamA.avgWinPct).toBeLessThanOrEqual(0.53);
    expect(h2h.teamA.avgElo + h2h.teamB.avgElo).toBeCloseTo(INITIAL_ELO * 2, 6);
    expect(h2h.teamA.avgElo).toBeGreaterThanOrEqual(1475);
    expect(h2h.teamA.avgElo).toBeLessThanOrEqual(1525);
    expect(h2h.teamAEloTrajectory[0].game).toBe(0);
    expect(h2h.teamAEloTrajectory[0].meanElo).toBe(INITIAL_ELO);
    expect(h2h.teamAEloTrajectory[h2h.teamAEloTrajectory.length - 1].game).toBe(162);
  });

  it('TC-H2H-02: Stronger lineup dominates baseline and swapping A/B lineups mirrors win% and runs', () => {
    const tactical = createTacticalHaloLineup();
    const baseline = createOpponentBaselineLineup();

    const forward = runHeadToHeadSimulation({
      teamALineup: tactical,
      teamBLineup: baseline,
      seasons: 15,
      gamesPerSeason: 162,
      seed: 4242,
    });

    const swapped = runHeadToHeadSimulation({
      teamALineup: baseline,
      teamBLineup: tactical,
      seasons: 15,
      gamesPerSeason: 162,
      seed: 4242,
    });

    const fwdH2H = forward.headToHeadSummary!;
    const swpH2H = swapped.headToHeadSummary!;

    expect(fwdH2H.teamA.avgWinPct).toBeGreaterThan(0.56);
    expect(fwdH2H.teamA.avgElo).toBeGreaterThan(1540);
    expect(fwdH2H.teamA.avgRunsPerGame).toBeGreaterThan(fwdH2H.teamB.avgRunsPerGame);
    expect(fwdH2H.teamA.avgWinPct + swpH2H.teamA.avgWinPct).toBeCloseTo(1.0, 1);
  });

  it('TC-H2H-03: Deterministic PRNG seed reproduces identically across 7, 162, and 1000-game modes', () => {
    const run1 = runHeadToHeadSimulation({
      teamALineup: createModernBaseballLineup(),
      teamBLineup: createOpponentBaselineLineup(),
      seasons: 10,
      gamesPerSeason: 7,
      seed: 9001,
    });
    const run2 = runHeadToHeadSimulation({
      teamALineup: createModernBaseballLineup(),
      teamBLineup: createOpponentBaselineLineup(),
      seasons: 10,
      gamesPerSeason: 7,
      seed: 9001,
    });

    expect(run1.headToHeadSummary!.teamA).toEqual(run2.headToHeadSummary!.teamA);
    expect(run1.headToHeadSummary!.teamB).toEqual(run2.headToHeadSummary!.teamB);
    expect(run1.headToHeadSummary!.teamAEloTrajectory.length).toBe(8); // G0..G7
    expect(run1.headToHeadSummary!.teamA.avgW + run1.headToHeadSummary!.teamA.avgL).toBeCloseTo(7, 6);
  });

  it('TC-H2H-04: Outputs 18 unique batters, exact BO7 probability, and valid clutch counters', () => {
    expect(computeBestOfSevenWinProb(0)).toBe(0);
    expect(computeBestOfSevenWinProb(0.5)).toBeCloseTo(0.5, 8);
    expect(computeBestOfSevenWinProb(1)).toBe(1);
    expect(computeBestOfSevenWinProb(0.6)).toBeCloseTo(0.710208, 6);

    const res = runHeadToHeadSimulation({
      teamALineup: createTacticalHaloLineup(),
      teamBLineup: createModernBaseballLineup(),
      seasons: 5,
      gamesPerSeason: 162,
      seed: 5555,
    });

    const h2h = res.headToHeadSummary!;
    expect(res.allBatters.length).toBe(18);
    expect(res.userBatters.length).toBe(9);
    expect(h2h.teamABatters.length).toBe(9);
    expect(h2h.teamBBatters.length).toBe(9);

    const uniqueIds = new Set(res.allBatters.map((b) => b.playerId));
    expect(uniqueIds.size).toBe(18);
    expect(h2h.avgOneRunGames).toBeGreaterThanOrEqual(0);
    expect(h2h.teamA.oneRunW + h2h.teamA.oneRunL).toBeCloseTo(h2h.avgOneRunGames, 6);
    expect(h2h.teamA.extraInningW + h2h.teamA.extraInningL).toBeCloseTo(h2h.avgExtraInningGames, 6);
  });

  it('TC-H2H-05: Compatible with mlbProGame rules (12-inning cap, zero ties, cooling impact)', () => {
    const res = runHeadToHeadSimulation({
      teamALineup: createMinCostRank1Lineup(),
      teamBLineup: createOpponentBaselineLineup(),
      seasons: 5,
      gamesPerSeason: 162,
      seed: 2026,
      gameRules: DEFAULT_MLB_PRO_GAME_RULES,
    });

    const h2h = res.headToHeadSummary!;
    expect(res.gameRules.mode).toBe('mlbProGame');
    expect(res.ruleImpact.maxInningsObserved).toBeLessThanOrEqual(12);
    expect(h2h.teamA.avgW + h2h.teamA.avgL).toBeCloseTo(162, 6);
    expect(res.ruleImpact.userTeamCooledPA).toBeGreaterThan(0);
  });

  it('TC-H2H-06: Markdown export includes headToHead run with both Team A and Team B batter tables', () => {
    const h2hRes = runHeadToHeadSimulation({
      teamALineup: createTacticalHaloLineup(),
      teamBLineup: createModernBaseballLineup(),
      seasons: 3,
      gamesPerSeason: 162,
      seed: 2026,
      gameRules: DEFAULT_MLB_PRO_GAME_RULES,
    });

    const out = generateSimulationMarkdownReport({
      competitionMode: 'headToHead',
      rankedStatScale: 'raw1000',
      currentMode: 'budget',
      lockSinglePlayer200: false,
      currentLineup: createTacticalHaloLineup(),
      rankedResult: null,
      mlbResult: null,
      headToHeadResult: h2hRes,
      snapshots: [],
    });

    expect(out.entryCount).toBe(1);
    expect(out.markdown).toContain('兩隊 1v1 直接對戰');
    expect(out.markdown).toContain('七戰四勝制 (BO7)');
    expect(out.markdown).toContain('A 隊 (我方打線) 1～9 棒配點與打者數據');
    expect(out.markdown).toContain('B 隊 (對手打線) 1～9 棒配點與打者數據');
  });
});
