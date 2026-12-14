import {
  BadRequestException,
  Body,
  Controller,
  Get,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
  Req,
  Res,
  UseGuards,
  UsePipes,
  type RawBodyRequest,
} from '@nestjs/common';
import type { FastifyReply, FastifyRequest } from 'fastify';
import {
  DispatchWhatsappSchema,
  PreviewWhatsappSchema,
  UpdateWhatsappTemplateSchema,
  WhatsappLogQuerySchema,
  WhatsappSettingsStatusQuerySchema,
  WhatsappUsageQuerySchema,
  type DispatchWhatsappInput,
  type PreviewWhatsappInput,
  type UpdateWhatsappTemplateInput,
  type WhatsappLogQueryInput,
  type WhatsappSettingsStatusQueryInput,
  type WhatsappUsageQueryInput,
} from '@nkc/shared-types';
import { Action } from '../../casl/action.enum';
import { CaslAbilityFactory } from '../../casl/casl-ability.factory';
import { CheckPolicies } from '../../casl/check-policies.decorator';
import { PoliciesGuard } from '../../casl/policies.guard';
import { ActiveBranch } from '../../common/decorators/active-branch.decorator';
import { AllowGlobalBranchAccess } from '../../common/decorators/allow-global-branch-access.decorator';
import { Public } from '../../common/decorators/public.decorator';
import { ZodValidationPipe } from '../../common/pipes/zod-validation.pipe';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';
import { WhatsappService } from './whatsapp.service';

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

@Controller('whatsapp')
export class WhatsappController {
  constructor(
    private readonly whatsappService: WhatsappService,
    private readonly caslAbilityFactory: CaslAbilityFactory,
  ) {}

  @Get('templates')
  @UseGuards(JwtAuthGuard, PoliciesGuard)
  @CheckPolicies(
    (ability) =>
      ability.can(Action.Read, 'WhatsappTemplate') || ability.can(Action.Read, 'WhatsappLog'),
  )
  getTemplates(@ActiveBranch() branchId: string) {
    return this.whatsappService.getTemplates(branchId);
  }

  @Patch('templates/:category')
  @UseGuards(JwtAuthGuard, PoliciesGuard)
  @CheckPolicies(
    (ability) =>
      ability.can(Action.Update, 'WhatsappTemplate') ||
      ability.can(Action.Manage, 'WhatsappTemplate'),
  )
  @UsePipes(new ZodValidationPipe(UpdateWhatsappTemplateSchema))
  updateTemplate(
    @Param('category') category: string,
    @Body() body: UpdateWhatsappTemplateInput,
    @ActiveBranch() branchId: string,
    @Req() req: any,
  ) {
    return this.whatsappService.updateTemplate(branchId, category, body, req.user);
  }

  @Post('templates/:category/reset')
  @UseGuards(JwtAuthGuard, PoliciesGuard)
  @CheckPolicies(
    (ability) =>
      ability.can(Action.Update, 'WhatsappTemplate') ||
      ability.can(Action.Manage, 'WhatsappTemplate'),
  )
  resetTemplate(
    @Param('category') category: string,
    @ActiveBranch() branchId: string,
    @Req() req: any,
  ) {
    return this.whatsappService.resetTemplate(branchId, category, req.user);
  }

  @Get('candidates/absent')
  @UseGuards(JwtAuthGuard, PoliciesGuard)
  @CheckPolicies((ability) => ability.can(Action.Read, 'WhatsappLog'))
  getAbsentCandidates(
    @ActiveBranch() branchId: string,
    @Query('date') date?: string,
    @Query('batchId') batchId?: string,
  ) {
    const trimmedBatchId = batchId?.trim();
    if (trimmedBatchId && !UUID_REGEX.test(trimmedBatchId)) {
      throw new BadRequestException('Invalid batchId filter format; expected UUID.');
    }
    return this.whatsappService.getAbsentCandidates(
      branchId,
      date?.trim() || undefined,
      trimmedBatchId || undefined,
    );
  }

