export type LeagueId = 'AL' | 'NL';
export type DivisionId = 'East' | 'Central' | 'West';

export type PAOutcome = 'BB' | 'K' | 'Out' | '1B' | '2B' | '3B' | 'HR';

export type ExperimentMode = 'free' | 'budget';

export type CompetitionMode = 'mlb30' | 'ranked100' | 'headToHead';

export type RankedStatScale = 'raw1000' | 'per162';

export type RankedArchetype = 'balanced' | 'slugger' | 'contact' | 'speed' | 'patient';

export interface RankedModeConfig {
  opponentCount: number;
  eloMean: number;
  eloStdDev: number;
  eloMin: number;
  eloMax: number;
  gamesPerSeason: number;
}

export interface RankedTeamSummary {
  teamId: string;
  teamName: string;
  teamAbbrev: string;
  isUserTeam: boolean;
  archetype: RankedArchetype | 'custom';
  hiddenElo: number | null;
  estimatedElo?: number | null;
  eloRank: number;
  recordRank: number;
  avgEloRank: number;
  medianEloRank: number;
  bestEloRank: number;
  worstEloRank: number;
  avgRecordRank: number;
  bestRecordRank: number;
  worstRecordRank: number;
  avgG: number;
  avgW: number;
  avgL: number;
  stdDevW: number;
  avgWinPct: number;
  avgR: number;
  avgRA: number;
  avgRunDiff: number;
  avgRunsPerGame: number;
  avgRunsAllowedPerGame: number;
  avgPythWinPct: number;
  avgPythW: number;
  avgElo: number;
  deltaElo: number;
  stdDevElo: number;
  minElo: number;
  maxElo: number;
  peakElo: number;
  valleyElo: number;
  rank1Pct: number;
  top10Pct: number;
  top25Pct: number;
  top50Pct: number;
}

export interface RankedDistributionBin {
  minElo: number;
  maxElo: number;
  count: number;
}

export interface RankedSimulationSummary {
  config: RankedModeConfig;
  totalTeams: number;
  opponentHiddenEloMean: number;
  opponentHiddenEloStdDev: number;
  opponentHiddenEloMin: number;
  opponentHiddenEloMax: number;
  distributionBins: RankedDistributionBin[];
  userTeam: RankedTeamSummary;
  standings: RankedTeamSummary[];
}

export interface HeadToHeadTeamSummary {
  teamId: string;
  teamName: string;
  teamAbbrev: string;
  isTeamA: boolean;
  totalBudgetUsed: number;
  estimatedElo: number;
  expectedRunsPerGame: number;
  pointBaselineElo: number;
  avgG: number;
  avgW: number;
  avgL: number;
  stdDevW: number;
  ci95W: [number, number];
  minW: number;
  maxW: number;
  avgWinPct: number;
  avgR: number;
  avgRA: number;
  avgRunDiff: number;
  avgRunsPerGame: number;
  avgRunsAllowedPerGame: number;
  avgPythWinPct: number;
  avgPythW: number;
  avgElo: number;
  deltaElo: number;
  stdDevElo: number;
  minElo: number;
  maxElo: number;
  peakElo: number;
  valleyElo: number;
  seasonWinPct: number;
  bestOfSevenWinPct: number;
  oneRunW: number;
  oneRunL: number;
  extraInningW: number;
  extraInningL: number;
  shutoutW: number;
}

export interface HeadToHeadSummary {
  gamesPerSeason: number;
  totalGamesSimulated: number;
  teamA: HeadToHeadTeamSummary;
  teamB: HeadToHeadTeamSummary;
  seasonTiePct: number;
  avgOneRunGames: number;
  avgExtraInningGames: number;
  avgShutoutGames: number;
  preMatchEstimatedEloDiff: number;
  preMatchExpectedWinPctA: number;
  teamAEloTrajectory: EloTrajectoryPoint[];
  teamBEloTrajectory: EloTrajectoryPoint[];
  teamABatters: BatterStats[];
  teamBBatters: BatterStats[];
}

