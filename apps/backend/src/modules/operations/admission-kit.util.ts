import {
  BadRequestException,
  ForbiddenException,
  NotFoundException,
} from '@nestjs/common';
import {
  AdmissionKitCategory,
  AuditAction,
  FeeChargeType,
  InstallmentStatus,
  InventoryIssueType,
  InventorySettlementStatus,
  Prisma,
  StockTransactionType,
} from '@prisma/client';
import type {
  AdmissionKitNode,
  AdmissionKitSelectionInput,
  StudentKitEligibilityItem,
  StudentKitEligibilityResponse,
} from '@nkc/shared-types';

export function toUtcDateMidnight(date: Date): Date {
  return new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()));
}

export function formatRupeesFromPaise(paise: number): string {
  const safe = Math.max(0, Math.round(Number(paise) || 0));
  const rupees = safe / 100;
  return Number.isInteger(rupees)
    ? `₹${rupees.toLocaleString('en-IN')}`
    : `₹${rupees.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

export async function getOrCreateInventoryFeeStructureInTx(
  tx: Prisma.TransactionClient,
  branchId: string,
  sessionId?: string | null,
) {
  const structureName = 'Inventory & Materials';
  await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtext(${branchId}), hashtext(${`fee_structure:${structureName}`}))::text`;

  const existing = await tx.feeStructure.findFirst({
    where: { branchId, name: structureName, isArchived: false },
  });
  if (existing) {
    return existing;
  }

  return tx.feeStructure.create({
    data: {
      branchId,
      name: structureName,
      totalAmount: 100,
      tuitionAmount: 0,
      hostelAmount: 0,
      messAmount: 0,
      otherAmount: 100,
      defaultInstallments: 1,
      installmentIntervalDays: 30,
      isArchived: false,
      ...(sessionId ? { sessionId } : {}),
    },
  });
}

export interface StudentAdmissionProvenance {
  admissionTakenById: string | null;
  admissionTakenByName: string | null;
}

export async function resolveStudentAdmissionProvenance(
  prismaOrTx: any,
  branchId: string,
  studentId: string,
): Promise<StudentAdmissionProvenance> {
  let admissionTakenById: string | null = null;
  let admissionTakenByName: string | null = null;

  if (typeof prismaOrTx?.student?.findFirst === 'function') {
    const stu = await prismaOrTx.student.findFirst({
      where: { id: studentId, branchId },
      select: {
        admittedById: true,
        admittedBy: { select: { id: true, name: true, email: true } },
      },
    });
    if (stu?.admittedById) {
      admissionTakenById = stu.admittedById;
      admissionTakenByName =
        stu.admittedBy?.name?.trim() || stu.admittedBy?.email || null;
    }
  }

  if (!admissionTakenById && typeof prismaOrTx?.auditLog?.findFirst === 'function') {
    const createAudit = await prismaOrTx.auditLog.findFirst({
      where: {
        branchId,
        studentId,
        entity: 'Student',
        action: AuditAction.CREATE,
      },
      orderBy: { createdAt: 'asc' },
      select: {
        userId: true,
        actorName: true,
        user: { select: { id: true, name: true, email: true } },
      },
    });
    if (createAudit) {
      admissionTakenById = createAudit.userId ?? null;
      admissionTakenByName =
        createAudit.actorName?.trim() ||
        createAudit.user?.name?.trim() ||
        createAudit.user?.email ||
        null;
    }
  }

  return { admissionTakenById, admissionTakenByName };
}

export async function countPriorStudentIssuancesInTx(
  tx: any,
  branchId: string,
  studentId: string,
  itemId: string,
  kitItemId?: string | null,
): Promise<number> {
  if (typeof tx?.inventoryIssuance?.count === 'function') {
    return tx.inventoryIssuance.count({
      where: {
        branchId,
        studentId,
        issueType: InventoryIssueType.STUDENT_ISSUE,
        OR: kitItemId ? [{ itemId }, { kitItemId }] : [{ itemId }],
      },
    });
  }
  if (typeof tx?.inventoryIssuance?.findFirst === 'function') {
    const prior = await tx.inventoryIssuance.findFirst({
      where: {
        branchId,
        studentId,
        issueType: InventoryIssueType.STUDENT_ISSUE,
        OR: kitItemId ? [{ itemId }, { kitItemId }] : [{ itemId }],
      },
      select: { id: true },
    });
    return prior ? 1 : 0;
  }
  return 0;
}

