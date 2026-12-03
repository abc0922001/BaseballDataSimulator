import type { DivisionId, LeagueId, ScheduleGame, TeamConfig } from './types.ts';
import { MLB_30_TEAMS_META, createLeagueTeams } from './constants.ts';

const LEAGUES: readonly LeagueId[] = ['AL', 'NL'];
const DIVISIONS: readonly DivisionId[] = ['East', 'Central', 'West'];

let cachedDefaultSchedule: ScheduleGame[] | null = null;
const chronologicalOrderCache = new WeakMap<ScheduleGame[], Int32Array>();

function isDefaultTeamLayout(teams?: TeamConfig[]): boolean {
  if (!teams) return true;
  if (teams.length !== MLB_30_TEAMS_META.length) return false;
  for (let i = 0; i < teams.length; i++) {
    const t = teams[i];
    const m = MLB_30_TEAMS_META[i];
    if (t.id !== m.id || t.league !== m.league || t.division !== m.division) {
      return false;
    }
  }
  return true;
}

function splitSeriesCounts(totalCount: number): number[] {
  if (totalCount === 7) return [4, 3];
  if (totalCount === 6) return [3, 3];
  if (totalCount === 4) return [2, 2];
  return [totalCount];
}

interface SeriesSlice {
  startIndex: number;
  count: number;
  awayIdx: number;
  homeIdx: number;
  orderIdx: number;
  targetProgress: number;
}

/**
 * Computes a deterministic, series-interleaved chronological index order for a 2,430-game schedule
 * so all 30 teams advance in sync across Intradivision, Intraleague, and Interleague series
 * without altering the underlying PRNG consumption order of simulateSeason.
 */
export function getChronologicalGameOrder(schedule: ScheduleGame[]): Int32Array {
  const cached = chronologicalOrderCache.get(schedule);
  if (cached) {
    return cached;
  }

  const teamIndexMap = new Map<string, number>();
  const getTeamIdx = (id: string): number => {
    let idx = teamIndexMap.get(id);
    if (idx === undefined) {
      idx = teamIndexMap.size;
      teamIndexMap.set(id, idx);
    }
    return idx;
  };

  const intradivSeries: SeriesSlice[] = [];
  const intralgSeries: SeriesSlice[] = [];
  const interlgSeries: SeriesSlice[] = [];
  let nextOrderIdx = 0;

  let i = 0;
  while (i < schedule.length) {
    const first = schedule[i];
    let runEnd = i + 1;
    while (
      runEnd < schedule.length &&
      schedule[runEnd].awayTeamId === first.awayTeamId &&
      schedule[runEnd].homeTeamId === first.homeTeamId &&
      schedule[runEnd].isIntradivision === first.isIntradivision &&
      schedule[runEnd].isIntraleague === first.isIntraleague
    ) {
      runEnd++;
    }

    const runLen = runEnd - i;
    const awayIdx = getTeamIdx(first.awayTeamId);
    const homeIdx = getTeamIdx(first.homeTeamId);
    const targetList = first.isIntradivision
      ? intradivSeries
      : first.isIntraleague
      ? intralgSeries
      : interlgSeries;

    let offset = i;
    for (const count of splitSeriesCounts(runLen)) {
      targetList.push({
        startIndex: offset,
        count,
        awayIdx,
        homeIdx,
        orderIdx: nextOrderIdx++,
        targetProgress: 0,
      });
      offset += count;
    }

    i = runEnd;
  }

  for (const list of [intradivSeries, intralgSeries, interlgSeries]) {
    const len = list.length;
    for (let idx = 0; idx < len; idx++) {
      list[idx].targetProgress = (idx + 0.5) / len;
    }
  }

  const allSeries = [...intradivSeries, ...intralgSeries, ...interlgSeries];
  allSeries.sort(
    (a, b) => a.targetProgress - b.targetProgress || a.orderIdx - b.orderIdx
  );

  const totalSeries = allSeries.length;
  const remaining = allSeries.slice();
  const teamCount = Math.max(1, teamIndexMap.size);
  const gamesPlayed = new Int32Array(teamCount);
  const lastOpponent = new Int32Array(teamCount).fill(-1);
  const order = new Int32Array(schedule.length);
  let writePos = 0;

  for (let step = 0; step < totalSeries; step++) {
    const progress = step / totalSeries;
    let bestPos = 0;
    let bestScore = Infinity;

    for (let idx = 0; idx < remaining.length; idx++) {
      const s = remaining[idx];
      const gpAway = gamesPlayed[s.awayIdx];
      const gpHome = gamesPlayed[s.homeIdx];
      const repeatPenalty =
        lastOpponent[s.awayIdx] === s.homeIdx || lastOpponent[s.homeIdx] === s.awayIdx
          ? 100
          : 0;
      const score =
        (gpAway + gpHome) * 12 +
        Math.abs(gpAway - gpHome) * 6 +
        repeatPenalty +
        Math.abs(s.targetProgress - progress) * 40;

      if (score < bestScore) {
        bestScore = score;
        bestPos = idx;
      }
    }

    const chosen = remaining[bestPos];
    remaining[bestPos] = remaining[remaining.length - 1];
    remaining.pop();

    gamesPlayed[chosen.awayIdx] += chosen.count;
    gamesPlayed[chosen.homeIdx] += chosen.count;
    lastOpponent[chosen.awayIdx] = chosen.homeIdx;
    lastOpponent[chosen.homeIdx] = chosen.awayIdx;

    for (let g = 0; g < chosen.count; g++) {
      order[writePos++] = chosen.startIndex + g;
    }
  }

  chronologicalOrderCache.set(schedule, order);
  return order;
}