export type GameRuleMode = 'standard' | 'mlbProGame';

export interface BlowoutCoolingConfig {
  startLead: number;
  fullLead: number;
  minOffenseMultiplier: number;
  disableStealsWhenCooling: boolean;
}

export interface TwelfthInningDeciderConfig {
  maxInnings: number;
  twelfthInningOffenseBoost: number;
  guaranteeWalkOffAtTwoOuts: boolean;
}

export interface GameRulesConfig {
  mode: GameRuleMode;
  blowoutCooling: BlowoutCoolingConfig;
  decider12th: TwelfthInningDeciderConfig;
}

export interface RuleImpactSummary {
  extraInningGames: number;
  twelfthInningGames: number;
  guaranteedWalkOffGames: number;
  maxInningsObserved: number;
  userTeamCooledPA: number;
  userTeamFullShutoffPA: number;
  userTeamCooledPAPct: number;
  userTeamBlowoutGames: number;
  leagueCooledPAPct: number;
}

export interface PlayerAttributes {
  contact: number; // 0-100
  power: number;   // 0-100
  speed: number;   // 0-100
  eye: number;     // 0-100
}

export interface BatterConfig {
  id: string;
  name: string;
  slot: number; // 1-9
  attributes: PlayerAttributes;
}

export interface TeamConfig {
  id: string;
  name: string;
  abbrev: string;
  league: LeagueId;
  division: DivisionId;
  isUserTeam: boolean;
  lineup: BatterConfig[]; // 9 batters
}

export interface TheoreticalSlashLine {
  avg: number;
  obp: number;
  slg: number;
  ops: number;
  iso: number;
  bbPct: number;
  kPct: number;
  expectedHRPer650PA: number;
  expectedWARPer650PA: number;
}

export interface BatterCountingStats {
  g: number;
  pa: number;
  ab: number;
  r: number;
  h: number;
  single: number;
  double: number;
  triple: number;
  hr: number;
  tb: number;
  rbi: number;
  bb: number;
  k: number;
  sb: number;
  cs: number;
  gidp: number;
  re24: number;
  wpa: number;
}

export interface BatterStats extends BatterCountingStats {
  playerId: string;
  playerName: string;
  teamId: string;
  teamAbbrev: string;
  isUserTeam: boolean;
  slot: number;
  attributes: PlayerAttributes;
  avg: number;
  obp: number;
  slg: number;
  ops: number;
  iso: number;
  babip: number;
  bbPct: number;
  kPct: number;
  sbPct: number;
  opsPlus: number;
  woba: number;
  wrcPlus: number;
  war: number;
}

export interface ScheduleGame {
  gameId: number;
  awayTeamId: string;
  homeTeamId: string;
  isIntradivision: boolean;
  isIntraleague: boolean;
}

export interface GameResult {
  gameId: number;
  awayTeamId: string;
  homeTeamId: string;
  awayRuns: number;
  homeRuns: number;
  innings: number;
  triggeredGuaranteedWalkOff?: boolean;
  awayCooledPA?: number;
  homeCooledPA?: number;
  awayFullShutoffPA?: number;
  homeFullShutoffPA?: number;
  awayHadBlowoutLead?: boolean;
  homeHadBlowoutLead?: boolean;
}

export interface TeamSeasonSummary {
  teamId: string;
  teamName: string;
  teamAbbrev: string;
  league: LeagueId;
  division: DivisionId;
  isUserTeam: boolean;
  g: number;
  w: number;
  l: number;
  winPct: number;
  r: number;
  ra: number;
  runDiff: number;
  runsPerGame: number;
  runsAllowedPerGame: number;
  pythWinPct: number;
  pythW: number;
  divisionRank: number;
  isDivisionChampion: boolean;
  isWildCard: boolean;
  madePostseason: boolean;
  intradivisionW: number;
  intradivisionL: number;
  elo: number;
  peakElo: number;
  valleyElo: number;
}

