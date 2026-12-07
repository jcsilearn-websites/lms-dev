// A worker process for test/resilience.rollups.test.ts (step 15 D): the REAL leaderboard / program-numbers job over the real pool, one
// scope per statement so that "half done" is a real state. The parent stops it with SIGKILL while it waits for a lock.
//   env: DATABASE_APP_URL, DB_SSL, ROLLUP = 'boards' | 'cohorts'
import { createDb } from '../../src/db/client';
import { createCohortsRepository, createCohortsService } from '../../src/modules/cohorts';
import { createRewardsRepository, createRewardsService } from '../../src/modules/rewards';

const env = process.env;
const db = createDb({
  url: env.DATABASE_APP_URL ?? '',
  ssl: (env.DB_SSL ?? 'off') as 'off',
  max: 2,
  applicationName: 'lms-kill-rollup',
});

if (env.ROLLUP === 'boards') {
  await createRewardsService({
    db,
    rewardsRepo: createRewardsRepository(),
    auditService: { recordIn: async () => {} },
    config: { boardBatch: 1 },
  }).refreshBoards();
} else {
  await createCohortsService({
    db,
    cohortsRepo: createCohortsRepository(),
    config: { batch: 1, maxAgeSeconds: 0 },
  }).refresh();
}
await db.close();
