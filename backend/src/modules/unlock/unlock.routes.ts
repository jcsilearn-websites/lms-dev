import type { FastifyPluginAsyncTypebox } from '@fastify/type-provider-typebox';
import type { UnlockController } from './unlock.controller';
import * as s from './unlock.schemas';

// `scope: 'offering'`: the hook needs a session, the service puts the access CTE into the same statement as the work.
const read = { permission: 'participant.read', scope: 'offering' } as const;
const edit = { permission: 'course.edit', scope: 'offering' } as const;
const override = { permission: 'unlock.override', scope: 'offering' } as const;

export function createUnlockRoutes(deps: {
  unlockController: UnlockController;
}): FastifyPluginAsyncTypebox {
  const { unlockController: c } = deps;
  return async (app) => {
    app.get(
      '/offerings/:id/unlock-rules',
      { config: read, schema: s.listRulesSchema },
      c.listRules,
    );
    app.post(
      '/offerings/:id/unlock-rules',
      { config: edit, schema: s.createRuleSchema },
      c.createRule,
    );
    app.delete(
      '/offerings/:id/unlock-rules/:ruleId',
      { config: edit, schema: s.deleteRuleSchema },
      c.deleteRule,
    );
    app.get(
      '/offerings/:id/unlock-overrides',
      { config: override, schema: s.listOverridesSchema },
      c.listOverrides,
    );
    app.post(
      '/offerings/:id/unlock-overrides',
      { config: override, schema: s.grantOverrideSchema },
      c.grantOverride,
    );
    app.delete(
      '/offerings/:id/unlock-overrides/:overrideId',
      { config: override, schema: s.revokeOverrideSchema },
      c.revokeOverride,
    );
  };
}
