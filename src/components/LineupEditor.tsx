import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowDown,
  ArrowLeftRight,
  ArrowUp,
  CheckCircle2,
  Copy,
  Flame,
  Lock,
  RotateCcw,
  Sliders,
  Sparkles,
  Unlock,
} from 'lucide-react';
import {
  PROGRESSIVE_COST_THRESHOLD,
  SINGLE_PLAYER_BUDGET_LIMIT,
  TEAM_BUDGET_LIMIT,
  calculateAttributeCost,
  calculatePlayerCost,
  createAll0Lineup,
  createAll100Lineup,
  createBaselineLineup,
  createMinCostRank1Lineup,
  createModernBaseballLineup,
  createTacticalHaloLineup,
  validateLineupBudget,
} from '../engine/constants.ts';
import { computeExpectedWinProb } from '../engine/elo.ts';
import { estimateLineupElo } from '../engine/eloEstimator.ts';
import { estimateTheoreticalSlashLine } from '../engine/probability.ts';
import type { BatterConfig, CompetitionMode, ExperimentMode, PlayerAttributes } from '../engine/types.ts';

interface LineupEditorProps {
  lineup: BatterConfig[];
  opponentLineup?: BatterConfig[];
  editingTeam?: 'A' | 'B';
  mode: ExperimentMode;
  lockSinglePlayer200: boolean;
  competitionMode?: CompetitionMode;
  onChangeLineup: (newLineup: BatterConfig[]) => void;
  onChangeMode: (newMode: ExperimentMode) => void;
  onChangeLock200: (locked: boolean) => void;
  onChangeEditingTeam?: (team: 'A' | 'B') => void;
  onSwapTeams?: () => void;
  onCopyTeamAToB?: () => void;
}

const ATTRIBUTE_KEYS: readonly {
  key: keyof PlayerAttributes;
  label: string;
  shortLabel: string;
  color: string;
}[] = [
  { key: 'contact', label: '打擊 Contact', shortLabel: 'CON', color: 'accent-sky-400' },
  { key: 'power', label: '長打 Power', shortLabel: 'PWR', color: 'accent-rose-500' },
  { key: 'speed', label: '速度 Speed', shortLabel: 'SPD', color: 'accent-emerald-400' },
  { key: 'eye', label: '選球 Eye', shortLabel: 'EYE', color: 'accent-amber-400' },
];

interface LineupPresetDefinition {
  id: string;
  label: string;
  buttonClass: string;
  targetMode?: ExperimentMode;
  lock200?: boolean;
  buildLineup: () => BatterConfig[];
}

function createBudgetModernOptimizedLineup(): BatterConfig[] {
  const base = createBaselineLineup();
  const configs: readonly { name: string; attrs: PlayerAttributes }[] = [
    { name: '1棒 高上壘快腿', attrs: { contact: 50, power: 20, speed: 60, eye: 70 } },
    { name: '2棒 核心強打', attrs: { contact: 65, power: 65, speed: 20, eye: 50 } },
    { name: '3棒 重砲中心', attrs: { contact: 60, power: 75, speed: 15, eye: 50 } },
    { name: '4棒 清理重砲', attrs: { contact: 50, power: 80, speed: 15, eye: 55 } },
    { name: '5棒 長打支援', attrs: { contact: 55, power: 70, speed: 25, eye: 50 } },
    { name: '6棒 選球串聯', attrs: { contact: 55, power: 45, speed: 40, eye: 60 } },
    { name: '7棒 巧打推進', attrs: { contact: 60, power: 35, speed: 55, eye: 50 } },
    { name: '8棒 守備伏兵', attrs: { contact: 50, power: 45, speed: 55, eye: 50 } },
    { name: '9棒 二號開路', attrs: { contact: 50, power: 15, speed: 70, eye: 65 } },
  ];
  return base.map((b, i) => ({
    ...b,
    name: configs[i].name,
    attributes: { ...configs[i].attrs },
  }));
}

function createBudgetStarsAndScrubsLineup(): BatterConfig[] {
  const base = createBaselineLineup();
  const stars: PlayerAttributes = { contact: 80, power: 80, speed: 50, eye: 70 };
  const role: PlayerAttributes = { contact: 45, power: 40, speed: 35, eye: 40 };
  return base.map((b, i) => ({
    ...b,
    name: i < 3 ? `核心巨星 #${i + 1}` : `綠葉打者 #${i + 1}`,
    attributes: i < 3 ? { ...stars } : { ...role },
  }));
}

