import {
  ArgumentsHost,
  Catch,
  ExceptionFilter,
  HttpException,
} from '@nestjs/common';
import type { Response } from 'express';

@Catch()
export class ApiExceptionFilter implements ExceptionFilter {
  catch(exception: unknown, host: ArgumentsHost): void {
    const response = host.switchToHttp().getResponse<Response>();

    if (exception instanceof HttpException) {
      const status = exception.getStatus();
      if (status !== 500) {
        response.status(status).json(stripStack(exception.getResponse()));
        return;
      }
    }

    response.status(500).json({
      error: {
        code: 'internal_error',
        message: 'Internal server error',
        details: {},
      },
    });
  }
}

function stripStack(body: string | object): string | object {
  if (typeof body !== 'object' || body === null) {
    return body;
  }
  const clone = { ...(body as Record<string, unknown>) };
  delete clone.stack;
  return clone;
}