export interface EloTrajectoryPoint {
  game: number;      // 0..162
  meanElo: number;   // Mean Elo after `game` games across N seasons
  stdDevElo: number; // Sample SD across N seasons at `game` (0 when N=1)
  minElo: number;    // Min Elo across N seasons at `game`
  maxElo: number;    // Max Elo across N seasons at `game`
}

export interface LeagueAverages {
  pa: number;
  ab: number;
  r: number;
  h: number;
  single: number;
  double: number;
  triple: number;
  hr: number;
  tb: number;
  bb: number;
  k: number;
  avg: number;
  obp: number;
  slg: number;
  ops: number;
  woba: number;
  runsPerGame: number;
  runsPerPA: number;
  hrPerTeamSeason: number;
  sb?: number;
  cs?: number;
  gidp?: number;
}

export interface SeasonSimulationResult {
  seasonIndex: number;
  teams: TeamSeasonSummary[];
  batters: BatterStats[];
  leagueAverages: LeagueAverages;
  userEloHistory: number[];
  gameRules: GameRulesConfig;
  ruleImpact: RuleImpactSummary;
}

export interface TeamMonteCarloSummary {
  teamId: string;
  teamName: string;
  teamAbbrev: string;
  league: LeagueId;
  division: DivisionId;
  isUserTeam: boolean;
  seasons: number;
  avgG: number;
  avgW: number;
  avgL: number;
  stdDevW: number;
  ci95W: [number, number];
  minW: number;
  maxW: number;
  avgWinPct: number;
  avgR: number;
  avgRA: number;
  avgRunDiff: number;
  avgRunsPerGame: number;
  avgPythWinPct: number;
  avgPythW: number;
  divisionTitlePct: number;
  wildCardPct: number;
  postseasonBerthPct: number;
  avgElo: number;
  deltaElo: number;
  stdDevElo: number;
  minElo: number;
  maxElo: number;
  peakElo: number;
  valleyElo: number;
}

export interface MonteCarloResult {
  seasons: number;
  seed: number;
  elapsedMs: number;
  competitionMode?: CompetitionMode;
  gamesPerSeason?: number;
  userTeamId: string;
  userTeamSummary: TeamMonteCarloSummary;
  teamSummaries: TeamMonteCarloSummary[];
  userBatters: BatterStats[];
  allBatters: BatterStats[];
  leagueAverages: LeagueAverages;
  userEloTrajectory: EloTrajectoryPoint[];
  userEstimatedElo?: number;
  userPointBaselineElo?: number;
  gameRules: GameRulesConfig;
  ruleImpact: RuleImpactSummary;
  rankedSummary?: RankedSimulationSummary;
  headToHeadSummary?: HeadToHeadSummary;
}

export interface ExperimentSnapshot {
  id: string;
  name: string;
  createdAt: string;
  mode: ExperimentMode;
  competitionMode?: CompetitionMode;
  gamesPerSeason?: number;
  lockSinglePlayer200: boolean;
  seed: number;
  seasons: number;
  totalBudgetUsed: number;
  userLineup: BatterConfig[];
  opponentLineup?: BatterConfig[];
  opponentTotalBudgetUsed?: number;
  teamAName?: string;
  teamBName?: string;
  gameRules?: GameRulesConfig;
  result: MonteCarloResult;
}

export interface SimulationWorkerRequest {
  type: 'RUN_SIMULATION';
  competitionMode?: CompetitionMode;
  rankedConfig?: Partial<RankedModeConfig>;
  userLineup: BatterConfig[];
  opponentLineup?: BatterConfig[];
  gamesPerSeason?: number;
  teamAName?: string;
  teamBName?: string;
  userTeamId?: string;
  seasons: number;
  seed: number;
  gameRules?: GameRulesConfig;
}

export type SimulationWorkerResponse =
  | {
      type: 'PROGRESS';
      completedSeasons: number;
      totalSeasons: number;
    }
  | {
      type: 'COMPLETE';
      result: MonteCarloResult;
    }
  | {
      type: 'ERROR';
      message: string;
    };
