import {
  Injectable,
  BadRequestException,
  ConflictException,
  ForbiddenException,
  NotFoundException,
  Optional,
  Logger,
} from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';
import {
  AdmissionKitCategory,
  AuditAction,
  FeeChargeType,
  InstallmentStatus,
  InventoryCategory,
  InventoryIssueType,
  PaymentMethod,
  StockTransactionType,
} from '@prisma/client';
import { UtrValidationService } from '../../common/finance/utr-validation.service';
import { CashLedgerService } from '../cash-ledger/cash-ledger.service';
import { resolveEffectiveInstallmentStatus } from '../fees/fee-calculator.util';
import {
  buildAdmissionKitTree,
  computeStudentIssuePricing,
  countPriorStudentIssuancesInTx,
  fetchStudentKitEligibility,
  formatRupeesFromPaise,
  getOrCreateInventoryFeeStructureInTx,
  issueAdmissionKitSelectionsInTx,
  resolveStudentAdmissionProvenance,
  toUtcDateMidnight,
} from './admission-kit.util';
import {
  AddInventoryItemDto,
  CreateAdmissionKitItemDto,
  IssueAdmissionKitDto,
  IssueInventoryDto,
  RestockInventoryItemDto,
  UpdateAdmissionKitItemDto,
  UpdateInventoryItemDto,
} from './dto/operations.dto';

@Injectable()
export class InventoryService {
  private readonly logger = new Logger(InventoryService.name);

  constructor(
    private readonly prisma: PrismaService,
    @Optional() private readonly utrValidation?: UtrValidationService,
    @Optional() private readonly cashLedgerService?: CashLedgerService,
  ) {}

  private shapeIssuanceWithStatus<
    T extends {
      feeInstallment?: {
        id: string;
        amountDue: number;
        amountPaid: number;
        status: InstallmentStatus;
        dueDate: Date;
      } | null;
    },
  >(issuance: T, now = new Date()): T {
    if (!issuance.feeInstallment) return issuance;
    return {
      ...issuance,
      feeInstallment: {
        ...issuance.feeInstallment,
        status: resolveEffectiveInstallmentStatus(
          issuance.feeInstallment.status,
          issuance.feeInstallment.dueDate,
          issuance.feeInstallment.amountDue,
          issuance.feeInstallment.amountPaid,
          now,
        ),
      },
    };
  }

  /**
   * Get inventory items for a branch with optional Sprint 3 filters
   */
  async getInventory(
    branchId: string,
    filters?: {
      category?: InventoryCategory;
      issuableOnly?: boolean;
      lowStockOnly?: boolean;
      search?: string;
    },
  ) {
    const search = filters?.search?.trim();
    const items = await this.prisma.inventoryItem.findMany({
      where: {
        branchId,
        ...(filters?.category ? { category: filters.category } : {}),
        ...(filters?.issuableOnly ? { isStudentIssuable: true } : {}),
        ...(search
          ? {
              OR: [
                { name: { contains: search, mode: 'insensitive' } },
                { sku: { contains: search, mode: 'insensitive' } },
              ],
            }
          : {}),
      },
      include: {
        _count: { select: { issuances: true } },
      },
      orderBy: { name: 'asc' },
      take: 200,
    });

    if (filters?.lowStockOnly) {
      return items.filter((item) => item.stockQuantity <= item.minStockThreshold);
    }
    return items;
  }

  /**
   * Add a new inventory item (recording optional supplier/invoice purchase metadata)
   */
  async addInventoryItem(
    branchId: string,
    data: AddInventoryItemDto,
    recorderId?: string | null,
  ) {
    const isStudentIssuable = Boolean(data.isStudentIssuable);
    const isPaidForStudent = isStudentIssuable ? Boolean(data.isPaidForStudent) : false;
    const unit = data.unit?.trim() || 'pcs';
    const unitPurchaseCost = Math.max(0, Math.trunc(data.unitPurchaseCost ?? 0));
    const purchaseDate = data.purchaseDate ? new Date(data.purchaseDate) : new Date();
    const totalPurchaseAmount =
      data.totalPurchaseAmount !== undefined
        ? Math.max(0, Math.trunc(data.totalPurchaseAmount))
        : unitPurchaseCost * Math.max(0, data.initialStock);

    try {
      const resolvedPaymentRef = (data.utrNumber || data.paymentReference)?.trim() || null;

      return await this.prisma.$transaction(async (tx) => {
        if (
          data.paymentMode !== PaymentMethod.CASH &&
          resolvedPaymentRef &&
          this.utrValidation
        ) {
          await this.utrValidation.assertNoDuplicateUtrs({
            client: tx,
            utrValues: [resolvedPaymentRef],
          });
        }

        const item = await tx.inventoryItem.create({
          data: {
            branchId,
            name: data.name,
            category: data.category,
            ...(data.customCategory !== undefined
              ? { customCategory: data.customCategory?.trim() || null }
              : {}),
            ...(data.customLabel !== undefined
              ? { customLabel: data.customLabel?.trim() || null }
              : {}),
            sku: data.sku,
            price: data.price,
            unitPurchaseCost,
            minStockThreshold: data.minStockThreshold,
            stockQuantity: data.initialStock,
            isStudentIssuable,
            isPaidForStudent,
            unit,
            ...(data.invoiceNumber ? { lastInvoiceNumber: data.invoiceNumber } : {}),
            ...(data.buyerName ? { lastBuyerName: data.buyerName } : {}),
            ...(data.supplierName ? { lastSupplierName: data.supplierName } : {}),
            ...(data.supplierContact ? { lastSupplierContact: data.supplierContact } : {}),
            ...(data.initialStock > 0 || data.invoiceNumber || totalPurchaseAmount > 0
              ? { lastPurchaseDate: purchaseDate }
              : {}),
          },
        });

        if (data.initialStock > 0) {
          await tx.stockTransaction.create({
            data: {
              itemId: item.id,
              branchId,
              type: StockTransactionType.IN,
              quantity: data.initialStock,
              remarks: data.invoiceNumber
                ? `Initial stock (Invoice: ${data.invoiceNumber})`
                : 'Initial stock',
            },
          });
        }

        const hasPurchaseMetadata = Boolean(
          data.initialStock > 0 ||
            totalPurchaseAmount > 0 ||
            data.invoiceNumber ||
            data.supplierName ||
            data.buyerName ||
            resolvedPaymentRef ||
            data.paymentMode,
        );
        if (hasPurchaseMetadata && typeof (tx as any).inventoryPurchase?.create === 'function') {
          const derivedUnitCost =
            unitPurchaseCost > 0
              ? unitPurchaseCost
              : data.initialStock > 0 && totalPurchaseAmount > 0
                ? Math.round(totalPurchaseAmount / data.initialStock)
                : 0;
          const purchase = await (tx as any).inventoryPurchase.create({
            data: {
              branchId,
              itemId: item.id,
              invoiceNumber: data.invoiceNumber ?? null,
              buyerName: data.buyerName ?? null,
              supplierName: data.supplierName ?? null,
              supplierContact: data.supplierContact ?? null,
              purchaseDate,
              quantity: Math.max(0, data.initialStock),
              unitCost: derivedUnitCost,
              totalAmount: totalPurchaseAmount,
              paymentMode: data.paymentMode ?? null,
              paymentReference: resolvedPaymentRef,
              remarks: data.purchaseRemarks ?? 'Initial catalog purchase',
              recordedById: recorderId ?? null,
            },
          });

          if (
            data.paymentMode === PaymentMethod.CASH &&
            totalPurchaseAmount > 0 &&
            recorderId &&
            this.cashLedgerService
          ) {
            await this.cashLedgerService.recordAutoSyncInTx(tx, {
              branchId,
              direction: 'OUTFLOW',
              entryType: 'PAID',
              category: 'INVENTORY_PURCHASE',
              customCategory: data.customCategory ?? null,
              amount: totalPurchaseAmount,
              description: `Inventory purchase: ${item.name} (Qty: ${data.initialStock}${data.invoiceNumber ? `, Inv: ${data.invoiceNumber}` : ''})`,
              partyName: data.supplierName || data.buyerName || null,
              referenceType: 'INVENTORY_PURCHASE',
              referenceId: purchase.id,
              recordedById: recorderId,
              transactionDate: purchaseDate,
            });
          }
        }

        return item;
      });
    } catch (err: any) {
      if (err?.code === 'P2002') {
        throw new ConflictException(`An inventory item with SKU '${data.sku}' already exists in this branch.`);
      }
      throw err;
    }
  }

