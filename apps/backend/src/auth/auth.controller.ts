import {
  Controller,
  Get,
  Post,
  Body,
  Req,
  Res,
  UseGuards,
  UnauthorizedException,
  ForbiddenException,
} from '@nestjs/common';
import { FastifyReply, FastifyRequest } from 'fastify';
import { AuthService } from './auth.service';
import { JwtAuthGuard } from '../common/guards/jwt-auth.guard';
import { Throttle } from '@nestjs/throttler';
import { CurrentUser } from '../common/decorators/current-user.decorator';
import { AllowGlobalBranchAccess } from '../common/decorators/allow-global-branch-access.decorator';
import type { JwtPayload } from './interfaces/jwt-payload.interface';
import {
  LoginDto,
  VerifyMfaDto,
  ConfirmMfaSetupDto,
  DisableMfaDto,
  ForgotPasswordDto,
  ResetPasswordDto,
  ChangePasswordDto,
} from './dto/auth.dto';

@Controller('auth')
@AllowGlobalBranchAccess()
export class AuthController {
  constructor(private readonly authService: AuthService) {}

  private setAuthCookies(res: FastifyReply, accessToken: string, refreshToken: string): void {
    const isProd = process.env.NODE_ENV === 'production';

    // Deliberately emit HTTP session cookies (no maxAge or expires) so browsers purge tokens
    // when the browser session closes; cryptographic expiry remains enforced inside each JWT.
    ;(res as any).setCookie('refreshToken', refreshToken, {
      httpOnly: true,
      secure: isProd,
      sameSite: 'lax',
      path: '/',
    });

    ;(res as any).setCookie('accessToken', accessToken, {
      httpOnly: true,
      secure: isProd,
      sameSite: 'lax',
      path: '/',
    });
  }

  @Throttle({ default: { limit: process.env.NODE_ENV === 'production' ? 10 : 100, ttl: 60000 } })
  @Post('login')
  async login(@Body() body: LoginDto, @Req() req: FastifyRequest, @Res({ passthrough: true }) res: FastifyReply) {
    const ip = req.ip || '127.0.0.1';
    const userAgent = req.headers['user-agent'] || 'Unknown';
    const user = await this.authService.validateUser(body.email, body.password, ip);
    const result = await this.authService.login(user, ip, userAgent);

    if ('mfa_required' in result) {
      return result; // return { mfa_required: true, mfaChallengeToken: '...' }
    }

    this.setAuthCookies(res, (result as any).accessToken, (result as any).refreshToken);

    return {
      user: (result as any).user,
    };
  }

  @Throttle({ default: { limit: 10, ttl: 60000 } }) // 10 refresh attempts per minute per IP
  @Post('refresh')
  async refresh(@Req() req: FastifyRequest, @Res({ passthrough: true }) res: FastifyReply) {
    const refreshToken = (req as any).cookies?.refreshToken;
    if (!refreshToken || typeof refreshToken !== 'string') {
      throw new UnauthorizedException('No refresh token provided');
    }

    let payload;
    try {
      payload = this.authService.verifyRefreshTokenPayload(refreshToken);
    } catch (error) {
      ;(res as any).clearCookie('refreshToken', { path: '/' });
      throw error;
    }

    let tokens;
    try {
      tokens = await this.authService.refreshTokens(
        payload.sub,
        refreshToken,
        payload.jti!,
        payload.iat,
      );
    } catch (error) {
      // If refresh fails (e.g. user deleted, token rotated, JTI missing), clear the cookie!
      ;(res as any).clearCookie('refreshToken', { path: '/' });
      throw error;
    }

    this.setAuthCookies(res, tokens.accessToken, tokens.refreshToken);

    return {
      user: (tokens as any).user,
    };
  }

