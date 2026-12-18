import React, { useMemo, useState } from 'react';
import { ArrowDown, ArrowUp, Filter, ListOrdered } from 'lucide-react';
import { getRankedScaleFactor } from '../engine/rankedMode.ts';
import type { BatterStats, MonteCarloResult, RankedStatScale } from '../engine/types.ts';

interface LeaderboardViewProps {
  result: MonteCarloResult;
  statScale?: RankedStatScale;
  onChangeStatScale?: (scale: RankedStatScale) => void;
}

type SortKey =
  | 'slot'
  | 'pa'
  | 'avg'
  | 'obp'
  | 'slg'
  | 'ops'
  | 'iso'
  | 'babip'
  | 'hr'
  | 'rbi'
  | 'r'
  | 'bb'
  | 'k'
  | 'sb'
  | 'cs'
  | 'gidp'
  | 'opsPlus'
  | 'woba'
  | 'wrcPlus'
  | 'war'
  | 'wpa'
  | 're24';

type ScopeMode = 'user' | 'top50' | 'all270';
type H2HScopeMode = 'both' | 'teamA' | 'teamB';

const COLUMNS: readonly {
  key: SortKey;
  label: string;
  title: string;
  highlight?: boolean;
}[] = [
  { key: 'slot', label: '棒次', title: '打序棒次 (1~9)' },
  { key: 'pa', label: 'PA', title: '打席數 (Plate Appearances)' },
  { key: 'avg', label: 'AVG', title: '打擊率 (Batting Average)' },
  { key: 'obp', label: 'OBP', title: '上壘率 (On-Base Percentage)' },
  { key: 'slg', label: 'SLG', title: '長打率 (Slugging Percentage)' },
  { key: 'ops', label: 'OPS', title: '整體攻擊指數 (OBP + SLG)', highlight: true },
  { key: 'iso', label: 'ISO', title: '純長打率 (SLG - AVG)' },
  { key: 'babip', label: 'BABIP', title: '場內擊球安打率' },
  { key: 'hr', label: 'HR', title: '全壘打 (Home Runs)' },
  { key: 'rbi', label: 'RBI', title: '打點 (Runs Batted In)' },
  { key: 'r', label: 'R', title: '得分 (Runs Scored)' },
  { key: 'bb', label: 'BB', title: '四壞保送 (Walks)' },
  { key: 'k', label: 'K', title: '三振 (Strikeouts)' },
  { key: 'sb', label: 'SB', title: '盜壘成功 (Stolen Bases)' },
  { key: 'cs', label: 'CS', title: '盜壘失敗 (Caught Stealing)' },
  { key: 'gidp', label: 'GIDP', title: '雙殺打 (Grounded Into Double Play)' },
  { key: 'opsPlus', label: 'OPS+', title: '標準化 OPS (聯盟平均 = 100)', highlight: true },
  { key: 'woba', label: 'wOBA', title: '加權上壘率 (Weighted On-Base Average)' },
  { key: 'wrcPlus', label: 'wRC+', title: '加權得分創造值+ (聯盟平均 = 100)', highlight: true },
  { key: 'war', label: 'WAR', title: '勝場貢獻值 (Wins Above Replacement)', highlight: true },
  { key: 'wpa', label: 'WPA', title: '勝率貢獻值 (Win Probability Added)', highlight: true },
  { key: 're24', label: 'RE24', title: '24 狀態期望得分貢獻值', highlight: true },
];