  /**
   * Update inventory item metadata & billing rules
   */
  async updateInventoryItem(id: string, branchId: string, data: UpdateInventoryItemDto) {
    const existing = await this.prisma.inventoryItem.findFirst({
      where: { id, branchId },
    });
    if (!existing) {
      throw new NotFoundException('Inventory item not found in this branch.');
    }

    const nextIssuable =
      data.isStudentIssuable !== undefined ? data.isStudentIssuable : existing.isStudentIssuable;
    const nextPaidForStudent = nextIssuable
      ? data.isPaidForStudent !== undefined
        ? data.isPaidForStudent
        : existing.isPaidForStudent
      : false;

    try {
      return await this.prisma.inventoryItem.update({
        where: { id },
        data: {
          ...(data.name !== undefined ? { name: data.name } : {}),
          ...(data.category !== undefined ? { category: data.category } : {}),
          ...(data.customCategory !== undefined
            ? { customCategory: data.customCategory?.trim() || null }
            : {}),
          ...(data.customLabel !== undefined
            ? { customLabel: data.customLabel?.trim() || null }
            : {}),
          ...(data.sku !== undefined ? { sku: data.sku } : {}),
          ...(data.price !== undefined ? { price: data.price } : {}),
          ...(data.unitPurchaseCost !== undefined ? { unitPurchaseCost: data.unitPurchaseCost } : {}),
          ...(data.minStockThreshold !== undefined
            ? { minStockThreshold: data.minStockThreshold }
            : {}),
          ...(data.unit !== undefined ? { unit: data.unit.trim() || 'pcs' } : {}),
          ...(data.invoiceNumber !== undefined ? { lastInvoiceNumber: data.invoiceNumber } : {}),
          ...(data.buyerName !== undefined ? { lastBuyerName: data.buyerName } : {}),
          ...(data.supplierName !== undefined ? { lastSupplierName: data.supplierName } : {}),
          ...(data.supplierContact !== undefined ? { lastSupplierContact: data.supplierContact } : {}),
          ...(data.purchaseDate !== undefined ? { lastPurchaseDate: new Date(data.purchaseDate) } : {}),
          isStudentIssuable: nextIssuable,
          isPaidForStudent: nextPaidForStudent,
        },
      });
    } catch (err: any) {
      if (err?.code === 'P2002') {
        throw new ConflictException(`An inventory item with SKU '${data.sku}' already exists in this branch.`);
      }
      throw err;
    }
  }

