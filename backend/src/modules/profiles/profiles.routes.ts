import type { FastifyPluginAsyncTypebox } from '@fastify/type-provider-typebox';
import type { ProfilesController } from './profiles.controller';
import {
  getProfileRouteSchema,
  memberCardRouteSchema,
  moveManyRouteSchema,
  moveOneRouteSchema,
  ownProfileFullRouteSchema,
  ownProfileRouteSchema,
  participantCardRouteSchema,
  updateOwnDetailsRouteSchema,
  updateProfileRouteSchema,
} from './profiles.schemas';

// URL + method + TypeBox schemas + route declaration only; no logic.
export function createProfilesRoutes(deps: {
  profilesController: ProfilesController;
}): FastifyPluginAsyncTypebox {
  const { profilesController: c } = deps;
  return async (app) => {
    app.get(
      '/members/:userId/profile',
      { config: { permission: 'profile.manage' }, schema: getProfileRouteSchema },
      c.get,
    );
    app.patch(
      '/members/:userId/profile',
      { config: { permission: 'profile.manage' }, schema: updateProfileRouteSchema },
      c.update,
    );
    app.post(
      '/members/:userId/profile/section',
      { config: { permission: 'profile.manage' }, schema: moveOneRouteSchema },
      c.moveOne,
    );
    app.post(
      '/sections/move',
      { config: { permission: 'profile.manage' }, schema: moveManyRouteSchema },
      c.moveMany,
    );
    app.get(
      '/me/profile',
      { config: { permission: 'profile.read_own' }, schema: ownProfileRouteSchema },
      c.getOwn,
    );
    app.get(
      '/me/profile/details',
      { config: { permission: 'profile.read_own' }, schema: ownProfileFullRouteSchema },
      c.getOwnFull,
    );
    app.patch(
      '/me/profile/details',
      { config: { permission: 'profile.read_own' }, schema: updateOwnDetailsRouteSchema },
      c.updateOwnDetails,
    );
    app.get(
      '/members/:userId/profile/card',
      { config: { permission: 'profile.manage' }, schema: memberCardRouteSchema },
      c.memberCard,
    );
    app.get(
      '/offerings/:id/participants/:userId/profile',
      {
        config: { permission: 'profile.read_participant', scope: 'offering' },
        schema: participantCardRouteSchema,
      },
      c.participantCard,
    );
  };
}
