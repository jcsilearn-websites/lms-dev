import { type Static, Type } from '@sinclair/typebox';
import { AssessmentMeSchema } from './assessments';
import { AssignmentMeSchema } from './assignments';
import { ItemSchema } from './content';
import { MyProgressSchema } from './progress';
import { PlaybackSessionSchema } from './video';

/**
 * Everything the item page paints, in one answer (step 15 C, step 0): the item, the caller's progress and the data of the item's own view.
 * Each part is exactly what its own endpoint returns, and those endpoints stay. A part that does not apply (or that the caller may not have)
 * is ABSENT: the browser then asks its own endpoint, which says why.
 */
export const ItemPageSchema = Type.Object({
  item: ItemSchema,
  progress: MyProgressSchema,
  assignment: Type.Optional(AssignmentMeSchema),
  assessment: Type.Optional(AssessmentMeSchema),
  playback: Type.Optional(PlaybackSessionSchema),
});
export type ItemPage = Static<typeof ItemPageSchema>;
