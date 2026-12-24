import type { Request, Response } from 'express';
import {
  REFRESH_TTL_SEC,
  type AppConfig,
} from '../config/app-config';

export const REFRESH_COOKIE = 'ytn_refresh';

export function setRefreshCookie(
  response: Response,
  token: string,
  config: AppConfig,
): void {
  appendCookie(response, serializeRefresh(token, config, REFRESH_TTL_SEC));
}

export function clearRefreshCookie(
  response: Response,
  config: AppConfig,
): void {
  appendCookie(response, serializeRefresh('', config, 0));
}

export function readRefreshCookie(request: Request): string | undefined {
  const header = request.headers.cookie;
  if (typeof header !== 'string' || header.length === 0) {
    return undefined;
  }
  const value = parseCookieHeader(header)[REFRESH_COOKIE];
  return value === undefined || value === '' ? undefined : value;
}

export function parseCookieHeader(header: string): Record<string, string> {
  const result: Record<string, string> = {};
  for (const part of header.split(';')) {
    const separator = part.indexOf('=');
    if (separator <= 0) {
      continue;
    }
    const key = part.slice(0, separator).trim();
    const value = part.slice(separator + 1).trim();
    if (key.length === 0 || result[key] !== undefined) {
      continue;
    }
    result[key] = value;
  }
  return result;
}

function serializeRefresh(
  token: string,
  config: AppConfig,
  maxAge: number,
): string {
  const parts = [
    `${REFRESH_COOKIE}=${token}`,
    `Max-Age=${maxAge}`,
    `Path=${config.cookiePath}`,
    'HttpOnly',
    'SameSite=Lax',
  ];
  if (config.cookieSecure) {
    parts.push('Secure');
  }
  return parts.join('; ');
}

function appendCookie(response: Response, value: string): void {
  const existing = response.getHeader('Set-Cookie');
  if (existing === undefined) {
    response.setHeader('Set-Cookie', value);
    return;
  }
  const list = Array.isArray(existing)
    ? existing.map(String)
    : [String(existing)];
  response.setHeader('Set-Cookie', [...list, value]);
}
