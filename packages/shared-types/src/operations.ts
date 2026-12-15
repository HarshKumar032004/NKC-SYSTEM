import { z } from 'zod';

export const ROOM_TYPES = [
  'CLASSROOM',
  'SCIENCE_LAB',
  'COMPUTER_LAB',
  'SEMINAR_HALL',
  'AUDITORIUM',
  'LIBRARY',
  'OFFICE',
  'OTHER',
] as const;

export type RoomType = (typeof ROOM_TYPES)[number];

export const ROOM_TYPE_LABELS: Record<RoomType, string> = {
  CLASSROOM: 'Classroom',
  SCIENCE_LAB: 'Science Lab',
  COMPUTER_LAB: 'Computer Lab',
  SEMINAR_HALL: 'Seminar Hall',
  AUDITORIUM: 'Auditorium',
  LIBRARY: 'Library',
  OFFICE: 'Office',
  OTHER: 'Other',
};

export const ROOM_FACILITY_PRESETS = [
  'AC',
  'Projector',
  'Smartboard',
  'WiFi',
  'Audio System',
  'Lab Equipment',
  'CCTV',
  'Whiteboard',
] as const;

export const INVENTORY_CATEGORIES = [
  'BOOK',
  'STUDY_MATERIAL',
  'UNIFORM',
  'LAB_KIT',
  'STATIONERY',
  'ID_ACCESSORIES',
  'MERCH',
  'EQUIPMENT',
  'CONSUMABLE',
  'FURNITURE',
  'CLEANING_ITEMS',
  'OTHER',
] as const;

export type InventoryCategory = (typeof INVENTORY_CATEGORIES)[number];

export const INVENTORY_CATEGORY_LABELS: Record<InventoryCategory, string> = {
  BOOK: 'Book',
  STUDY_MATERIAL: 'Study Material',
  UNIFORM: 'Uniform',
  LAB_KIT: 'Lab Kit',
  STATIONERY: 'Stationery',
  ID_ACCESSORIES: 'ID & Accessories',
  MERCH: 'Merchandise',
  EQUIPMENT: 'Equipment',
  CONSUMABLE: 'Consumable',
  FURNITURE: 'Furniture',
  CLEANING_ITEMS: 'Cleaning Items',
  OTHER: 'Other',
};

export const INVENTORY_ISSUE_TYPES = [
  'STUDENT_ISSUE',
  'INTERNAL_USE',
  'RESTOCK',
  'ADJUSTMENT',
] as const;

export type InventoryIssueType = (typeof INVENTORY_ISSUE_TYPES)[number];

export const INVENTORY_ISSUE_TYPE_LABELS: Record<InventoryIssueType, string> = {
  STUDENT_ISSUE: 'Student Issue',
  INTERNAL_USE: 'Internal Use',
  RESTOCK: 'Restock',
  ADJUSTMENT: 'Stock Adjustment',
};

export const FEE_CHARGE_TYPES = [
  'TUITION_INSTALLMENT',
  'HOSTEL_MESS',
  'COMBINED_INSTALLMENT',
  'INVENTORY_ITEM',
  'FINE',
  'OTHER',
] as const;

export type FeeChargeType = (typeof FEE_CHARGE_TYPES)[number];

export const FEE_CHARGE_TYPE_LABELS: Record<FeeChargeType, string> = {
  TUITION_INSTALLMENT: 'Tuition Installment',
  HOSTEL_MESS: 'Hostel & Mess',
  COMBINED_INSTALLMENT: 'Combined Installment',
  INVENTORY_ITEM: 'Inventory Charge',
  FINE: 'Fine / Penalty',
  OTHER: 'Other Charge',
};

export const ADMISSION_KIT_CATEGORIES = [
  'BAG',
  'MODULE',
  'APPAREL',
  'ACCESSORY',
  'OTHER',
] as const;

export type AdmissionKitCategory = (typeof ADMISSION_KIT_CATEGORIES)[number];

export const ADMISSION_KIT_CATEGORY_LABELS: Record<AdmissionKitCategory, string> = {
  BAG: 'Student Bag',
  MODULE: 'Study Module',
  APPAREL: 'T-Shirt / Apparel',
  ACCESSORY: 'Accessory (Umbrella / ID)',
  OTHER: 'Other Kit Item',
};

