import type { ExecutionContext } from '@nestjs/common';

const WINDOW_MS = 15 * 60 * 1000;

function isPost(context: ExecutionContext, path: string): boolean {
  const request = context.switchToHttp().getRequest<{
    method?: string;
    path?: string;
    url?: string;
  }>();
  const current = request.path ?? request.url?.split('?')[0];
  return request.method === 'POST' && current === path;
}

export const AUTH_THROTTLERS = [
  {
    name: 'register',
    ttl: WINDOW_MS,
    limit: 5,
    skipIf: (context: ExecutionContext) => !isPost(context, '/v1/auth/register'),
  },
  {
    name: 'login',
    ttl: WINDOW_MS,
    limit: 10,
    skipIf: (context: ExecutionContext) => !isPost(context, '/v1/auth/login'),
  },
  {
    name: 'refresh',
    ttl: WINDOW_MS,
    limit: 30,
    skipIf: (context: ExecutionContext) => !isPost(context, '/v1/auth/refresh'),
  },
];