export interface ComputedIssuePricing {
  settlementStatus: InventorySettlementStatus;
  isPaid: boolean;
  originalUnitPrice: number;
  chargedUnitPrice: number;
  totalChargedAmount: number;
  createFeeInstallment: boolean;
  isSuperAdminDiscounted: boolean;
  superAdminDiscountRemark: string | null;
}

export function computeStudentIssuePricing(params: {
  itemPrice: number;
  isPaidForStudent: boolean;
  kitUnitPrice?: number | null;
  isIncludedFreeOnAdmission?: boolean;
  maxFreeQuantity?: number;
  wasPreviouslyIssued: boolean;
  priorIssuedQty?: number;
  quantity: number;
  isPaidOverride?: boolean;
  unitPriceOverride?: number;
  customUnitPrice?: number;
  discountRemark?: string;
  actorRole?: string | null;
}): ComputedIssuePricing {
  const {
    itemPrice,
    isPaidForStudent,
    kitUnitPrice,
    isIncludedFreeOnAdmission = false,
    maxFreeQuantity = 1,
    wasPreviouslyIssued,
    priorIssuedQty = 0,
    quantity,
    isPaidOverride,
    unitPriceOverride,
    customUnitPrice,
    discountRemark,
    actorRole,
  } = params;

  const standardUnitPrice = Math.max(
    0,
    kitUnitPrice !== undefined && kitUnitPrice !== null && kitUnitPrice > 0
      ? kitUnitPrice
      : itemPrice,
  );

  // Strict RBAC check: ONLY SUPER_ADMIN can use customUnitPrice or lower unitPriceOverride
  if (customUnitPrice !== undefined && customUnitPrice !== null) {
    if (actorRole !== 'SUPER_ADMIN') {
      throw new ForbiddenException(
        'Only Super Admin can issue inventory items at a custom discounted price.',
      );
    }

    const cleanCustomPrice = Math.max(0, Math.trunc(customUnitPrice));
    const totalChargedAmount = cleanCustomPrice * quantity;
    const cleanRemark = discountRemark?.trim();
    const autoRemark =
      standardUnitPrice !== cleanCustomPrice
        ? `Super Admin discounted price (${formatRupeesFromPaise(standardUnitPrice)} → ${formatRupeesFromPaise(cleanCustomPrice)})`
        : `Super Admin settled price (${formatRupeesFromPaise(cleanCustomPrice)})`;

    return {
      settlementStatus: InventorySettlementStatus.SUPER_ADMIN_SETTLED,
      isPaid: true,
      originalUnitPrice: standardUnitPrice,
      chargedUnitPrice: cleanCustomPrice,
      totalChargedAmount,
      createFeeInstallment: false, // Super Admin discounted settlement never adds debt to student ledger
      isSuperAdminDiscounted: true,
      superAdminDiscountRemark: cleanRemark
        ? `${autoRemark} — ${cleanRemark}`
        : autoRemark,
    };
  }

  if (
    unitPriceOverride !== undefined &&
    unitPriceOverride !== null &&
    actorRole &&
    actorRole !== 'SUPER_ADMIN' &&
    unitPriceOverride !== standardUnitPrice
  ) {
    throw new ForbiddenException(
      'Only Super Admin can issue inventory items at a custom discounted price.',
    );
  }

  // Explicit free override
  if (isPaidOverride === false) {
    return {
      settlementStatus: InventorySettlementStatus.FREE_ADMISSION_KIT,
      isPaid: false,
      originalUnitPrice: standardUnitPrice,
      chargedUnitPrice: 0,
      totalChargedAmount: 0,
      createFeeInstallment: false,
      isSuperAdminDiscounted: false,
      superAdminDiscountRemark: null,
    };
  }

  // First-time free admission kit entitlement (unless caller explicitly requested paid override)
  const remainingFreeSlots = Math.max(0, maxFreeQuantity - priorIssuedQty);
  if (
    isIncludedFreeOnAdmission &&
    !wasPreviouslyIssued &&
    isPaidOverride !== true &&
    quantity <= remainingFreeSlots
  ) {
    return {
      settlementStatus: InventorySettlementStatus.FREE_ADMISSION_KIT,
      isPaid: false,
      originalUnitPrice: standardUnitPrice,
      chargedUnitPrice: 0,
      totalChargedAmount: 0,
      createFeeInstallment: false,
      isSuperAdminDiscounted: false,
      superAdminDiscountRemark: null,
    };
  }

  // Repeat issuance OR paid item OR explicit paid override
  const shouldCharge =
    wasPreviouslyIssued || isPaidOverride === true || isPaidForStudent;

  if (!shouldCharge) {
    return {
      settlementStatus: InventorySettlementStatus.FREE_ADMISSION_KIT,
      isPaid: false,
      originalUnitPrice: standardUnitPrice,
      chargedUnitPrice: 0,
      totalChargedAmount: 0,
      createFeeInstallment: false,
      isSuperAdminDiscounted: false,
      superAdminDiscountRemark: null,
    };
  }

  const effectiveUnitPrice = Math.max(
    0,
    unitPriceOverride !== undefined && unitPriceOverride !== null
      ? Math.trunc(unitPriceOverride)
      : standardUnitPrice,
  );
  const totalChargedAmount = effectiveUnitPrice * quantity;

  if (totalChargedAmount <= 0) {
    return {
      settlementStatus: wasPreviouslyIssued
        ? InventorySettlementStatus.PAID_ON_ISSUE
        : InventorySettlementStatus.FREE_ADMISSION_KIT,
      isPaid: false,
      originalUnitPrice: standardUnitPrice,
      chargedUnitPrice: 0,
      totalChargedAmount: 0,
      createFeeInstallment: false,
      isSuperAdminDiscounted: false,
      superAdminDiscountRemark: null,
    };
  }

  return {
    settlementStatus: InventorySettlementStatus.CHARGED_TO_FEE_LEDGER,
    isPaid: true,
    originalUnitPrice: standardUnitPrice,
    chargedUnitPrice: effectiveUnitPrice,
    totalChargedAmount,
    createFeeInstallment: true,
    isSuperAdminDiscounted: false,
    superAdminDiscountRemark: null,
  };
}