  /**
   * Atomically issues, internally allocates, restocks, or adjusts an inventory item.
   * For paid student issuances, automatically generates a linked FeeInstallment in the same transaction.
   */
  async issueInventory(
    branchId: string,
    issuerId: string,
    itemId: string,
    dto: IssueInventoryDto,
    options?: {
      skipIssuableFlagCheck?: boolean;
      actorName?: string | null;
      actorRole?: string | null;
      ip?: string | null;
      userAgent?: string | null;
      restockMeta?: RestockInventoryItemDto;
    },
  ) {
    if (!Number.isInteger(dto.quantity) || dto.quantity <= 0) {
      throw new BadRequestException('Quantity must be a positive whole number greater than zero.');
    }

    if (
      dto.issueType === InventoryIssueType.STUDENT_ISSUE &&
      dto.customUnitPrice !== undefined &&
      dto.customUnitPrice !== null &&
      options?.actorRole !== 'SUPER_ADMIN'
    ) {
      throw new ForbiddenException(
        'Only Super Admin can issue inventory items at a custom discounted price.',
      );
    }

    const effectiveNote =
      dto.recipientNote?.trim() || dto.notes?.trim() || dto.purpose?.trim() || undefined;

    return this.prisma.$transaction(async (tx) => {
      const item = await tx.inventoryItem.findFirst({
        where: { id: itemId, branchId },
      });
      if (!item) {
        throw new NotFoundException('Inventory item not found in this branch.');
      }

      let student: { id: string; sessionId: string | null } | null = null;
      let resolvedSessionId: string | null = dto.sessionId ?? null;
      let createdInstallment: {
        id: string;
        amountDue: number;
        amountPaid: number;
        status: InstallmentStatus;
        dueDate: Date;
      } | null = null;

      if (dto.sessionId) {
        const session = await tx.academicSession.findFirst({
          where: { id: dto.sessionId, branchId },
          select: { id: true },
        });
        if (!session) {
          throw new NotFoundException('Academic session not found in this branch.');
        }
      }

      if (dto.issueType === InventoryIssueType.STUDENT_ISSUE) {
        if (!dto.studentId) {
          throw new BadRequestException('Student selection is required when issuing items to a student.');
        }
        if (!options?.skipIssuableFlagCheck && !item.isStudentIssuable) {
          throw new BadRequestException(
            "Mark this item as 'Issuable to Students' in Edit Item before issuing it to a student.",
          );
        }

        student = await tx.student.findFirst({
          where: { id: dto.studentId, branchId, deletedAt: null },
          select: { id: true, sessionId: true },
        });
        if (!student) {
          throw new NotFoundException('Student not found in this branch.');
        }
        if (!resolvedSessionId) {
          resolvedSessionId = student.sessionId;
        }
        // Gracefully fall back to the branch's current active session for legacy sessionless students
        if (!resolvedSessionId && typeof (tx as any).academicSession?.findFirst === 'function') {
          const currentSession =
            (await (tx as any).academicSession.findFirst({
              where: { branchId, isCurrent: true, isActive: true },
              select: { id: true },
            })) ??
            (await (tx as any).academicSession.findFirst({
              where: { branchId, isActive: true },
              orderBy: { startDate: 'desc' },
              select: { id: true },
            }));
          resolvedSessionId = currentSession?.id ?? null;
        }
      }

      const isInbound =
        dto.issueType === InventoryIssueType.RESTOCK ||
        (dto.issueType === InventoryIssueType.ADJUSTMENT && dto.adjustmentDirection === 'INCREASE');

      if (isInbound) {
        await tx.inventoryItem.update({
          where: { id: item.id },
          data: { stockQuantity: { increment: dto.quantity } },
        });
      } else {
        const decrementResult = await tx.inventoryItem.updateMany({
          where: {
            id: item.id,
            branchId,
            stockQuantity: { gte: dto.quantity },
          },
          data: { stockQuantity: { decrement: dto.quantity } },
        });

        if (decrementResult.count === 0) {
          throw new BadRequestException(
            `Only ${item.stockQuantity} ${item.unit} available in stock for "${item.name}".`,
          );
        }
      }

      const updatedItem = await tx.inventoryItem.findFirst({
        where: { id: item.id, branchId },
      });

      await tx.stockTransaction.create({
        data: {
          itemId: item.id,
          branchId,
          type: isInbound ? StockTransactionType.IN : StockTransactionType.OUT,
          quantity: dto.quantity,
          remarks:
            effectiveNote ||
            (dto.issueType === InventoryIssueType.STUDENT_ISSUE
              ? 'Issued to student'
              : dto.issueType === InventoryIssueType.INTERNAL_USE
                ? 'Internal staff/branch use'
                : dto.issueType === InventoryIssueType.RESTOCK
                  ? 'Stock replenished'
                  : `Stock adjustment (${dto.adjustmentDirection ?? 'DECREASE'})`),
        },
      });

      if (
        dto.issueType === InventoryIssueType.RESTOCK &&
        options?.restockMeta &&
        typeof (tx as any).inventoryPurchase?.create === 'function'
      ) {
        const meta = options.restockMeta;
        const unitCost = Math.max(
          0,
          Math.trunc(meta.unitCost ?? (item as any).unitPurchaseCost ?? 0),
        );
        const totalAmount =
          meta.totalAmount !== undefined
            ? Math.max(0, Math.trunc(meta.totalAmount))
            : unitCost * dto.quantity;
        const purchaseDate = meta.purchaseDate ? new Date(meta.purchaseDate) : new Date();
        const resolvedRestockRef = (meta.utrNumber || meta.paymentReference)?.trim() || null;

        if (
          meta.paymentMode !== PaymentMethod.CASH &&
          resolvedRestockRef &&
          this.utrValidation
        ) {
          await this.utrValidation.assertNoDuplicateUtrs({
            client: tx,
            utrValues: [resolvedRestockRef],
          });
        }

        const purchase = await (tx as any).inventoryPurchase.create({
          data: {
            branchId,
            itemId: item.id,
            invoiceNumber: meta.invoiceNumber ?? null,
            buyerName: meta.buyerName ?? options?.actorName ?? null,
            supplierName: meta.supplierName ?? null,
            supplierContact: meta.supplierContact ?? null,
            purchaseDate,
            quantity: dto.quantity,
            unitCost,
            totalAmount,
            paymentMode: meta.paymentMode ?? null,
            paymentReference: resolvedRestockRef,
            remarks: meta.remarks ?? 'Stock replenished',
            recordedById: issuerId,
          },
        });

        if (
          meta.paymentMode === PaymentMethod.CASH &&
          totalAmount > 0 &&
          this.cashLedgerService
        ) {
          await this.cashLedgerService.recordAutoSyncInTx(tx, {
            branchId,
            direction: 'OUTFLOW',
            entryType: 'PAID',
            category: 'INVENTORY_PURCHASE',
            customCategory: (item as any).customCategory ?? null,
            amount: totalAmount,
            description: `Restock: ${item.name} (+${dto.quantity}${meta.invoiceNumber ? `, Inv: ${meta.invoiceNumber}` : ''})`,
            partyName: meta.supplierName || meta.buyerName || null,
            referenceType: 'INVENTORY_PURCHASE',
            referenceId: purchase.id,
            recordedById: issuerId,
            transactionDate: purchaseDate,
          });
        }

        await tx.inventoryItem.update({
          where: { id: item.id },
          data: {
            ...(unitCost > 0 ? { unitPurchaseCost: unitCost } : {}),
            ...(meta.invoiceNumber ? { lastInvoiceNumber: meta.invoiceNumber } : {}),
            ...(meta.buyerName ? { lastBuyerName: meta.buyerName } : {}),
            ...(meta.supplierName ? { lastSupplierName: meta.supplierName } : {}),
            ...(meta.supplierContact ? { lastSupplierContact: meta.supplierContact } : {}),
            lastPurchaseDate: purchaseDate,
          },
        });
      }

      let linkedKitItem: any = null;
      let priorIssuanceCount = 0;
      let resolvedAdmissionTakenById: string | null = dto.admissionTakenById ?? null;
      let resolvedAdmissionTakenByName: string | null = dto.admissionTakenByName?.trim() || null;

      if (dto.issueType === InventoryIssueType.STUDENT_ISSUE && student) {
        if (typeof (tx as any).admissionKitItem?.findFirst === 'function') {
          linkedKitItem = dto.kitItemId
            ? await (tx as any).admissionKitItem.findFirst({
                where: { id: dto.kitItemId, branchId },
                include: { parent: { select: { id: true, name: true, subjectName: true } } },
              })
            : await (tx as any).admissionKitItem.findFirst({
                where: { inventoryItemId: item.id, branchId, isActive: true },
                include: { parent: { select: { id: true, name: true, subjectName: true } } },
              });
          if (dto.kitItemId && !linkedKitItem) {
            throw new NotFoundException('Admission kit item not found in this branch.');
          }
        }

        priorIssuanceCount = await countPriorStudentIssuancesInTx(
          tx,
          branchId,
          student.id,
          item.id,
          linkedKitItem?.id,
        );

        if (!resolvedAdmissionTakenById || !resolvedAdmissionTakenByName) {
          const prov = await resolveStudentAdmissionProvenance(tx, branchId, student.id);
          resolvedAdmissionTakenById = resolvedAdmissionTakenById ?? prov.admissionTakenById;
          resolvedAdmissionTakenByName = resolvedAdmissionTakenByName ?? prov.admissionTakenByName;
        }
      }

      const wasPreviouslyIssued = priorIssuanceCount > 0;
      const pricing =
        dto.issueType === InventoryIssueType.STUDENT_ISSUE
          ? computeStudentIssuePricing({
              itemPrice: item.price,
              isPaidForStudent: item.isPaidForStudent,
              kitUnitPrice: linkedKitItem?.unitPrice ?? null,
              isIncludedFreeOnAdmission: Boolean(
                linkedKitItem?.isIncludedFreeOnAdmission || dto.isAdmissionKitIssue,
              ),
              maxFreeQuantity: linkedKitItem?.maxFreeQuantity ?? 1,
              wasPreviouslyIssued,
              priorIssuedQty: priorIssuanceCount,
              quantity: dto.quantity,
              isPaidOverride: dto.isPaidOverride,
              unitPriceOverride: dto.unitPriceOverride,
              customUnitPrice: dto.customUnitPrice,
              discountRemark: dto.discountRemark,
              actorRole: options?.actorRole ?? null,
            })
          : {
              settlementStatus: 'PAID_ON_ISSUE' as const,
              isPaid: false,
              originalUnitPrice: 0,
              chargedUnitPrice: 0,
              totalChargedAmount: 0,
              createFeeInstallment: false,
              isSuperAdminDiscounted: false,
              superAdminDiscountRemark: null,
            };

      const isPaid = pricing.isPaid;
      const unitPrice = pricing.chargedUnitPrice;
      const totalAmount = pricing.totalChargedAmount;

      if (
        dto.issueType === InventoryIssueType.STUDENT_ISSUE &&
        student &&
        pricing.createFeeInstallment &&
        totalAmount > 0
      ) {
        const sysStructure = await getOrCreateInventoryFeeStructureInTx(
          tx,
          branchId,
          resolvedSessionId,
        );
        let dueDate: Date;
        if (dto.dueDate) {
          const parsedDue = new Date(dto.dueDate);
          if (Number.isNaN(parsedDue.getTime())) {
            throw new BadRequestException('dueDate must be a valid date.');
          }
          dueDate = toUtcDateMidnight(parsedDue);
        } else {
          // Default to today + 7 days when issuing a paid item without an explicit due date
          const defaultDue = new Date();
          defaultDue.setUTCDate(defaultDue.getUTCDate() + 7);
          dueDate = toUtcDateMidnight(defaultDue);
        }

        const displayName = linkedKitItem?.parent?.name
          ? `${linkedKitItem.parent.name} → ${linkedKitItem.name}`
          : linkedKitItem?.name || item.name;

        createdInstallment = await tx.feeInstallment.create({
          data: {
            studentId: student.id,
            feeStructureId: sysStructure.id,
            sessionId: resolvedSessionId,
            dueDate,
            amountDue: totalAmount,
            amountPaid: 0,
            status: InstallmentStatus.PENDING,
            chargeType: FeeChargeType.INVENTORY_ITEM,
            label: wasPreviouslyIssued
              ? `Inventory (Repeat Issue): ${displayName} × ${dto.quantity}`
              : `Inventory: ${displayName} × ${dto.quantity}`,
            baseAmount: totalAmount,
            tuitionComponent: 0,
            hostelComponent: 0,
            messComponent: 0,
            otherComponent: totalAmount,
            discountPercent: 0,
            discountAmount: 0,
          },
          select: {
            id: true,
            amountDue: true,
            amountPaid: true,
            status: true,
            dueDate: true,
          },
        });
      }

      const resolvedIssuerName = options?.actorName ?? null;
      const issuance = await tx.inventoryIssuance.create({
        data: {
          branchId,
          itemId: item.id,
          kitItemId: linkedKitItem?.id ?? null,
          issueType: dto.issueType,
          studentId: student?.id ?? null,
          sessionId: resolvedSessionId,
          quantity: dto.quantity,
          isPaid,
          unitPrice,
          totalAmount,
          originalUnitPrice: pricing.originalUnitPrice,
          chargedUnitPrice: pricing.chargedUnitPrice,
          totalChargedAmount: pricing.totalChargedAmount,
          isAdmissionKitIssue: Boolean(dto.isAdmissionKitIssue || linkedKitItem),
          wasPreviouslyIssued,
          isSuperAdminDiscounted: pricing.isSuperAdminDiscounted,
          superAdminDiscountRemark: pricing.superAdminDiscountRemark,
          settlementStatus: pricing.settlementStatus,
          variantSize: dto.variantSize?.trim() || linkedKitItem?.size || null,
          variantColor: dto.variantColor?.trim() || linkedKitItem?.color || null,
          admissionTakenById: resolvedAdmissionTakenById,
          admissionTakenByName: resolvedAdmissionTakenByName,
          issuedById: issuerId,
          issuedByName: resolvedIssuerName,
          recipientNote: effectiveNote || null,
          feeInstallmentId: createdInstallment?.id ?? null,
        },
        include: {
          item: { select: { id: true, name: true, sku: true, category: true, unit: true, price: true } },
          kitItem: {
            select: {
              id: true,
              name: true,
              category: true,
              subjectName: true,
              parent: { select: { id: true, name: true, subjectName: true } },
            },
          },
          student: {
            select: { id: true, firstName: true, lastName: true, enrollmentNumber: true },
          },
          session: { select: { id: true, name: true } },
          issuedBy: { select: { id: true, name: true, email: true } },
          admissionTakenBy: { select: { id: true, name: true, email: true } },
          feeInstallment: {
            select: { id: true, amountDue: true, amountPaid: true, status: true, dueDate: true },
          },
        },
      });

      if (typeof (tx as any).auditLog?.create === 'function') {
        const studentDisplay = issuance.student
          ? `${issuance.student.firstName} ${issuance.student.lastName}`.trim()
          : null;
        await (tx as any).auditLog.create({
          data: {
            userId: issuerId,
            branchId,
            studentId: student?.id ?? null,
            actorName: options?.actorName ?? issuance.issuedBy?.name ?? issuance.issuedBy?.email ?? null,
            actorRole: options?.actorRole ?? null,
            module: 'INVENTORY',
            action: AuditAction.ISSUE,
            entity: 'InventoryIssuance',
            entityId: issuance.id,
            summary:
              dto.issueType === InventoryIssueType.STUDENT_ISSUE && studentDisplay
                ? `Issued ${dto.quantity} ${item.unit} of "${item.name}" to ${studentDisplay}${
                    pricing.isSuperAdminDiscounted
                      ? ` (${pricing.superAdminDiscountRemark})`
                      : pricing.createFeeInstallment && totalAmount > 0
                        ? ` (${wasPreviouslyIssued ? 'Repeat Issue ' : ''}Billed ${formatRupeesFromPaise(totalAmount)})`
                        : ' (Free Admission Kit / Issue)'
                  }`
                : `Inventory ${dto.issueType.toLowerCase()} for "${item.name}" (Qty: ${dto.quantity})`,
            newData: {
              issuanceId: issuance.id,
              itemId: item.id,
              kitItemId: linkedKitItem?.id ?? null,
              itemName: item.name,
              sku: item.sku,
              issueType: dto.issueType,
              quantity: dto.quantity,
              unit: item.unit,
              variantSize: issuance.variantSize,
              variantColor: issuance.variantColor,
              studentId: student?.id ?? null,
              studentName: studentDisplay,
              wasPreviouslyIssued,
              isSuperAdminDiscounted: pricing.isSuperAdminDiscounted,
              superAdminDiscountRemark: pricing.superAdminDiscountRemark,
              settlementStatus: pricing.settlementStatus,
              isPaid,
              originalUnitPrice: pricing.originalUnitPrice,
              unitPrice,
              totalAmount,
              admissionTakenByName: resolvedAdmissionTakenByName,
              issuedByName: resolvedIssuerName,
              feeInstallmentId: createdInstallment?.id ?? null,
              note: effectiveNote ?? null,
            },
            ipAddress: options?.ip ?? null,
            userAgent: options?.userAgent ?? null,
          },
        });
      }

      if (updatedItem) {
        this.checkLowStock(updatedItem).catch((err) =>
          this.logger.error('Failed to check low stock', err),
        );
      }

      return {
        issuance: this.shapeIssuanceWithStatus(issuance),
        item: updatedItem,
        feeInstallment: createdInstallment,
      };
    });
  }