export const APPAREL_SIZES = ['S', 'M', 'L', 'XL', 'XXL'] as const;
export type ApparelSize = (typeof APPAREL_SIZES)[number];

export const INVENTORY_SETTLEMENT_STATUSES = [
  'FREE_ADMISSION_KIT',
  'CHARGED_TO_FEE_LEDGER',
  'PAID_ON_ISSUE',
  'SUPER_ADMIN_SETTLED',
] as const;

export type InventorySettlementStatus = (typeof INVENTORY_SETTLEMENT_STATUSES)[number];

export const INVENTORY_SETTLEMENT_STATUS_LABELS: Record<InventorySettlementStatus, string> = {
  FREE_ADMISSION_KIT: 'Free Admission Kit',
  CHARGED_TO_FEE_LEDGER: 'Charged to Fee Ledger',
  PAID_ON_ISSUE: 'Paid on Issue',
  SUPER_ADMIN_SETTLED: 'Super Admin Settled (Discounted)',
};

export const AdmissionKitSelectionInputSchema = z
  .object({
    kitItemId: z.string().uuid().optional(),
    inventoryItemId: z.string().uuid().optional(),
    quantity: z.coerce.number().int().min(1).default(1),
    variantSize: z.string().max(30).optional(),
    variantColor: z.string().max(50).optional(),
    notes: z.string().max(500).optional(),
  })
  .refine((v) => Boolean(v.kitItemId || v.inventoryItemId), {
    message: 'Either kitItemId or inventoryItemId must be provided',
  });

export type AdmissionKitSelectionInput = z.infer<typeof AdmissionKitSelectionInputSchema>;

export interface InventoryPurchaseRecord {
  id: string;
  branchId: string;
  itemId: string;
  itemName?: string;
  itemSku?: string;
  invoiceNumber?: string | null;
  buyerName?: string | null;
  supplierName?: string | null;
  supplierContact?: string | null;
  purchaseDate: string;
  quantity: number;
  unitCost: number;
  totalAmount: number;
  remarks?: string | null;
  recordedById?: string | null;
  recordedByName?: string | null;
  createdAt: string;
}

export interface InventoryKpiSummary {
  totalItems: number;
  totalStockUnits: number;
  lowStockCount: number;
  totalPurchasedAmount: number;
  totalInventoryExpense: number;
  currentStockValue: number;
  totalIssuedValue: number;
  freeKitIssuedCount: number;
  chargedRepeatCount: number;
  superAdminDiscountCount: number;
  purchaseEntriesCount: number;
}

export interface AdmissionKitNode {
  id: string;
  branchId: string;
  parentId: string | null;
  inventoryItemId: string | null;
  name: string;
  category: AdmissionKitCategory;
  subjectName: string | null;
  size: string | null;
  color: string | null;
  description: string | null;
  unitPrice: number;
  isIncludedFreeOnAdmission: boolean;
  maxFreeQuantity: number;
  sortOrder: number;
  isActive: boolean;
  stockQuantity: number;
  sku?: string | null;
  inventoryItem?: {
    id: string;
    name: string;
    sku: string;
    stockQuantity: number;
    price: number;
    unit: string;
  } | null;
  children: AdmissionKitNode[];
}

export interface StudentKitEligibilityItem {
  kitItemId: string;
  inventoryItemId: string | null;
  parentId: string | null;
  name: string;
  category: AdmissionKitCategory;
  subjectName: string | null;
  size: string | null;
  color: string | null;
  stockQuantity: number;
  unitPrice: number;
  isIncludedFreeOnAdmission: boolean;
  alreadyIssuedCount: number;
  lastIssuedAt: string | null;
  lastIssuedByName: string | null;
  previousSizes: string[];
  eligibleForFreeIssue: boolean;
  applicableUnitPrice: number;
  children?: StudentKitEligibilityItem[];
}

export interface StudentKitEligibilityResponse {
  studentId: string;
  admissionTakenById: string | null;
  admissionTakenByName: string | null;
  items: StudentKitEligibilityItem[];
  flatEligibleCount: number;
  flatPreviouslyIssuedCount: number;
}