export function buildAdmissionKitTree(rows: any[]): AdmissionKitNode[] {
  const byId = new Map<string, AdmissionKitNode>();
  const roots: AdmissionKitNode[] = [];

  for (const row of rows) {
    byId.set(row.id, {
      id: row.id,
      branchId: row.branchId,
      parentId: row.parentId ?? null,
      inventoryItemId: row.inventoryItemId ?? null,
      name: row.name,
      category: row.category,
      subjectName: row.subjectName ?? null,
      size: row.size ?? null,
      color: row.color ?? null,
      description: row.description ?? null,
      unitPrice: Number(row.unitPrice ?? row.inventoryItem?.price ?? 0),
      isIncludedFreeOnAdmission: Boolean(row.isIncludedFreeOnAdmission),
      maxFreeQuantity: Number(row.maxFreeQuantity ?? 1),
      sortOrder: Number(row.sortOrder ?? 0),
      isActive: Boolean(row.isActive),
      stockQuantity: Number(row.inventoryItem?.stockQuantity ?? 0),
      sku: row.inventoryItem?.sku ?? null,
      inventoryItem: row.inventoryItem
        ? {
            id: row.inventoryItem.id,
            name: row.inventoryItem.name,
            sku: row.inventoryItem.sku,
            stockQuantity: Number(row.inventoryItem.stockQuantity ?? 0),
            price: Number(row.inventoryItem.price ?? 0),
            unit: row.inventoryItem.unit || 'pcs',
          }
        : null,
      children: [],
    });
  }

  for (const node of byId.values()) {
    if (node.parentId && byId.has(node.parentId)) {
      byId.get(node.parentId)!.children.push(node);
    } else {
      roots.push(node);
    }
  }

  const sortNodes = (nodes: AdmissionKitNode[]) => {
    nodes.sort((a, b) => a.sortOrder - b.sortOrder || a.name.localeCompare(b.name));
    for (const n of nodes) {
      if (n.children.length > 0) {
        sortNodes(n.children);
      }
    }
  };
  sortNodes(roots);

  return roots;
}