  /**
   * Backward-compatible material issue method delegating atomically to InventoryIssuance & MaterialIssue.
   */
  async issueMaterial(
    branchId: string,
    issuerId: string,
    data: { studentId: string; itemId: string; quantity: number; remarks?: string },
  ) {
    const result = await this.issueInventory(
      branchId,
      issuerId,
      data.itemId,
      {
        issueType: InventoryIssueType.STUDENT_ISSUE,
        studentId: data.studentId,
        quantity: data.quantity,
        recipientNote: data.remarks,
      },
      { skipIssuableFlagCheck: true },
    );

    const legacyIssue = await this.prisma.materialIssue.create({
      data: {
        studentId: data.studentId,
        itemId: data.itemId,
        quantity: data.quantity,
        issuedById: issuerId,
        branchId,
      },
    });

    return {
      ...legacyIssue,
      issuance: result.issuance,
      feeInstallment: result.feeInstallment,
    };
  }

  /**
   * Restock an item while creating an audit-trailed RESTOCK InventoryIssuance,
   * StockTransaction, and InventoryPurchase ledger entry.
   */
  async restockItem(
    branchId: string,
    issuerId: string,
    itemId: string,
    dtoOrQty: RestockInventoryItemDto | number,
    legacyRemarks?: string,
    actor?: { name?: string | null; role?: string | null },
  ) {
    const restockDto: RestockInventoryItemDto =
      typeof dtoOrQty === 'number'
        ? { quantity: dtoOrQty, remarks: legacyRemarks }
        : dtoOrQty;

    return this.issueInventory(
      branchId,
      issuerId,
      itemId,
      {
        issueType: InventoryIssueType.RESTOCK,
        quantity: restockDto.quantity,
        recipientNote:
          restockDto.remarks ||
          (restockDto.invoiceNumber
            ? `Stock replenished (Invoice: ${restockDto.invoiceNumber})`
            : 'Stock replenished'),
      },
      {
        actorName: actor?.name ?? null,
        actorRole: actor?.role ?? null,
        restockMeta: restockDto,
      },
    );
  }

