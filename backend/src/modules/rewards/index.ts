// Public interface of the rewards module: the ONLY file others may import.
export { createRewardsController, type RewardsController } from './rewards.controller';
export * from './rewards.errors';
export { createRewardsHandlers } from './rewards.handlers';
export { createRewardsRepository, type RewardsRepository } from './rewards.repository';
export { createRewardsRoutes } from './rewards.routes';
export { createRewardsService, type RewardsService } from './rewards.service';
