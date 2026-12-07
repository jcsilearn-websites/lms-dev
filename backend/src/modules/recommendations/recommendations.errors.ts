import { BadRequestError, NotFoundError } from '../../core/errors';

export class PlacementProgramNotFoundError extends NotFoundError {
  constructor() {
    super('program_not_found', 'This training program does not exist');
  }
}
export class NotAPlacementItemError extends BadRequestError {
  constructor() {
    super(
      'not_a_placement_item',
      'A placement test must be an assessment of a course that belongs to a stage of this program',
    );
  }
}
