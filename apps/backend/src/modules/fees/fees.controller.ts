import {
  Controller,
  Get,
  Patch,
  Post,
  Body,
  Param,
  ParseUUIDPipe,
  Query,
  Res,
  UseGuards,
  UsePipes,
  ValidationPipe,
  Req,
  Headers,
  BadRequestException,
  ConflictException,
  Inject,
} from '@nestjs/common';
import type { FastifyReply } from 'fastify';
import { createHash } from 'crypto';
import { ActiveBranch } from '../../common/decorators/active-branch.decorator';
import { FeesService } from './fees.service';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';
import { PoliciesGuard } from '../../casl/policies.guard';
import { CheckPolicies } from '../../casl/check-policies.decorator';
import { Action } from '../../casl/action.enum';
import { REDIS_CLIENT } from '../../redis/redis.module';
import { Redis } from 'ioredis';
import {
  AssignFeePlanDto,
  CreateFeeStructureDto,
  ProcessPaymentDto,
  UnifiedCollectFeeDto,
  UpdateFeeStructureDto,
  UpdateReceiptNumberDto,
} from './dto/fees.dto';

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const UUID_V4_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

@Controller('fees')
@UseGuards(JwtAuthGuard, PoliciesGuard)
export class FeesController {
  constructor(
    private readonly feesService: FeesService,
    @Inject(REDIS_CLIENT) private readonly redis: Redis
  ) {}

  @Get('structures')
  @CheckPolicies((ability) => ability.can(Action.Read, 'FeeStructure'))
  getFeeStructures(
    @ActiveBranch() branchId: string,
    @Query('sessionId') sessionId?: string,
    @Query('batchId') batchId?: string,
  ) {
    const trimmedSessionId = sessionId?.trim();
    const trimmedBatchId = batchId?.trim();
    if (trimmedSessionId && !UUID_REGEX.test(trimmedSessionId)) {
      throw new BadRequestException('Invalid sessionId filter format; expected UUID');
    }
    if (trimmedBatchId && !UUID_REGEX.test(trimmedBatchId)) {
      throw new BadRequestException('Invalid batchId filter format; expected UUID');
    }
    return this.feesService.getFeeStructures(
      branchId,
      trimmedSessionId || undefined,
      trimmedBatchId || undefined,
    );
  }

  @Post('structures')
  @CheckPolicies((ability) => ability.can(Action.Create, 'FeeStructure'))
  createFeeStructure(@Body() body: CreateFeeStructureDto, @ActiveBranch() branchId: string) {
    return this.feesService.createFeeStructure(branchId, body);
  }

  @Patch('structures/:id')
  @CheckPolicies((ability) => ability.can(Action.Update, 'FeeStructure'))
  updateFeeStructure(
    @Param('id') id: string,
    @Body() body: UpdateFeeStructureDto,
    @ActiveBranch() branchId: string,
  ) {
    return this.feesService.updateFeeStructure(id, branchId, body);
  }

  @Post('assign-plan')
  @CheckPolicies((ability) => ability.can(Action.Create, 'FeeInstallment'))
  assignFeePlan(
    @Body() body: AssignFeePlanDto,
    @Req() req: any,
    @ActiveBranch() branchId: string,
  ) {
    const auditContext = { ip: req.ip, userAgent: req.headers?.['user-agent'] };
    return this.feesService.assignFeePlan(branchId, body, req.user, auditContext);
  }

  @Get()
  @CheckPolicies((ability) => ability.can(Action.Read, 'FeeInstallment'))
  getLedger(
    @ActiveBranch() branchId: string,
    @Query('sessionId') sessionId?: string,
  ) {
    const trimmedSessionId = sessionId?.trim();
    if (trimmedSessionId && !UUID_REGEX.test(trimmedSessionId)) {
      throw new BadRequestException('Invalid sessionId filter format; expected UUID');
    }
    return this.feesService.getFeeLedger(branchId, trimmedSessionId || undefined);
  }

  @Get('ledger')
  @CheckPolicies((ability) => ability.can(Action.Read, 'FeeInstallment'))
  getLedgerAlias(
    @ActiveBranch() branchId: string,
    @Query('sessionId') sessionId?: string,
  ) {
    const trimmedSessionId = sessionId?.trim();
    if (trimmedSessionId && !UUID_REGEX.test(trimmedSessionId)) {
      throw new BadRequestException('Invalid sessionId filter format; expected UUID');
    }
    return this.feesService.getFeeLedger(branchId, trimmedSessionId || undefined);
  }

