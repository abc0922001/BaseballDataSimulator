import type {
  BatterConfig,
  BatterStats,
  CompetitionMode,
  EloTrajectoryPoint,
  ExperimentMode,
  ExperimentSnapshot,
  GameRulesConfig,
  MonteCarloResult,
  RankedStatScale,
  RankedTeamSummary,
  TeamMonteCarloSummary,
} from './types.ts';
import { calculateLineupTotalCost, calculatePlayerCost } from './constants.ts';
import { INITIAL_ELO, computeExpectedWinProb } from './elo.ts';
import { estimateLineupElo } from './eloEstimator.ts';
import { DEFAULT_STANDARD_RULES, formatGameRulesShortLabel } from './gameRules.ts';
import { getRankedScaleFactor } from './rankedMode.ts';

export interface MarkdownExportInput {
  competitionMode: CompetitionMode;
  rankedStatScale: RankedStatScale;
  currentMode: ExperimentMode;
  lockSinglePlayer200: boolean;
  currentLineup: readonly BatterConfig[];
  rankedResult: MonteCarloResult | null;
  mlbResult: MonteCarloResult | null;
  headToHeadResult?: MonteCarloResult | null;
  snapshots: readonly ExperimentSnapshot[];
  exportedAt?: Date;
  includeFullStandings?: boolean;
}

export interface ExportSimulationEntry {
  id: string;
  name: string;
  source: 'current' | 'snapshot';
  isActiveDisplay: boolean;
  createdAt?: string;
  mode: ExperimentMode;
  competitionMode: CompetitionMode;
  gamesPerSeason: number;
  lockSinglePlayer200: boolean;
  seed: number;
  seasons: number;
  totalBudgetUsed: number;
  userLineup: BatterConfig[];
  opponentLineup?: BatterConfig[];
  opponentTotalBudgetUsed?: number;
  gameRules: GameRulesConfig;
  result: MonteCarloResult;
}

export interface MarkdownExportOutput {
  markdown: string;
  entryCount: number;
  snapshotCount: number;
  unsavedRunCount: number;
  hasUnsimulatedDraft: boolean;
}

export function escapeMarkdownCell(value: string): string {
  return value.replace(/\r?\n+/g, ' ').replace(/\|/g, '\\|').trim();
}

function formatSigned(val: number, decimals = 1, suffix = ''): string {
  const sign = val >= 0 ? '+' : '';
  return `${sign}${val.toFixed(decimals)}${suffix}`;
}

function formatSlash(val: number): string {
  return val.toFixed(3).replace(/^0(?=\.)/, '');
}

function formatPct(val: number, decimals = 1): string {
  return `${(val * 100).toFixed(decimals)}%`;
}

function getRunsAllowedPerGame(u: TeamMonteCarloSummary): number {
  return u.avgG > 0 ? u.avgRA / u.avgG : 0;
}

function buildLineupFromResult(res: MonteCarloResult): BatterConfig[] {
  return [...res.userBatters]
    .sort((a, b) => a.slot - b.slot)
    .map((b) => ({
      id: b.playerId,
      name: b.playerName,
      slot: b.slot,
      attributes: { ...b.attributes },
    }));
}

export function hasUnsimulatedEditorDraft(
  currentLineup: readonly BatterConfig[],
  activeResult: MonteCarloResult | null
): boolean {
  if (!activeResult || activeResult.userBatters.length === 0) {
    return currentLineup.length > 0;
  }

  const bySlot = new Map<number, BatterStats>();
  for (const b of activeResult.userBatters) {
    bySlot.set(b.slot, b);
  }

  for (const cur of currentLineup) {
    const sim = bySlot.get(cur.slot);
    if (!sim) return true;
    if (
      cur.attributes.contact !== sim.attributes.contact ||
      cur.attributes.power !== sim.attributes.power ||
      cur.attributes.speed !== sim.attributes.speed ||
      cur.attributes.eye !== sim.attributes.eye
    ) {
      return true;
    }
  }
  return false;
}

function buildUnsavedEntry(
  res: MonteCarloResult,
  isActiveDisplay: boolean,
  input: MarkdownExportInput
): ExportSimulationEntry {
  const compMode: CompetitionMode =
    res.competitionMode ??
    (res.headToHeadSummary
      ? 'headToHead'
      : res.rankedSummary
      ? 'ranked100'
      : 'mlb30');
  const gamesPerSeason =
    res.gamesPerSeason ??
    res.headToHeadSummary?.gamesPerSeason ??
    (compMode === 'ranked100' ? 1000 : 162);
  const lineup = buildLineupFromResult(res);
  const totalBudgetUsed = calculateLineupTotalCost(lineup);
  const oppLineup = res.headToHeadSummary
    ? [...res.headToHeadSummary.teamBBatters]
        .sort((a, b) => a.slot - b.slot)
        .map((b) => ({
          id: b.playerId,
          name: b.playerName,
          slot: b.slot,
          attributes: { ...b.attributes },
        }))
    : undefined;
  const oppBudgetUsed = oppLineup ? calculateLineupTotalCost(oppLineup) : undefined;
  const compLabel =
    compMode === 'ranked100'
      ? '100隊排名賽'
      : compMode === 'headToHead'
      ? '兩隊1v1對戰'
      : '30隊MLB聯盟賽';
  const rulesLabel = formatGameRulesShortLabel(res.gameRules);

  return {
    id: `current-${compMode}-${res.seed}-${res.seasons}`,
    name: `${isActiveDisplay ? '目前模擬結果' : '未儲存模擬結果'} (${compLabel} · ${rulesLabel} · ${res.seasons}季)`,
    source: 'current',
    isActiveDisplay,
    mode: input.currentMode,
    competitionMode: compMode,
    gamesPerSeason,
    lockSinglePlayer200: input.lockSinglePlayer200,
    seed: res.seed,
    seasons: res.seasons,
    totalBudgetUsed,
    userLineup: lineup,
    opponentLineup: oppLineup,
    opponentTotalBudgetUsed: oppBudgetUsed,
    gameRules: res.gameRules,
    result: res,
  };
}