/**
 * Generates a complete 2,430-game MLB-style 162-game schedule for 30 teams:
 * - Intradivision: 52 games (4 opponents * 13 games; 26 home, 26 away)
 * - Intraleague (other 2 divisions): 64 games (4 opponents * 7 games + 6 opponents * 6 games; 32 home, 32 away)
 * - Interleague: 46 games (1 rival * 4 games + 14 opponents * 3 games; 23 home, 23 away)
 * Total per team: 162 games (81 home, 81 away).
 */
export function generateMLBSchedule(teams?: TeamConfig[]): ScheduleGame[] {
  const useDefaultCache = isDefaultTeamLayout(teams);
  if (useDefaultCache && cachedDefaultSchedule) {
    return cachedDefaultSchedule;
  }

  const allTeams = teams ?? createLeagueTeams();
  const games: ScheduleGame[] = [];
  let nextGameId = 1;

  const addGames = (
    homeId: string,
    awayId: string,
    count: number,
    isIntradivision: boolean,
    isIntraleague: boolean
  ) => {
    for (let i = 0; i < count; i++) {
      games.push({
        gameId: nextGameId++,
        awayTeamId: awayId,
        homeTeamId: homeId,
        isIntradivision,
        isIntraleague,
      });
    }
  };

  // Group teams by league and division (5 teams per division, index 0..4)
  const byLeagueDiv = new Map<string, TeamConfig[]>();
  for (const lg of LEAGUES) {
    for (const div of DIVISIONS) {
      const key = `${lg}-${div}`;
      const divTeams = allTeams.filter((t) => t.league === lg && t.division === div);
      if (divTeams.length !== 5) {
        throw new Error(`Expected 5 teams in ${key}, found ${divTeams.length}`);
      }
      byLeagueDiv.set(key, divTeams);
    }
  }

  // 1. Intradivision games: 52 games per team (26 H, 26 A)
  // Directed cycle of length 5: for d in 1..2, team i hosts (i+d)%5 7 times and visits 6 times
  for (const lg of LEAGUES) {
    for (const div of DIVISIONS) {
      const divTeams = byLeagueDiv.get(`${lg}-${div}`)!;
      for (let i = 0; i < 5; i++) {
        for (const d of [1, 2]) {
          const j = (i + d) % 5;
          const teamI = divTeams[i].id;
          const teamJ = divTeams[j].id;
          // i hosts j 7 times, j hosts i 6 times -> 13 games between i and j
          addGames(teamI, teamJ, 7, true, true);
          addGames(teamJ, teamI, 6, true, true);
        }
      }
    }
  }

  // 2. Intraleague interdivision games: 64 games per team (32 H, 32 A)
  // Cycle of 3 divisions: East (0) -> Central (1) -> West (2) -> East (0)
  for (const lg of LEAGUES) {
    for (let dIdx = 0; dIdx < 3; dIdx++) {
      const divA = DIVISIONS[dIdx];
      const divB = DIVISIONS[(dIdx + 1) % 3];
      const teamsA = byLeagueDiv.get(`${lg}-${divA}`)!;
      const teamsB = byLeagueDiv.get(`${lg}-${divB}`)!;

      for (let i = 0; i < 5; i++) {
        for (let j = 0; j < 5; j++) {
          const diff = (j - i + 5) % 5;
          const idA = teamsA[i].id;
          const idB = teamsB[j].id;
          if (diff === 0 || diff === 1) {
            // 7-game series: A hosts 4, B hosts 3
            addGames(idA, idB, 4, false, true);
            addGames(idB, idA, 3, false, true);
          } else {
            // 6-game series: A hosts 3, B hosts 3
            addGames(idA, idB, 3, false, true);
            addGames(idB, idA, 3, false, true);
          }
        }
      }
    }
  }

  // 3. Interleague games: 46 games per team (23 H, 23 A)
  // Order AL 0..14 and NL 0..14 identically by division (East 0..4, Central 5..9, West 10..14)
  const alTeams: TeamConfig[] = [];
  const nlTeams: TeamConfig[] = [];
  for (const div of DIVISIONS) {
    alTeams.push(...byLeagueDiv.get(`AL-${div}`)!);
    nlTeams.push(...byLeagueDiv.get(`NL-${div}`)!);
  }

  for (let u = 0; u < 15; u++) {
    for (let v = 0; v < 15; v++) {
      const diff = (v - u + 15) % 15;
      const alId = alTeams[u].id;
      const nlId = nlTeams[v].id;
      if (diff === 0) {
        // Same-index interleague rival: 4 games (2 H, 2 A)
        addGames(alId, nlId, 2, false, false);
        addGames(nlId, alId, 2, false, false);
      } else if (diff >= 1 && diff <= 7) {
        // 3 games: AL hosts 2, NL hosts 1
        addGames(alId, nlId, 2, false, false);
        addGames(nlId, alId, 1, false, false);
      } else {
        // diff 8..14 -> 3 games: AL hosts 1, NL hosts 2
        addGames(alId, nlId, 1, false, false);
        addGames(nlId, alId, 2, false, false);
      }
    }
  }

  if (useDefaultCache) {
    cachedDefaultSchedule = games;
  }

  return games;
}