export async function fetchStudentKitEligibility(
  prisma: any,
  studentId: string,
  branchId: string,
): Promise<StudentKitEligibilityResponse> {
  const student = await prisma.student.findFirst({
    where: { id: studentId, branchId, deletedAt: null },
    select: {
      id: true,
      admittedById: true,
      admittedBy: { select: { id: true, name: true, email: true } },
    },
  });

  if (!student) {
    throw new NotFoundException('Student not found in this branch.');
  }

  const [provenance, kitRows, priorIssuances] = await Promise.all([
    student.admittedById
      ? Promise.resolve({
          admissionTakenById: student.admittedById,
          admissionTakenByName:
            student.admittedBy?.name?.trim() || student.admittedBy?.email || null,
        })
      : resolveStudentAdmissionProvenance(prisma, branchId, studentId),
    prisma.admissionKitItem.findMany({
      where: { branchId, isActive: true },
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
    }),
    prisma.inventoryIssuance.findMany({
      where: {
        branchId,
        studentId,
        issueType: InventoryIssueType.STUDENT_ISSUE,
      },
      select: {
        id: true,
        itemId: true,
        kitItemId: true,
        quantity: true,
        variantSize: true,
        issuedAt: true,
        issuedByName: true,
        issuedBy: { select: { name: true, email: true } },
      },
      orderBy: { issuedAt: 'desc' },
    }),
  ]);

  const tree = buildAdmissionKitTree(kitRows);
  let flatEligibleCount = 0;
  let flatPreviouslyIssuedCount = 0;

  const mapNode = (node: AdmissionKitNode): StudentKitEligibilityItem => {
    const matched = priorIssuances.filter(
      (iss: any) =>
        iss.kitItemId === node.id ||
        (node.inventoryItemId && iss.itemId === node.inventoryItemId),
    );
    const alreadyIssuedCount = matched.reduce(
      (sum: number, iss: any) => sum + Number(iss.quantity || 1),
      0,
    );
    const latest = matched[0];
    const previousSizes = Array.from(
      new Set(
        matched
          .map((m: any) => m.variantSize)
          .filter((s: unknown): s is string => typeof s === 'string' && s.trim().length > 0),
      ),
    );

    const children = node.children.map(mapNode);
    const isSelectableLeaf = Boolean(node.inventoryItemId) || children.length === 0;
    const eligibleForFreeIssue =
      isSelectableLeaf &&
      node.isIncludedFreeOnAdmission &&
      alreadyIssuedCount < Math.max(1, node.maxFreeQuantity);

    if (node.inventoryItemId) {
      if (alreadyIssuedCount > 0) flatPreviouslyIssuedCount += 1;
      else if (eligibleForFreeIssue) flatEligibleCount += 1;
    }

    const applicableUnitPrice = eligibleForFreeIssue
      ? 0
      : Math.max(0, node.unitPrice || node.inventoryItem?.price || 0);

    return {
      kitItemId: node.id,
      inventoryItemId: node.inventoryItemId,
      parentId: node.parentId,
      name: node.name,
      category: node.category as AdmissionKitCategory,
      subjectName: node.subjectName,
      size: node.size,
      color: node.color,
      stockQuantity: node.stockQuantity,
      unitPrice: node.unitPrice,
      isIncludedFreeOnAdmission: node.isIncludedFreeOnAdmission,
      alreadyIssuedCount,
      lastIssuedAt: latest?.issuedAt ? new Date(latest.issuedAt).toISOString() : null,
      lastIssuedByName:
        latest?.issuedByName ||
        latest?.issuedBy?.name ||
        latest?.issuedBy?.email ||
        null,
      previousSizes: previousSizes as string[],
      eligibleForFreeIssue,
      applicableUnitPrice,
      ...(children.length > 0 ? { children } : {}),
    };
  };

  return {
    studentId,
    admissionTakenById: provenance.admissionTakenById,
    admissionTakenByName: provenance.admissionTakenByName,
    items: tree.map(mapNode),
    flatEligibleCount,
    flatPreviouslyIssuedCount,
  };
}

