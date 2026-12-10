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
