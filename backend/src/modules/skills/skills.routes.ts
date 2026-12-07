import type { FastifyPluginAsyncTypebox } from '@fastify/type-provider-typebox';
import type { SkillsController } from './skills.controller';
import * as s from './skills.schemas';

const read = { permission: 'training.read' } as const;
const manage = { permission: 'skill.manage' } as const;

export function createSkillsRoutes(deps: {
  skillsController: SkillsController;
}): FastifyPluginAsyncTypebox {
  const { skillsController: c } = deps;
  return async (app) => {
    app.get(
      '/me/programs/:programId/skills',
      { config: { authenticated: true }, schema: s.mySkillsSchema },
      c.mySkills,
    );
    app.get('/skills', { config: read, schema: s.listSchema }, c.list);
    app.post('/skills', { config: manage, schema: s.createSchema }, c.create);
    app.post('/skills/defaults', { config: manage, schema: s.defaultsSchema }, c.defaults);
    app.patch('/skills/:skillId', { config: manage, schema: s.patchSchema }, c.patch);
    app.get(
      '/training-programs/:programId/learners/:membershipId/skills',
      { config: read, schema: s.learnerSkillsSchema },
      c.learnerSkills,
    );
    app.get(
      '/training-batches/:batchId/skills',
      { config: read, schema: s.batchSkillsSchema },
      c.batchSkills,
    );
    app.get(
      '/training-batches/:batchId/weak-skills',
      { config: read, schema: s.weakSkillsSchema },
      c.weakSkills,
    );
    app.get('/skill-tags', { config: read, schema: s.getTagsSchema }, c.getTags);
    app.put('/skill-tags', { config: manage, schema: s.setTagsSchema }, c.setTags);
  };
}
