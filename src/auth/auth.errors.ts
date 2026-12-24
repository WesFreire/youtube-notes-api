import {
  BadRequestException,
  UnauthorizedException,
} from '@nestjs/common';

export function validationError(
  fields: Record<string, string>,
): BadRequestException {
  return new BadRequestException({
    error: {
      code: 'validation_error',
      message: 'Invalid request body',
      details: { fields },
    },
  });
}

export function unauthenticated(): UnauthorizedException {
  return new UnauthorizedException({
    error: {
      code: 'unauthenticated',
      message: 'Authentication required',
      details: {},
    },
  });
}

export function invalidCredentials(): UnauthorizedException {
  return new UnauthorizedException({
    error: {
      code: 'invalid_credentials',
      message: 'Invalid email or password',
      details: {},
    },
  });
}
