import React, { useEffect, useRef, useState } from 'react';
import { Activity, BarChart2, GitCompare, Layers, Moon, Sun, Swords, Trophy } from 'lucide-react';
import {
  calculateLineupTotalCost,
  createBaselineLineup,
  validateLineupBudget,
} from './engine/constants.ts';
import {
  DEFAULT_MLB_PRO_GAME_RULES,
  DEFAULT_STANDARD_RULES,
  cloneGameRules,
  formatGameRulesShortLabel,
} from './engine/gameRules.ts';
import {
  DEFAULT_H2H_GAMES_PER_SEASON,
  DEFAULT_H2H_SEASONS,
  createOpponentBaselineLineup,
  runHeadToHeadSimulation,
} from './engine/headToHeadMode.ts';
import {
  collectExportEntries,
  generateSimulationMarkdownReport,
} from './engine/markdownExport.ts';
import { runMonteCarloSimulation } from './engine/monteCarloRunner.ts';
import {
  DEFAULT_RANKED_CONFIG,
  DEFAULT_RANKED_SEASONS,
  runRankedSimulation,
} from './engine/rankedMode.ts';
import type {
  BatterConfig,
  CompetitionMode,
  ExperimentMode,
  ExperimentSnapshot,
  GameRulesConfig,
  MonteCarloResult,
  RankedStatScale,
  SimulationWorkerRequest,
  SimulationWorkerResponse,
} from './engine/types.ts';
import { LineupEditor } from './components/LineupEditor.tsx';
import { GameRulesPanel } from './components/GameRulesPanel.tsx';
import { SimulationControls } from './components/SimulationControls.tsx';
import { StandingsView } from './components/StandingsView.tsx';
import { RankedStandingsView } from './components/RankedStandingsView.tsx';
import { HeadToHeadView } from './components/HeadToHeadView.tsx';
import { LeaderboardView } from './components/LeaderboardView.tsx';
import { SnapshotCompare } from './components/SnapshotCompare.tsx';
import {
  buildExportFilename,
  copyTextToClipboard,
  downloadMarkdownFile,
} from './utils/exportHelpers.ts';

type ActiveTab = 'standings' | 'leaderboard' | 'snapshots';
export type ExportFeedbackState = {
  type: 'copied' | 'downloaded' | 'error';
  message: string;
};

const TAB_ORDER: readonly ActiveTab[] = ['standings', 'leaderboard', 'snapshots'];

function readStoredTheme(): 'light' | 'dark' | null {
  if (typeof window === 'undefined') return null;
  try {
    const saved = localStorage.getItem('bds_theme');
    return saved === 'light' || saved === 'dark' ? saved : null;
  } catch {
    return null;
  }
}

function readSystemTheme(): 'light' | 'dark' {
  if (typeof window === 'undefined') return 'dark';
  return window.matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'dark';
}