  /**
   * Add stock to an existing item (legacy endpoint)
   */
  async addStock(branchId: string, itemId: string, quantity: number, remarks?: string) {
    if (quantity <= 0) throw new BadRequestException('Quantity must be greater than zero.');

    return this.prisma.$transaction(async (tx) => {
      const existing = await tx.inventoryItem.findFirst({
        where: { id: itemId, branchId },
        select: { id: true },
      });
      if (!existing) {
        throw new NotFoundException('Inventory item not found in this branch.');
      }

      const item = await tx.inventoryItem.update({
        where: { id: itemId },
        data: { stockQuantity: { increment: quantity } },
      });

      await tx.stockTransaction.create({
        data: {
          itemId,
          branchId,
          type: StockTransactionType.IN,
          quantity,
          remarks: remarks || 'Stock added manually',
        },
      });

      return item;
    });
  }

  /**
   * List issuance / restock / internal-use history for the active branch
   */
  async getIssuances(
    branchId: string,
    filters?: {
      issueType?: InventoryIssueType;
      studentId?: string;
      itemId?: string;
    },
  ) {
    const rows = await this.prisma.inventoryIssuance.findMany({
      where: {
        branchId,
        ...(filters?.issueType ? { issueType: filters.issueType } : {}),
        ...(filters?.studentId ? { studentId: filters.studentId } : {}),
        ...(filters?.itemId ? { itemId: filters.itemId } : {}),
      },
      include: {
        item: { select: { id: true, name: true, sku: true, category: true, unit: true, price: true } },
        kitItem: {
          select: {
            id: true,
            name: true,
            category: true,
            subjectName: true,
            parent: { select: { id: true, name: true, subjectName: true } },
          },
        },
        student: { select: { id: true, firstName: true, lastName: true, enrollmentNumber: true } },
        session: { select: { id: true, name: true } },
        issuedBy: { select: { id: true, name: true, email: true } },
        admissionTakenBy: { select: { id: true, name: true, email: true } },
        feeInstallment: {
          select: { id: true, amountDue: true, amountPaid: true, status: true, dueDate: true },
        },
      },
      orderBy: { issuedAt: 'desc' },
      take: 200,
    });

    const now = new Date();
    return rows.map((row) => this.shapeIssuanceWithStatus(row, now));
  }

