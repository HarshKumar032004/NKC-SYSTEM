import {
  Controller,
  Get,
  Patch,
  Post,
  Body,
  Param,
  Query,
  UseGuards,
  Req,
  Headers,
  BadRequestException,
  ConflictException,
  Inject,
} from '@nestjs/common';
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
  UpdateFeeStructureDto,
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