export async function issueAdmissionKitSelectionsInTx(
  tx: any,
  params: {
    branchId: string;
    studentId: string;
    studentName: string;
    sessionId: string | null;
    issuerId: string;
    issuerName: string | null;
    actorRole?: string | null;
    admissionTakenById: string | null;
    admissionTakenByName: string | null;
    selections: AdmissionKitSelectionInput[];
    isAdmissionTime?: boolean;
    customUnitPrice?: number;
    discountRemark?: string;
    ip?: string | null;
    userAgent?: string | null;
  },
) {
  const {
    branchId,
    studentId,
    studentName,
    sessionId,
    issuerId,
    issuerName,
    actorRole,
    admissionTakenById,
    admissionTakenByName,
    selections,
    isAdmissionTime = false,
    customUnitPrice,
    discountRemark,
    ip,
    userAgent,
  } = params;

  const createdIssuances: any[] = [];

  for (const sel of selections) {
    const qty = Math.max(1, Math.trunc(Number(sel.quantity) || 1));
    let kitItem: any = null;
    if (sel.kitItemId && typeof tx.admissionKitItem?.findFirst === 'function') {
      kitItem = await tx.admissionKitItem.findFirst({
        where: { id: sel.kitItemId, branchId },
        include: { parent: { select: { id: true, name: true, subjectName: true } } },
      });
      if (!kitItem) {
        throw new NotFoundException('Selected admission kit item does not exist in this branch.');
      }
    }

    const targetInventoryItemId = sel.inventoryItemId ?? kitItem?.inventoryItemId ?? null;
    if (!targetInventoryItemId) {
      throw new BadRequestException(
        `Kit group "${kitItem?.name || 'Group'}" is a folder/category node — please select an individual module or stocked item.`,
      );
    }

    const item = await tx.inventoryItem.findFirst({
      where: { id: targetInventoryItemId, branchId },
    });
    if (!item) {
      throw new NotFoundException('Linked inventory item for admission kit was not found.');
    }

    const decremented = await tx.inventoryItem.updateMany({
      where: {
        id: item.id,
        branchId,
        stockQuantity: { gte: qty },
      },
      data: {
        stockQuantity: { decrement: qty },
      },
    });
    if (decremented.count === 0) {
      throw new BadRequestException(
        `Insufficient stock for "${kitItem?.name || item.name}". Only ${item.stockQuantity} ${item.unit} available (requested ${qty}).`,
      );
    }

    const priorCount = isAdmissionTime
      ? 0
      : await countPriorStudentIssuancesInTx(tx, branchId, studentId, item.id, kitItem?.id);
    const wasPreviouslyIssued = priorCount > 0;

    const pricing = computeStudentIssuePricing({
      itemPrice: item.price,
      isPaidForStudent: item.isPaidForStudent,
      kitUnitPrice: kitItem?.unitPrice ?? item.price,
      isIncludedFreeOnAdmission: kitItem?.isIncludedFreeOnAdmission ?? isAdmissionTime,
      maxFreeQuantity: kitItem?.maxFreeQuantity ?? 1,
      wasPreviouslyIssued,
      priorIssuedQty: priorCount,
      quantity: qty,
      customUnitPrice,
      discountRemark,
      actorRole,
    });

    const displayItemLabel = kitItem?.parent?.name
      ? `${kitItem.parent.name} → ${kitItem.name}`
      : kitItem?.name || item.name;

    await tx.stockTransaction.create({
      data: {
        itemId: item.id,
        branchId,
        type: StockTransactionType.OUT,
        quantity: qty,
        remarks: isAdmissionTime
          ? `Admission Kit free issue to ${studentName}: ${displayItemLabel}`
          : sel.notes?.trim() || `Kit issue to ${studentName}: ${displayItemLabel}`,
      },
    });

    let createdInstallment: any = null;
    if (pricing.createFeeInstallment && pricing.totalChargedAmount > 0) {
      const sysStructure = await getOrCreateInventoryFeeStructureInTx(tx, branchId, sessionId);
      const dueDate = toUtcDateMidnight(new Date());
      dueDate.setUTCDate(dueDate.getUTCDate() + 7);
      createdInstallment = await tx.feeInstallment.create({
        data: {
          studentId,
          feeStructureId: sysStructure.id,
          sessionId,
          dueDate,
          amountDue: pricing.totalChargedAmount,
          amountPaid: 0,
          status: InstallmentStatus.PENDING,
          chargeType: FeeChargeType.INVENTORY_ITEM,
          label: `Inventory (Repeat Issue): ${displayItemLabel} × ${qty}`,
          baseAmount: pricing.totalChargedAmount,
          tuitionComponent: 0,
          hostelComponent: 0,
          messComponent: 0,
          otherComponent: pricing.totalChargedAmount,
          discountPercent: 0,
          discountAmount: 0,
        },
        select: { id: true, amountDue: true, amountPaid: true, status: true, dueDate: true },
      });
    }

    const issuance = await tx.inventoryIssuance.create({
      data: {
        branchId,
        itemId: item.id,
        kitItemId: kitItem?.id ?? null,
        issueType: InventoryIssueType.STUDENT_ISSUE,
        studentId,
        sessionId,
        quantity: qty,
        isPaid: pricing.isPaid,
        unitPrice: pricing.chargedUnitPrice,
        totalAmount: pricing.totalChargedAmount,
        originalUnitPrice: pricing.originalUnitPrice,
        chargedUnitPrice: pricing.chargedUnitPrice,
        totalChargedAmount: pricing.totalChargedAmount,
        isAdmissionKitIssue: Boolean(kitItem || isAdmissionTime),
        wasPreviouslyIssued,
        isSuperAdminDiscounted: pricing.isSuperAdminDiscounted,
        superAdminDiscountRemark: pricing.superAdminDiscountRemark,
        settlementStatus: pricing.settlementStatus,
        variantSize: sel.variantSize?.trim() || kitItem?.size || null,
        variantColor: sel.variantColor?.trim() || kitItem?.color || null,
        admissionTakenById,
        admissionTakenByName,
        issuedById: issuerId,
        issuedByName: issuerName,
        recipientNote: sel.notes?.trim() || (isAdmissionTime ? 'Admission kit issuance' : null),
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
        student: { select: { id: true, firstName: true, lastName: true, enrollmentNumber: true } },
        session: { select: { id: true, name: true } },
        issuedBy: { select: { id: true, name: true, email: true } },
        admissionTakenBy: { select: { id: true, name: true, email: true } },
        feeInstallment: {
          select: { id: true, amountDue: true, amountPaid: true, status: true, dueDate: true },
        },
      },
    });

    if (typeof tx.auditLog?.create === 'function') {
      await tx.auditLog.create({
        data: {
          userId: issuerId,
          branchId,
          studentId,
          actorName: issuerName,
          actorRole: actorRole ?? null,
          module: 'INVENTORY',
          action: AuditAction.ISSUE,
          entity: 'InventoryIssuance',
          entityId: issuance.id,
          summary: `Issued ${qty} ${item.unit} of "${displayItemLabel}"${sel.variantSize ? ` (Size ${sel.variantSize})` : ''} to ${studentName} — ${
            pricing.isSuperAdminDiscounted
              ? pricing.superAdminDiscountRemark
              : pricing.createFeeInstallment
                ? `Repeat issue billed ${formatRupeesFromPaise(pricing.totalChargedAmount)} to Fee Ledger`
                : 'Free Admission Kit'
          }`,
          newData: {
            issuanceId: issuance.id,
            itemId: item.id,
            kitItemId: kitItem?.id ?? null,
            itemName: displayItemLabel,
            quantity: qty,
            variantSize: issuance.variantSize,
            variantColor: issuance.variantColor,
            wasPreviouslyIssued,
            settlementStatus: pricing.settlementStatus,
            originalUnitPrice: pricing.originalUnitPrice,
            chargedUnitPrice: pricing.chargedUnitPrice,
            totalChargedAmount: pricing.totalChargedAmount,
            isSuperAdminDiscounted: pricing.isSuperAdminDiscounted,
            superAdminDiscountRemark: pricing.superAdminDiscountRemark,
            admissionTakenByName,
            issuedByName: issuerName,
            feeInstallmentId: createdInstallment?.id ?? null,
          },
          ipAddress: ip ?? null,
          userAgent: userAgent ?? null,
        },
      });
    }

    createdIssuances.push(issuance);
  }

  return createdIssuances;
}
