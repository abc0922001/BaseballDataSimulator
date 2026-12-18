import {
  createOpponentBaselineLineup,
  runHeadToHeadSimulation,
} from '../engine/headToHeadMode.ts';
import { runMonteCarloSimulation } from '../engine/monteCarloRunner.ts';
import { runRankedSimulation } from '../engine/rankedMode.ts';
import type { SimulationWorkerRequest, SimulationWorkerResponse } from '../engine/types.ts';

self.onmessage = (event: MessageEvent<SimulationWorkerRequest>) => {
  const req = event.data;
  if (!req || req.type !== 'RUN_SIMULATION') return;

  try {
    const onProgress = (completedSeasons: number, totalSeasons: number) => {
      const progressMsg: SimulationWorkerResponse = {
        type: 'PROGRESS',
        completedSeasons,
        totalSeasons,
      };
      self.postMessage(progressMsg);
    };

    const result =
      req.competitionMode === 'ranked100'
        ? runRankedSimulation({
            userLineup: req.userLineup,
            seasons: req.seasons,
            seed: req.seed,
            gameRules: req.gameRules,
            rankedConfig: req.rankedConfig,
            onProgress,
          })
        : req.competitionMode === 'headToHead'
        ? runHeadToHeadSimulation({
            teamALineup: req.userLineup,
            teamBLineup: req.opponentLineup ?? createOpponentBaselineLineup(),
            teamAName: req.teamAName,
            teamBName: req.teamBName,
            seasons: req.seasons,
            gamesPerSeason: req.gamesPerSeason,
            seed: req.seed,
            gameRules: req.gameRules,
            onProgress,
          })
        : runMonteCarloSimulation({
            userLineup: req.userLineup,
            userTeamId: req.userTeamId ?? 'AL-E-1',
            seasons: req.seasons,
            seed: req.seed,
            gameRules: req.gameRules,
            onProgress,
          });

    const completeMsg: SimulationWorkerResponse = {
      type: 'COMPLETE',
      result,
    };
    self.postMessage(completeMsg);
  } catch (err) {
    const errorMsg: SimulationWorkerResponse = {
      type: 'ERROR',
      message: err instanceof Error ? err.message : String(err),
    };
    self.postMessage(errorMsg);
  }
};
