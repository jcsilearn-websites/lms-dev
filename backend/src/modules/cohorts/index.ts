// Public interface of the cohorts module (program and batch analytics): the ONLY file others may import.
export { type CohortsController, createCohortsController } from './cohorts.controller';
export * from './cohorts.errors';
export { createCohortsHandlers } from './cohorts.handlers';
export { type CohortsRepository, createCohortsRepository } from './cohorts.repository';
export { createCohortsRoutes } from './cohorts.routes';
export { type CohortsService, createCohortsService } from './cohorts.service';