/**
 * Collects all exportable simulation entries (unsaved active/other-mode runs + saved snapshots),
 * deduplicating by result object reference so active results already saved as snapshots are not repeated.
 */
export function collectExportEntries(input: MarkdownExportInput): ExportSimulationEntry[] {
  const h2hResult = input.headToHeadResult ?? null;
  const activeResult =
    input.competitionMode === 'ranked100'
      ? input.rankedResult
      : input.competitionMode === 'headToHead'
      ? h2hResult
      : input.mlbResult;

  const isSavedInSnapshots = (res: MonteCarloResult | null): boolean =>
    res !== null && input.snapshots.some((s) => s.result === res);

  const entries: ExportSimulationEntry[] = [];
  const seenResults = new Set<MonteCarloResult>();

  const candidates = [activeResult, input.rankedResult, input.mlbResult, h2hResult];
  for (const cand of candidates) {
    if (!cand || seenResults.has(cand) || isSavedInSnapshots(cand)) continue;
    seenResults.add(cand);
    entries.push(buildUnsavedEntry(cand, cand === activeResult, input));
  }

  for (const snap of input.snapshots) {
    const compMode: CompetitionMode =
      snap.competitionMode ??
      snap.result.competitionMode ??
      (snap.result.headToHeadSummary
        ? 'headToHead'
        : snap.result.rankedSummary
        ? 'ranked100'
        : 'mlb30');
    const gamesPerSeason =
      snap.gamesPerSeason ??
      snap.result.gamesPerSeason ??
      snap.result.headToHeadSummary?.gamesPerSeason ??
      (compMode === 'ranked100' ? 1000 : 162);

    entries.push({
      id: snap.id,
      name: snap.name,
      source: 'snapshot',
      isActiveDisplay: activeResult !== null && snap.result === activeResult,
      createdAt: snap.createdAt,
      mode: snap.mode,
      competitionMode: compMode,
      gamesPerSeason,
      lockSinglePlayer200: snap.lockSinglePlayer200,
      seed: snap.seed,
      seasons: snap.seasons,
      totalBudgetUsed: snap.totalBudgetUsed,
      userLineup: snap.userLineup.map((b) => ({
        ...b,
        attributes: { ...b.attributes },
      })),
      opponentLineup: snap.opponentLineup?.map((b) => ({
        ...b,
        attributes: { ...b.attributes },
      })),
      opponentTotalBudgetUsed:
        snap.opponentTotalBudgetUsed ?? snap.result.headToHeadSummary?.teamB.totalBudgetUsed,
      gameRules: snap.gameRules ?? snap.result.gameRules ?? DEFAULT_STANDARD_RULES,
      result: snap.result,
    });
  }

  return entries;
}

function getEntryEstimatedMetrics(entry: ExportSimulationEntry) {
  const computed = estimateLineupElo(entry.userLineup);
  const estimatedElo = entry.result.userEstimatedElo ?? computed.estimatedElo;
  const pointBaselineElo =
    entry.result.userPointBaselineElo ?? computed.pointBaselineElo;
  return {
    estimatedElo,
    expectedRunsPerGame: computed.expectedRunsPerGame,
    pointBaselineElo,
    allocationEfficiencyDelta: estimatedElo - pointBaselineElo,
    actualVsEstDiff: entry.result.userTeamSummary.avgElo - estimatedElo,
  };
}

function formatEntryRecordCell(entry: ExportSimulationEntry): string {
  const u = entry.result.userTeamSummary;
  if (entry.competitionMode === 'ranked100') {
    const factor162 = getRankedScaleFactor('per162', entry.gamesPerSeason);
    const w162 = (u.avgW * factor162).toFixed(1);
    return `${u.avgW.toFixed(1)}-${u.avgL.toFixed(1)} (${w162}W/162場)`;
  }
  return `${u.avgW.toFixed(1)}-${u.avgL.toFixed(1)}`;
}

function formatEntryOutcomeCell(entry: ExportSimulationEntry): string {
  if (entry.competitionMode === 'ranked100' && entry.result.rankedSummary) {
    const ru = entry.result.rankedSummary.userTeam;
    return `Elo #${ru.eloRank}/100 · 奪冠 ${ru.rank1Pct.toFixed(1)}% · Top10 ${ru.top10Pct.toFixed(1)}%`;
  }
  if (entry.competitionMode === 'headToHead' && entry.result.headToHeadSummary) {
    const h2h = entry.result.headToHeadSummary;
    return `A勝出 ${h2h.teamA.seasonWinPct.toFixed(1)}% · BO7 ${h2h.teamA.bestOfSevenWinPct.toFixed(1)}%`;
  }
  const u = entry.result.userTeamSummary;
  return `封王 ${u.divisionTitlePct.toFixed(1)}% · 晉級 ${u.postseasonBerthPct.toFixed(1)}%`;
}

