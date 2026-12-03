export const INITIAL_ELO = 1500;
export const ELO_SCALE = 400;
export const ELO_K_FACTOR = 8;
export const ELO_MOV_BASE_DENOM = 4.5;
export const ELO_MOV_AUTOCORR = 0.004;
export const ELO_MOV_MIN_DENOM = 2.0;

export interface GameEloUpdateResult {
  awayExpected: number;
  movMultiplier: number;
  awayDelta: number;
  homeDelta: number;
  newAwayElo: number;
  newHomeElo: number;
}

/**
 * Computes the pre-game expected win probability for Team A against Team B.
 * Purely symmetric with no home-field Elo bonus.
 */
export function computeExpectedWinProb(ratingA: number, ratingB: number): number {
  return 1 / (1 + Math.pow(10, (ratingB - ratingA) / ELO_SCALE));
}

/**
 * Computes the Margin-of-Victory (MOV) multiplier calibrated for a ~4.5 R/G baseball environment,
 * including autocorrelation dampening to prevent strong teams from inflating ratings in blowouts.
 */
export function computeMovMultiplier(runMargin: number, winnerEloDiff: number): number {
  const absMargin = Math.abs(runMargin);
  const denom = Math.max(
    ELO_MOV_MIN_DENOM,
    ELO_MOV_BASE_DENOM + ELO_MOV_AUTOCORR * winnerEloDiff
  );
  return Math.pow(absMargin + 3, 0.8) / denom;
}

/**
 * Computes zero-sum post-game Elo updates for away and home teams.
 */
export function computeGameEloUpdate(
  awayElo: number,
  homeElo: number,
  awayRuns: number,
  homeRuns: number
): GameEloUpdateResult {
  const awayExpected = computeExpectedWinProb(awayElo, homeElo);

  if (awayRuns === homeRuns) {
    return {
      awayExpected,
      movMultiplier: 0,
      awayDelta: 0,
      homeDelta: 0,
      newAwayElo: awayElo,
      newHomeElo: homeElo,
    };
  }

  const awayWon = awayRuns > homeRuns;
  const actualAway = awayWon ? 1 : 0;
  const winnerEloDiff = awayWon ? awayElo - homeElo : homeElo - awayElo;
  const movMultiplier = computeMovMultiplier(awayRuns - homeRuns, winnerEloDiff);
  const awayDelta = ELO_K_FACTOR * movMultiplier * (actualAway - awayExpected);
  const homeDelta = -awayDelta;

  return {
    awayExpected,
    movMultiplier,
    awayDelta,
    homeDelta,
    newAwayElo: awayElo + awayDelta,
    newHomeElo: homeElo + homeDelta,
  };
}