  /**
   * Fetch all inventory items issued to a specific student along with live fee payment state
   */
  async getStudentInventory(studentId: string, branchId: string) {
    const student = await this.prisma.student.findFirst({
      where: { id: studentId, branchId, deletedAt: null },
      select: { id: true },
    });
    if (!student) {
      throw new NotFoundException('Student not found in this branch.');
    }

    return this.getIssuances(branchId, {
      issueType: InventoryIssueType.STUDENT_ISSUE,
      studentId,
    });
  }

  /**
   * Compute live inventory KPIs (purchased amount, expense, stock value, issued value, overrides).
   */
  async getInventoryKpis(branchId: string) {
    const [items, purchaseAgg, issuanceAgg, freeKitCount, chargedRepeatCount, discountCount] =
      await Promise.all([
        this.prisma.inventoryItem.findMany({
          where: { branchId },
          select: { stockQuantity: true, minStockThreshold: true, price: true, unitPurchaseCost: true },
        }),
        typeof (this.prisma as any).inventoryPurchase?.aggregate === 'function'
          ? (this.prisma as any).inventoryPurchase.aggregate({
              where: { branchId },
              _sum: { totalAmount: true },
              _count: { _all: true },
            })
          : Promise.resolve({ _sum: { totalAmount: 0 }, _count: { _all: 0 } }),
        typeof (this.prisma as any).inventoryIssuance?.aggregate === 'function'
          ? (this.prisma as any).inventoryIssuance.aggregate({
              where: { branchId, issueType: InventoryIssueType.STUDENT_ISSUE },
              _sum: { totalAmount: true },
            })
          : Promise.resolve({ _sum: { totalAmount: 0 } }),
        typeof (this.prisma as any).inventoryIssuance?.count === 'function'
          ? (this.prisma as any).inventoryIssuance.count({
              where: {
                branchId,
                issueType: InventoryIssueType.STUDENT_ISSUE,
                settlementStatus: 'FREE_ADMISSION_KIT',
              },
            })
          : Promise.resolve(0),
        typeof (this.prisma as any).inventoryIssuance?.count === 'function'
          ? (this.prisma as any).inventoryIssuance.count({
              where: {
                branchId,
                issueType: InventoryIssueType.STUDENT_ISSUE,
                wasPreviouslyIssued: true,
              },
            })
          : Promise.resolve(0),
        typeof (this.prisma as any).inventoryIssuance?.count === 'function'
          ? (this.prisma as any).inventoryIssuance.count({
              where: {
                branchId,
                issueType: InventoryIssueType.STUDENT_ISSUE,
                isSuperAdminDiscounted: true,
              },
            })
          : Promise.resolve(0),
      ]);

    const totalItems = items.length;
    let totalStockUnits = 0;
    let lowStockCount = 0;
    let currentStockValue = 0;

    for (const item of items) {
      totalStockUnits += item.stockQuantity;
      if (item.stockQuantity <= item.minStockThreshold) lowStockCount += 1;
      const valuationRate = item.unitPurchaseCost > 0 ? item.unitPurchaseCost : item.price;
      currentStockValue += item.stockQuantity * valuationRate;
    }

    const totalPurchasedAmount = Number(purchaseAgg?._sum?.totalAmount ?? 0);
    return {
      totalItems,
      totalStockUnits,
      lowStockCount,
      totalPurchasedAmount,
      totalInventoryExpense: totalPurchasedAmount,
      currentStockValue,
      totalIssuedValue: Number(issuanceAgg?._sum?.totalAmount ?? 0),
      freeKitIssuedCount: Number(freeKitCount ?? 0),
      chargedRepeatCount: Number(chargedRepeatCount ?? 0),
      superAdminDiscountCount: Number(discountCount ?? 0),
      purchaseEntriesCount: Number(purchaseAgg?._count?._all ?? 0),
    };
  }

  /**
   * List inventory purchases / restocks with supplier & invoice provenance.
   */
  async getPurchaseHistory(branchId: string, itemId?: string) {
    const rows = await (this.prisma as any).inventoryPurchase.findMany({
      where: {
        branchId,
        ...(itemId ? { itemId } : {}),
      },
      include: {
        item: { select: { id: true, name: true, sku: true, unit: true, category: true } },
        recordedBy: { select: { id: true, name: true, email: true } },
      },
      orderBy: [{ purchaseDate: 'desc' }, { createdAt: 'desc' }],
      take: 200,
    });

    return rows.map((row: any) => ({
      ...row,
      itemName: row.item?.name ?? null,
      itemSku: row.item?.sku ?? null,
      recordedByName: row.recordedBy?.name || row.recordedBy?.email || null,
    }));
  }

  /**
   * Return the branch's hierarchical Admission Kit catalog (Bag, Modules -> Subjects -> Sub-modules, T-Shirt, Umbrella).
   */
  async getAdmissionKitTree(branchId: string) {
    const rows = await (this.prisma as any).admissionKitItem.findMany({
      where: { branchId },
      include: {
        inventoryItem: {
          select: {
            id: true,
            name: true,
            sku: true,
            stockQuantity: true,
            price: true,
            unit: true,
          },
        },
      },
      orderBy: [{ sortOrder: 'asc' }, { name: 'asc' }],
    });

    return buildAdmissionKitTree(rows);
  }

  private mapKitCategoryToInventoryCategory(cat: AdmissionKitCategory): InventoryCategory {
    switch (cat) {
      case AdmissionKitCategory.BAG:
        return InventoryCategory.MERCH;
      case AdmissionKitCategory.MODULE:
        return InventoryCategory.STUDY_MATERIAL;
      case AdmissionKitCategory.APPAREL:
        return InventoryCategory.UNIFORM;
      case AdmissionKitCategory.ACCESSORY:
        return InventoryCategory.MERCH;
      default:
        return InventoryCategory.OTHER;
    }
  }

