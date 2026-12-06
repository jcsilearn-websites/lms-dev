// Public interface of the unlock module (prerequisites, score gates, dates, overrides): the ONLY file others may import.

export { createUnlockController, type UnlockController } from './unlock.controller';
export * from './unlock.errors';
export { createUnlockRepository, type UnlockRepository } from './unlock.repository';
export { createUnlockRoutes } from './unlock.routes';
export { createUnlockService, type UnlockService } from './unlock.service';
