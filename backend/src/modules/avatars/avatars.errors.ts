import { BadRequestError, NotFoundError } from '../../core/errors';

export class AvatarInvalidError extends BadRequestError {
  constructor() {
    super(
      'avatar_invalid',
      'This image cannot be used as a profile photo. Choose a JPEG, PNG or WebP picture and crop it again.',
    );
  }
}

export class AvatarNotFoundError extends NotFoundError {
  constructor() {
    super('avatar_not_found', 'There is no photo');
  }
}
