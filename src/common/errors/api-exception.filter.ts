import {
  ArgumentsHost,
  Catch,
  ExceptionFilter,
  HttpException,
} from '@nestjs/common';
import { ThrottlerException } from '@nestjs/throttler';
import type { Response } from 'express';

@Catch()
export class ApiExceptionFilter implements ExceptionFilter {
  catch(exception: unknown, host: ArgumentsHost): void {
    const response = host.switchToHttp().getResponse<Response>();

    if (isJsonBodyError(exception)) {
      response.status(400).json({
        error: {
          code: 'validation_error',
          message: 'Invalid request body',
          details: {},
        },
      });
      return;
    }

    if (exception instanceof ThrottlerException) {
      response.status(429).json({
        error: {
          code: 'rate_limited',
          message: 'Too many requests',
          details: {},
        },
      });
      return;
    }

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

function isJsonBodyError(exception: unknown): boolean {
  if (exception instanceof SyntaxError) {
    return true;
  }
  const type = (exception as { type?: string }).type;
  if (type === 'entity.parse.failed') {
    return true;
  }
  if (!(exception instanceof HttpException) || exception.getStatus() !== 400) {
    return false;
  }
  const payload = exception.getResponse();
  const text =
    typeof payload === 'string' ? payload : JSON.stringify(payload);
  return /unexpected token|in json at position|not valid json|entity\.parse\.failed|unexpected end of json/i.test(
    text,
  );
}

function stripStack(body: string | object): string | object {
  if (typeof body !== 'object' || body === null) {
    return body;
  }
  const clone = { ...(body as Record<string, unknown>) };
  delete clone.stack;
  return clone;
}
