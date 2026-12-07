// Public interface of the skills module: the ONLY file others may import.
export { createSkillsController, type SkillsController } from './skills.controller';
export * from './skills.errors';
export { createSkillsHandlers } from './skills.handlers';
export { createSkillsRepository, type SkillsRepository } from './skills.repository';
export { createSkillsRoutes } from './skills.routes';
export { createSkillsService, type SkillsService } from './skills.service';
export { questionSkillTagsFrom } from './skills.sql';
