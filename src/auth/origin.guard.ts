import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Inject,
  Injectable,
} from '@nestjs/common';
import type { Request } from 'express';
import { APP_CONFIG, type AppConfig } from '../config/app-config';

@Injectable()
export class OriginGuard implements CanActivate {
  constructor(@Inject(APP_CONFIG) private readonly config: AppConfig) {}

  canActivate(context: ExecutionContext): boolean {
    const request = context.switchToHttp().getRequest<Request>();
    const originHeader = request.headers.origin;
    if (typeof originHeader === 'string' && this.allowed(originHeader)) {
      return true;
    }
    if (originHeader === undefined || originHeader === '') {
      const referer = request.headers.referer;
      if (typeof referer === 'string') {
        try {
          const url = new URL(referer);
          const origin = `${url.protocol}//${url.host}`;
          if (this.allowed(origin)) {
            return true;
          }
        } catch {
          // Invalid Referer.
        }
      }
    }
    throw new ForbiddenException({
      error: {
        code: 'forbidden',
        message: 'Origin not allowed',
        details: {},
      },
    });
  }

  private allowed(origin: string): boolean {
    return this.config.allowedOrigins.includes(origin);
  }
}