  /**
   * Create a hierarchical Admission Kit node (group/folder or stocked leaf item).
   * When a stocked leaf is created without an existing inventoryItemId, auto-provisions an InventoryItem.
   */
  async createAdmissionKitItem(branchId: string, dto: CreateAdmissionKitItemDto, recorderId?: string | null) {
    return this.prisma.$transaction(async (tx) => {
      if (dto.parentId) {
        const parent = await (tx as any).admissionKitItem.findFirst({
          where: { id: dto.parentId, branchId },
          select: { id: true, subjectName: true },
        });
        if (!parent) {
          throw new NotFoundException('Parent admission kit folder/item not found in this branch.');
        }
      }

      let inventoryItemId = dto.inventoryItemId ?? null;
      if (inventoryItemId) {
        const item = await tx.inventoryItem.findFirst({
          where: { id: inventoryItemId, branchId },
          select: { id: true },
        });
        if (!item) {
          throw new NotFoundException('Linked inventory item not found in this branch.');
        }
      } else if (!dto.isGroupOnly) {
        const cleanSlug = dto.name
          .toUpperCase()
          .replace(/[^A-Z0-9]+/g, '-')
          .replace(/^-+|-+$/g, '')
          .slice(0, 18);
        const generatedSku =
          dto.sku?.trim() ||
          `KIT-${cleanSlug || 'ITEM'}-${Math.random().toString(36).slice(2, 6).toUpperCase()}`;
        const initialStock = Math.max(0, Math.trunc(dto.initialStock ?? 0));
        const unitPrice = Math.max(0, Math.trunc(dto.unitPrice ?? 0));
        const isFreeOnAdmission = dto.isIncludedFreeOnAdmission ?? true;

        const createdItem = await tx.inventoryItem.create({
          data: {
            branchId,
            name: dto.subjectName ? `${dto.subjectName} — ${dto.name}` : dto.name,
            category: this.mapKitCategoryToInventoryCategory(dto.category),
            sku: generatedSku,
            price: unitPrice,
            minStockThreshold: 5,
            stockQuantity: initialStock,
            isStudentIssuable: true,
            isPaidForStudent: !isFreeOnAdmission && unitPrice > 0,
            unit: 'pcs',
          },
        });
        inventoryItemId = createdItem.id;

        if (initialStock > 0) {
          await tx.stockTransaction.create({
            data: {
              itemId: createdItem.id,
              branchId,
              type: StockTransactionType.IN,
              quantity: initialStock,
              remarks: `Initial stock for Admission Kit: ${dto.name}`,
            },
          });
          if (typeof (tx as any).inventoryPurchase?.create === 'function') {
            await (tx as any).inventoryPurchase.create({
              data: {
                branchId,
                itemId: createdItem.id,
                quantity: initialStock,
                unitCost: 0,
                totalAmount: 0,
                remarks: `Initial admission kit catalog stock (${dto.name})`,
                recordedById: recorderId ?? null,
              },
            });
          }
        }
      }

      return (tx as any).admissionKitItem.create({
        data: {
          branchId,
          parentId: dto.parentId ?? null,
          inventoryItemId,
          name: dto.name,
          category: dto.category,
          subjectName: dto.subjectName ?? null,
          size: dto.size ?? null,
          color: dto.color ?? null,
          description: dto.description ?? null,
          unitPrice: Math.max(0, Math.trunc(dto.unitPrice ?? 0)),
          isIncludedFreeOnAdmission: dto.isIncludedFreeOnAdmission ?? true,
          maxFreeQuantity: Math.max(1, Math.trunc(dto.maxFreeQuantity ?? 1)),
          sortOrder: dto.sortOrder ?? 0,
          isActive: true,
        },
        include: {
          inventoryItem: {
            select: { id: true, name: true, sku: true, stockQuantity: true, price: true, unit: true },
          },
        },
      });
    });
  }

  /**
   * Update an Admission Kit item/group node.
   */
  async updateAdmissionKitItem(branchId: string, id: string, dto: UpdateAdmissionKitItemDto) {
    const existing = await (this.prisma as any).admissionKitItem.findFirst({
      where: { id, branchId },
    });
    if (!existing) {
      throw new NotFoundException('Admission kit item not found in this branch.');
    }
    if (dto.parentId === id) {
      throw new BadRequestException('An admission kit item cannot be its own parent.');
    }

    return (this.prisma as any).admissionKitItem.update({
      where: { id },
      data: {
        ...(dto.name !== undefined ? { name: dto.name } : {}),
        ...(dto.category !== undefined ? { category: dto.category } : {}),
        ...(dto.parentId !== undefined ? { parentId: dto.parentId } : {}),
        ...(dto.inventoryItemId !== undefined ? { inventoryItemId: dto.inventoryItemId } : {}),
        ...(dto.subjectName !== undefined ? { subjectName: dto.subjectName } : {}),
        ...(dto.size !== undefined ? { size: dto.size } : {}),
        ...(dto.color !== undefined ? { color: dto.color } : {}),
        ...(dto.description !== undefined ? { description: dto.description } : {}),
        ...(dto.unitPrice !== undefined ? { unitPrice: dto.unitPrice } : {}),
        ...(dto.isIncludedFreeOnAdmission !== undefined
          ? { isIncludedFreeOnAdmission: dto.isIncludedFreeOnAdmission }
          : {}),
        ...(dto.maxFreeQuantity !== undefined ? { maxFreeQuantity: dto.maxFreeQuantity } : {}),
        ...(dto.sortOrder !== undefined ? { sortOrder: dto.sortOrder } : {}),
        ...(dto.isActive !== undefined ? { isActive: dto.isActive } : {}),
      },
      include: {
        inventoryItem: {
          select: { id: true, name: true, sku: true, stockQuantity: true, price: true, unit: true },
        },
      },
    });
  }

