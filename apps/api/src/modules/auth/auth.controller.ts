import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Req,
  Res,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import { loginSchema } from '@unitransfer/shared';
import { Request, Response } from 'express';
import {
  AuthenticatedUser,
  CurrentUser,
} from '../../common/decorators/current-user.decorator';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';
import { validateWithZod } from '../../common/utils/zod.util';
import { AuthService } from './auth.service';

@ApiTags('Authentification & Sessions')
@Controller('auth')
export class AuthController {
  constructor(private readonly authService: AuthService) {}

  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @Post('login')
  async login(
    @Body() body: unknown,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    const dto = validateWithZod(loginSchema, body);
    const result = await this.authService.login(
      dto.email,
      dto.password,
      dto.mfaCode,
      {
        ipAddress: req.ip,
        userAgent: req.headers['user-agent'],
      },
    );
    this.setAuthCookies(res, result.accessToken, result.refreshToken);
    return result;
  }

  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  @Post('refresh')
  async refresh(
    @Body('refreshToken') bodyToken: string | undefined,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    const raw = bodyToken || req.cookies?.ut_refresh_token || '';
    const result = await this.authService.refresh(raw, {
      ipAddress: req.ip,
      userAgent: req.headers['user-agent'],
    });
    this.setAuthCookies(res, result.accessToken, result.refreshToken);
    return result;
  }

  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard)
  @Post('logout')
  async logout(
    @CurrentUser() user: AuthenticatedUser,
    @Res({ passthrough: true }) res: Response,
  ) {
    const cookieOpts = this.getCookieBaseOptions();
    res.clearCookie('ut_access_token', { ...cookieOpts, sameSite: 'lax' });
    res.clearCookie('ut_refresh_token', { ...cookieOpts, sameSite: 'strict' });
    return this.authService.logout(user.id, user.sessionId);
  }

  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard)
  @Get('me')
  me(@CurrentUser() user: AuthenticatedUser) {
    return this.authService.getProfile(user.id);
  }

  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard)
  @Patch('profile')
  updateProfile(
    @CurrentUser() user: AuthenticatedUser,
    @Body() body: unknown,
  ) {
    return this.authService.updatePersonalProfile(user.id, body);
  }

  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard)
  @Post('change-password')
  changePassword(
    @CurrentUser() user: AuthenticatedUser,
    @Body() body: unknown,
  ) {
    return this.authService.changePassword(user.id, user.sessionId, body);
  }

  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard)
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  @Post('mfa/setup')
  setupMfa(@CurrentUser() user: AuthenticatedUser) {
    return this.authService.setupMfa(user.id);
  }

  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard)
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  @Post('mfa/enable')
  enableMfa(
    @CurrentUser() user: AuthenticatedUser,
    @Body('code') code: string,
  ) {
    return this.authService.enableMfa(user.id, code);
  }

  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard)
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  @Post('mfa/disable')
  disableMfa(
    @CurrentUser() user: AuthenticatedUser,
    @Body() body: { password: string; code: string },
  ) {
    return this.authService.disableMfa(user.id, body?.password, body?.code);
  }

  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard)
  @Get('sessions')
  listSessions(@CurrentUser() user: AuthenticatedUser) {
    return this.authService.listSessions(user.id, user.sessionId);
  }

  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard)
  @Delete('sessions/:id')
  revokeSession(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', ParseUUIDPipe) sessionId: string,
  ) {
    return this.authService.revokeSession(user.id, sessionId);
  }

  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard)
  @Post('sessions/revoke-others')
  revokeOthers(@CurrentUser() user: AuthenticatedUser) {
    return this.authService.revokeOtherSessions(user.id, user.sessionId);
  }

  private getCookieBaseOptions() {
    const isSecure =
      process.env.COOKIE_SECURE !== undefined
        ? process.env.COOKIE_SECURE === 'true'
        : process.env.NODE_ENV === 'production';
    return {
      httpOnly: true,
      secure: isSecure,
    };
  }

  private parseTtlToMs(raw: string | undefined, fallbackMs: number): number {
    const val = (raw || '').trim();
    const match = val.match(/^(\d+)(s|m|h|d)$/i);
    if (!match) return fallbackMs;
    const num = Number(match[1]);
    const unit = match[2].toLowerCase();
    const mult =
      unit === 's' ? 1000 : unit === 'm' ? 60_000 : unit === 'h' ? 3_600_000 : 86_400_000;
    return Math.max(60_000, num * mult);
  }

  private setAuthCookies(
    res: Response,
    accessToken: string,
    refreshToken: string,
  ) {
    const base = this.getCookieBaseOptions();
    const accessMaxAge = this.parseTtlToMs(
      process.env.JWT_ACCESS_TTL,
      15 * 60 * 1000,
    );
    const refreshDays = Number(process.env.JWT_REFRESH_TTL_DAYS || 7);
    res.cookie('ut_access_token', accessToken, {
      ...base,
      sameSite: 'lax',
      maxAge: accessMaxAge,
    });
    res.cookie('ut_refresh_token', refreshToken, {
      ...base,
      sameSite: 'strict',
      maxAge: refreshDays * 24 * 60 * 60 * 1000,
    });
  }
}