  @Get('summary')
  @CheckPolicies((ability) => ability.can(Action.Read, 'FeeInstallment'))
  getFeesSummary(
    @ActiveBranch() branchId: string,
    @Query('sessionId') sessionId?: string,
  ) {
    const trimmedSessionId = sessionId?.trim();
    if (trimmedSessionId && !UUID_REGEX.test(trimmedSessionId)) {
      throw new BadRequestException('Invalid sessionId filter format; expected UUID');
    }
    return this.feesService.getFeesSummary(branchId, trimmedSessionId || undefined);
  }

  @Get('defaulters')
  @CheckPolicies((ability) => ability.can(Action.Read, 'FeeInstallment'))
  getDefaulters(
    @ActiveBranch() branchId: string,
    @Query('sessionId') sessionId?: string,
  ) {
    const trimmedSessionId = sessionId?.trim();
    if (trimmedSessionId && !UUID_REGEX.test(trimmedSessionId)) {
      throw new BadRequestException('Invalid sessionId filter format; expected UUID');
    }
    return this.feesService.getDefaulters(branchId, trimmedSessionId || undefined);
  }

  @Get('student/:studentId')
  @CheckPolicies((ability) => ability.can(Action.Read, 'FeeInstallment'))
  getStudentLedger(@Param('studentId') studentId: string, @ActiveBranch() branchId: string) {
    return this.feesService.getStudentLedger(studentId, branchId);
  }

  @Get('receipts/next-number')
  @CheckPolicies((ability) => ability.can(Action.Read, 'Receipt'))
  getNextReceiptNumber() {
    return this.feesService.getNextReceiptNumber();
  }

  @Get('receipts/:receiptId/pdf')
  @CheckPolicies((ability) => ability.can(Action.Read, 'Receipt'))
  async downloadReceiptPdf(
    @Param('receiptId', ParseUUIDPipe) receiptId: string,
    @ActiveBranch() branchId: string,
    @Res() res: FastifyReply,
  ) {
    const { buffer, fileName } = await this.feesService.getReceiptPdfBuffer(
      receiptId,
      branchId,
    );
    res.header('Content-Type', 'application/pdf');
    res.header('Content-Disposition', `inline; filename="${fileName}"`);
    res.header('Content-Length', buffer.length.toString());
    res.send(buffer);
  }

  @Patch('receipts/:receiptId/number')
  @CheckPolicies((ability) => ability.can(Action.Update, 'Receipt'))
  @UsePipes(new ValidationPipe({ transform: true, whitelist: true, forbidNonWhitelisted: true }))
  updateReceiptNumber(
    @Param('receiptId', ParseUUIDPipe) receiptId: string,
    @Body() body: UpdateReceiptNumberDto,
    @Req() req: any,
    @ActiveBranch() branchId: string,
  ) {
    const auditContext = {
      ip: req.ip || req.headers?.['x-forwarded-for']?.split(',')[0]?.trim(),
      userAgent: req.headers?.['user-agent'],
    };
    return this.feesService.updateReceiptNumber(
      receiptId,
      branchId,
      body,
      req.user,
      auditContext,
    );
  }

