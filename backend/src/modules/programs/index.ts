// Public interface of the programs module (training programs, stages, batches): the ONLY file others may import.
export { createProgramsController, type ProgramsController } from './programs.controller';
export * from './programs.errors';
export { createProgramsHandlers } from './programs.handlers';
export { createProgramsRepository, type ProgramsRepository } from './programs.repository';
export { createProgramsRoutes } from './programs.routes';
export { createProgramsService, type ProgramsService } from './programs.service';