  /**
   * Provision a default starter Admission Kit tree (Bag, Modules -> Physics/Chemistry/Biology/Math, T-Shirt, Umbrella)
   * when the branch currently has an empty kit catalog.
   */
  async bootstrapDefaultAdmissionKit(branchId: string, recorderId?: string | null) {
    const existingCount = await (this.prisma as any).admissionKitItem.count({
      where: { branchId },
    });
    if (existingCount > 0) {
      return this.getAdmissionKitTree(branchId);
    }

    await this.createAdmissionKitItem(
      branchId,
      {
        name: 'Institute Student Bag',
        category: AdmissionKitCategory.BAG,
        unitPrice: 65000,
        initialStock: 25,
        isIncludedFreeOnAdmission: true,
        maxFreeQuantity: 1,
        sortOrder: 1,
      },
      recorderId,
    );

    const modulesRoot = await this.createAdmissionKitItem(
      branchId,
      {
        name: 'Study Modules',
        category: AdmissionKitCategory.MODULE,
        isGroupOnly: true,
        isIncludedFreeOnAdmission: true,
        sortOrder: 2,
      },
      recorderId,
    );

    const subjectDefs = [
      {
        subject: 'Physics',
        sortOrder: 1,
        children: ['Module 1: Mechanics', 'Module 2: Electrodynamics & Optics'],
      },
      {
        subject: 'Chemistry',
        sortOrder: 2,
        children: ['Physical Chemistry', 'Organic Chemistry', 'Inorganic Chemistry'],
      },
      {
        subject: 'Biology',
        sortOrder: 3,
        children: ['Botany Complete Set', 'Zoology Complete Set'],
      },
      {
        subject: 'Mathematics',
        sortOrder: 4,
        children: ['Algebra & Calculus', 'Coordinate Geometry & Vectors'],
      },
    ];

    for (const def of subjectDefs) {
      const subjectGroup = await this.createAdmissionKitItem(
        branchId,
        {
          name: def.subject,
          category: AdmissionKitCategory.MODULE,
          parentId: modulesRoot.id,
          subjectName: def.subject,
          isGroupOnly: true,
          isIncludedFreeOnAdmission: true,
          sortOrder: def.sortOrder,
        },
        recorderId,
      );

      for (let i = 0; i < def.children.length; i += 1) {
        await this.createAdmissionKitItem(
          branchId,
          {
            name: def.children[i],
            category: AdmissionKitCategory.MODULE,
            parentId: subjectGroup.id,
            subjectName: def.subject,
            unitPrice: 35000,
            initialStock: 30,
            isIncludedFreeOnAdmission: true,
            maxFreeQuantity: 1,
            sortOrder: i + 1,
          },
          recorderId,
        );
      }
    }

    await this.createAdmissionKitItem(
      branchId,
      {
        name: 'Institute T-Shirt',
        category: AdmissionKitCategory.APPAREL,
        size: 'M',
        color: 'Emerald / White',
        unitPrice: 45000,
        initialStock: 40,
        isIncludedFreeOnAdmission: true,
        maxFreeQuantity: 1,
        sortOrder: 3,
      },
      recorderId,
    );

    await this.createAdmissionKitItem(
      branchId,
      {
        name: 'Institute Umbrella',
        category: AdmissionKitCategory.ACCESSORY,
        color: 'Deep Emerald',
        unitPrice: 40000,
        initialStock: 20,
        isIncludedFreeOnAdmission: true,
        maxFreeQuantity: 1,
        sortOrder: 4,
      },
      recorderId,
    );

    return this.getAdmissionKitTree(branchId);
  }

  /**
   * Inspect student issuance history vs branch admission kit catalog for live FREE vs REPEAT-CHARGED indicators.
   */
  async getStudentKitEligibility(studentId: string, branchId: string) {
    return fetchStudentKitEligibility(this.prisma, studentId, branchId);
  }

  /**
   * Atomically issue multiple Admission Kit items/sub-modules to an existing student.
   */
  async issueAdmissionKit(
    branchId: string,
    issuerId: string,
    dto: IssueAdmissionKitDto,
    options?: {
      actorName?: string | null;
      actorRole?: string | null;
      ip?: string | null;
      userAgent?: string | null;
    },
  ) {
    if (!dto.selections || dto.selections.length === 0) {
      throw new BadRequestException('Select at least one kit item or sub-module to issue.');
    }

    return this.prisma.$transaction(async (tx) => {
      const student = await tx.student.findFirst({
        where: { id: dto.studentId, branchId, deletedAt: null },
        select: {
          id: true,
          firstName: true,
          lastName: true,
          sessionId: true,
          admittedById: true,
          admittedBy: { select: { id: true, name: true, email: true } },
        },
      });
      if (!student) {
        throw new NotFoundException('Student not found in this branch.');
      }

      let resolvedSessionId = dto.sessionId ?? student.sessionId ?? null;
      if (!resolvedSessionId) {
        const currentSession = await tx.academicSession.findFirst({
          where: { branchId, isCurrent: true, isActive: true },
          select: { id: true },
        });
        resolvedSessionId = currentSession?.id ?? null;
      }

      let admissionTakenById = dto.admissionTakenById ?? student.admittedById ?? null;
      let admissionTakenByName =
        dto.admissionTakenByName?.trim() ||
        student.admittedBy?.name?.trim() ||
        student.admittedBy?.email ||
        null;

      if (!admissionTakenById) {
        const prov = await resolveStudentAdmissionProvenance(tx, branchId, student.id);
        admissionTakenById = prov.admissionTakenById;
        admissionTakenByName = admissionTakenByName ?? prov.admissionTakenByName;
      }

      const issuances = await issueAdmissionKitSelectionsInTx(tx, {
        branchId,
        studentId: student.id,
        studentName: `${student.firstName} ${student.lastName}`.trim(),
        sessionId: resolvedSessionId,
        issuerId,
        issuerName: options?.actorName ?? null,
        actorRole: options?.actorRole ?? null,
        admissionTakenById,
        admissionTakenByName,
        selections: dto.selections,
        isAdmissionTime: false,
        customUnitPrice: dto.customUnitPrice,
        discountRemark: dto.discountRemark,
        ip: options?.ip ?? null,
        userAgent: options?.userAgent ?? null,
      });

      return {
        issuances: issuances.map((row) => this.shapeIssuanceWithStatus(row)),
        count: issuances.length,
      };
    });
  }

  private async checkLowStock(item: {
    id: string;
    name: string;
    sku: string;
    stockQuantity: number;
    minStockThreshold: number;
    branchId: string;
  }) {
    if (item.stockQuantity <= item.minStockThreshold) {
      this.logger.warn(
        `LOW STOCK ALERT: Item [${item.sku}] ${item.name} is at ${item.stockQuantity} (Threshold: ${item.minStockThreshold}). Branch: ${item.branchId}`,
      );
    }
  }
}