function sampleTrajectoryCheckpoints(
  trajectory: readonly EloTrajectoryPoint[]
): EloTrajectoryPoint[] {
  if (trajectory.length <= 7) {
    return [...trajectory];
  }
  const indices = new Set<number>([0, trajectory.length - 1]);
  const targetCount = 6;
  for (let i = 1; i < targetCount; i++) {
    const idx = Math.round((i / targetCount) * (trajectory.length - 1));
    indices.add(idx);
  }
  return [...indices]
    .sort((a, b) => a - b)
    .map((idx) => trajectory[idx]);
}

function buildCompactRankedStandings(
  standings: readonly RankedTeamSummary[],
  userTeam: RankedTeamSummary,
  includeFull: boolean
): RankedTeamSummary[] {
  if (includeFull) {
    return [...standings].sort((a, b) => a.eloRank - b.eloRank);
  }
  const selected = new Set<number>();
  for (const t of standings) {
    if (
      t.eloRank <= 10 ||
      Math.abs(t.eloRank - userTeam.eloRank) <= 5 ||
      t.eloRank === 50 ||
      t.eloRank === standings.length
    ) {
      selected.add(t.eloRank);
    }
  }
  return standings
    .filter((t) => selected.has(t.eloRank))
    .sort((a, b) => a.eloRank - b.eloRank);
}

function buildCompactMlbStandings(
  teams: readonly TeamMonteCarloSummary[],
  userTeam: TeamMonteCarloSummary,
  includeFull: boolean
): TeamMonteCarloSummary[] {
  if (includeFull) {
    return [...teams].sort(
      (a, b) =>
        a.league.localeCompare(b.league) ||
        a.division.localeCompare(b.division) ||
        b.avgWinPct - a.avgWinPct
    );
  }

  const divWinners = new Map<string, TeamMonteCarloSummary>();
  for (const t of teams) {
    const key = `${t.league}-${t.division}`;
    const cur = divWinners.get(key);
    if (!cur || t.avgWinPct > cur.avgWinPct) {
      divWinners.set(key, t);
    }
  }

  const includedIds = new Set<string>();
  for (const t of teams) {
    if (t.league === userTeam.league && t.division === userTeam.division) {
      includedIds.add(t.teamId);
    }
  }
  for (const w of divWinners.values()) {
    includedIds.add(w.teamId);
  }

  return teams
    .filter((t) => includedIds.has(t.teamId))
    .sort(
      (a, b) =>
        a.league.localeCompare(b.league) ||
        a.division.localeCompare(b.division) ||
        b.avgWinPct - a.avgWinPct
    );
}

function formatRuleDetailsMarkdown(rules: GameRulesConfig): string[] {
  if (rules.mode !== 'mlbProGame') {
    return ['- **賽事規則**: 標準 MLB 規則 (無限局數傳統延長賽，無領先降溫)'];
  }
  const { decider12th, blowoutCooling } = rules;
  return [
    `- **賽事規則**: ${formatGameRulesShortLabel(rules)}`,
    `  - 延長賽上限: 第 ${decider12th.maxInnings} 局決勝 (第 ${decider12th.maxInnings} 局進攻倍率 ${decider12th.twelfthInningOffenseBoost.toFixed(2)}x, 2出局平手保底再見: ${decider12th.guaranteeWalkOffAtTwoOuts ? '啟用' : '停用'})`,
    `  - 大比分領先降溫: 領先 >= ${blowoutCooling.startLead} 分起遞減, >= ${blowoutCooling.fullLead} 分降至 ${(blowoutCooling.minOffenseMultiplier * 100).toFixed(0)}% 殘留火力 (僅限領先方; 降溫停用盜壘: ${blowoutCooling.disableStealsWhenCooling ? '是' : '否'})`,
  ];
}

function formatBatterTableMarkdown(
  entry: ExportSimulationEntry,
  rankedStatScale: RankedStatScale,
  customHeading?: string,
  customBatters?: readonly BatterStats[]
): string[] {
  const isRanked = entry.competitionMode === 'ranked100';
  const scaleFactor = isRanked
    ? getRankedScaleFactor(rankedStatScale, entry.gamesPerSeason)
    : 1;
  const scaleDesc = isRanked
    ? rankedStatScale === 'per162'
      ? `換算 162 場 MLB 單季尺度 (係數 ${scaleFactor.toFixed(3)})`
      : `${entry.gamesPerSeason.toLocaleString()} 場原始尺度 (係數 1.000)`
    : `${entry.gamesPerSeason.toLocaleString()} 場單季平均產量`;

  const headingTitle = customHeading ?? '主角隊 1～9 棒配點與打者數據';
  const lines: string[] = [
    `#### ${headingTitle}（${scaleDesc}）`,
    '',
    '| 棒次 | 打者 | C | P | S | E | 成本 | PA | AVG | OBP | SLG | OPS | ISO | BABIP | HR | RBI | R | BB | K | BB% | K% | SB | CS | GIDP | OPS+ | wOBA | wRC+ | WAR | WPA | RE24 |',
    '| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |',
  ];

  const sortedBatters = [...(customBatters ?? entry.result.userBatters)].sort(
    (a, b) => a.slot - b.slot
  );
  for (const b of sortedBatters) {
    const cost = calculatePlayerCost(b.attributes);
    const pa = (b.pa * scaleFactor).toFixed(0);
    const hr = (b.hr * scaleFactor).toFixed(1);
    const rbi = (b.rbi * scaleFactor).toFixed(0);
    const runs = (b.r * scaleFactor).toFixed(0);
    const bb = (b.bb * scaleFactor).toFixed(0);
    const k = (b.k * scaleFactor).toFixed(0);
    const sb = (b.sb * scaleFactor).toFixed(1);
    const cs = (b.cs * scaleFactor).toFixed(1);
    const gidp = (b.gidp * scaleFactor).toFixed(1);
    const war = (b.war * scaleFactor).toFixed(2);
    const wpa = formatSigned(b.wpa * scaleFactor, 2);
    const re24 = formatSigned(b.re24 * scaleFactor, 1);

    lines.push(
      `| #${b.slot} | ${escapeMarkdownCell(b.playerName)} | ${b.attributes.contact} | ${b.attributes.power} | ${b.attributes.speed} | ${b.attributes.eye} | ${cost} | ${pa} | ${formatSlash(b.avg)} | ${formatSlash(b.obp)} | ${formatSlash(b.slg)} | ${formatSlash(b.ops)} | ${formatSlash(b.iso)} | ${formatSlash(b.babip)} | ${hr} | ${rbi} | ${runs} | ${bb} | ${k} | ${formatPct(b.bbPct)} | ${formatPct(b.kPct)} | ${sb} | ${cs} | ${gidp} | ${b.opsPlus.toFixed(0)} | ${formatSlash(b.woba)} | ${b.wrcPlus.toFixed(0)} | ${war} | ${wpa} | ${re24} |`
    );
  }

  return lines;
}

