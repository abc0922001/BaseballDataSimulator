import React from 'react';
import { Flame, Gamepad2, RotateCcw, Scale, ShieldAlert, Timer } from 'lucide-react';
import {
  DEFAULT_MLB_PRO_GAME_RULES,
  cloneGameRules,
} from '../engine/gameRules.ts';
import type { GameRuleMode, GameRulesConfig } from '../engine/types.ts';

interface GameRulesPanelProps {
  gameRules: GameRulesConfig;
  disabled?: boolean;
  onChangeGameRules: (next: GameRulesConfig) => void;
}

export const GameRulesPanel: React.FC<GameRulesPanelProps> = ({
  gameRules,
  disabled = false,
  onChangeGameRules,
}) => {
  const isGameMode = gameRules.mode === 'mlbProGame';

  const handleModeChange = (mode: GameRuleMode) => {
    const next = cloneGameRules(gameRules);
    next.mode = mode;
    if (mode === 'mlbProGame') {
      next.decider12th.guaranteeWalkOffAtTwoOuts = true;
    }
    onChangeGameRules(next);
  };

  const handleStartLeadChange = (raw: number) => {
    const startLead = Math.max(5, Math.min(15, Math.round(raw || 8)));
    const next = cloneGameRules(gameRules);
    next.blowoutCooling.startLead = startLead;
    if (next.blowoutCooling.fullLead < startLead) {
      next.blowoutCooling.fullLead = startLead;
    }
    onChangeGameRules(next);
  };

  const handleFullLeadChange = (raw: number) => {
    const fullLead = Math.max(
      gameRules.blowoutCooling.startLead,
      Math.min(18, Math.round(raw || 10))
    );
    const next = cloneGameRules(gameRules);
    next.blowoutCooling.fullLead = fullLead;
    onChangeGameRules(next);
  };

  const handleFloorPctChange = (rawPct: number) => {
    const pct = Math.max(5, Math.min(50, Math.round(rawPct || 15)));
    const next = cloneGameRules(gameRules);
    next.blowoutCooling.minOffenseMultiplier = pct / 100;
    onChangeGameRules(next);
  };

  const handleTwelfthBoostPctChange = (rawPct: number) => {
    const pct = Math.max(100, Math.min(250, Math.round(rawPct || 150)));
    const next = cloneGameRules(gameRules);
    next.decider12th.twelfthInningOffenseBoost = pct / 100;
    onChangeGameRules(next);
  };

  const handleToggleDisableSteals = () => {
    const next = cloneGameRules(gameRules);
    next.blowoutCooling.disableStealsWhenCooling =
      !next.blowoutCooling.disableStealsWhenCooling;
    onChangeGameRules(next);
  };

  const handleResetGameDefaults = () => {
    onChangeGameRules(cloneGameRules(DEFAULT_MLB_PRO_GAME_RULES));
  };

  const floorPct = Math.round(gameRules.blowoutCooling.minOffenseMultiplier * 100);
  const boostPct = Math.round(gameRules.decider12th.twelfthInningOffenseBoost * 100);

  return (
    <section
      aria-label="賽事規則引擎設定"
      className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 shadow-xs dark:shadow-lg transition-colors"
    >
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div>
          <h2 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2">
            <Scale className="w-4 h-4 text-indigo-500 dark:text-indigo-400" aria-hidden="true" />
            賽事規則引擎 (Game Ruleset)
          </h2>
          <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
            可切換「標準 MLB 規則」與「MLB 職業棒球遊戲規則」，搭配相同打線與 Seed 驗證數據是否出現異常壓縮
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={disabled}
            aria-pressed={!isGameMode}
            onClick={() => handleModeChange('standard')}
            className={`px-3.5 py-2 rounded-lg text-xs font-semibold transition flex items-center gap-1.5 cursor-pointer disabled:opacity-50 ${
              !isGameMode
                ? 'bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-900 shadow-xs'
                : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700'
            }`}
          >
            <Scale className="w-3.5 h-3.5" aria-hidden="true" />
            標準 MLB 規則 (Standard)
          </button>

          <button
            type="button"
            disabled={disabled}
            aria-pressed={isGameMode}
            onClick={() => handleModeChange('mlbProGame')}
            className={`px-3.5 py-2 rounded-lg text-xs font-semibold transition flex items-center gap-1.5 cursor-pointer disabled:opacity-50 ${
              isGameMode
                ? 'bg-amber-600 text-white shadow-sm'
                : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700'
            }`}
          >
            <Gamepad2 className="w-4 h-4" aria-hidden="true" />
            MLB 職業棒球遊戲規則 (12 局決勝 + 領先降溫)
          </button>
        </div>
      </div>

      {isGameMode && (
        <div className="mt-4 pt-4 border-t border-slate-200 dark:border-slate-800 space-y-3">
          {/* Concise Rule Chips & Actions */}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2 text-[11px]">
              <span className="px-2.5 py-1 rounded-md bg-amber-50 dark:bg-amber-950/60 text-amber-800 dark:text-amber-300 border border-amber-200 dark:border-amber-800/60 font-medium inline-flex items-center gap-1">
                <Timer className="w-3.5 h-3.5" aria-hidden="true" />
                最多 {gameRules.decider12th.maxInnings} 局無平手 · 12 局下 2 出局平手保底再見
              </span>
              <span className="px-2.5 py-1 rounded-md bg-rose-50 dark:bg-rose-950/60 text-rose-800 dark:text-rose-300 border border-rose-200 dark:border-rose-800/60 font-medium inline-flex items-center gap-1">
                <Flame className="w-3.5 h-3.5" aria-hidden="true" />
                全聯盟 30 隊一體適用 · 僅領先方降溫，落後方維持 100% 火力
              </span>
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={disabled}
                aria-pressed={gameRules.blowoutCooling.disableStealsWhenCooling}
                onClick={handleToggleDisableSteals}
                className={`px-2.5 py-1 rounded-md text-[11px] font-medium border flex items-center gap-1 cursor-pointer disabled:opacity-50 ${
                  gameRules.blowoutCooling.disableStealsWhenCooling
                    ? 'bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300 border-emerald-200 dark:border-emerald-700/60'
                    : 'bg-white dark:bg-slate-800 text-slate-600 dark:text-slate-400 border-slate-300 dark:border-slate-700'
                }`}
              >
                <ShieldAlert className="w-3 h-3" aria-hidden="true" />
                {gameRules.blowoutCooling.disableStealsWhenCooling
                  ? '降溫時停用盜壘：開啟'
                  : '降溫時停用盜壘：關閉'}
              </button>

              <button
                type="button"
                disabled={disabled}
                onClick={handleResetGameDefaults}
                className="px-2.5 py-1 rounded-md text-[11px] font-medium text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 flex items-center gap-1 cursor-pointer disabled:opacity-50"
              >
                <RotateCcw className="w-3 h-3" aria-hidden="true" />
                恢復預設遊戲參數
              </button>
            </div>
          </div>

          {/* 4-Column Parameter Grid */}
          <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-3">
            {/* 1. startLead */}
            <div className="bg-slate-50 dark:bg-slate-950/70 border border-slate-200 dark:border-slate-800 rounded-lg p-3">
              <div className="flex items-center justify-between text-xs mb-1.5">
                <label
                  htmlFor="rule-start-lead"
                  className="font-semibold text-slate-700 dark:text-slate-300"
                >
                  開始降溫分差
                </label>
                <span className="font-mono font-bold text-amber-600 dark:text-amber-400">
                  領先 ≥ {gameRules.blowoutCooling.startLead} 分
                </span>
              </div>
              <input
                id="rule-start-lead"
                type="range"
                min={5}
                max={15}
                step={1}
                disabled={disabled}
                value={gameRules.blowoutCooling.startLead}
                onChange={(e) => handleStartLeadChange(Number(e.target.value))}
                className="w-full h-1.5 bg-slate-200 dark:bg-slate-800 rounded-lg cursor-pointer accent-amber-500 disabled:opacity-50"
              />
              <div className="text-[10px] text-slate-500 dark:text-slate-400 mt-1">
                預設 8 分；未達門檻前維持 100% 火力
              </div>
            </div>

            {/* 2. fullLead */}
            <div className="bg-slate-50 dark:bg-slate-950/70 border border-slate-200 dark:border-slate-800 rounded-lg p-3">
              <div className="flex items-center justify-between text-xs mb-1.5">
                <label
                  htmlFor="rule-full-lead"
                  className="font-semibold text-slate-700 dark:text-slate-300"
                >
                  完全熄火分差
                </label>
                <span className="font-mono font-bold text-rose-600 dark:text-rose-400">
                  領先 ≥ {gameRules.blowoutCooling.fullLead} 分
                </span>
              </div>
              <input
                id="rule-full-lead"
                type="range"
                min={gameRules.blowoutCooling.startLead}
                max={18}
                step={1}
                disabled={disabled}
                value={gameRules.blowoutCooling.fullLead}
                onChange={(e) => handleFullLeadChange(Number(e.target.value))}
                className="w-full h-1.5 bg-slate-200 dark:bg-slate-800 rounded-lg cursor-pointer accent-rose-500 disabled:opacity-50"
              />
              <div className="text-[10px] text-slate-500 dark:text-slate-400 mt-1">
                預設 10 分；達此分差後降至最低殘留火力
              </div>
            </div>

            {/* 3. minOffenseMultiplier */}
            <div className="bg-slate-50 dark:bg-slate-950/70 border border-slate-200 dark:border-slate-800 rounded-lg p-3">
              <div className="flex items-center justify-between text-xs mb-1.5">
                <label
                  htmlFor="rule-floor-pct"
                  className="font-semibold text-slate-700 dark:text-slate-300"
                >
                  熄火殘留火力
                </label>
                <span className="font-mono font-bold text-rose-600 dark:text-rose-400">
                  {floorPct}% (降溫 -{100 - floorPct}%)
                </span>
              </div>
              <input
                id="rule-floor-pct"
                type="range"
                min={5}
                max={50}
                step={5}
                disabled={disabled}
                value={floorPct}
                onChange={(e) => handleFloorPctChange(Number(e.target.value))}
                className="w-full h-1.5 bg-slate-200 dark:bg-slate-800 rounded-lg cursor-pointer accent-rose-500 disabled:opacity-50"
              />
              <div className="text-[10px] text-slate-500 dark:text-slate-400 mt-1">
                預設 15%；基準 50 打者上壘率降至 ~.051
              </div>
            </div>

            {/* 4. twelfthInningOffenseBoost */}
            <div className="bg-slate-50 dark:bg-slate-950/70 border border-slate-200 dark:border-slate-800 rounded-lg p-3">
              <div className="flex items-center justify-between text-xs mb-1.5">
                <label
                  htmlFor="rule-12th-boost"
                  className="font-semibold text-slate-700 dark:text-slate-300"
                >
                  第 12 局劇本加成
                </label>
                <span className="font-mono font-bold text-indigo-600 dark:text-indigo-400">
                  {gameRules.decider12th.twelfthInningOffenseBoost.toFixed(2)}x
                </span>
              </div>
              <input
                id="rule-12th-boost"
                type="range"
                min={100}
                max={250}
                step={5}
                disabled={disabled}
                value={boostPct}
                onChange={(e) => handleTwelfthBoostPctChange(Number(e.target.value))}
                className="w-full h-1.5 bg-slate-200 dark:bg-slate-800 rounded-lg cursor-pointer accent-indigo-500 disabled:opacity-50"
              />
              <div className="text-[10px] text-slate-500 dark:text-slate-400 mt-1">
                預設 1.50x；2 出局仍平手時觸發保底上壘
              </div>
            </div>
          </div>
        </div>
      )}
    </section>
  );
};
