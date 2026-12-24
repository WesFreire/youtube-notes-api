import {
  Body,
  Controller,
  Get,
  HttpCode,
  Inject,
  Post,
  Req,
  Res,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiCookieAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { ThrottlerGuard } from '@nestjs/throttler';
import type { Request, Response } from 'express';
import { ACCESS_TTL_SEC, APP_CONFIG, type AppConfig } from '../config/app-config';
import { AuthService } from './auth.service';
import type { PublicUser } from './auth.types';
import {
  clearRefreshCookie,
  readRefreshCookie,
  setRefreshCookie,
} from './cookies';
import { CurrentUser } from './current-user';
import { JwtAuthGuard } from './jwt.auth.guard';
import { OriginGuard } from './origin.guard';

type TokenBody = {
  user: PublicUser;
  access_token: string;
  token_type: 'bearer';
  expires_in: number;
};

@ApiTags('auth')
@Controller('v1/auth')
export class AuthController {
  constructor(
    private readonly auth: AuthService,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
  ) {}

  @Post('register')
  @ApiOperation({ summary: 'Register with email and password' })
  @UseGuards(OriginGuard, ThrottlerGuard)
  async register(
    @Body() body: { email?: unknown; password?: unknown },
  ): Promise<{ user: PublicUser }> {
    const user = await this.auth.register({
      email: body.email,
      password: body.password,
    });
    return { user };
  }

  @Post('login')
  @HttpCode(200)
  @ApiOperation({ summary: 'Log in and set the HttpOnly ytn_refresh cookie' })
  @UseGuards(OriginGuard, ThrottlerGuard)
  async login(
    @Body() body: { email?: unknown; password?: unknown },
    @Res({ passthrough: true }) response: Response,
  ): Promise<TokenBody> {
    const result = await this.auth.login({
      email: body.email,
      password: body.password,
    });
    setRefreshCookie(response, result.rawRefresh, this.config);
    return tokenBody(result.user, result.access_token);
  }

  @Post('refresh')
  @HttpCode(200)
  @ApiCookieAuth('ytn_refresh')
  @ApiOperation({
    summary: 'Rotate the refresh session',
    description:
      'Reads the HttpOnly ytn_refresh cookie and, on success, sets Set-Cookie ytn_refresh with Path=/backend; HttpOnly; SameSite=Lax (Secure in production).',
  })
  @UseGuards(OriginGuard, ThrottlerGuard)
  refresh(
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
  ): TokenBody {
    const result = this.auth.refresh(readRefreshCookie(request));
    if (result.rotate) {
      setRefreshCookie(response, result.rawRefresh, this.config);
    }
    return tokenBody(result.user, result.access_token);
  }

  @Post('logout')
  @HttpCode(204)
  @ApiOperation({ summary: 'Revoke the current refresh session' })
  @UseGuards(OriginGuard)
  logout(
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
  ): void {
    this.auth.logout(readRefreshCookie(request));
    clearRefreshCookie(response, this.config);
  }

  @Post('logout-all')
  @HttpCode(204)
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Revoke every session for the authenticated user' })
  @UseGuards(OriginGuard, JwtAuthGuard)
  logoutAll(
    @CurrentUser() user: PublicUser,
    @Res({ passthrough: true }) response: Response,
  ): void {
    this.auth.logoutAll(user.id);
    clearRefreshCookie(response, this.config);
  }

  @Get('me')
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Return the authenticated user' })
  @UseGuards(JwtAuthGuard)
  me(@CurrentUser() user: PublicUser): { user: PublicUser } {
    return { user: this.auth.me(user.id) };
  }
}

function tokenBody(user: PublicUser, access_token: string): TokenBody {
  return {
    user,
    access_token,
    token_type: 'bearer',
    expires_in: ACCESS_TTL_SEC,
  };
}