  @UseGuards(JwtAuthGuard)
  @Post('logout')
  async logout(
    @CurrentUser('sub') userId: string,
    @CurrentUser('jti') accessJti: string | undefined,
    @Req() req: FastifyRequest,
    @Res({ passthrough: true }) res: FastifyReply
  ) {
    try {
      const refreshToken = (req as any).cookies?.refreshToken;
      let refreshJti: string | undefined;

      if (typeof refreshToken === 'string' && refreshToken.trim().length > 0) {
        try {
          const payload = this.authService.verifyRefreshTokenPayload(refreshToken);
          if (payload.sub === userId) {
            refreshJti = payload.jti;
          }
        } catch {
          // Ignore malformed or expired refresh cookie on logout; still revoke access token and clear cookies
        }
      }

      await this.authService.logout(userId, refreshJti, accessJti);
    } finally {
      ;(res as any).clearCookie('refreshToken', { path: '/' });
      ;(res as any).clearCookie('accessToken', { path: '/' });
    }

    return { success: true };
  }

  // --- MFA Endpoints (SUPER_ADMIN only) --- //

  private assertSuperAdmin(user: JwtPayload | undefined): void {
    if (!user || user.role !== 'SUPER_ADMIN') {
      throw new ForbiddenException(
        'Two-factor authentication is only available for Super Admin accounts.',
      );
    }
  }

  @UseGuards(JwtAuthGuard)
  @Get('mfa/status')
  async getMfaStatus(@CurrentUser() user: JwtPayload) {
    this.assertSuperAdmin(user);
    return this.authService.getMfaStatus(user.sub);
  }

  @UseGuards(JwtAuthGuard)
  @Post('mfa/setup')
  async setupMfa(@CurrentUser() user: JwtPayload) {
    this.assertSuperAdmin(user);
    return this.authService.setupMfa(user.sub);
  }

  @UseGuards(JwtAuthGuard)
  @Throttle({ default: { limit: process.env.NODE_ENV === 'production' ? 5 : 100, ttl: 60000 } })
  @Post('mfa/confirm-setup')
  async confirmMfaSetup(
    @CurrentUser() user: JwtPayload,
    @Body() body: ConfirmMfaSetupDto,
  ) {
    this.assertSuperAdmin(user);
    return this.authService.confirmMfaSetup(user.sub, body.token);
  }

  @UseGuards(JwtAuthGuard)
  @Throttle({ default: { limit: process.env.NODE_ENV === 'production' ? 5 : 100, ttl: 60000 } })
  @Post('mfa/disable')
  async disableMfa(
    @CurrentUser() user: JwtPayload,
    @Body() body: DisableMfaDto,
    @Req() req: FastifyRequest,
  ) {
    this.assertSuperAdmin(user);
    const auditContext = {
      ip: req.ip || '127.0.0.1',
      userAgent: req.headers['user-agent'],
    };
    return this.authService.disableMfa(user.sub, body.password, body.token, auditContext);
  }

  @Throttle({ default: { limit: process.env.NODE_ENV === 'production' ? 5 : 100, ttl: 60000 } })
  @Post('mfa/verify')
  async verifyMfa(@Body() body: VerifyMfaDto, @Res({ passthrough: true }) res: FastifyReply) {
    const tokens = await this.authService.verifyMfa(body.mfaChallengeToken, body.token);

    this.setAuthCookies(res, tokens.accessToken, tokens.refreshToken);

    return {
      success: true,
      user: tokens.user,
    };
  }

  // --- Password Recovery --- //

  @Throttle({ default: { limit: 3, ttl: 60000 } }) // 3 password reset requests per minute per IP
  @Post('forgot-password')
  async forgotPassword(@Body() body: ForgotPasswordDto) {
    return this.authService.forgotPassword(body.email);
  }

  @Throttle({ default: { limit: 3, ttl: 60000 } }) // 3 password reset attempts per minute per IP
  @Post('reset-password')
  async resetPassword(@Body() body: ResetPasswordDto) {
    return this.authService.resetPassword(body.token, body.newPassword);
  }

  @UseGuards(JwtAuthGuard)
  @Post('change-password')
  async changePassword(@CurrentUser('sub') userId: string, @Body() body: ChangePasswordDto) {
    return this.authService.changePassword(userId, body.currentPassword, body.newPassword);
  }
}