export function generateSimulationMarkdownReport(
  input: MarkdownExportInput
): MarkdownExportOutput {
  const entries = collectExportEntries(input);
  const activeResult =
    input.competitionMode === 'ranked100'
      ? input.rankedResult
      : input.competitionMode === 'headToHead'
      ? (input.headToHeadResult ?? null)
      : input.mlbResult;
  const hasDraft = hasUnsimulatedEditorDraft(input.currentLineup, activeResult);
  const exportedAt = (input.exportedAt ?? new Date()).toISOString();

  const snapshotCount = entries.filter((e) => e.source === 'snapshot').length;
  const unsavedRunCount = entries.filter((e) => e.source === 'current').length;

  if (entries.length === 0) {
    return {
      markdown: [
        '# Baseball Data Simulator — 模擬實驗成績匯出報告',
        '',
        `- 匯出時間: ${exportedAt}`,
        '- 狀態: 目前尚無任何已完成的模擬結果或實驗快照。請先執行模擬後再匯出。',
      ].join('\n'),
      entryCount: 0,
      snapshotCount: 0,
      unsavedRunCount: 0,
      hasUnsimulatedDraft: hasDraft,
    };
  }

  const lines: string[] = [];
  const scaleNote =
    input.rankedStatScale === 'per162'
      ? '換算 162 場 MLB 單季 (係數 0.162)'
      : '1,000 場原始尺度 (係數 1.000)';

  lines.push('# Baseball Data Simulator — 模擬實驗成績匯出報告 (AI Analysis Ready)');
  lines.push('');
  lines.push(`- **匯出時間**: ${exportedAt}`);
  lines.push(
    `- **納入實驗組數**: 共 ${entries.length} 組（未儲存模擬 ${unsavedRunCount} 組 + 已儲存快照 ${snapshotCount} 組）`
  );
  lines.push(`- **排名賽打者計數顯示尺度**: ${scaleNote}`);
  if (hasDraft) {
    lines.push(
      '- **編輯器草稿提醒**: 目前打線編輯器尚有未執行模擬之配點調整，已獨立附於文末「第 4 節」。'
    );
  }
  lines.push('');

  // Section 1: Simulator Context for AI
  lines.push('## 1. 模擬器規則與數學模型背景（供 AI 分析參考）');
  lines.push('');
  lines.push(
    '- **控制變因實驗室**: 全聯盟採 DH 制、固定 9 名先發打者全勤出賽；聯盟投手與守備恆定為能力 50 之標準常數背景。'
  );
  lines.push(
    '- **打者四維能力與遞增成本**: 能力範圍 `0–100`（基準 50）。`0–80` 區間為 1:1 消耗，`81–100` 區間每級消耗 `2 點`預算（單人全 50 = 200 點、全隊全 50 = 1,800 點）。'
  );
  lines.push(
    '- **基準收斂環境**: 全 50 打者長期收斂至 `.250 / .320 / .400`（OPS `.720`）、`~4.41–4.50 R/G`、全聯盟 `OPS+ / wRC+ = 100`、單季 162 場約 `~2.29 WAR`。'
  );
  lines.push(
    '- **Elo 模型與配點預估**: 開季 `1500`、`K = 8` 搭配勝分差 MOV 與自相關阻尼；`配點預估 Elo` 由 24 狀態馬可夫鏈理論得分率映射（不依賴實際模擬場次），`同點數基準` 為消耗相同總點數之全隊均勻能力理論 Elo，兩者差值代表 `配點效率`。'
  );
  lines.push(
    '- **雙賽制模式**: `30 隊 MLB 聯盟賽`（29 隊恆定全 50，每季 162 場）；`100 隊排名賽`（99 支對手隱藏 Elo 抽樣自截斷常態 `N(1500, 130)` 於 `[1200, 1900]`，每季全隊從顯示 Elo `1500` 起跑、依目前顯示 Elo `±40` 天梯配對出賽 `1,000` 場，穩態勝率趨近 `.500`，強弱主要反映在顯示 Elo 與名次）。'
  );
  lines.push('');

  // Section 2: Cross-Experiment Overview
  lines.push('## 2. 跨實驗總覽比較表');
  lines.push('');
  lines.push(
    '| # | 實驗名稱 | 來源 | 賽制 | 規則集 | 點數 | 季數 (Seed) | 平均戰績 | 勝率 | 畢氏勝率 | R/G | RA/G | 得失差 | 實際 Elo | 預估 Elo | 實測-預估 | 同點數基準 | 配點效率 | 排名 / 晉級表現 |'
  );
  lines.push(
    '| ---: | --- | --- | --- | --- | ---: | --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | --- |'
  );

  entries.forEach((entry, idx) => {
    const u = entry.result.userTeamSummary;
    const est = getEntryEstimatedMetrics(entry);
    const sourceTag = `${entry.source === 'current' ? '目前模擬' : '快照'}${entry.isActiveDisplay ? ' (目前顯示中)' : ''}`;
    const compShort =
      entry.competitionMode === 'ranked100'
        ? '100隊排名賽'
        : entry.competitionMode === 'headToHead'
        ? '兩隊1v1'
        : '30隊MLB';
    const rulesShort = formatGameRulesShortLabel(entry.gameRules);
    const oppPts = entry.opponentTotalBudgetUsed;
    const budgetTag =
      entry.competitionMode === 'headToHead' && oppPts !== undefined
        ? `A:${entry.totalBudgetUsed} / B:${oppPts}`
        : `${entry.totalBudgetUsed}${entry.mode === 'budget' ? ' (限1800)' : ''}`;

    lines.push(
      `| ${idx + 1} | ${escapeMarkdownCell(entry.name)} | ${sourceTag} | ${compShort} | ${escapeMarkdownCell(rulesShort)} | ${budgetTag} | ${entry.seasons}季 (#${entry.seed}) | ${formatEntryRecordCell(entry)} | ${u.avgWinPct.toFixed(4)} | ${u.avgPythWinPct.toFixed(4)} | ${u.avgRunsPerGame.toFixed(2)} | ${getRunsAllowedPerGame(u).toFixed(2)} | ${formatSigned(u.avgRunDiff, 1)} | ${u.avgElo.toFixed(1)} | ${est.estimatedElo.toFixed(1)} | ${formatSigned(est.actualVsEstDiff, 1)} | ${est.pointBaselineElo.toFixed(1)} | ${formatSigned(est.allocationEfficiencyDelta, 1)} | ${formatEntryOutcomeCell(entry)} |`
    );
  });
  lines.push('');

  if (entries.length >= 2) {
    const baseEntry = entries[0];
    const baseU = baseEntry.result.userTeamSummary;
    const baseEst = getEntryEstimatedMetrics(baseEntry);

    lines.push(`### 相對於基準組 (#1: ${escapeMarkdownCell(baseEntry.name)}) 之差異變化 (Δ vs #1)`);
    lines.push('');
    lines.push(
      '| # | 實驗名稱 | Δ點數 | ΔWin% | ΔPyth% | ΔR/G | ΔRA/G | Δ實際 Elo | Δ預估 Elo | Δ排名 / 晉級率 |'
    );
    lines.push(
      '| ---: | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | --- |'
    );

    for (let i = 1; i < entries.length; i++) {
      const e = entries[i];
      const u = e.result.userTeamSummary;
      const est = getEntryEstimatedMetrics(e);
      let rankDeltaStr = '-';
      if (
        e.competitionMode === 'ranked100' &&
        baseEntry.competitionMode === 'ranked100' &&
        e.result.rankedSummary &&
        baseEntry.result.rankedSummary
      ) {
        const diffRank =
          baseEntry.result.rankedSummary.userTeam.eloRank -
          e.result.rankedSummary.userTeam.eloRank;
        rankDeltaStr = `${diffRank >= 0 ? '前進 +' : '退步 '}${diffRank} 名 (#${baseEntry.result.rankedSummary.userTeam.eloRank} -> #${e.result.rankedSummary.userTeam.eloRank})`;
      } else if (e.competitionMode === 'mlb30' && baseEntry.competitionMode === 'mlb30') {
        rankDeltaStr = `晉級 ${formatSigned(u.postseasonBerthPct - baseU.postseasonBerthPct, 1, '%')} · 封王 ${formatSigned(u.divisionTitlePct - baseU.divisionTitlePct, 1, '%')}`;
      } else {
        rankDeltaStr = '跨賽制比較';
      }

      lines.push(
        `| ${i + 1} | ${escapeMarkdownCell(e.name)} | ${formatSigned(e.totalBudgetUsed - baseEntry.totalBudgetUsed, 0)} | ${formatSigned((u.avgWinPct - baseU.avgWinPct) * 100, 2, '%')} | ${formatSigned((u.avgPythWinPct - baseU.avgPythWinPct) * 100, 2, '%')} | ${formatSigned(u.avgRunsPerGame - baseU.avgRunsPerGame, 2)} | ${formatSigned(getRunsAllowedPerGame(u) - getRunsAllowedPerGame(baseU), 2)} | ${formatSigned(u.avgElo - baseU.avgElo, 1)} | ${formatSigned(est.estimatedElo - baseEst.estimatedElo, 1)} | ${rankDeltaStr} |`
      );
    }
    lines.push('');
  }

  // Section 3: Detailed Breakdown per Entry
  lines.push('## 3. 各組實驗詳細數據');
  lines.push('');

  entries.forEach((entry, idx) => {
    const u = entry.result.userTeamSummary;
    const lg = entry.result.leagueAverages;
    const est = getEntryEstimatedMetrics(entry);
    const isRanked = entry.competitionMode === 'ranked100';
    const isH2H = entry.competitionMode === 'headToHead';

    lines.push(
      `### [${idx + 1}] ${escapeMarkdownCell(entry.name)}${entry.isActiveDisplay ? ' (目前顯示中)' : ''}`
    );
    lines.push('');
    lines.push('#### 基本設定與規則參數');
    lines.push(
      `- **來源**: ${entry.source === 'current' ? '目前未儲存模擬' : '已儲存實驗快照'}${entry.createdAt ? ` (建立時間: ${entry.createdAt})` : ''}`
    );
    lines.push(
      `- **賽制與規模**: ${isRanked ? '100 隊排名賽模式' : isH2H ? '兩隊 1v1 直接對戰' : '30 隊 MLB 聯盟賽'} · ${entry.seasons} 季 × 每季 ${entry.gamesPerSeason.toLocaleString()} 場 · PRNG Seed \`#${entry.seed}\` · 耗時 ${(entry.result.elapsedMs / 1000).toFixed(2)}s`
    );
    lines.push(
      `- **實驗模式與預算**: ${entry.mode === 'budget' ? '1,800 點固定預算挑戰' : '自由變因實驗'} · 單人 200 點鎖定: ${entry.lockSinglePlayer200 ? '啟用' : '停用'} · ${isH2H && entry.opponentTotalBudgetUsed !== undefined ? `A 隊總點數 **${entry.totalBudgetUsed} 點** vs B 隊總點數 **${entry.opponentTotalBudgetUsed} 點**` : `實際總點數: **${entry.totalBudgetUsed} 點**`}`
    );
    for (const ruleLine of formatRuleDetailsMarkdown(entry.gameRules)) {
      lines.push(ruleLine);
    }
    lines.push('');

    lines.push('#### 團隊戰績、Elo 與聯盟環境');
    if (isH2H && entry.result.headToHeadSummary) {
      const h2h = entry.result.headToHeadSummary;
      const tA = h2h.teamA;
      const tB = h2h.teamB;
      lines.push(
        `- **1v1 總對戰戰績 (${h2h.gamesPerSeason} 場制)**: **A 隊 ${tA.avgW.toFixed(1)}W - ${tA.avgL.toFixed(1)}L (${tA.avgWinPct.toFixed(4)})** vs **B 隊 ${tB.avgW.toFixed(1)}W - ${tB.avgL.toFixed(1)}L (${tB.avgWinPct.toFixed(4)})** · 95% CI [${tA.ci95W[0].toFixed(1)}, ${tA.ci95W[1].toFixed(1)}]`
      );
      lines.push(
        `- **單季勝出與 BO7**: A 隊單季勝出率 **${tA.seasonWinPct.toFixed(1)}%** / 平手 ${h2h.seasonTiePct.toFixed(1)}% / B 隊勝出 ${tB.seasonWinPct.toFixed(1)}% · 七戰四勝制 (BO7) 理論奪冠率 A **${tA.bestOfSevenWinPct.toFixed(1)}%** vs B **${tB.bestOfSevenWinPct.toFixed(1)}%**`
      );
      lines.push(
        `- **雙隊得分與畢氏勝率**: A 隊 **${tA.avgRunsPerGame.toFixed(2)} R/G** (Pyth ${tA.avgPythWinPct.toFixed(4)}) vs B 隊 **${tB.avgRunsPerGame.toFixed(2)} R/G** (Pyth ${tB.avgPythWinPct.toFixed(4)}) · 單季得失差 A ${formatSigned(tA.avgRunDiff, 1)}`
      );
      lines.push(
        `- **賽前預估 vs 季末零和 Elo**: 賽前預估 A ${tA.estimatedElo.toFixed(1)} vs B ${tB.estimatedElo.toFixed(1)} (差 ${formatSigned(h2h.preMatchEstimatedEloDiff, 1)}, 理論勝率 ${(h2h.preMatchExpectedWinPctA * 100).toFixed(1)}%) · 季末實際 A **${tA.avgElo.toFixed(1)}** vs B **${tB.avgElo.toFixed(1)}** (Elo 合計 ${(tA.avgElo + tB.avgElo).toFixed(1)})`
      );
      lines.push(
        `- **膠著與關鍵情境 (每季平均)**: 1 分差 ${h2h.avgOneRunGames.toFixed(1)} 場 (A ${tA.oneRunW.toFixed(1)}W-${tA.oneRunL.toFixed(1)}L) · 延長賽 ${h2h.avgExtraInningGames.toFixed(1)} 場 (A ${tA.extraInningW.toFixed(1)}W-${tA.extraInningL.toFixed(1)}L) · 完封勝 A ${tA.shutoutW.toFixed(1)} 場 / B ${tB.shutoutW.toFixed(1)} 場`
      );
    } else if (isRanked && entry.result.rankedSummary) {
      const ranked = entry.result.rankedSummary;
      const ru = ranked.userTeam;
      const f162 = getRankedScaleFactor('per162', entry.gamesPerSeason);
      lines.push(
        `- **1,000 場原始平均戰績**: ${ru.avgW.toFixed(1)}W - ${ru.avgL.toFixed(1)}L (勝率 ${ru.avgWinPct.toFixed(4)} · 畢氏 ${ru.avgPythWinPct.toFixed(4)} · 得失差 ${formatSigned(ru.avgRunDiff, 1)} · 單季勝場 SD ±${ru.stdDevW.toFixed(1)})`
      );
      lines.push(
        `- **換算 162 場 MLB 單季**: ${(ru.avgW * f162).toFixed(1)}W - ${(ru.avgL * f162).toFixed(1)}L (畢氏 ${(ru.avgPythW * f162).toFixed(1)}W · 得失差 ${formatSigned(ru.avgRunDiff * f162, 1)})`
      );
      lines.push(
        `- **排名賽名次統計**: 主排名 Elo **#${ru.eloRank} / ${ranked.totalTeams}** (Top ${((ru.eloRank / ranked.totalTeams) * 100).toFixed(1)}%) · 戰績名次 #${ru.recordRank} · 單季平均名次 #${ru.avgEloRank.toFixed(1)} (中位 #${ru.medianEloRank}, 區間 #${ru.bestEloRank}~#${ru.worstEloRank}) · 奪冠率 ${ru.rank1Pct.toFixed(1)}% · Top10 ${ru.top10Pct.toFixed(1)}% · Top25 ${ru.top25Pct.toFixed(1)}% · Top50 ${ru.top50Pct.toFixed(1)}%`
      );
      lines.push(
        `- **99 對手隱藏 Elo 分佈**: 平均 ${ranked.opponentHiddenEloMean.toFixed(1)} · SD ${ranked.opponentHiddenEloStdDev.toFixed(1)} · 區間 [${ranked.opponentHiddenEloMin.toFixed(0)}, ${ranked.opponentHiddenEloMax.toFixed(0)}]`
      );
    } else {
      lines.push(
        `- **162 場平均戰績**: ${u.avgW.toFixed(1)}W - ${u.avgL.toFixed(1)}L (勝率 ${u.avgWinPct.toFixed(4)} · 畢氏 ${u.avgPythWinPct.toFixed(4)} / ${u.avgPythW.toFixed(1)}W · 95% CI [${u.ci95W[0].toFixed(1)}, ${u.ci95W[1].toFixed(1)}] · 區間 [${u.minW}, ${u.maxW}])`
      );
      lines.push(
        `- **季後賽晉級機率**: 分區封王 ${u.divisionTitlePct.toFixed(1)}% · 外卡 ${u.wildCardPct.toFixed(1)}% · 總晉級 ${u.postseasonBerthPct.toFixed(1)}%`
      );
    }
    lines.push(
      `- **得分與失分**: 場均得分 **${u.avgRunsPerGame.toFixed(2)} R/G** (單季 ${u.avgR.toFixed(0)}) · 場均失分 **${getRunsAllowedPerGame(u).toFixed(2)} RA/G** (單季 ${u.avgRA.toFixed(0)}) · 得失差 ${formatSigned(u.avgRunDiff, 1)}`
    );
    lines.push(
      `- **Elo 實力評分**: 季末實際 **${u.avgElo.toFixed(1)}** (${formatSigned(u.deltaElo, 1)} vs 1500, SD ±${u.stdDevElo.toFixed(1)}, 季末區間 [${u.minElo.toFixed(0)}, ${u.maxElo.toFixed(0)}], 季中極值 Peak ${u.peakElo.toFixed(0)} / Valley ${u.valleyElo.toFixed(0)}) · 對 1500 基準理論勝率 ${(computeExpectedWinProb(u.avgElo, INITIAL_ELO) * 100).toFixed(1)}%`
    );
    lines.push(
      `- **配點預估與效率**: 配點預估 Elo **${est.estimatedElo.toFixed(1)}** (理論 ~${est.expectedRunsPerGame.toFixed(2)} R/G) · 實測−預估 **${formatSigned(est.actualVsEstDiff, 1)}** · 同點數基準 ${est.pointBaselineElo.toFixed(1)} · 配點效率 **${formatSigned(est.allocationEfficiencyDelta, 1)}**`
    );
    lines.push(
      `- **環境實測數據**: AVG ${formatSlash(lg.avg)} · OBP ${formatSlash(lg.obp)} · SLG ${formatSlash(lg.slg)} · OPS ${formatSlash(lg.ops)} · wOBA ${formatSlash(lg.woba)} · 聯盟平均 ${lg.runsPerGame.toFixed(2)} R/G`
    );

    if (entry.gameRules.mode === 'mlbProGame') {
      const ri = entry.result.ruleImpact;
      lines.push(
        `- **遊戲規則影響觀測 (每季平均)**: 最大局數 ${ri.maxInningsObserved} 局 · 延長賽 ${ri.extraInningGames.toFixed(1)} 場 · 12 局戰 ${ri.twelfthInningGames.toFixed(1)} 場 · 保底再見 ${ri.guaranteedWalkOffGames.toFixed(1)} 場 · 主角隊降溫打席 ${ri.userTeamCooledPA.toFixed(0)} PA (${ri.userTeamCooledPAPct.toFixed(2)}%) · 完全熄火 ${ri.userTeamFullShutoffPA.toFixed(0)} PA · 全聯盟降溫 ${ri.leagueCooledPAPct.toFixed(2)}%`
      );
    }
    lines.push('');

    // 1-9 Batter Table(s)
    if (isH2H && entry.result.headToHeadSummary) {
      lines.push(
        ...formatBatterTableMarkdown(
          entry,
          input.rankedStatScale,
          `${escapeMarkdownCell(entry.result.headToHeadSummary.teamA.teamName)} 1～9 棒配點與打者數據`,
          entry.result.headToHeadSummary.teamABatters
        )
      );
      lines.push('');
      lines.push(
        ...formatBatterTableMarkdown(
          entry,
          input.rankedStatScale,
          `${escapeMarkdownCell(entry.result.headToHeadSummary.teamB.teamName)} 1～9 棒配點與打者數據`,
          entry.result.headToHeadSummary.teamBBatters
        )
      );
    } else {
      lines.push(...formatBatterTableMarkdown(entry, input.rankedStatScale));
    }
    lines.push('');

    // Elo Trajectory Checkpoints
    const checkpoints = sampleTrajectoryCheckpoints(entry.result.userEloTrajectory);
    if (checkpoints.length > 0) {
      lines.push('#### Elo 軌跡關鍵節點');
      lines.push('');
      lines.push('| 場次 | 平均 Elo | ±1 SD | 區間 [Min, Max] |');
      lines.push('| ---: | ---: | ---: | --- |');
      for (const pt of checkpoints) {
        lines.push(
          `| 第 ${pt.game} 場 | ${pt.meanElo.toFixed(1)} | ±${pt.stdDevElo.toFixed(1)} | [${pt.minElo.toFixed(0)}, ${pt.maxElo.toFixed(0)}] |`
        );
      }
      lines.push('');
    }

    // Competitive Standings Context
    if (isRanked && entry.result.rankedSummary) {
      const ranked = entry.result.rankedSummary;
      const rows = buildCompactRankedStandings(
        ranked.standings,
        ranked.userTeam,
        Boolean(input.includeFullStandings)
      );
      lines.push(
        `#### 競爭排名上下文（${input.includeFullStandings ? '全部 100 隊' : 'Top 10 + 主角隊前後 ±5 名 + #50 / #100 錨點'}）`
      );
      lines.push('');
      lines.push(
        '| Elo名次 | 戰績名次 | 隊伍 | 顯示 Elo | 隱藏/預估 Elo | 戰績 (1000場) | 勝率 | R/G | RA/G | 奪冠% |'
      );
      lines.push(
        '| ---: | ---: | --- | ---: | ---: | --- | ---: | ---: | ---: | ---: |'
      );
      for (const t of rows) {
        const eloBadge =
          t.hiddenElo !== null
            ? t.hiddenElo.toFixed(0)
            : `預估 ${(t.estimatedElo ?? est.estimatedElo).toFixed(0)}`;
        const nameTag = t.isUserTeam ? `**${escapeMarkdownCell(t.teamName)} (USER)**` : escapeMarkdownCell(t.teamName);
        lines.push(
          `| #${t.eloRank} | #${t.recordRank} | ${nameTag} | ${t.avgElo.toFixed(1)} | ${eloBadge} | ${t.avgW.toFixed(1)}-${t.avgL.toFixed(1)} | ${t.avgWinPct.toFixed(3)} | ${t.avgRunsPerGame.toFixed(2)} | ${t.avgRunsAllowedPerGame.toFixed(2)} | ${t.rank1Pct.toFixed(1)}% |`
        );
      }
      lines.push('');
    } else if (entry.result.teamSummaries.length > 0) {
      const userTeamSummary = entry.result.userTeamSummary;
      const rows = buildCompactMlbStandings(
        entry.result.teamSummaries,
        userTeamSummary,
        Boolean(input.includeFullStandings)
      );
      lines.push(
        `#### 競爭排名上下文（${input.includeFullStandings ? '全部 30 隊' : `${userTeamSummary.league} ${userTeamSummary.division} 完整分區 + 各分區領先者`}）`
      );
      lines.push('');
      lines.push('| 聯盟分區 | 球隊 | W-L | 勝率 | 畢氏勝率 | Elo | R/G | 得失差 | 封王% | 晉級% |');
      lines.push('| --- | --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |');
      for (const t of rows) {
        const nameTag = t.isUserTeam ? `**${escapeMarkdownCell(t.teamName)} (USER)**` : escapeMarkdownCell(t.teamName);
        lines.push(
          `| ${t.league} ${t.division} | ${nameTag} | ${t.avgW.toFixed(1)}-${t.avgL.toFixed(1)} | ${t.avgWinPct.toFixed(3)} | ${t.avgPythWinPct.toFixed(3)} | ${t.avgElo.toFixed(1)} | ${t.avgRunsPerGame.toFixed(2)} | ${formatSigned(t.avgRunDiff, 0)} | ${t.divisionTitlePct.toFixed(1)}% | ${t.postseasonBerthPct.toFixed(1)}% |`
        );
      }
      lines.push('');
    }
  });

  // Section 4: Unsimulated Editor Draft (if any)
  if (hasDraft && input.currentLineup.length > 0) {
    const draftEst = estimateLineupElo(input.currentLineup);
    lines.push('## 4. 目前編輯器未模擬草稿（尚未執行模擬）');
    lines.push('');
    lines.push(
      `- **草稿總點數**: ${draftEst.totalBudgetUsed} 點 · **配點預估 Elo**: ${draftEst.estimatedElo.toFixed(1)} (理論 ~${draftEst.expectedRunsPerGame.toFixed(2)} R/G · 同點數基準 ${draftEst.pointBaselineElo.toFixed(1)} · 配點效率 ${formatSigned(draftEst.allocationEfficiencyDelta, 1)})`
    );
    lines.push('');
    lines.push('| 棒次 | 打者 | C | P | S | E | 成本 |');
    lines.push('| ---: | --- | ---: | ---: | ---: | ---: | ---: |');
    for (const b of [...input.currentLineup].sort((a, b) => a.slot - b.slot)) {
      lines.push(
        `| #${b.slot} | ${escapeMarkdownCell(b.name)} | ${b.attributes.contact} | ${b.attributes.power} | ${b.attributes.speed} | ${b.attributes.eye} | ${calculatePlayerCost(b.attributes)} |`
      );
    }
    lines.push('');
  }

  return {
    markdown: lines.join('\n'),
    entryCount: entries.length,
    snapshotCount,
    unsavedRunCount,
    hasUnsimulatedDraft: hasDraft,
  };
}
