import { Body, Controller, Post, UseGuards } from '@nestjs/common';
import { AuthService } from './auth.service';
import { OriginGuard } from './origin.guard';

@Controller('v1/auth')
export class AuthController {
  constructor(private readonly auth: AuthService) {}

  @Post('register')
  @UseGuards(OriginGuard)
  async register(
    @Body() body: { email?: unknown; password?: unknown },
  ): Promise<{ user: { id: string; email: string } }> {
    const user = await this.auth.register({
      email: body.email,
      password: body.password,
    });
    return { user };
  }
}