export const App: React.FC = () => {
  const [themeOverride, setThemeOverride] = useState<'light' | 'dark' | null>(() =>
    readStoredTheme()
  );
  const [systemTheme, setSystemTheme] = useState<'light' | 'dark'>(() => readSystemTheme());
  const theme: 'light' | 'dark' = themeOverride ?? systemTheme;

  const [competitionMode, setCompetitionMode] = useState<CompetitionMode>('ranked100');
  const [rankedStatScale, setRankedStatScale] = useState<RankedStatScale>('raw1000');

  const [lineup, setLineup] = useState<BatterConfig[]>(() => createBaselineLineup());
  const [opponentLineup, setOpponentLineup] = useState<BatterConfig[]>(() =>
    createOpponentBaselineLineup()
  );
  const [editingTeam, setEditingTeam] = useState<'A' | 'B'>('A');
  const [mode, setMode] = useState<ExperimentMode>('free');
  const [lockSinglePlayer200, setLockSinglePlayer200] = useState<boolean>(false);
  const [gameRules, setGameRules] = useState<GameRulesConfig>(() =>
    cloneGameRules(DEFAULT_MLB_PRO_GAME_RULES)
  );
  const [mlbSeasons, setMlbSeasons] = useState<number>(30);
  const [h2hSeasons, setH2hSeasons] = useState<number>(DEFAULT_H2H_SEASONS);
  const [h2hGamesPerSeason, setH2hGamesPerSeason] = useState<number>(
    DEFAULT_H2H_GAMES_PER_SEASON
  );
  const [seed, setSeed] = useState<number>(2026);
  const [useRandomSeed, setUseRandomSeed] = useState<boolean>(false);

  const [isRunning, setIsRunning] = useState<boolean>(false);
  const [progress, setProgress] = useState<{ completed: number; total: number }>({
    completed: 0,
    total: DEFAULT_RANKED_SEASONS,
  });
  const [mlbResult, setMlbResult] = useState<MonteCarloResult | null>(null);
  const [rankedResult, setRankedResult] = useState<MonteCarloResult | null>(null);
  const [h2hResult, setH2hResult] = useState<MonteCarloResult | null>(null);
  const [snapshots, setSnapshots] = useState<ExperimentSnapshot[]>([]);
  const [activeTab, setActiveTab] = useState<ActiveTab>('standings');
  const [exportFeedback, setExportFeedback] = useState<ExportFeedbackState | null>(null);
  const exportTimerRef = useRef<number | null>(null);

  const effectiveSeasons =
    competitionMode === 'ranked100'
      ? DEFAULT_RANKED_SEASONS
      : competitionMode === 'headToHead'
      ? h2hSeasons
      : mlbSeasons;
  const result =
    competitionMode === 'ranked100'
      ? rankedResult
      : competitionMode === 'headToHead'
      ? h2hResult
      : mlbResult;

  const workerRef = useRef<Worker | null>(null);
  const tabRefs = useRef<Record<ActiveTab, HTMLButtonElement | null>>({
    standings: null,
    leaderboard: null,
    snapshots: null,
  });
  const panelRefs = useRef<Record<ActiveTab, HTMLDivElement | null>>({
    standings: null,
    leaderboard: null,
    snapshots: null,
  });

  useEffect(() => {
    const root = document.documentElement;
    root.classList.toggle('dark', theme === 'dark');

    const meta = document.querySelector<HTMLMetaElement>('meta[name="color-scheme"]');
    if (meta) {
      meta.content = themeOverride ?? 'light dark';
    }

    try {
      if (themeOverride) {
        localStorage.setItem('bds_theme', themeOverride);
      } else {
        localStorage.removeItem('bds_theme');
      }
    } catch {
      // Ignore storage write failures when site data is restricted
    }
  }, [theme, themeOverride]);

  useEffect(() => {
    const mediaQuery = window.matchMedia('(prefers-color-scheme: dark)');
    const handleMediaChange = (e: MediaQueryListEvent) => {
      setSystemTheme(e.matches ? 'dark' : 'light');
    };
    const handleStorage = (e: StorageEvent) => {
      if (e.key === 'bds_theme') {
        setThemeOverride(e.newValue === 'light' || e.newValue === 'dark' ? e.newValue : null);
      }
    };

    mediaQuery.addEventListener('change', handleMediaChange);
    window.addEventListener('storage', handleStorage);
    return () => {
      mediaQuery.removeEventListener('change', handleMediaChange);
      window.removeEventListener('storage', handleStorage);
    };
  }, []);

  useEffect(() => {
    const cleanups: (() => void)[] = [];
    for (const key of TAB_ORDER) {
      const el = panelRefs.current[key];
      if (!el) continue;
      const onBeforeMatch = () => {
        setActiveTab(key);
      };
      el.addEventListener('beforematch', onBeforeMatch);
      cleanups.push(() => el.removeEventListener('beforematch', onBeforeMatch));
    }
    return () => {
      for (const cleanup of cleanups) cleanup();
    };
  }, []);

  const handleToggleTheme = () => {
    const nextTheme: 'light' | 'dark' = theme === 'dark' ? 'light' : 'dark';
    const currentSys = readSystemTheme();
    setThemeOverride(nextTheme === currentSys ? null : nextTheme);
  };

  const selectTab = (nextTab: ActiveTab, moveFocus = false) => {
    setActiveTab(nextTab);
    const btn = tabRefs.current[nextTab];
    if (btn) {
      btn.scrollIntoView({ block: 'nearest', inline: 'nearest' });
      if (moveFocus) {
        btn.focus();
      }
    }
  };

  const handleTabListKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    const currentIdx = TAB_ORDER.indexOf(activeTab);
    let nextIdx = -1;
    if (e.key === 'ArrowRight') {
      nextIdx = (currentIdx + 1) % TAB_ORDER.length;
    } else if (e.key === 'ArrowLeft') {
      nextIdx = (currentIdx - 1 + TAB_ORDER.length) % TAB_ORDER.length;
    } else if (e.key === 'Home') {
      nextIdx = 0;
    } else if (e.key === 'End') {
      nextIdx = TAB_ORDER.length - 1;
    }
    if (nextIdx >= 0) {
      e.preventDefault();
      selectTab(TAB_ORDER[nextIdx], true);
    }
  };

  const budgetValidation = validateLineupBudget(lineup, lockSinglePlayer200);
  const opponentBudgetValidation = validateLineupBudget(opponentLineup, lockSinglePlayer200);
  const canRunSimulation =
    mode === 'free' ||
    (budgetValidation.isValid &&
      (competitionMode !== 'headToHead' || opponentBudgetValidation.isValid));

  const executeSimulation = (
    targetCompMode: CompetitionMode,
    targetLineup: BatterConfig[],
    targetSeasons: number,
    targetSeed: number,
    targetRules: GameRulesConfig,
    onComplete?: (res: MonteCarloResult) => void,
    targetOpponentLineup?: BatterConfig[],
    targetGamesPerSeason?: number
  ) => {
    setIsRunning(true);
    setProgress({ completed: 0, total: targetSeasons });

    if (typeof Worker !== 'undefined') {
      if (workerRef.current) {
        workerRef.current.terminate();
      }
      const worker = new Worker(
        new URL('./worker/simulation.worker.ts', import.meta.url),
        { type: 'module' }
      );
      workerRef.current = worker;

      worker.onmessage = (event: MessageEvent<SimulationWorkerResponse>) => {
        const msg = event.data;
        if (msg.type === 'PROGRESS') {
          setProgress({
            completed: msg.completedSeasons,
            total: msg.totalSeasons,
          });
        } else if (msg.type === 'COMPLETE') {
          if (targetCompMode === 'ranked100') {
            setRankedResult(msg.result);
          } else if (targetCompMode === 'headToHead') {
            setH2hResult(msg.result);
          } else {
            setMlbResult(msg.result);
          }
          onComplete?.(msg.result);
          setIsRunning(false);
          worker.terminate();
          workerRef.current = null;
        } else if (msg.type === 'ERROR') {
          console.error('Worker simulation error:', msg.message);
          setIsRunning(false);
          worker.terminate();
          workerRef.current = null;
        }
      };

      const req: SimulationWorkerRequest = {
        type: 'RUN_SIMULATION',
        competitionMode: targetCompMode,
        rankedConfig:
          targetCompMode === 'ranked100' ? DEFAULT_RANKED_CONFIG : undefined,
        userLineup: targetLineup,
        opponentLineup:
          targetCompMode === 'headToHead' ? targetOpponentLineup : undefined,
        gamesPerSeason:
          targetCompMode === 'headToHead' ? targetGamesPerSeason : undefined,
        userTeamId: 'AL-E-1',
        seasons: targetSeasons,
        seed: targetSeed,
        gameRules: cloneGameRules(targetRules),
      };
      worker.postMessage(req);
    } else {
      const res =
        targetCompMode === 'ranked100'
          ? runRankedSimulation({
              userLineup: targetLineup,
              seasons: targetSeasons,
              seed: targetSeed,
              gameRules: targetRules,
              rankedConfig: DEFAULT_RANKED_CONFIG,
            })
          : targetCompMode === 'headToHead'
          ? runHeadToHeadSimulation({
              teamALineup: targetLineup,
              teamBLineup: targetOpponentLineup ?? createOpponentBaselineLineup(),
              seasons: targetSeasons,
              gamesPerSeason: targetGamesPerSeason ?? DEFAULT_H2H_GAMES_PER_SEASON,
              seed: targetSeed,
              gameRules: targetRules,
            })
          : runMonteCarloSimulation({
              userLineup: targetLineup,
              seasons: targetSeasons,
              seed: targetSeed,
              gameRules: targetRules,
            });
      if (targetCompMode === 'ranked100') {
        setRankedResult(res);
      } else if (targetCompMode === 'headToHead') {
        setH2hResult(res);
      } else {
        setMlbResult(res);
      }
      onComplete?.(res);
      setIsRunning(false);
    }
  };

  useEffect(() => {
    let cancelled = false;
    const initialBaseline = createBaselineLineup();
    const initialRules = cloneGameRules(DEFAULT_MLB_PRO_GAME_RULES);

    executeSimulation(
      'ranked100',
      initialBaseline,
      DEFAULT_RANKED_SEASONS,
      2026,
      initialRules,
      (res) => {
        if (cancelled) return;
        const initSnap: ExperimentSnapshot = {
          id: 'snap-baseline-init',
          name: '基準全 50 對照組 (100隊排名賽 · 遊戲規則 · 100季)',
          createdAt: new Date().toISOString(),
          mode: 'free',
          competitionMode: 'ranked100',
          gamesPerSeason: DEFAULT_RANKED_CONFIG.gamesPerSeason,
          lockSinglePlayer200: false,
          seed: 2026,
          seasons: DEFAULT_RANKED_SEASONS,
          totalBudgetUsed: 1800,
          userLineup: initialBaseline.map((b) => ({
            ...b,
            attributes: { ...b.attributes },
          })),
          gameRules: cloneGameRules(initialRules),
          result: res,
        };
        setSnapshots((prev) => (prev.length === 0 ? [initSnap] : prev));
      }
    );

    return () => {
      cancelled = true;
      if (workerRef.current) {
        workerRef.current.terminate();
        workerRef.current = null;
      }
    };
  }, []);

  const handleRunClick = () => {
    if (!canRunSimulation || isRunning) return;
    const effectiveSeed = useRandomSeed
      ? Math.floor(Math.random() * 900000) + 100000
      : seed;
    if (useRandomSeed) {
      setSeed(effectiveSeed);
    }
    executeSimulation(
      competitionMode,
      lineup,
      effectiveSeasons,
      effectiveSeed,
      gameRules,
      undefined,
      opponentLineup,
      h2hGamesPerSeason
    );
  };

  const handleSaveSnapshot = (customName: string) => {
    if (!result) return;
    const snapCompMode = result.competitionMode ?? competitionMode;
    const ruleTag = result.gameRules.mode === 'mlbProGame' ? ' · 遊戲規則' : '';
    const compTag =
      snapCompMode === 'ranked100'
        ? ' · 100隊排名賽'
        : snapCompMode === 'headToHead'
        ? ' · 兩隊1v1'
        : '';
    const defaultName =
      customName ||
      `實驗 #${snapshots.length + 1} (${mode === 'budget' ? '1800點' : '自由'}${compTag}${ruleTag} · ${result.seasons}季)`;
    const oppSnapLineup =
      snapCompMode === 'headToHead'
        ? result.headToHeadSummary
          ? [...result.headToHeadSummary.teamBBatters]
              .sort((a, b) => a.slot - b.slot)
              .map((b) => ({
                id: b.playerId,
                name: b.playerName,
                slot: b.slot,
                attributes: { ...b.attributes },
              }))
          : opponentLineup.map((b) => ({
              ...b,
              attributes: { ...b.attributes },
            }))
        : undefined;
    const newSnap: ExperimentSnapshot = {
      id: `snap-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      name: defaultName,
      createdAt: new Date().toISOString(),
      mode,
      competitionMode: snapCompMode,
      gamesPerSeason:
        result.gamesPerSeason ??
        (snapCompMode === 'ranked100'
          ? 1000
          : snapCompMode === 'headToHead'
          ? h2hGamesPerSeason
          : 162),
      lockSinglePlayer200,
      seed: result.seed,
      seasons: result.seasons,
      totalBudgetUsed: calculateLineupTotalCost(lineup),
      userLineup: lineup.map((b) => ({
        ...b,
        attributes: { ...b.attributes },
      })),
      opponentLineup: oppSnapLineup,
      opponentTotalBudgetUsed: oppSnapLineup
        ? calculateLineupTotalCost(oppSnapLineup)
        : undefined,
      gameRules: cloneGameRules(result.gameRules),
      result,
    };
    setSnapshots((prev) => [...prev, newSnap]);
    setActiveTab('snapshots');
  };

  const handleRestoreSnapshot = (snap: ExperimentSnapshot) => {
    const snapCompMode =
      snap.competitionMode ??
      snap.result.competitionMode ??
      (snap.result.headToHeadSummary
        ? 'headToHead'
        : snap.result.rankedSummary
        ? 'ranked100'
        : 'mlb30');
    setCompetitionMode(snapCompMode);
    setMode(snap.mode);
    setLockSinglePlayer200(snap.lockSinglePlayer200);
    setSeed(snap.seed);
    if (snapCompMode === 'mlb30') {
      setMlbSeasons(snap.seasons);
      setMlbResult(snap.result);
    } else if (snapCompMode === 'headToHead') {
      setH2hSeasons(snap.seasons);
      setH2hGamesPerSeason(
        snap.gamesPerSeason ?? snap.result.gamesPerSeason ?? DEFAULT_H2H_GAMES_PER_SEASON
      );
      setH2hResult(snap.result);
      if (snap.opponentLineup) {
        setOpponentLineup(
          snap.opponentLineup.map((b) => ({
            ...b,
            attributes: { ...b.attributes },
          }))
        );
      }
    } else {
      setRankedResult(snap.result);
    }
    setGameRules(cloneGameRules(snap.gameRules ?? DEFAULT_STANDARD_RULES));
    setLineup(
      snap.userLineup.map((b) => ({
        ...b,
        attributes: { ...b.attributes },
      }))
    );
  };

  const handleDeleteSnapshot = (id: string) => {
    setSnapshots((prev) => prev.filter((s) => s.id !== id));
  };

  useEffect(() => {
    return () => {
      if (exportTimerRef.current !== null) {
        window.clearTimeout(exportTimerRef.current);
      }
    };
  }, []);

  const showExportFeedback = (feedback: ExportFeedbackState) => {
    setExportFeedback(feedback);
    if (exportTimerRef.current !== null) {
      window.clearTimeout(exportTimerRef.current);
    }
    exportTimerRef.current = window.setTimeout(() => {
      setExportFeedback(null);
      exportTimerRef.current = null;
    }, 3500);
  };

  const exportInput = {
    competitionMode,
    rankedStatScale,
    currentMode: mode,
    lockSinglePlayer200,
    currentLineup: lineup,
    rankedResult,
    mlbResult,
    headToHeadResult: h2hResult,
    snapshots,
  };

  const exportableCount = collectExportEntries(exportInput).length;

  const handleCopyMarkdown = async () => {
    const out = generateSimulationMarkdownReport(exportInput);
    if (out.entryCount === 0) return;
    const sizeKB = (new Blob([out.markdown]).size / 1024).toFixed(1);
    const ok = await copyTextToClipboard(out.markdown);
    if (ok) {
      showExportFeedback({
        type: 'copied',
        message: `已複製 Markdown（共 ${out.entryCount} 組 · ${sizeKB} KB）`,
      });
    } else {
      showExportFeedback({
        type: 'error',
        message: '剪貼簿寫入失敗，請改用「下載 .md」匯出',
      });
    }
  };

  const handleDownloadMarkdown = () => {
    const out = generateSimulationMarkdownReport(exportInput);
    if (out.entryCount === 0) return;
    const sizeKB = (new Blob([out.markdown]).size / 1024).toFixed(1);
    downloadMarkdownFile(out.markdown, buildExportFilename());
    showExportFeedback({
      type: 'downloaded',
      message: `已下載 .md（共 ${out.entryCount} 組 · ${sizeKB} KB）`,
    });
  };

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 dark:bg-slate-950 dark:text-slate-100 flex flex-col transition-colors duration-200">
      {/* Top Navbar */}
      <header className="bg-white/95 dark:bg-slate-900/90 backdrop-blur border-b border-slate-200 dark:border-slate-800 sticky top-0 z-20 shadow-xs">
        <div className="max-w-7xl mx-auto px-4 py-3 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div
              className="w-8 h-8 rounded-lg bg-blue-600 flex items-center justify-center font-bold text-white shadow-sm"
              aria-hidden="true"
            >
              ⚾
            </div>
            <div>
              <h1 className="text-base font-extrabold tracking-tight text-slate-900 dark:text-white">
                Baseball Data Simulator
              </h1>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                純數學棒球數據模擬器 · 打線四維能力與棒次最佳化蒙地卡羅實驗室
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2.5 text-xs font-mono">
            <span className="px-2.5 py-1 rounded bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200">
              {competitionMode === 'ranked100'
                ? '100 隊排名賽 × 1,000 場 × 100 季'
                : competitionMode === 'headToHead'
                ? `兩隊 1v1 對戰 × ${h2hGamesPerSeason.toLocaleString()} 場 × ${h2hSeasons} 季`
                : '30 隊 × 162 場 (DH 制)'}
            </span>
            <span className="px-2.5 py-1 rounded bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-emerald-600 dark:text-emerald-400 hidden sm:inline">
              基準收斂: .250 / .320 / .400 · 4.5 R/G
            </span>
            {gameRules.mode === 'mlbProGame' && (
              <span className="px-2.5 py-1 rounded bg-amber-100 dark:bg-amber-950/70 border border-amber-300 dark:border-amber-700 text-amber-800 dark:text-amber-300 font-semibold">
                {formatGameRulesShortLabel(gameRules)}
              </span>
            )}

            {/* Theme Toggle Button */}
            <button
              type="button"
              onClick={handleToggleTheme}
              className="p-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:text-blue-600 dark:hover:text-blue-400 transition cursor-pointer flex items-center gap-1.5 font-sans"
              title={theme === 'dark' ? '切換為淺色主題' : '切換為深色主題'}
              aria-label={theme === 'dark' ? '切換為淺色主題' : '切換為深色主題'}
            >
              {theme === 'dark' ? (
                <>
                  <Sun className="w-4 h-4 text-amber-400" aria-hidden="true" />
                  <span className="text-[11px] hidden sm:inline">淺色模式</span>
                </>
              ) : (
                <>
                  <Moon className="w-4 h-4 text-slate-700" aria-hidden="true" />
                  <span className="text-[11px] hidden sm:inline">深色模式</span>
                </>
              )}
            </button>
          </div>
        </div>
      </header>

      {/* Main Content */}
      <main className="max-w-7xl w-full mx-auto px-4 py-5 space-y-5 flex-1">
        {/* Competition Mode Switcher */}
        <section
          aria-label="賽制模式切換"
          className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-3.5 shadow-xs dark:shadow-lg flex flex-col md:flex-row md:items-center justify-between gap-3 transition-colors"
        >
          <div>
            <h2 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2">
              <Trophy className="w-4 h-4 text-amber-500 dark:text-amber-400" aria-hidden="true" />
              賽制與模擬模式 (Competition Mode)
            </h2>
            <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
              可於「30 隊 MLB 聯盟賽」與「100 隊排名賽（99 支隱藏 Elo 1200–1900 對手，開季全隊 1500 依顯示 Elo 相近配對）」間切換
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={isRunning}
              aria-pressed={competitionMode === 'mlb30'}
              onClick={() => setCompetitionMode('mlb30')}
              className={`px-3.5 py-2 rounded-lg text-xs font-semibold transition flex items-center gap-1.5 cursor-pointer disabled:opacity-50 ${
                competitionMode === 'mlb30'
                  ? 'bg-blue-600 text-white shadow-sm'
                  : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700'
              }`}
            >
              <Activity className="w-3.5 h-3.5" aria-hidden="true" />
              30 隊 MLB 聯盟賽 (162 場)
            </button>

            <button
              type="button"
              disabled={isRunning}
              aria-pressed={competitionMode === 'ranked100'}
              onClick={() => setCompetitionMode('ranked100')}
              className={`px-3.5 py-2 rounded-lg text-xs font-semibold transition flex items-center gap-1.5 cursor-pointer disabled:opacity-50 ${
                competitionMode === 'ranked100'
                  ? 'bg-indigo-600 text-white shadow-sm'
                  : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700'
              }`}
            >
              <Trophy className="w-3.5 h-3.5" aria-hidden="true" />
              100 隊排名賽模式 (1,000 場 × 100 季)
            </button>

            <button
              type="button"
              disabled={isRunning}
              aria-pressed={competitionMode === 'headToHead'}
              onClick={() => setCompetitionMode('headToHead')}
              className={`px-3.5 py-2 rounded-lg text-xs font-semibold transition flex items-center gap-1.5 cursor-pointer disabled:opacity-50 ${
                competitionMode === 'headToHead'
                  ? 'bg-rose-600 text-white shadow-sm'
                  : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700'
              }`}
            >
              <Swords className="w-3.5 h-3.5" aria-hidden="true" />
              兩隊 1v1 直接對戰 (Head-to-Head)
            </button>
          </div>
        </section>

        {/* Section 1: Lineup Editor & Point Pool */}
        <LineupEditor
          lineup={lineup}
          opponentLineup={opponentLineup}
          editingTeam={editingTeam}
          mode={mode}
          lockSinglePlayer200={lockSinglePlayer200}
          competitionMode={competitionMode}
          onChangeLineup={(nextLineup) => {
            if (competitionMode === 'headToHead' && editingTeam === 'B') {
              setOpponentLineup(nextLineup);
            } else {
              setLineup(nextLineup);
            }
          }}
          onChangeMode={setMode}
          onChangeLock200={setLockSinglePlayer200}
          onChangeEditingTeam={setEditingTeam}
          onSwapTeams={() => {
            const nextA = opponentLineup.map((b, i) => ({
              ...b,
              id: `AL-E-1-B${i + 1}`,
              attributes: { ...b.attributes },
            }));
            const nextB = lineup.map((b, i) => ({
              ...b,
              id: `H2H-B-B${i + 1}`,
              attributes: { ...b.attributes },
            }));
            setLineup(nextA);
            setOpponentLineup(nextB);
          }}
          onCopyTeamAToB={() => {
            setOpponentLineup(
              lineup.map((b, i) => ({
                ...b,
                id: `H2H-B-B${i + 1}`,
                name: b.name.startsWith('主角隊') ? `對手第 ${i + 1} 棒` : b.name,
                attributes: { ...b.attributes },
              }))
            );
          }}
        />

        {/* Section 1.5: Game Ruleset Selector */}
        <GameRulesPanel
          gameRules={gameRules}
          disabled={isRunning}
          onChangeGameRules={setGameRules}
        />

        {/* Section 2: Simulation & Snapshot Controls */}
        <SimulationControls
          competitionMode={competitionMode}
          rankedGamesPerSeason={DEFAULT_RANKED_CONFIG.gamesPerSeason}
          h2hGamesPerSeason={h2hGamesPerSeason}
          seasons={effectiveSeasons}
          seed={seed}
          useRandomSeed={useRandomSeed}
          isRunning={isRunning}
          progress={progress}
          lastElapsedMs={result ? result.elapsedMs : null}
          canRunSimulation={canRunSimulation}
          hasResult={result !== null}
          exportableCount={exportableCount}
          exportFeedback={exportFeedback}
          onChangeSeasons={(nextSeasons) => {
            if (competitionMode === 'headToHead') {
              setH2hSeasons(nextSeasons);
            } else {
              setMlbSeasons(nextSeasons);
            }
          }}
          onChangeH2HGamesPerSeason={setH2hGamesPerSeason}
          onChangeSeed={setSeed}
          onToggleRandomSeed={setUseRandomSeed}
          onRunSimulation={handleRunClick}
          onSaveSnapshot={handleSaveSnapshot}
          onCopyMarkdown={handleCopyMarkdown}
          onDownloadMarkdown={handleDownloadMarkdown}
        />

        {/* Navigation Tabs for Results */}
        <div
          role="tablist"
          aria-label="模擬結果檢視切換"
          onKeyDown={handleTabListKeyDown}
          className="flex items-center gap-2 border-b border-slate-200 dark:border-slate-800 pb-2 overflow-x-auto whitespace-nowrap"
        >
          <button
            ref={(el) => {
              tabRefs.current.standings = el;
            }}
            type="button"
            role="tab"
            id="tab-standings"
            aria-selected={activeTab === 'standings'}
            tabIndex={activeTab === 'standings' ? 0 : -1}
            onClick={() => selectTab('standings')}
            className={`relative flex-none px-4 py-2 rounded-lg text-xs font-bold flex items-center gap-1.5 transition cursor-pointer ${
              activeTab === 'standings'
                ? "bg-blue-600 text-white shadow-sm after:content-[''] after:absolute after:inset-x-2 after:bottom-0 after:border-b-2 after:border-current"
                : 'bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white border border-slate-200 dark:border-slate-800'
            }`}
          >
            <Activity className="w-4 h-4" aria-hidden="true" />
            {competitionMode === 'ranked100'
              ? '100 隊排名賽總榜與我的成績 (Ranked Standings)'
              : competitionMode === 'headToHead'
              ? '兩隊 1v1 直接對戰戰績儀表板 (Head-to-Head)'
              : '分區戰績與晉級率儀表板 (Standings & Playoff Odds)'}
          </button>

          <button
            ref={(el) => {
              tabRefs.current.leaderboard = el;
            }}
            type="button"
            role="tab"
            id="tab-leaderboard"
            aria-selected={activeTab === 'leaderboard'}
            tabIndex={activeTab === 'leaderboard' ? 0 : -1}
            onClick={() => selectTab('leaderboard')}
            className={`relative flex-none px-4 py-2 rounded-lg text-xs font-bold flex items-center gap-1.5 transition cursor-pointer ${
              activeTab === 'leaderboard'
                ? "bg-blue-600 text-white shadow-sm after:content-[''] after:absolute after:inset-x-2 after:bottom-0 after:border-b-2 after:border-current"
                : 'bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white border border-slate-200 dark:border-slate-800'
            }`}
          >
            <BarChart2 className="w-4 h-4" aria-hidden="true" />
            打者基礎與進階數據排行榜 (OPS+ / wRC+ / WPA / RE24)
          </button>

          <button
            ref={(el) => {
              tabRefs.current.snapshots = el;
            }}
            type="button"
            role="tab"
            id="tab-snapshots"
            aria-selected={activeTab === 'snapshots'}
            tabIndex={activeTab === 'snapshots' ? 0 : -1}
            onClick={() => selectTab('snapshots')}
            className={`relative flex-none px-4 py-2 rounded-lg text-xs font-bold flex items-center gap-1.5 transition cursor-pointer ${
              activeTab === 'snapshots'
                ? "bg-emerald-600 text-white shadow-sm after:content-[''] after:absolute after:inset-x-2 after:bottom-0 after:border-b-2 after:border-current"
                : 'bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white border border-slate-200 dark:border-slate-800'
            }`}
          >
            <GitCompare className="w-4 h-4" aria-hidden="true" />
            A/B 實驗快照並排對照 ({snapshots.length})
          </button>
        </div>

        {/* Section 3 & 4: Result Panels (kept in DOM with hidden="until-found" for Find-in-Page) */}
        <div>
          <div
            ref={(el) => {
              panelRefs.current.standings = el;
            }}
            role="tabpanel"
            id="panel-standings"
            aria-labelledby="tab-standings"
            {...(activeTab !== 'standings'
              ? ({ hidden: 'until-found' } as unknown as React.HTMLAttributes<HTMLDivElement>)
              : {})}
          >
            {competitionMode === 'ranked100' ? (
              result && result.rankedSummary ? (
                <RankedStandingsView
                  result={result}
                  statScale={rankedStatScale}
                  onChangeStatScale={setRankedStatScale}
                />
              ) : (
                <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-8 text-center shadow-xs dark:shadow-lg space-y-3">
                  <Trophy className="w-10 h-10 text-indigo-500 mx-auto" aria-hidden="true" />
                  <h3 className="text-base font-bold text-slate-900 dark:text-white">
                    {isRunning
                      ? `正在背景執行 100 隊排名賽模擬 (${progress.completed}/${progress.total} 季)...`
                      : '尚未執行 100 隊排名賽模擬'}
                  </h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400 max-w-xl mx-auto">
                    將準備 99 支隱藏 Elo 呈常態分佈於 1200–1900（μ=1500, σ=130）的對手與您的主角隊（無隱藏 Elo），全聯盟開季顯示 Elo 統一為 1500，依目前顯示 Elo 相近配對（±40 天梯排位制）進行 100 季 × 每季 1,000 場對戰，並可切換換算 162 場 MLB 單季成績。
                  </p>
                  <button
                    type="button"
                    disabled={!canRunSimulation || isRunning}
                    onClick={handleRunClick}
                    className="px-5 py-2.5 rounded-lg bg-indigo-600 hover:bg-indigo-500 disabled:opacity-40 text-white text-xs font-bold cursor-pointer shadow-sm"
                  >
                    {isRunning ? '背景模擬運算中...' : '立即啟動 100 季排名賽模擬'}
                  </button>
                </div>
              )
            ) : competitionMode === 'headToHead' ? (
              result && result.headToHeadSummary ? (
                <HeadToHeadView result={result} />
              ) : (
                <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-8 text-center shadow-xs dark:shadow-lg space-y-3">
                  <Swords className="w-10 h-10 text-rose-500 mx-auto" aria-hidden="true" />
                  <h3 className="text-base font-bold text-slate-900 dark:text-white">
                    {isRunning
                      ? `正在背景執行兩隊 1v1 直接對戰模擬 (${progress.completed}/${progress.total} 季)...`
                      : '尚未執行兩隊 1v1 直接對戰模擬'}
                  </h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400 max-w-xl mx-auto">
                    可於上方分別配置 A 隊與 B 隊 1～9 棒打線，嚴格主客交替進行 {h2hSeasons} 季 × 每季 {h2hGamesPerSeason.toLocaleString()} 場正面交鋒，統計勝率、BO7 奪冠率、零和 Elo 軌跡與 18 位打者進階數據。
                  </p>
                  <button
                    type="button"
                    disabled={!canRunSimulation || isRunning}
                    onClick={handleRunClick}
                    className="px-5 py-2.5 rounded-lg bg-rose-600 hover:bg-rose-500 disabled:opacity-40 text-white text-xs font-bold cursor-pointer shadow-sm"
                  >
                    {isRunning ? '背景模擬運算中...' : `立即啟動 ${h2hSeasons} 季 1v1 對戰模擬`}
                  </button>
                </div>
              )
            ) : result ? (
              <StandingsView result={result} />
            ) : (
              <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-8 text-center shadow-xs dark:shadow-lg space-y-3">
                <Activity className="w-10 h-10 text-blue-500 mx-auto" aria-hidden="true" />
                <h3 className="text-base font-bold text-slate-900 dark:text-white">
                  {isRunning
                    ? `正在背景執行 30 隊 MLB 聯盟賽模擬 (${progress.completed}/${progress.total} 季)...`
                    : '尚未執行 30 隊 MLB 聯盟賽模擬'}
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400 max-w-xl mx-auto">
                  主角隊將與 29 支全能力 50 基準對照組球隊進行每季 162 場（全聯盟 2,430 場）例行賽，結算分區冠軍、外卡席次與完整賽伯計量學進階數據。
                </p>
                <button
                  type="button"
                  disabled={!canRunSimulation || isRunning}
                  onClick={handleRunClick}
                  className="px-5 py-2.5 rounded-lg bg-blue-600 hover:bg-blue-500 disabled:opacity-40 text-white text-xs font-bold cursor-pointer shadow-sm"
                >
                  {isRunning ? '背景模擬運算中...' : `立即啟動 ${mlbSeasons} 季蒙地卡羅模擬`}
                </button>
              </div>
            )}
          </div>

          <div
            ref={(el) => {
              panelRefs.current.leaderboard = el;
            }}
            role="tabpanel"
            id="panel-leaderboard"
            aria-labelledby="tab-leaderboard"
            {...(activeTab !== 'leaderboard'
              ? ({ hidden: 'until-found' } as unknown as React.HTMLAttributes<HTMLDivElement>)
              : {})}
          >
            {result ? (
              <LeaderboardView
                result={result}
                statScale={rankedStatScale}
                onChangeStatScale={setRankedStatScale}
              />
            ) : (
              <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-8 text-center shadow-xs dark:shadow-lg space-y-2">
                <BarChart2 className="w-9 h-9 text-slate-400 mx-auto" aria-hidden="true" />
                <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                  {isRunning
                    ? `正在模擬中 (${progress.completed}/${progress.total} 季)，完成後將顯示打者排行榜`
                    : '尚未產生模擬數據，請先啟動模擬'}
                </h3>
              </div>
            )}
          </div>

          <div
            ref={(el) => {
              panelRefs.current.snapshots = el;
            }}
            role="tabpanel"
            id="panel-snapshots"
            aria-labelledby="tab-snapshots"
            {...(activeTab !== 'snapshots'
              ? ({ hidden: 'until-found' } as unknown as React.HTMLAttributes<HTMLDivElement>)
              : {})}
          >
            <SnapshotCompare
              snapshots={snapshots}
              statScale={rankedStatScale}
              exportableCount={exportableCount}
              exportFeedback={exportFeedback}
              onRestoreSnapshot={handleRestoreSnapshot}
              onDeleteSnapshot={handleDeleteSnapshot}
              onCopyMarkdown={handleCopyMarkdown}
              onDownloadMarkdown={handleDownloadMarkdown}
            />
          </div>
        </div>
      </main>

      <footer className="border-t border-slate-200 dark:border-slate-900 py-4 text-center text-xs text-slate-500 dark:text-slate-500 bg-white/50 dark:bg-transparent">
        <div className="max-w-7xl mx-auto px-4 flex flex-col sm:flex-row items-center justify-between gap-2">
          <span className="flex items-center gap-1">
            <Layers className="w-3.5 h-3.5" aria-hidden="true" />
            Baseball Data Simulator — Pure Mathematical Sabermetrics & Monte Carlo Engine
          </span>
          <span className="font-mono">
            Mulberry32 Seeded PRNG · RE24 Matrix · WPA Win Expectancy
          </span>
        </div>
      </footer>
    </div>
  );
};

export default App;