  @Get('candidates/exam-results')
  @UseGuards(JwtAuthGuard, PoliciesGuard)
  @CheckPolicies((ability) => ability.can(Action.Read, 'WhatsappLog'))
  getExamResultCandidates(
    @ActiveBranch() branchId: string,
    @Query('examId') examId?: string,
    @Query('batchId') batchId?: string,
  ) {
    const trimmedExamId = examId?.trim();
    if (!trimmedExamId || !UUID_REGEX.test(trimmedExamId)) {
      throw new BadRequestException('A valid examId query parameter is required.');
    }
    const trimmedBatchId = batchId?.trim();
    if (trimmedBatchId && !UUID_REGEX.test(trimmedBatchId)) {
      throw new BadRequestException('Invalid batchId filter format; expected UUID.');
    }
    return this.whatsappService.getExamResultCandidates(
      branchId,
      trimmedExamId,
      trimmedBatchId || undefined,
    );
  }

  @Get('candidates/fines-complaints')
  @UseGuards(JwtAuthGuard, PoliciesGuard)
  @CheckPolicies((ability) => ability.can(Action.Read, 'WhatsappLog'))
  getFineComplaintCandidates(
    @ActiveBranch() branchId: string,
    @Query('type') type?: string,
    @Query('batchId') batchId?: string,
    @Query('search') search?: string,
  ) {
    const normalizedType = String(type || 'FINE').trim().toUpperCase();
    if (normalizedType !== 'FINE' && normalizedType !== 'COMPLAINT') {
      throw new BadRequestException('type query parameter must be FINE or COMPLAINT.');
    }
    const trimmedBatchId = batchId?.trim();
    if (trimmedBatchId && !UUID_REGEX.test(trimmedBatchId)) {
      throw new BadRequestException('Invalid batchId filter format; expected UUID.');
    }
    return this.whatsappService.getFineComplaintCandidates(
      branchId,
      normalizedType,
      trimmedBatchId || undefined,
      search?.trim() || undefined,
    );
  }

  @Post('preview')
  @UseGuards(JwtAuthGuard, PoliciesGuard)
  @CheckPolicies((ability) => ability.can(Action.Create, 'WhatsappLog'))
  @UsePipes(new ZodValidationPipe(PreviewWhatsappSchema))
  async previewDispatch(
    @Body() body: PreviewWhatsappInput,
    @ActiveBranch() branchId: string,
    @Req() req: any,
  ) {
    const ability = await this.caslAbilityFactory.createForUser(req.user);
    return this.whatsappService.previewDispatch(branchId, body, ability);
  }

  @Post('dispatch')
  @UseGuards(JwtAuthGuard, PoliciesGuard)
  @CheckPolicies((ability) => ability.can(Action.Create, 'WhatsappLog'))
  @UsePipes(new ZodValidationPipe(DispatchWhatsappSchema))
  async dispatchBulk(
    @Body() body: DispatchWhatsappInput,
    @ActiveBranch() branchId: string,
    @Req() req: any,
  ) {
    const ability = await this.caslAbilityFactory.createForUser(req.user);
    const auditContext = {
      ip: req.ip || req.headers?.['x-forwarded-for']?.split(',')[0]?.trim(),
      userAgent: req.headers?.['user-agent'],
    };
    return this.whatsappService.dispatchBulk(
      branchId,
      body,
      req.user,
      ability,
      auditContext,
    );
  }

  @Post('logs/:id/retry')
  @UseGuards(JwtAuthGuard, PoliciesGuard)
  @CheckPolicies((ability) => ability.can(Action.Create, 'WhatsappLog'))
  async retryLog(
    @Param('id', ParseUUIDPipe) logId: string,
    @ActiveBranch() branchId: string,
    @Req() req: any,
  ) {
    const ability = await this.caslAbilityFactory.createForUser(req.user);
    return this.whatsappService.retryLog(branchId, logId, ability);
  }