const LINEUP_PRESETS: readonly LineupPresetDefinition[] = [
  {
    id: 'baseline50',
    label: '基準全 50 對照組',
    buttonClass:
      'bg-white dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-200 border border-slate-300 dark:border-slate-700',
    buildLineup: () => createBaselineLineup(),
  },
  {
    id: 'all100',
    label: '全 100 對照組',
    buttonClass:
      'bg-rose-50 dark:bg-rose-950/70 hover:bg-rose-100 dark:hover:bg-rose-900/80 text-rose-800 dark:text-rose-200 border border-rose-200 dark:border-rose-800/60 font-medium',
    targetMode: 'free',
    buildLineup: () => createAll100Lineup(),
  },
  {
    id: 'all0',
    label: '全 0 對照組',
    buttonClass:
      'bg-slate-100 dark:bg-slate-900 hover:bg-slate-200 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-300 border border-slate-300 dark:border-slate-700',
    buildLineup: () => createAll0Lineup(),
  },
  {
    id: 'minCostRank1',
    label: '[1650點] 排名賽奪冠最低點數',
    buttonClass:
      'bg-amber-50 dark:bg-amber-950/70 hover:bg-amber-100 dark:hover:bg-amber-900/80 text-amber-800 dark:text-amber-200 border border-amber-200 dark:border-amber-800/60 font-medium',
    buildLineup: () => createMinCostRank1Lineup(),
  },
  {
    id: 'budgetTacticalHalo',
    label: '[1800點] 實戰戰術打線 (光環捕手)',
    buttonClass:
      'bg-sky-50 dark:bg-sky-950/70 hover:bg-sky-100 dark:hover:bg-sky-900/80 text-sky-800 dark:text-sky-200 border border-sky-200 dark:border-sky-800/60 font-medium',
    targetMode: 'budget',
    lock200: false,
    buildLineup: () => createTacticalHaloLineup(),
  },
  {
    id: 'budgetModernBaseball',
    label: '[1800點]現代棒球打線',
    buttonClass:
      'bg-indigo-50 dark:bg-indigo-950/70 hover:bg-indigo-100 dark:hover:bg-indigo-900/80 text-indigo-800 dark:text-indigo-200 border border-indigo-200 dark:border-indigo-800/60 font-medium',
    targetMode: 'budget',
    lock200: false,
    buildLineup: () => createModernBaseballLineup(),
  },
  {
    id: 'budgetModernOptimized',
    label: '[1800點] 單人鎖定 200 點特化型',
    buttonClass:
      'bg-emerald-50 dark:bg-emerald-950/70 hover:bg-emerald-100 dark:hover:bg-emerald-900/80 text-emerald-800 dark:text-emerald-200 border border-emerald-200 dark:border-emerald-800/60',
    targetMode: 'budget',
    lock200: true,
    buildLineup: () => createBudgetModernOptimizedLineup(),
  },
  {
    id: 'budgetStarsAndScrubs',
    label: '[1800點] 三巨星集中打線',
    buttonClass:
      'bg-purple-50 dark:bg-purple-950/70 hover:bg-purple-100 dark:hover:bg-purple-900/80 text-purple-800 dark:text-purple-200 border border-purple-200 dark:border-purple-800/60',
    targetMode: 'budget',
    lock200: false,
    buildLineup: () => createBudgetStarsAndScrubsLineup(),
  },
];