  @Post('collect-unified')
  @CheckPolicies((ability) => ability.can(Action.Update, 'FeeInstallment'))
  @UsePipes(new ValidationPipe({ transform: true, whitelist: true, forbidNonWhitelisted: true }))
  async collectUnifiedPayment(
    @Body() body: UnifiedCollectFeeDto,
    @Headers('Idempotency-Key') idempotencyKey: string | undefined,
    @Req() req: any,
    @ActiveBranch() activeBranchId: string,
  ) {
    const auditContext = {
      ip: req.ip || req.headers?.['x-forwarded-for']?.split(',')[0]?.trim(),
      userAgent: req.headers?.['user-agent'],
    };

    const trimmedKey = idempotencyKey?.trim().toLowerCase();
    if (trimmedKey && !UUID_V4_REGEX.test(trimmedKey)) {
      throw new BadRequestException('Invalid Idempotency-Key header format; expected UUIDv4');
    }

    if (!trimmedKey) {
      return this.feesService.collectUnifiedPayment(
        activeBranchId,
        body,
        req.user,
        auditContext,
      );
    }

    const cacheKey = `idempotency:collect-unified:${activeBranchId}:${body.studentId}:${trimmedKey}`;
    const payloadHash = createHash('sha256')
      .update(JSON.stringify(body))
      .digest('hex');

    const cachedRaw = await this.redis.get(cacheKey);
    if (cachedRaw) {
      if (cachedRaw === 'PROCESSING') {
        throw new BadRequestException(
          'A payment with this Idempotency-Key is currently being processed',
        );
      }
      const parsed = JSON.parse(cachedRaw);
      if (parsed.payloadHash && parsed.payloadHash !== payloadHash) {
        throw new ConflictException(
          'Idempotency-Key has already been used with a different payment payload',
        );
      }
      return parsed.response ?? parsed;
    }

    const acquired = await this.redis.set(cacheKey, 'PROCESSING', 'EX', 60, 'NX');
    if (!acquired) {
      throw new BadRequestException(
        'A payment with this Idempotency-Key is currently being processed',
      );
    }

    try {
      const response = await this.feesService.collectUnifiedPayment(
        activeBranchId,
        body,
        req.user,
        auditContext,
      );
      await this.redis.setex(
        cacheKey,
        24 * 60 * 60,
        JSON.stringify({ payloadHash, response }),
      );
      return response;
    } catch (error) {
      await this.redis.del(cacheKey);
      throw error;
    }
  }

  @Post('student/:studentId/installments/:installmentId/pay')
  @CheckPolicies((ability) => ability.can(Action.Update, 'FeeInstallment'))
  async processPayment(
    @Param('studentId') studentId: string,
    @Param('installmentId') installmentId: string,
    @Headers('Idempotency-Key') idempotencyKey: string,
    @Body() body: ProcessPaymentDto,
    @Req() req: any,
    @ActiveBranch() activeBranchId: string
  ) {
    if (!idempotencyKey || !UUID_V4_REGEX.test(idempotencyKey.trim())) {
      throw new BadRequestException('A valid UUIDv4 Idempotency-Key header is required for payment processing');
    }

    const normalizedKey = idempotencyKey.trim().toLowerCase();
    const cacheKey = `idempotency:payment:${activeBranchId}:${studentId}:${installmentId}:${normalizedKey}`;
    const payloadHash = createHash('sha256')
      .update(
        JSON.stringify({
          amount: body.amount,
          paymentMethod: body.paymentMethod,
          referenceNumber: body.referenceNumber || null,
        }),
      )
      .digest('hex');

    // Check if this request was already processed
    const cachedRaw = await this.redis.get(cacheKey);
    if (cachedRaw) {
      if (cachedRaw === 'PROCESSING') {
        throw new BadRequestException('A payment with this Idempotency-Key is currently being processed');
      }
      const parsed = JSON.parse(cachedRaw);
      if (parsed.payloadHash && parsed.payloadHash !== payloadHash) {
        throw new ConflictException('Idempotency-Key has already been used with a different payment payload');
      }
      return parsed.response ?? parsed;
    }

    // Lock the key temporarily to prevent race conditions during long processing
    const acquired = await this.redis.set(cacheKey, 'PROCESSING', 'EX', 60, 'NX');
    if (!acquired) {
      throw new BadRequestException('A payment with this Idempotency-Key is currently being processed');
    }

    try {
      const { transaction, receipt } = await this.feesService.processPayment(
        studentId,
        installmentId,
        body.amount, // Expecting cents from frontend
        body.paymentMethod,
        body.referenceNumber || null,
        req.user,
        { ip: req.ip, userAgent: req.headers['user-agent'] },
        activeBranchId
      );

      // Fire and forget PDF generation or await it (awaiting here so URL is returned to frontend immediately)
      const documentUrl = await this.feesService.generateAndUploadReceiptPdf(receipt.id, studentId);

      const response = {
        success: true,
        transaction,
        receipt: {
          ...receipt,
          documentUrl
        }
      };

      // Store the payload hash and successful response for 24 hours
      await this.redis.setex(
        cacheKey,
        24 * 60 * 60,
        JSON.stringify({ payloadHash, response }),
      );

      return response;
    } catch (error) {
      // Clear the processing lock on failure so client can safely retry if needed
      await this.redis.del(cacheKey);
      throw error;
    }
  }
}