  @Get('logs')
  @UseGuards(JwtAuthGuard, PoliciesGuard)
  @CheckPolicies((ability) => ability.can(Action.Read, 'WhatsappLog'))
  @UsePipes(new ZodValidationPipe(WhatsappLogQuerySchema))
  getLogs(@Query() query: WhatsappLogQueryInput, @ActiveBranch() branchId: string) {
    return this.whatsappService.getLogs(branchId, query);
  }

  @Get('settings/status')
  @UseGuards(JwtAuthGuard, PoliciesGuard)
  @CheckPolicies(
    (ability) =>
      ability.can(Action.Update, 'WhatsappTemplate') ||
      ability.can(Action.Manage, 'WhatsappTemplate') ||
      ability.can(Action.Manage, 'all'),
  )
  @UsePipes(new ZodValidationPipe(WhatsappSettingsStatusQuerySchema))
  getSettingsStatus(
    @Query() query: WhatsappSettingsStatusQueryInput,
    @ActiveBranch() branchId: string,
    @Req() req: any,
  ) {
    return this.whatsappService.getSettingsStatus(branchId, Boolean(query.refresh), req.user);
  }

  @Post('settings/test-connection')
  @HttpCode(200)
  @UseGuards(JwtAuthGuard, PoliciesGuard)
  @CheckPolicies(
    (ability) =>
      ability.can(Action.Update, 'WhatsappTemplate') ||
      ability.can(Action.Manage, 'WhatsappTemplate') ||
      ability.can(Action.Manage, 'all'),
  )
  testSettingsConnection(@ActiveBranch() branchId: string, @Req() req: any) {
    return this.whatsappService.testConnection(branchId, req.user);
  }

  @Post('settings/sync-templates')
  @HttpCode(200)
  @UseGuards(JwtAuthGuard, PoliciesGuard)
  @CheckPolicies(
    (ability) =>
      ability.can(Action.Update, 'WhatsappTemplate') ||
      ability.can(Action.Manage, 'WhatsappTemplate') ||
      ability.can(Action.Manage, 'all'),
  )
  syncTemplatesFromMeta(@ActiveBranch() branchId: string, @Req() req: any) {
    return this.whatsappService.syncTemplatesFromMeta(branchId, req.user);
  }

  @Get('settings/usage')
  @UseGuards(JwtAuthGuard, PoliciesGuard)
  @CheckPolicies(
    (ability) =>
      ability.can(Action.Update, 'WhatsappTemplate') ||
      ability.can(Action.Manage, 'WhatsappTemplate') ||
      ability.can(Action.Manage, 'all'),
  )
  @UsePipes(new ZodValidationPipe(WhatsappUsageQuerySchema))
  getUsageStats(
    @Query() query: WhatsappUsageQueryInput,
    @ActiveBranch() branchId: string,
    @Req() req: any,
  ) {
    return this.whatsappService.getUsageStats(branchId, query.month, req.user);
  }

  @Get('webhook')
  @Public()
  @AllowGlobalBranchAccess()
  verifyWebhook(
    @Query('hub.mode') mode: string | undefined,
    @Query('hub.verify_token') verifyToken: string | undefined,
    @Query('hub.challenge') challenge: string | undefined,
    @Res() res: FastifyReply,
  ) {
    const verifiedChallenge = this.whatsappService.verifyWebhookChallenge(
      mode,
      verifyToken,
      challenge,
    );
    res.header('Content-Type', 'text/plain; charset=utf-8');
    res.status(200).send(verifiedChallenge);
  }

  @Post('webhook')
  @Public()
  @AllowGlobalBranchAccess()
  @HttpCode(200)
  handleWebhook(@Req() req: RawBodyRequest<FastifyRequest>) {
    const sigHeader = req.headers['x-hub-signature-256'];
    const signature = Array.isArray(sigHeader) ? sigHeader[0] : sigHeader;
    const rawBody =
      req.rawBody ??
      (process.env.NODE_ENV === 'test' && req.body
        ? Buffer.from(JSON.stringify(req.body))
        : undefined);
    return this.whatsappService.processWebhook(rawBody, signature, req.body);
  }
}
