// Public interface of the recordings module: the ONLY file others may import.
export { createRecordingsController, type RecordingsController } from './recordings.controller';
export * from './recordings.errors';
export { createRecordingsHandlers } from './recordings.handlers';
export { createRecordingsRepository, type RecordingsRepository } from './recordings.repository';
export { createRecordingsRoutes } from './recordings.routes';
export { createRecordingsService, type RecordingsService } from './recordings.service';