export const LineupEditor: React.FC<LineupEditorProps> = ({
  lineup,
  opponentLineup,
  editingTeam = 'A',
  mode,
  lockSinglePlayer200,
  competitionMode = 'ranked100',
  onChangeLineup,
  onChangeMode,
  onChangeLock200,
  onChangeEditingTeam,
  onSwapTeams,
  onCopyTeamAToB,
}) => {
  const [swapStatus, setSwapStatus] = useState<string>('');
  const isHeadToHead = competitionMode === 'headToHead' && Boolean(opponentLineup);
  const activeLineup = isHeadToHead && editingTeam === 'B' && opponentLineup ? opponentLineup : lineup;
  const budgetInfo = validateLineupBudget(activeLineup, lockSinglePlayer200);
  const eloEstimate = useMemo(() => estimateLineupElo(activeLineup), [activeLineup]);
  const teamAEstimate = useMemo(() => estimateLineupElo(lineup), [lineup]);
  const teamBEstimate = useMemo(
    () => (opponentLineup ? estimateLineupElo(opponentLineup) : null),
    [opponentLineup]
  );
  const teamABudget = useMemo(
    () => validateLineupBudget(lineup, lockSinglePlayer200),
    [lineup, lockSinglePlayer200]
  );
  const teamBBudget = useMemo(
    () => (opponentLineup ? validateLineupBudget(opponentLineup, lockSinglePlayer200) : null),
    [opponentLineup, lockSinglePlayer200]
  );

  const handleAttrChange = (
    index: number,
    attrKey: keyof PlayerAttributes,
    rawValue: number
  ) => {
    const val = Math.max(0, Math.min(100, Math.round(rawValue || 0)));
    const next = activeLineup.map((b, i) =>
      i === index
        ? {
            ...b,
            attributes: {
              ...b.attributes,
              [attrKey]: val,
            },
          }
        : b
    );
    onChangeLineup(next);
  };

  const handleNameChange = (index: number, newName: string) => {
    const next = activeLineup.map((b, i) => (i === index ? { ...b, name: newName } : b));
    onChangeLineup(next);
  };

  const handleSwapSlots = (indexA: number, indexB: number) => {
    if (indexB < 0 || indexB >= activeLineup.length) return;
    const next = [...activeLineup];
    const temp = next[indexA];
    next[indexA] = next[indexB];
    next[indexB] = temp;
    const reindexed = next.map((b, idx) => ({
      ...b,
      slot: idx + 1,
    }));
    const applyUpdate = () => {
      onChangeLineup(reindexed);
      setSwapStatus(
        `已將 ${temp.name} 從第 ${indexA + 1} 棒調整至第 ${indexB + 1} 棒`
      );
    };
    const doc = document as Document & { startViewTransition?: (cb: () => void) => void };
    if (typeof doc.startViewTransition === 'function') {
      doc.startViewTransition(applyUpdate);
    } else {
      applyUpdate();
    }
  };

  const applyPreset = (presetId: string) => {
    const preset = LINEUP_PRESETS.find((item) => item.id === presetId);
    if (!preset) return;
    if (preset.targetMode !== undefined) {
      onChangeMode(preset.targetMode);
    }
    if (preset.lock200 !== undefined) {
      onChangeLock200(preset.lock200);
    }
    const built = preset.buildLineup();
    if (isHeadToHead && editingTeam === 'B') {
      onChangeLineup(
        built.map((b, i) => ({
          ...b,
          id: `H2H-B-B${i + 1}`,
        }))
      );
      return;
    }
    onChangeLineup(built);
  };

  return (
    <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 shadow-xs dark:shadow-lg transition-colors">
      {/* Header & Mode Switcher */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 pb-4 border-b border-slate-200 dark:border-slate-800">
        <div>
          <h2 className="text-lg font-bold text-slate-900 dark:text-white flex items-center gap-2">
            <Sliders className="w-5 h-5 text-blue-500 dark:text-blue-400" aria-hidden="true" />
            {isHeadToHead
              ? `1v1 雙隊打線配置實驗室 — 目前編輯：${editingTeam === 'A' ? 'A 隊 (我方打線)' : 'B 隊 (對手打線)'}`
              : '主角隊 1～9 棒打線配置實驗室 (Lineup & Point Pool)'}
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            {competitionMode === 'ranked100'
              ? '將以此 1～9 棒打線挑戰 99 支隱藏 Elo 1200–1900 對手（主角無隱藏 Elo，全聯盟開季 1500 起跑）'
              : competitionMode === 'headToHead'
              ? '點選下方 A 隊或 B 隊卡片即可切換編輯雙方 1～9 棒打線，即時檢視賽前理論 Elo 差與勝率預測'
              : '其餘 29 支對照組球隊全能力恆定為 50，確保勝率與進階數據變化 100% 來自受測打線'}
          </p>
        </div>

        {/* Mode Tabs */}
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => onChangeMode('free')}
            className={`px-3.5 py-2 rounded-lg text-xs font-semibold transition flex items-center gap-1.5 cursor-pointer ${
              mode === 'free'
                ? 'bg-blue-600 text-white shadow-sm'
                : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700'
            }`}
          >
            <Sparkles className="w-4 h-4" aria-hidden="true" />
            模式一：自由變因實驗 (Free Sandbox)
          </button>

          <button
            type="button"
            onClick={() => onChangeMode('budget')}
            className={`px-3.5 py-2 rounded-lg text-xs font-semibold transition flex items-center gap-1.5 cursor-pointer ${
              mode === 'budget'
                ? 'bg-emerald-600 text-white shadow-sm'
                : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700'
            }`}
          >
            <Flame className="w-4 h-4" aria-hidden="true" />
            模式二：1,800 點固定預算挑戰 (Budget Challenge)
          </button>
        </div>
      </div>

      {/* 1v1 Head-to-Head Team Selector & Pre-Match Elo Forecast */}
      {isHeadToHead && teamBEstimate && teamBBudget && (
        <div className="mt-4 grid grid-cols-1 lg:grid-cols-12 gap-3 items-stretch bg-slate-50/90 dark:bg-slate-950/70 border border-slate-200 dark:border-slate-800 rounded-xl p-3">
          {/* Team A Card */}
          <button
            type="button"
            onClick={() => onChangeEditingTeam?.('A')}
            aria-pressed={editingTeam === 'A'}
            className={`lg:col-span-5 text-left rounded-lg p-3 border transition cursor-pointer ${
              editingTeam === 'A'
                ? 'bg-blue-50/90 dark:bg-blue-950/40 border-blue-500 ring-2 ring-blue-500/20'
                : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800 hover:border-blue-400'
            }`}
          >
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <span className="px-1.5 py-0.5 rounded bg-blue-600 text-white text-[10px] font-bold">
                  A 隊 (我方)
                </span>
                <span className="text-xs font-bold text-slate-900 dark:text-white">
                  {editingTeam === 'A' ? '目前編輯中' : '點擊切換編輯'}
                </span>
              </div>
              <span
                className={`text-xs font-mono font-bold ${
                  mode === 'budget' && !teamABudget.isValid
                    ? 'text-rose-600 dark:text-rose-400'
                    : 'text-slate-700 dark:text-slate-300'
                }`}
              >
                {teamAEstimate.totalBudgetUsed} 點
                {mode === 'budget' && !teamABudget.isValid ? ' (超支)' : ''}
              </span>
            </div>
            <div className="mt-1.5 flex flex-wrap items-center gap-3 text-[11px] font-mono text-slate-600 dark:text-slate-400">
              <span>
                預估 Elo{' '}
                <strong className="text-violet-600 dark:text-violet-400">
                  {teamAEstimate.estimatedElo.toFixed(1)}
                </strong>
              </span>
              <span>理論 ~{teamAEstimate.expectedRunsPerGame.toFixed(2)} R/G</span>
            </div>
          </button>

          {/* Center Pre-Match Forecast & Quick Actions */}
          <div className="lg:col-span-2 flex flex-col items-center justify-center gap-1.5 px-2 py-1 text-center">
            <div className="text-[11px] font-mono text-slate-600 dark:text-slate-300">
              <div>
                Elo 差{' '}
                <strong className="text-indigo-600 dark:text-indigo-400">
                  {teamAEstimate.estimatedElo - teamBEstimate.estimatedElo >= 0 ? '+' : ''}
                  {(teamAEstimate.estimatedElo - teamBEstimate.estimatedElo).toFixed(1)}
                </strong>
              </div>
              <div className="text-[10px] text-slate-500 dark:text-slate-400">
                理論勝率 A{' '}
                {(
                  computeExpectedWinProb(
                    teamAEstimate.estimatedElo,
                    teamBEstimate.estimatedElo
                  ) * 100
                ).toFixed(1)}
                %
              </div>
            </div>
            <div className="flex flex-wrap items-center justify-center gap-1.5">
              {onSwapTeams && (
                <button
                  type="button"
                  onClick={onSwapTeams}
                  className="px-2 py-1 rounded bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-700 text-[11px] font-medium text-slate-700 dark:text-slate-200 inline-flex items-center gap-1 cursor-pointer"
                >
                  <ArrowLeftRight className="w-3 h-3" aria-hidden="true" />
                  對調 A/B
                </button>
              )}
              {onCopyTeamAToB && (
                <button
                  type="button"
                  onClick={onCopyTeamAToB}
                  className="px-2 py-1 rounded bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-700 text-[11px] font-medium text-slate-700 dark:text-slate-200 inline-flex items-center gap-1 cursor-pointer"
                >
                  <Copy className="w-3 h-3" aria-hidden="true" />
                  複製 A→B
                </button>
              )}
            </div>
          </div>

          {/* Team B Card */}
          <button
            type="button"
            onClick={() => onChangeEditingTeam?.('B')}
            aria-pressed={editingTeam === 'B'}
            className={`lg:col-span-5 text-left rounded-lg p-3 border transition cursor-pointer ${
              editingTeam === 'B'
                ? 'bg-rose-50/90 dark:bg-rose-950/40 border-rose-500 ring-2 ring-rose-500/20'
                : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800 hover:border-rose-400'
            }`}
          >
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <span className="px-1.5 py-0.5 rounded bg-rose-600 text-white text-[10px] font-bold">
                  B 隊 (對手)
                </span>
                <span className="text-xs font-bold text-slate-900 dark:text-white">
                  {editingTeam === 'B' ? '目前編輯中' : '點擊切換編輯'}
                </span>
              </div>
              <span
                className={`text-xs font-mono font-bold ${
                  mode === 'budget' && !teamBBudget.isValid
                    ? 'text-rose-600 dark:text-rose-400'
                    : 'text-slate-700 dark:text-slate-300'
                }`}
              >
                {teamBEstimate.totalBudgetUsed} 點
                {mode === 'budget' && !teamBBudget.isValid ? ' (超支)' : ''}
              </span>
            </div>
            <div className="mt-1.5 flex flex-wrap items-center gap-3 text-[11px] font-mono text-slate-600 dark:text-slate-400">
              <span>
                預估 Elo{' '}
                <strong className="text-violet-600 dark:text-violet-400">
                  {teamBEstimate.estimatedElo.toFixed(1)}
                </strong>
              </span>
              <span>理論 ~{teamBEstimate.expectedRunsPerGame.toFixed(2)} R/G</span>
            </div>
          </button>
        </div>
      )}

      {/* Presets & Budget Meter Bar */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-4 my-4">
        {/* Quick Experiment Presets */}
        <div className="xl:col-span-7 bg-slate-50/90 dark:bg-slate-950/70 border border-slate-200 dark:border-slate-800/80 rounded-lg p-3">
          <div className="text-xs font-semibold text-slate-700 dark:text-slate-300 mb-2 flex items-center justify-between">
            <span>一鍵套用經典實驗預設集 (Experiment Presets)</span>
            <button
              type="button"
              onClick={() => applyPreset('baseline50')}
              className="text-xs text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white flex items-center gap-1 cursor-pointer"
            >
              <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
              重置全 50 基準
            </button>
          </div>
          <div className="flex flex-wrap gap-1.5">
            {LINEUP_PRESETS.map((preset) => (
              <button
                key={preset.id}
                type="button"
                onClick={() => applyPreset(preset.id)}
                className={`px-2.5 py-1.5 rounded text-xs cursor-pointer shadow-2xs ${preset.buttonClass}`}
              >
                {preset.label}
              </button>
            ))}
          </div>
        </div>

        {/* Point Pool Status Box */}
        <div
          className={`xl:col-span-5 rounded-lg p-3 border transition-colors ${
            mode === 'budget' && !budgetInfo.isValid
              ? 'bg-rose-50/90 dark:bg-rose-950/40 border-rose-300 dark:border-rose-700'
              : 'bg-slate-50/90 dark:bg-slate-950/70 border-slate-200 dark:border-slate-800/80'
          }`}
        >
          <div className="flex items-center justify-between mb-1.5">
            <span className="text-xs font-semibold text-slate-700 dark:text-slate-300 flex items-center gap-1.5">
              團隊總預算消耗
              <span className="text-[11px] text-slate-500 dark:text-slate-400 font-normal">
                (81~100 每級消耗 2 點)
              </span>
            </span>

            {mode === 'budget' && (
              <button
                type="button"
                onClick={() => onChangeLock200(!lockSinglePlayer200)}
                className={`px-2 py-0.5 rounded text-[11px] font-medium flex items-center gap-1 border cursor-pointer ${
                  lockSinglePlayer200
                    ? 'bg-amber-100 dark:bg-amber-500/20 text-amber-800 dark:text-amber-300 border-amber-300 dark:border-amber-500/50'
                    : 'bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-400 border-slate-300 dark:border-slate-700'
                }`}
              >
                {lockSinglePlayer200 ? (
                  <>
                    <Lock className="w-3 h-3" aria-hidden="true" /> 鎖定單人 200 點上限
                  </>
                ) : (
                  <>
                    <Unlock className="w-3 h-3" aria-hidden="true" /> 允許跨球員自由挪移
                  </>
                )}
              </button>
            )}
          </div>

          <div className="flex items-baseline justify-between">
            <div className="text-lg font-mono font-bold text-slate-900 dark:text-white">
              {budgetInfo.totalCost.toLocaleString()}{' '}
              <span className="text-xs text-slate-500 dark:text-slate-400 font-normal">
                / {TEAM_BUDGET_LIMIT.toLocaleString()} 點
              </span>
            </div>

            {mode === 'budget' ? (
              budgetInfo.isValid ? (
                <span className="text-xs text-emerald-600 dark:text-emerald-400 flex items-center gap-1 font-medium">
                  <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" />
                  剩餘 {budgetInfo.remainingPoints} 點 (符合規範)
                </span>
              ) : (
                <span className="text-xs text-rose-600 dark:text-rose-400 flex items-center gap-1 font-semibold">
                  <AlertTriangle className="w-3.5 h-3.5" aria-hidden="true" />
                  {budgetInfo.overBudgetPoints > 0
                    ? `總預算超支 ${budgetInfo.overBudgetPoints} 點`
                    : `第 ${budgetInfo.violatingSlots.join(', ')} 棒超過單人 200 點上限`}
                </span>
              )
            ) : (
              <span className="text-xs text-blue-600 dark:text-blue-400 font-medium">
                自由實驗模式 (不限點數上限)
              </span>
            )}
          </div>

          {/* Native Progress Bar */}
          <progress
            className="bds-progress w-full h-2 mt-2 block"
            value={Math.min(TEAM_BUDGET_LIMIT, budgetInfo.totalCost)}
            max={TEAM_BUDGET_LIMIT}
            aria-label="團隊總預算消耗進度"
            style={
              {
                '--progress-bar-fill':
                  mode === 'budget' && !budgetInfo.isValid
                    ? 'rgb(244 63 94)'
                    : budgetInfo.totalCost === TEAM_BUDGET_LIMIT
                    ? 'rgb(16 185 129)'
                    : 'rgb(59 130 246)',
              } as React.CSSProperties
            }
          />

          {/* Live Estimated Elo Preview */}
          <div className="mt-2 pt-2 border-t border-slate-200/80 dark:border-slate-800/80 flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono">
            <div className="flex items-center gap-2">
              <span className="font-sans font-semibold text-slate-600 dark:text-slate-300">
                配點預估 Elo
              </span>
              <span className="text-sm font-bold text-violet-600 dark:text-violet-400">
                {eloEstimate.estimatedElo.toFixed(1)}
              </span>
              <span
                className={
                  eloEstimate.estimatedElo - 1500 >= 0
                    ? 'text-emerald-600 dark:text-emerald-400'
                    : 'text-rose-600 dark:text-rose-400'
                }
              >
                ({eloEstimate.estimatedElo >= 1500 ? '+' : ''}
                {(eloEstimate.estimatedElo - 1500).toFixed(1)} vs 1500)
              </span>
              <span className="text-slate-500 dark:text-slate-400">
                · 理論 ~{eloEstimate.expectedRunsPerGame.toFixed(2)} R/G
              </span>
            </div>

            <div className="text-slate-500 dark:text-slate-400">
              同點數基準 {eloEstimate.pointBaselineElo.toFixed(0)} · 配點效率{' '}
              <span
                className={
                  eloEstimate.allocationEfficiencyDelta > 1
                    ? 'font-semibold text-emerald-600 dark:text-emerald-400'
                    : eloEstimate.allocationEfficiencyDelta < -1
                    ? 'font-semibold text-rose-600 dark:text-rose-400'
                    : 'font-semibold text-slate-600 dark:text-slate-300'
                }
              >
                {eloEstimate.allocationEfficiencyDelta >= 0 ? '+' : ''}
                {eloEstimate.allocationEfficiencyDelta.toFixed(1)}
              </span>
            </div>
          </div>
        </div>
      </div>

      <p role="status" className="visually-hidden">
        {swapStatus}
      </p>

      {/* 1~9 Lineup Table */}
      <div
        tabIndex={0}
        role="region"
        aria-labelledby="lineup-table-caption"
        className="overflow-x-auto"
      >
        <table className="w-full text-left border-collapse">
          <caption id="lineup-table-caption" className="visually-hidden">
            主角隊 1 至 9 棒打線能力配置表
          </caption>
          <thead>
            <tr className="border-b border-slate-200 dark:border-slate-800 text-[11px] uppercase tracking-wider text-slate-500 dark:text-slate-400">
              <th scope="col" className="py-2 px-2 w-24">
                棒次
              </th>
              <th scope="col" className="py-2 px-2 w-40">
                打者名稱
              </th>
              {ATTRIBUTE_KEYS.map((attr) => (
                <th key={attr.key} scope="col" className="py-2 px-2 min-w-[155px]">
                  {attr.label}
                </th>
              ))}
              <th scope="col" className="py-2 px-2 text-right w-24">
                單人點數
              </th>
              <th scope="col" className="py-2 px-2 text-right w-52">
                理論期望三圍 (AVG/OBP/SLG/OPS)
              </th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-200 dark:divide-slate-800/60 text-xs">
            {activeLineup.map((batter, idx) => {
              const pCost = calculatePlayerCost(batter.attributes);
              const slash = estimateTheoreticalSlashLine(batter.attributes);
              const isSlotViolating =
                mode === 'budget' &&
                lockSinglePlayer200 &&
                pCost > SINGLE_PLAYER_BUDGET_LIMIT;

              return (
                <tr
                  key={batter.id}
                  className={`vt-row hover:bg-slate-50 dark:hover:bg-slate-800/40 transition ${
                    isSlotViolating ? 'bg-rose-50 dark:bg-rose-950/25' : ''
                  }`}
                >
                  {/* Slot & Move Up/Down */}
                  <th
                    scope="row"
                    className="py-2.5 px-2 font-mono font-bold text-slate-800 dark:text-slate-200 text-left"
                  >
                    <div className="flex items-center gap-1">
                      <span className="w-5 h-5 rounded bg-slate-100 dark:bg-slate-800 inline-flex items-center justify-center text-xs text-blue-600 dark:text-blue-400 font-bold">
                        {batter.slot}
                      </span>
                      <div className="flex items-center gap-0.5">
                        <button
                          type="button"
                          disabled={idx === 0}
                          onClick={() => handleSwapSlots(idx, idx - 1)}
                          title={`將第 ${batter.slot} 棒上移`}
                          aria-label={`將第 ${batter.slot} 棒上移`}
                          className="min-w-6 min-h-6 inline-flex items-center justify-center rounded text-slate-400 hover:text-slate-800 hover:bg-slate-100 dark:text-slate-500 dark:hover:text-slate-200 dark:hover:bg-slate-800 disabled:opacity-25 cursor-pointer"
                        >
                          <ArrowUp className="w-3.5 h-3.5" aria-hidden="true" />
                        </button>
                        <button
                          type="button"
                          disabled={idx === activeLineup.length - 1}
                          onClick={() => handleSwapSlots(idx, idx + 1)}
                          title={`將第 ${batter.slot} 棒下移`}
                          aria-label={`將第 ${batter.slot} 棒下移`}
                          className="min-w-6 min-h-6 inline-flex items-center justify-center rounded text-slate-400 hover:text-slate-800 hover:bg-slate-100 dark:text-slate-500 dark:hover:text-slate-200 dark:hover:bg-slate-800 disabled:opacity-25 cursor-pointer"
                        >
                          <ArrowDown className="w-3.5 h-3.5" aria-hidden="true" />
                        </button>
                      </div>
                    </div>
                  </th>

                  {/* Batter Name */}
                  <td className="py-2.5 px-2">
                    <input
                      type="text"
                      value={batter.name}
                      aria-label={`第 ${batter.slot} 棒打者名稱`}
                      onChange={(e) => handleNameChange(idx, e.target.value)}
                      className="w-full bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-800 rounded px-2 py-1 text-xs text-slate-900 dark:text-slate-100 focus:outline-none focus:border-blue-500"
                    />
                  </td>

                  {/* 4 Attributes Sliders + Number Inputs */}
                  {ATTRIBUTE_KEYS.map((attr) => {
                    const val = batter.attributes[attr.key];
                    const attrCost = calculateAttributeCost(val);
                    const isProgressive = val > PROGRESSIVE_COST_THRESHOLD;
                    return (
                      <td key={attr.key} className="py-2.5 px-2">
                        <div className="flex items-center gap-2">
                          <input
                            type="range"
                            min={0}
                            max={100}
                            value={val}
                            aria-label={`第 ${batter.slot} 棒 ${attr.label} 滑桿`}
                            onChange={(e) =>
                              handleAttrChange(idx, attr.key, Number(e.target.value))
                            }
                            className={`w-full h-1.5 bg-slate-200 dark:bg-slate-800 rounded-lg cursor-pointer ${attr.color}`}
                          />
                          <input
                            type="number"
                            min={0}
                            max={100}
                            value={val}
                            aria-label={`第 ${batter.slot} 棒 ${attr.label} 數值`}
                            onChange={(e) =>
                              handleAttrChange(idx, attr.key, Number(e.target.value))
                            }
                            className={`w-12 bg-white dark:bg-slate-950 border rounded px-1.5 py-0.5 text-right font-mono text-xs ${
                              isProgressive
                                ? 'border-amber-500/70 text-amber-600 dark:text-amber-300 font-bold'
                                : 'border-slate-300 dark:border-slate-800 text-slate-900 dark:text-slate-200'
                            }`}
                          />
                        </div>
                        {isProgressive && (
                          <div className="text-[10px] text-amber-600 dark:text-amber-400/90 font-mono mt-0.5 text-right">
                            消耗 {attrCost} 點 (2x/級)
                          </div>
                        )}
                      </td>
                    );
                  })}

                  {/* Player Total Cost */}
                  <td className="py-2.5 px-2 text-right font-mono">
                    <span
                      className={`px-2 py-0.5 rounded font-semibold ${
                        isSlotViolating
                          ? 'bg-rose-100 dark:bg-rose-500/20 text-rose-800 dark:text-rose-300 border border-rose-300 dark:border-rose-500/40'
                          : pCost > 200
                          ? 'bg-amber-100 dark:bg-amber-500/15 text-amber-800 dark:text-amber-300'
                          : pCost === 200
                          ? 'bg-slate-100 dark:bg-slate-800 text-slate-800 dark:text-slate-300'
                          : 'bg-slate-100/70 dark:bg-slate-800/60 text-slate-500 dark:text-slate-400'
                      }`}
                    >
                      {pCost} 點
                    </span>
                  </td>

                  {/* Theoretical Slash Line Preview */}
                  <td className="py-2.5 px-2 text-right font-mono">
                    <div className="text-slate-800 dark:text-slate-200 font-medium">
                      {slash.avg.toFixed(3).replace(/^0/, '')} /{' '}
                      {slash.obp.toFixed(3).replace(/^0/, '')} /{' '}
                      {slash.slg.toFixed(3).replace(/^0/, '')}{' '}
                      <span className="text-blue-600 dark:text-blue-400 font-bold ml-1">
                        ({slash.ops.toFixed(3).replace(/^0/, '')})
                      </span>
                    </div>
                    <div className="text-[10px] text-slate-500 dark:text-slate-400">
                      期望 ~{slash.expectedHRPer650PA.toFixed(0)} HR ·{' '}
                      <span className="font-semibold text-emerald-600 dark:text-emerald-400">
                        WAR ~{slash.expectedWARPer650PA.toFixed(1)}
                      </span>{' '}
                      · BB {(slash.bbPct * 100).toFixed(1)}% · K {(slash.kPct * 100).toFixed(1)}%
                    </div>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
};