export const LeaderboardView: React.FC<LeaderboardViewProps> = ({
  result,
  statScale = 'raw1000',
  onChangeStatScale,
}) => {
  const isRanked = result.competitionMode === 'ranked100';
  const isHeadToHead = result.competitionMode === 'headToHead';
  const gamesPerSeason = result.gamesPerSeason ?? 1000;
  const scaleFactor = isRanked ? getRankedScaleFactor(statScale, gamesPerSeason) : 1;

  const [scope, setScope] = useState<ScopeMode>('user');
  const [h2hScope, setH2hScope] = useState<H2HScopeMode>('both');
  const effectiveScope: ScopeMode = isRanked ? 'user' : scope;
  const [sortKey, setSortKey] = useState<SortKey>('slot');
  const [sortAsc, setSortAsc] = useState<boolean>(true);
  const [sortAnnouncement, setSortAnnouncement] = useState<string>('');

  const runWithOptionalViewTransition = (nextScope: ScopeMode, update: () => void) => {
    const doc = document as Document & { startViewTransition?: (cb: () => void) => void };
    if (nextScope !== 'all270' && typeof doc.startViewTransition === 'function') {
      doc.startViewTransition(update);
    } else {
      update();
    }
  };

  const getRowCountForScope = (targetScope: ScopeMode): number => {
    if (targetScope === 'user') return result.userBatters.length;
    if (targetScope === 'top50') return Math.min(50, result.allBatters.length);
    return result.allBatters.length;
  };

  const handleSortClick = (key: SortKey) => {
    const nextAsc = sortKey === key ? !sortAsc : key === 'slot';
    const colLabel = COLUMNS.find((c) => c.key === key)?.label ?? key;
    const count = getRowCountForScope(scope);

    runWithOptionalViewTransition(scope, () => {
      if (sortKey === key) {
        setSortAsc(!sortAsc);
      } else {
        setSortKey(key);
        setSortAsc(key === 'slot');
      }
      setSortAnnouncement(
        `已依 ${colLabel} ${nextAsc ? '升冪' : '降冪'}排序，共 ${count} 位打者`
      );
    });
  };

  const rows = useMemo(() => {
    let baseList: BatterStats[];
    if (isHeadToHead) {
      if (h2hScope === 'teamA') {
        baseList = [...result.userBatters];
      } else if (h2hScope === 'teamB') {
        baseList = result.allBatters.filter((b) => !b.isUserTeam);
      } else {
        baseList = [...result.allBatters];
      }
    } else {
      baseList =
        effectiveScope === 'user' ? [...result.userBatters] : [...result.allBatters];
    }

    baseList.sort((a, b) => {
      const valA = a[sortKey];
      const valB = b[sortKey];
      if (valA === valB) return a.slot - b.slot;
      return sortAsc ? valA - valB : valB - valA;
    });

    if (!isHeadToHead && effectiveScope === 'top50') {
      return baseList.slice(0, 50);
    }
    return baseList;
  }, [result, isHeadToHead, h2hScope, effectiveScope, sortKey, sortAsc]);

  const formatStat = (b: BatterStats, key: SortKey): string => {
    switch (key) {
      case 'slot':
        return `#${b.slot}`;
      case 'pa':
      case 'rbi':
      case 'r':
      case 'bb':
      case 'k':
        return (b[key] * scaleFactor).toFixed(0);
      case 'hr':
      case 'sb':
      case 'cs':
      case 'gidp':
      case 'war':
      case 're24':
        return (b[key] * scaleFactor).toFixed(1);
      case 'opsPlus':
      case 'wrcPlus':
        return b[key].toFixed(0);
      case 'wpa': {
        const scaledWpa = b.wpa * scaleFactor;
        return (scaledWpa >= 0 ? '+' : '') + scaledWpa.toFixed(2);
      }
      case 'avg':
      case 'obp':
      case 'slg':
      case 'ops':
      case 'iso':
      case 'babip':
      case 'woba':
        return b[key].toFixed(3).replace(/^0/, '');
    }
  };

  return (
    <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 shadow-xs dark:shadow-lg transition-colors">
      {/* Header & Filter Bar */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 mb-3 border-b border-slate-200 dark:border-slate-800">
        <div className="flex items-center gap-2">
          <ListOrdered className="w-5 h-5 text-blue-600 dark:text-blue-400" aria-hidden="true" />
          <div>
            <h2 className="text-base font-bold text-slate-900 dark:text-white">
              打者基礎與進階數據排行榜 (Sabermetrics Leaderboard)
            </h2>
            <p className="text-[11px] text-slate-500 dark:text-slate-400">
              {isRanked
                ? `點擊任一欄位表頭即可切換升降冪排序（目前顯示：${
                    statScale === 'per162'
                      ? '換算 162 場 MLB 單季平均產量'
                      : `單季 ${gamesPerSeason.toLocaleString()} 場平均產量`
                  }）`
                : isHeadToHead
                ? `點擊任一欄位表頭即可切換升降冪排序（兩隊 1v1 單季 ${gamesPerSeason.toLocaleString()} 場平均產量）`
                : '點擊任一欄位表頭即可切換升降冪排序（所有計數為單季 162 場平均產量）'}
            </p>
          </div>
        </div>

        {/* Scope Selector / Ranked Scale Switcher */}
        {isRanked ? (
          onChangeStatScale && (
            <div className="flex items-center gap-1.5 bg-slate-100 dark:bg-slate-950 p-1 rounded-lg border border-slate-200 dark:border-slate-800">
              <button
                type="button"
                aria-pressed={statScale === 'raw1000'}
                onClick={() => onChangeStatScale('raw1000')}
                className={`px-2.5 py-1 rounded text-xs font-semibold transition cursor-pointer ${
                  statScale === 'raw1000'
                    ? 'bg-blue-600 text-white shadow-xs'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                }`}
              >
                {gamesPerSeason.toLocaleString()} 場原始產量
              </button>
              <button
                type="button"
                aria-pressed={statScale === 'per162'}
                onClick={() => onChangeStatScale('per162')}
                className={`px-2.5 py-1 rounded text-xs font-semibold transition cursor-pointer ${
                  statScale === 'per162'
                    ? 'bg-emerald-600 text-white shadow-xs'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                }`}
              >
                換算 162 場產量
              </button>
            </div>
          )
        ) : isHeadToHead ? (
          <div className="flex items-center gap-1.5 bg-slate-100 dark:bg-slate-950 p-1 rounded-lg border border-slate-200 dark:border-slate-800">
            <Filter className="w-3.5 h-3.5 text-slate-500 dark:text-slate-400 ml-1.5" aria-hidden="true" />
            <button
              type="button"
              onClick={() => setH2hScope('both')}
              className={`px-2.5 py-1 rounded text-xs font-semibold transition cursor-pointer ${
                h2hScope === 'both'
                  ? 'bg-indigo-600 text-white shadow-xs'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
              }`}
            >
              兩隊全部 18 人
            </button>
            <button
              type="button"
              onClick={() => setH2hScope('teamA')}
              className={`px-2.5 py-1 rounded text-xs font-semibold transition cursor-pointer ${
                h2hScope === 'teamA'
                  ? 'bg-blue-600 text-white shadow-xs'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
              }`}
            >
              僅 A 隊 1～9 棒
            </button>
            <button
              type="button"
              onClick={() => setH2hScope('teamB')}
              className={`px-2.5 py-1 rounded text-xs font-semibold transition cursor-pointer ${
                h2hScope === 'teamB'
                  ? 'bg-rose-600 text-white shadow-xs'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
              }`}
            >
              僅 B 隊 1～9 棒
            </button>
          </div>
        ) : (
          <div className="flex items-center gap-1.5 bg-slate-100 dark:bg-slate-950 p-1 rounded-lg border border-slate-200 dark:border-slate-800">
            <Filter className="w-3.5 h-3.5 text-slate-500 dark:text-slate-400 ml-1.5" aria-hidden="true" />
            <button
              type="button"
              onClick={() => {
                runWithOptionalViewTransition('user', () => {
                  setScope('user');
                  setSortKey('slot');
                  setSortAsc(true);
                  setSortAnnouncement('已切換為僅主角隊 1～9 棒，依棒次升冪排序');
                });
              }}
              className={`px-2.5 py-1 rounded text-xs font-semibold transition cursor-pointer ${
                effectiveScope === 'user'
                  ? 'bg-blue-600 text-white shadow-xs'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
              }`}
            >
              僅主角隊 1～9 棒
            </button>
            <button
              type="button"
              onClick={() => {
                const nextKey = sortKey === 'slot' ? 'wrcPlus' : sortKey;
                const nextAsc = sortKey === 'slot' ? false : sortAsc;
                runWithOptionalViewTransition('top50', () => {
                  setScope('top50');
                  if (sortKey === 'slot') {
                    setSortKey('wrcPlus');
                    setSortAsc(false);
                  }
                  setSortAnnouncement(
                    `已切換為全聯盟 Top 50，依 ${COLUMNS.find((c) => c.key === nextKey)?.label ?? nextKey} ${nextAsc ? '升冪' : '降冪'}排序`
                  );
                });
              }}
              className={`px-2.5 py-1 rounded text-xs font-semibold transition cursor-pointer ${
                effectiveScope === 'top50'
                  ? 'bg-blue-600 text-white shadow-xs'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
              }`}
            >
              全聯盟 Top 50
            </button>
            <button
              type="button"
              onClick={() => {
                const nextKey = sortKey === 'slot' ? 'wrcPlus' : sortKey;
                const nextAsc = sortKey === 'slot' ? false : sortAsc;
                setScope('all270');
                if (sortKey === 'slot') {
                  setSortKey('wrcPlus');
                  setSortAsc(false);
                }
                setSortAnnouncement(
                  `已切換為全聯盟 270 人，依 ${COLUMNS.find((c) => c.key === nextKey)?.label ?? nextKey} ${nextAsc ? '升冪' : '降冪'}排序`
                );
              }}
              className={`px-2.5 py-1 rounded text-xs font-semibold transition cursor-pointer ${
                effectiveScope === 'all270'
                  ? 'bg-blue-600 text-white shadow-xs'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
              }`}
            >
              全聯盟 270 人
            </button>
          </div>
        )}
      </div>

      <p role="status" className="visually-hidden">
        {sortAnnouncement}
      </p>

      {/* Table */}
      <div
        tabIndex={0}
        role="region"
        aria-labelledby="leaderboard-table-caption"
        className="overflow-x-auto"
      >
        <table className="w-full text-left border-collapse font-mono text-xs">
          <caption id="leaderboard-table-caption" className="visually-hidden">
            打者基礎與進階數據排行榜
          </caption>
          <thead>
            <tr className="border-b border-slate-200 dark:border-slate-800 text-[11px] text-slate-500 dark:text-slate-400 select-none">
              <th scope="col" className="py-2 px-2 w-10 text-center">
                排名
              </th>
              <th
                scope="col"
                className="py-2 px-2 min-w-[140px] sticky left-0 z-10 bg-white dark:bg-slate-900"
              >
                打者 (球隊)
              </th>
              <th scope="col" className="py-2 px-2 text-center">
                能力 (C/P/S/E)
              </th>
              {COLUMNS.map((col) => {
                const isActive = sortKey === col.key;
                return (
                  <th
                    key={col.key}
                    scope="col"
                    aria-sort={isActive ? (sortAsc ? 'ascending' : 'descending') : undefined}
                    className={`p-0 text-right transition ${
                      isActive
                        ? 'text-blue-600 dark:text-blue-400 font-bold bg-slate-100 dark:bg-slate-800/60'
                        : col.highlight
                        ? 'text-slate-700 dark:text-slate-200'
                        : ''
                    }`}
                  >
                    <button
                      type="button"
                      title={col.title}
                      onClick={() => handleSortClick(col.key)}
                      className="w-full min-h-6 py-2 px-2 inline-flex items-center justify-end gap-0.5 cursor-pointer hover:text-slate-900 dark:hover:text-white focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-blue-500"
                    >
                      <span>{col.label}</span>
                      {isActive &&
                        (sortAsc ? (
                          <ArrowUp className="w-3 h-3" aria-hidden="true" />
                        ) : (
                          <ArrowDown className="w-3 h-3" aria-hidden="true" />
                        ))}
                    </button>
                  </th>
                );
              })}
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100 dark:divide-slate-800/50">
            {rows.map((b, idx) => (
              <tr
                key={b.playerId}
                className={`${scope !== 'all270' ? 'vt-row ' : ''}${
                  b.isUserTeam
                    ? 'bg-blue-50 hover:bg-blue-100 dark:bg-slate-900 dark:hover:bg-slate-800 text-slate-900 dark:text-slate-100'
                    : 'bg-white hover:bg-slate-50 dark:bg-slate-900 dark:hover:bg-slate-800/70 text-slate-700 dark:text-slate-300'
                }`}
              >
                <td className="py-2 px-2 text-center text-slate-400 dark:text-slate-500">{idx + 1}</td>
                <th
                  scope="row"
                  className={`py-2 px-2 font-sans text-left font-normal sticky left-0 z-10 ${
                    b.isUserTeam
                      ? 'bg-blue-50 dark:bg-slate-900'
                      : 'bg-white dark:bg-slate-900'
                  }`}
                >
                  <div className="flex items-center gap-1.5">
                    <span className="font-semibold text-slate-900 dark:text-white">{b.playerName}</span>
                    <span
                      className={`text-[10px] font-mono px-1.5 py-0.2 rounded ${
                        b.isUserTeam
                          ? 'bg-blue-100 text-blue-700 border border-blue-200 dark:bg-blue-600/30 dark:text-blue-300 dark:border-blue-500/40'
                          : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-400'
                      }`}
                    >
                      {b.teamAbbrev}
                    </span>
                  </div>
                </th>
                <td className="py-2 px-2 text-center text-[11px] text-slate-500 dark:text-slate-400">
                  {b.attributes.contact}/{b.attributes.power}/{b.attributes.speed}/
                  {b.attributes.eye}
                </td>
                {COLUMNS.map((col) => {
                  const isActive = sortKey === col.key;
                  const valStr = formatStat(b, col.key);
                  let colorClass = '';
                  if (col.key === 'war') {
                    const scaledWar = b.war * scaleFactor;
                    colorClass =
                      scaledWar >= 5.0
                        ? 'text-amber-600 dark:text-amber-400 font-bold'
                        : scaledWar >= 2.0
                        ? 'text-emerald-600 dark:text-emerald-400 font-semibold'
                        : scaledWar < 0
                        ? 'text-rose-600 dark:text-rose-400'
                        : 'text-slate-700 dark:text-slate-200';
                  } else if (col.key === 'opsPlus' || col.key === 'wrcPlus') {
                    colorClass =
                      b[col.key] >= 120
                        ? 'text-amber-600 dark:text-amber-400 font-bold'
                        : b[col.key] <= 85
                        ? 'text-rose-600 dark:text-rose-400'
                        : 'text-slate-700 dark:text-slate-200';
                  } else if (col.key === 'wpa' || col.key === 're24') {
                    const scaledVal = b[col.key] * scaleFactor;
                    colorClass =
                      scaledVal > 0.5
                        ? 'text-emerald-600 dark:text-emerald-400 font-semibold'
                        : scaledVal < -0.5
                        ? 'text-rose-600 dark:text-rose-400'
                        : 'text-slate-600 dark:text-slate-300';
                  } else if (col.highlight) {
                    colorClass = 'text-blue-600 dark:text-blue-300 font-semibold';
                  }

                  return (
                    <td
                      key={col.key}
                      className={`py-2 px-2 text-right ${colorClass} ${
                        isActive ? 'bg-slate-100/60 dark:bg-slate-800/35' : ''
                      }`}
                    >
                      {valStr}
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
};
