'use client';

import { useMemo, useState } from 'react';
import Link from 'next/link';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import {
  AlertTriangle,
  ArrowUpRight,
  Boxes,
  History,
  IdCard,
  IndianRupee,
  Layers,
  Package,
  PackagePlus,
  Pencil,
  Plus,
  Receipt,
  Search,
  Send,
  ShieldCheck,
  Wallet,
  X,
} from 'lucide-react';
import {
  INVENTORY_CATEGORIES,
  INVENTORY_CATEGORY_LABELS,
  INVENTORY_ISSUE_TYPE_LABELS,
  INVENTORY_SETTLEMENT_STATUS_LABELS,
  type InventoryIssueType,
  type InventoryKpiSummary,
  type InventoryPurchaseRecord,
} from '@nkc/shared-types';

import { apiClient } from '@/lib/api/client';
import { formatCurrencyFromPaise } from '@/lib/formatters/currency';
import { useAuthStore } from '@/store/auth-store';
import {
  IssueInventoryDialog,
  type InventoryCatalogItem,
} from './components/issue-inventory-dialog';
import { InventoryItemDialog } from './components/inventory-item-dialog';
import { RestockInventoryDialog } from './components/restock-inventory-dialog';
import { AdmissionKitsTab } from './components/admission-kits-tab';
import { Badge, StatusBadge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { EmptyState } from '@/components/ui/empty-state';
import { Input } from '@/components/ui/input';
import { PageHeader } from '@/components/ui/page-header';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { KpiCardSkeleton, TableSkeleton } from '@/components/ui/skeleton';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { cn } from '@/lib/utils';

const CATEGORY_LABEL_MAP = new Map<string, string>(
  Object.entries(INVENTORY_CATEGORY_LABELS),
);

const ISSUE_TYPE_LABEL_MAP = new Map<string, string>(
  Object.entries(INVENTORY_ISSUE_TYPE_LABELS),
);

const CATEGORY_VARIANT_MAP = new Map<string, 'primary' | 'info' | 'warning' | 'secondary'>([
  ['BOOK', 'primary'],
  ['STUDY_MATERIAL', 'primary'],
  ['UNIFORM', 'info'],
  ['LAB_KIT', 'info'],
  ['CLEANING_ITEMS', 'info'],
  ['ID_ACCESSORIES', 'warning'],
  ['MERCH', 'warning'],
]);

type InventoryItem = InventoryCatalogItem;

interface InventoryIssuanceRecord {
  id: string;
  issueType: InventoryIssueType | string;
  quantity: number;
  isPaid: boolean;
  unitPrice: number;
  totalAmount: number;
  originalUnitPrice?: number;
  chargedUnitPrice?: number;
  totalChargedAmount?: number;
  settlementStatus?: string;
  wasPreviouslyIssued?: boolean;
  isSuperAdminDiscounted?: boolean;
  superAdminDiscountRemark?: string | null;
  variantSize?: string | null;
  variantColor?: string | null;
  admissionTakenByName?: string | null;
  issuedByName?: string | null;
  issuedAt: string;
  recipientNote?: string | null;
  item: {
    id: string;
    name: string;
    sku: string;
    category: string;
    unit: string;
    price: number;
  };
  kitItem?: {
    id: string;
    name: string;
    subjectName?: string | null;
    parent?: { id: string; name: string } | null;
  } | null;
  student?: {
    id: string;
    firstName: string;
    lastName: string;
    enrollmentNumber?: string | null;
  } | null;
  session?: { id: string; name: string } | null;
  issuedBy?: { id: string; name?: string | null; email: string } | null;
  feeInstallment?: {
    id: string;
    amountDue: number;
    amountPaid: number;
    status: string;
    dueDate: string;
  } | null;
}

const SETTLEMENT_LABELS = new Map<string, string>(
  Object.entries(INVENTORY_SETTLEMENT_STATUS_LABELS),
);

export default function InventoryDashboardPage() {
  const activeBranchId = useAuthStore((s) => s.activeBranchId);

  const [activeTab, setActiveTab] = useState<'catalog' | 'kits' | 'purchases' | 'history'>(
    'catalog',
  );
  const [searchQuery, setSearchQuery] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('ALL');
  const [issuableFilter, setIssuableFilter] = useState<'ALL' | 'STUDENT' | 'INTERNAL' | 'LOW'>('ALL');
  const [historyTypeFilter, setHistoryTypeFilter] = useState<string>('ALL');

  const [issueModalOpen, setIssueModalOpen] = useState(false);
  const [restockModalOpen, setRestockModalOpen] = useState(false);
  const [restockInitialItem, setRestockInitialItem] = useState<InventoryItem | null>(null);
  const [itemModalOpen, setItemModalOpen] = useState(false);
  const [editingItem, setEditingItem] = useState<InventoryItem | null>(null);
  const [selectedItem, setSelectedItem] = useState<InventoryItem | null>(null);

  const {
    data: inventory = [],
    isLoading,
    isError,
    refetch,
  } = useQuery<InventoryItem[]>({
    queryKey: ['inventory', activeBranchId],
    queryFn: async () => {
      const { data } = await apiClient.get<InventoryItem[]>('/operations/inventory');
      return data;
    },
    enabled: !!activeBranchId,
    placeholderData: keepPreviousData,
  });

  const {
    data: issuances = [],
    isLoading: loadingHistory,
    isSuccess: issuancesLoaded,
    refetch: refetchHistory,
  } = useQuery<InventoryIssuanceRecord[]>({
    queryKey: ['inventory-issuances', activeBranchId],
    queryFn: async () => {
      const { data } = await apiClient.get<InventoryIssuanceRecord[]>(
        '/operations/inventory/issuances',
      );
      return Array.isArray(data) ? data : [];
    },
    enabled: !!activeBranchId && activeTab === 'history',
    staleTime: 60_000,
  });

  const { data: kpis } = useQuery<InventoryKpiSummary>({
    queryKey: ['inventory-kpis', activeBranchId],
    queryFn: async () => {
      const { data } = await apiClient.get<InventoryKpiSummary>('/operations/inventory/kpis');
      return data;
    },
    enabled: !!activeBranchId,
    staleTime: 30_000,
  });

  const {
    data: purchases = [],
    isLoading: loadingPurchases,
    refetch: refetchPurchases,
  } = useQuery<InventoryPurchaseRecord[]>({
    queryKey: ['inventory-purchases', activeBranchId],
    queryFn: async () => {
      const { data } = await apiClient.get<InventoryPurchaseRecord[]>(
        '/operations/inventory/purchases',
      );
      return Array.isArray(data) ? data : [];
    },
    enabled: !!activeBranchId && activeTab === 'purchases',
    staleTime: 60_000,
  });

  const historyBadgeCount = useMemo(() => {
    if (issuancesLoaded) return issuances.length;
    return inventory.reduce((sum, item) => sum + (item._count?.issuances ?? 0), 0);
  }, [inventory, issuances.length, issuancesLoaded]);

  const stats = useMemo(() => {
    let totalUnits = 0;
    let lowStockCount = 0;
    let stockValuePaise = 0;
    let studentIssuableCount = 0;

    for (const item of inventory) {
      totalUnits += item.stockQuantity;
      stockValuePaise += item.stockQuantity * (item.price || 0);
      if (item.stockQuantity <= item.minStockThreshold) {
        lowStockCount += 1;
      }
      if (item.isStudentIssuable) {
        studentIssuableCount += 1;
      }
    }

    return {
      totalSkus: inventory.length,
      totalUnits,
      lowStockCount,
      stockValuePaise,
      studentIssuableCount,
    };
  }, [inventory]);

  const filteredInventory = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return inventory.filter((item) => {
      const matchesQuery =
        q === '' ||
        item.name.toLowerCase().includes(q) ||
        item.sku.toLowerCase().includes(q) ||
        (item.customCategory && item.customCategory.toLowerCase().includes(q)) ||
        (item.lastSupplierName && item.lastSupplierName.toLowerCase().includes(q)) ||
        (item.lastInvoiceNumber && item.lastInvoiceNumber.toLowerCase().includes(q)) ||
        (CATEGORY_LABEL_MAP.get(item.category)?.toLowerCase().includes(q) ?? false);
      const matchesCategory = categoryFilter === 'ALL' || item.category === categoryFilter;
      const matchesIssuable =
        issuableFilter === 'ALL' ||
        (issuableFilter === 'STUDENT' && item.isStudentIssuable) ||
        (issuableFilter === 'INTERNAL' && !item.isStudentIssuable) ||
        (issuableFilter === 'LOW' && item.stockQuantity <= item.minStockThreshold);
      return matchesQuery && matchesCategory && matchesIssuable;
    });
  }, [categoryFilter, inventory, issuableFilter, searchQuery]);

  const filteredIssuances = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return issuances.filter((row) => {
      if (historyTypeFilter !== 'ALL' && row.issueType !== historyTypeFilter) return false;
      if (!q) return true;
      const studentName = row.student
        ? `${row.student.firstName} ${row.student.lastName}`.toLowerCase()
        : '';
      return (
        row.item.name.toLowerCase().includes(q) ||
        row.item.sku.toLowerCase().includes(q) ||
        studentName.includes(q) ||
        (row.recipientNote ?? '').toLowerCase().includes(q)
      );
    });
  }, [issuances, historyTypeFilter, searchQuery]);

  const openAddItemModal = () => {
    setEditingItem(null);
    setItemModalOpen(true);
  };

  const openEditItemModal = (item: InventoryItem) => {
    setEditingItem(item);
    setItemModalOpen(true);
  };

  const openIssueModal = (item: InventoryItem) => {
    setSelectedItem(item);
    setIssueModalOpen(true);
  };

  const openRestockModal = (item?: InventoryItem) => {
    setRestockInitialItem(item ?? null);
    setRestockModalOpen(true);
  };

  const hasActiveFilters =
    searchQuery !== '' || categoryFilter !== 'ALL' || issuableFilter !== 'ALL';

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title="Inventory & Student Issuance"
        description="Manage study materials, uniforms, lab kits, and branch supplies with atomic stock & student fee ledger billing."
      >
        <Button variant="outline" size="sm" asChild>
          <Link href="/operations/id-cards">
            <IdCard className="h-4 w-4" aria-hidden="true" />
            ID Card Studio
          </Link>
        </Button>
        {inventory.length > 0 && (
          <Button variant="outline" size="sm" onClick={() => openRestockModal()}>
            <PackagePlus className="h-4 w-4" aria-hidden="true" />
            Replenish Stock
          </Button>
        )}
        <Button size="sm" onClick={openAddItemModal}>
          <Plus className="h-4 w-4" aria-hidden="true" />
          Add Item
        </Button>
      </PageHeader>

      {isLoading ? (
        <div className="space-y-6">
          <KpiCardSkeleton count={4} />
          <div className="overflow-hidden rounded-xl border border-border bg-card">
            <TableSkeleton rows={6} columns={6} />
          </div>
        </div>
      ) : isError ? (
        <Card>
          <CardContent className="p-0">
            <EmptyState type="error" retry={refetch} />
          </CardContent>
        </Card>
      ) : (
        <>
          {/* KPI Summary Strip */}
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <Card>
              <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
                <CardTitle className="text-xs font-medium uppercase tracking-wider text-muted-foreground">
                  Total Purchased Amount
                </CardTitle>
                <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-primary-subtle text-primary">
                  <Receipt className="h-4 w-4" aria-hidden="true" />
                </div>
              </CardHeader>
              <CardContent>
                <div className="numeric text-2xl font-bold text-foreground">
                  {formatCurrencyFromPaise(kpis?.totalPurchasedAmount ?? 0)}
                </div>
                <p className="mt-1 text-xs text-muted-foreground">
                  {kpis?.purchaseEntriesCount ?? 0} logged purchase &amp; restock bills
                </p>
              </CardContent>
            </Card>

            <Card>
              <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
                <CardTitle className="text-xs font-medium uppercase tracking-wider text-muted-foreground">
                  Inventory Expense
                </CardTitle>
                <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-amber-500/10 text-amber-700 dark:bg-amber-500/15 dark:text-amber-300">
                  <Wallet className="h-4 w-4" aria-hidden="true" />
                </div>
              </CardHeader>
              <CardContent>
                <div className="numeric text-2xl font-bold text-foreground">
                  {formatCurrencyFromPaise(kpis?.totalInventoryExpense ?? 0)}
                </div>
                <p className="mt-1 flex items-center gap-1.5 text-xs text-muted-foreground">
                  <AlertTriangle
                    className={cn(
                      'h-3.5 w-3.5',
                      stats.lowStockCount > 0
                        ? 'text-rose-600 dark:text-rose-400'
                        : 'text-emerald-600',
                    )}
                  />
                  {stats.lowStockCount} low-stock alert SKU(s)
                </p>
              </CardContent>
            </Card>

            <Card>
              <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
                <CardTitle className="text-xs font-medium uppercase tracking-wider text-muted-foreground">
                  Current Stock Value
                </CardTitle>
                <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-emerald-500/10 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300">
                  <Boxes className="h-4 w-4" aria-hidden="true" />
                </div>
              </CardHeader>
              <CardContent>
                <div className="numeric text-2xl font-bold text-foreground">
                  {formatCurrencyFromPaise(kpis?.currentStockValue ?? stats.stockValuePaise)}
                </div>
                <p className="mt-1 text-xs text-muted-foreground">
                  {stats.totalUnits} units across {stats.totalSkus} SKUs
                </p>
              </CardContent>
            </Card>

            <Card>
              <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
                <CardTitle className="text-xs font-medium uppercase tracking-wider text-muted-foreground">
                  Issued &amp; Settled Value
                </CardTitle>
                <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-teal-500/10 text-teal-700 dark:bg-teal-500/15 dark:text-teal-300">
                  <IndianRupee className="h-4 w-4" aria-hidden="true" />
                </div>
              </CardHeader>
              <CardContent>
                <div className="numeric text-2xl font-bold text-foreground">
                  {formatCurrencyFromPaise(kpis?.totalIssuedValue ?? 0)}
                </div>
                <p className="mt-1 text-xs text-muted-foreground">
                  {kpis?.freeKitIssuedCount ?? 0} free kits · {kpis?.chargedRepeatCount ?? 0} repeat · {kpis?.superAdminDiscountCount ?? 0} overridden
                </p>
              </CardContent>
            </Card>
          </div>

          <Tabs
            value={activeTab}
            onValueChange={(val) =>
              setActiveTab(val as 'catalog' | 'kits' | 'purchases' | 'history')
            }
            className="space-y-4"
          >
            <div className="flex flex-wrap items-center justify-between gap-3">
              <TabsList>
                <TabsTrigger value="catalog" className="gap-1.5">
                  <Package className="h-4 w-4" aria-hidden="true" />
                  Stock Catalog
                  <Badge variant="secondary" className="numeric ml-1 px-1.5 py-0 text-[10px]">
                    {inventory.length}
                  </Badge>
                </TabsTrigger>
                <TabsTrigger value="kits" className="gap-1.5">
                  <Layers className="h-4 w-4" aria-hidden="true" />
                  Admission Kits
                </TabsTrigger>
                <TabsTrigger value="purchases" className="gap-1.5">
                  <Receipt className="h-4 w-4" aria-hidden="true" />
                  Purchases &amp; Invoices
                  {kpis?.purchaseEntriesCount ? (
                    <Badge variant="secondary" className="numeric ml-1 px-1.5 py-0 text-[10px]">
                      {kpis.purchaseEntriesCount}
                    </Badge>
                  ) : null}
                </TabsTrigger>
                <TabsTrigger value="history" className="gap-1.5">
                  <History className="h-4 w-4" aria-hidden="true" />
                  Issuance &amp; Ledger Log
                  <Badge variant="secondary" className="numeric ml-1 px-1.5 py-0 text-[10px]">
                    {historyBadgeCount}
                  </Badge>
                </TabsTrigger>
              </TabsList>
            </div>

            <TabsContent value="catalog" className="space-y-4">
              {/* Filter Bar */}
              <div className="flex flex-wrap items-center gap-3 rounded-xl border border-border bg-card p-3.5 shadow-xs">
                <div className="relative min-w-[220px] flex-1 sm:max-w-xs">
                  <Search
                    className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground"
                    aria-hidden="true"
                  />
                  <Input
                    placeholder="Search SKU or item name..."
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    className="bg-background pl-9"
                    aria-label="Search inventory items"
                  />
                </div>

                <Select value={categoryFilter} onValueChange={setCategoryFilter}>
                  <SelectTrigger className="w-48 bg-background" aria-label="Filter by category">
                    <SelectValue placeholder="All categories" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="ALL">All Categories</SelectItem>
                    {INVENTORY_CATEGORIES.map((cat) => (
                      <SelectItem key={cat} value={cat}>
                        {CATEGORY_LABEL_MAP.get(cat) ?? cat}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>

                <Select
                  value={issuableFilter}
                  onValueChange={(v) => setIssuableFilter(v as typeof issuableFilter)}
                >
                  <SelectTrigger className="w-48 bg-background" aria-label="Filter distribution type">
                    <SelectValue placeholder="Distribution Scope" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="ALL">All Items</SelectItem>
                    <SelectItem value="STUDENT">Student-Issuable</SelectItem>
                    <SelectItem value="INTERNAL">Internal Supplies Only</SelectItem>
                    <SelectItem value="LOW">Low Stock Only</SelectItem>
                  </SelectContent>
                </Select>

                {hasActiveFilters && (
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    onClick={() => {
                      setSearchQuery('');
                      setCategoryFilter('ALL');
                      setIssuableFilter('ALL');
                    }}
                  >
                    <X className="h-3.5 w-3.5" aria-hidden="true" />
                    Clear
                  </Button>
                )}

                <Badge variant="secondary" className="numeric ml-auto">
                  {filteredInventory.length} of {inventory.length} items
                </Badge>
              </div>

              {/* Catalog Table */}
              <div className="overflow-hidden rounded-xl border border-border bg-card shadow-xs">
                {filteredInventory.length === 0 ? (
                  <EmptyState
                    type={hasActiveFilters ? 'search' : 'inventory'}
                    title={hasActiveFilters ? 'No matching catalog items' : 'No inventory items yet'}
                    description={
                      hasActiveFilters
                        ? 'Clear your search or category filter.'
                        : 'Add books, uniforms, lab kits, or stationery to start tracking stock.'
                    }
                    action={
                      hasActiveFilters
                        ? {
                            label: 'Clear filters',
                            onClick: () => {
                              setSearchQuery('');
                              setCategoryFilter('ALL');
                              setIssuableFilter('ALL');
                            },
                          }
                        : { label: 'Add Item', onClick: openAddItemModal }
                    }
                  />
                ) : (
                  <Table aria-label="Branch inventory catalog">
                    <TableHeader>
                      <TableRow>
                        <TableHead>SKU</TableHead>
                        <TableHead>Item &amp; Billing Policy</TableHead>
                        <TableHead>Category</TableHead>
                        <TableHead>Stock Health</TableHead>
                        <TableHead className="text-right">Unit Price</TableHead>
                        <TableHead className="text-right">Actions</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {filteredInventory.map((item) => {
                        const baseCatLabel = CATEGORY_LABEL_MAP.get(item.category) ?? item.category;
                        const catLabel =
                          item.category === 'OTHER' && item.customCategory
                            ? `${baseCatLabel}: ${item.customCategory}`
                            : baseCatLabel;
                        const catVariant = CATEGORY_VARIANT_MAP.get(item.category) ?? 'secondary';
                        const isOut = item.stockQuantity <= 0;
                        const isLow = item.stockQuantity <= item.minStockThreshold;
                        const benchmark = Math.max(item.minStockThreshold * 2, item.stockQuantity, 1);
                        const stockPct = Math.min(
                          100,
                          Math.round((item.stockQuantity / benchmark) * 100),
                        );

                        return (
                          <TableRow key={item.id}>
                            <TableCell>
                              <span className="numeric rounded border border-border bg-muted/60 px-2 py-0.5 text-xs font-medium text-foreground">
                                {item.sku}
                              </span>
                            </TableCell>
                            <TableCell>
                              <div className="space-y-1">
                                <div className="font-medium text-foreground">{item.name}</div>
                                <div className="flex flex-wrap items-center gap-1.5">
                                  {item.isStudentIssuable ? (
                                    item.isPaidForStudent ? (
                                      <Badge variant="warning" className="text-[10px]">
                                        Student: Paid (Auto-Bills Fees)
                                      </Badge>
                                    ) : (
                                      <Badge variant="success" className="text-[10px]">
                                        Student: Free Material
                                      </Badge>
                                    )
                                  ) : (
                                    <Badge variant="outline" className="text-[10px]">
                                      Internal Supplies Only
                                    </Badge>
                                  )}
                                </div>
                              </div>
                            </TableCell>
                            <TableCell>
                              <Badge variant={catVariant}>{catLabel}</Badge>
                            </TableCell>
                            <TableCell>
                              <div className="w-40 space-y-1.5">
                                <div className="flex items-center justify-between text-xs">
                                  <span
                                    className={cn(
                                      'numeric font-semibold',
                                      isOut
                                        ? 'text-rose-700 dark:text-rose-400'
                                        : isLow
                                          ? 'text-amber-700 dark:text-amber-400'
                                          : 'text-foreground',
                                    )}
                                  >
                                    {item.stockQuantity} {item.unit || 'pcs'}
                                  </span>
                                  <span className="numeric text-[11px] text-muted-foreground">
                                    min {item.minStockThreshold}
                                  </span>
                                </div>
                                <div className="h-1.5 w-full overflow-hidden rounded-full bg-muted">
                                  <div
                                    className={cn(
                                      'h-full rounded-full transition-[width]',
                                      isOut
                                        ? 'bg-rose-500'
                                        : isLow
                                          ? 'bg-amber-500'
                                          : 'bg-emerald-600 dark:bg-emerald-500',
                                    )}
                                    style={{ width: `${stockPct}%` }}
                                  />
                                </div>
                              </div>
                            </TableCell>
                            <TableCell className="numeric text-right font-semibold text-foreground">
                              {formatCurrencyFromPaise(item.price || 0)}
                            </TableCell>
                            <TableCell className="text-right">
                              <div className="flex flex-wrap items-center justify-end gap-1.5">
                                <Button
                                  type="button"
                                  variant="ghost"
                                  size="sm"
                                  onClick={() => openEditItemModal(item)}
                                  aria-label={`Edit ${item.name}`}
                                >
                                  <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                                </Button>
                                <Button
                                  type="button"
                                  variant="ghost"
                                  size="sm"
                                  onClick={() => openRestockModal(item)}
                                >
                                  +Stock
                                </Button>
                                <Button
                                  type="button"
                                  variant="outline"
                                  size="sm"
                                  onClick={() => openIssueModal(item)}
                                  disabled={item.stockQuantity <= 0}
                                >
                                  <Send className="h-3.5 w-3.5" aria-hidden="true" />
                                  Issue
                                </Button>
                              </div>
                            </TableCell>
                          </TableRow>
                        );
                      })}
                    </TableBody>
                  </Table>
                )}
              </div>
            </TabsContent>

            <TabsContent value="kits" className="space-y-4">
              <AdmissionKitsTab
                activeBranchId={activeBranchId}
                inventory={inventory}
                onOpenIssueForInventoryId={(inventoryItemId) => {
                  const match = inventory.find((i) => i.id === inventoryItemId);
                  if (match) openIssueModal(match);
                }}
              />
            </TabsContent>

            <TabsContent value="purchases" className="space-y-4">
              <div className="overflow-hidden rounded-xl border border-border bg-card shadow-xs">
                {loadingPurchases ? (
                  <TableSkeleton rows={5} columns={6} />
                ) : purchases.length === 0 ? (
                  <EmptyState
                    type="inventory"
                    title="No purchases or invoices logged yet"
                    description="Add stock with invoice, buyer, and supplier details when creating or replenishing inventory."
                    action={{ label: 'Refresh Purchases', onClick: () => void refetchPurchases() }}
                  />
                ) : (
                  <Table aria-label="Inventory purchases log">
                    <TableHeader>
                      <TableRow>
                        <TableHead>Purchase Date</TableHead>
                        <TableHead>Item &amp; SKU</TableHead>
                        <TableHead>Invoice No.</TableHead>
                        <TableHead>Supplier &amp; Buyer</TableHead>
                        <TableHead className="text-right">Qty</TableHead>
                        <TableHead className="text-right">Total Expense</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {purchases.map((pur) => (
                        <TableRow key={pur.id}>
                          <TableCell className="numeric text-xs text-muted-foreground">
                            {new Date(pur.purchaseDate).toLocaleDateString('en-IN', {
                              day: 'numeric',
                              month: 'short',
                              year: 'numeric',
                            })}
                          </TableCell>
                          <TableCell>
                            <div className="font-medium text-foreground">
                              {pur.itemName || 'Inventory Item'}
                            </div>
                            {pur.itemSku && (
                              <div className="numeric text-xs text-muted-foreground">
                                {pur.itemSku}
                              </div>
                            )}
                          </TableCell>
                          <TableCell className="numeric text-xs font-medium text-foreground">
                            {pur.invoiceNumber || '—'}
                          </TableCell>
                          <TableCell>
                            <div className="text-xs font-medium text-foreground">
                              {pur.supplierName || 'Direct / Unspecified'}
                            </div>
                            <div className="text-[11px] text-muted-foreground">
                              {[
                                pur.supplierContact,
                                pur.buyerName ? `Buyer: ${pur.buyerName}` : null,
                              ]
                                .filter(Boolean)
                                .join(' · ') || pur.recordedByName || '—'}
                            </div>
                          </TableCell>
                          <TableCell className="numeric text-right font-semibold text-foreground">
                            +{pur.quantity}
                          </TableCell>
                          <TableCell className="numeric text-right">
                            <div className="font-semibold text-foreground">
                              {formatCurrencyFromPaise(pur.totalAmount)}
                            </div>
                            {pur.unitCost > 0 && (
                              <div className="text-[11px] text-muted-foreground">
                                @ {formatCurrencyFromPaise(pur.unitCost)}/unit
                              </div>
                            )}
                          </TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                )}
              </div>
            </TabsContent>

            <TabsContent value="history" className="space-y-4">
              <div className="flex flex-wrap items-center gap-3 rounded-xl border border-border bg-card p-3.5 shadow-xs">
                <div className="relative min-w-[220px] flex-1 sm:max-w-xs">
                  <Search
                    className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground"
                    aria-hidden="true"
                  />
                  <Input
                    placeholder="Search item, student, or note..."
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    className="bg-background pl-9"
                    aria-label="Search issuance log"
                  />
                </div>

                <Select value={historyTypeFilter} onValueChange={setHistoryTypeFilter}>
                  <SelectTrigger className="w-48 bg-background" aria-label="Filter by issuance type">
                    <SelectValue placeholder="All Movements" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="ALL">All Stock Movements</SelectItem>
                    <SelectItem value="STUDENT_ISSUE">Student Issues</SelectItem>
                    <SelectItem value="INTERNAL_USE">Internal Branch Use</SelectItem>
                    <SelectItem value="RESTOCK">Restocks</SelectItem>
                    <SelectItem value="ADJUSTMENT">Adjustments</SelectItem>
                  </SelectContent>
                </Select>

                <Badge variant="secondary" className="numeric ml-auto">
                  {filteredIssuances.length} records
                </Badge>
              </div>

              <div className="overflow-hidden rounded-xl border border-border bg-card shadow-xs">
                {loadingHistory ? (
                  <TableSkeleton rows={5} columns={6} />
                ) : filteredIssuances.length === 0 ? (
                  <EmptyState
                    type="inventory"
                    title="No issuance history yet"
                    description="Every student distribution, internal allocation, and stock restock appears here."
                    action={{ label: 'Refresh Log', onClick: () => void refetchHistory() }}
                  />
                ) : (
                  <Table aria-label="Inventory issuance log">
                    <TableHeader>
                      <TableRow>
                        <TableHead>Date</TableHead>
                        <TableHead>Item</TableHead>
                        <TableHead>Movement</TableHead>
                        <TableHead>Recipient / Note</TableHead>
                        <TableHead className="text-right">Qty</TableHead>
                        <TableHead className="text-right">Billing &amp; Status</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {filteredIssuances.map((row) => (
                        <TableRow key={row.id}>
                          <TableCell className="numeric text-xs text-muted-foreground">
                            {new Date(row.issuedAt).toLocaleDateString('en-IN', {
                              day: 'numeric',
                              month: 'short',
                              year: 'numeric',
                            })}
                          </TableCell>
                          <TableCell>
                            <div className="font-medium text-foreground">
                              {row.kitItem?.parent?.name
                                ? `${row.kitItem.parent.name} → ${row.kitItem.name}`
                                : row.item.name}
                            </div>
                            <div className="numeric text-xs text-muted-foreground">
                              {row.item.sku}
                              {row.variantSize ? ` · Size ${row.variantSize}` : ''}
                              {row.variantColor ? ` · ${row.variantColor}` : ''}
                            </div>
                          </TableCell>
                          <TableCell>
                            <div className="flex flex-wrap items-center gap-1">
                              <Badge
                                variant={
                                  row.issueType === 'STUDENT_ISSUE'
                                    ? 'primary'
                                    : row.issueType === 'RESTOCK'
                                      ? 'success'
                                      : 'secondary'
                                }
                              >
                                {ISSUE_TYPE_LABEL_MAP.get(row.issueType) ?? row.issueType}
                              </Badge>
                              {row.wasPreviouslyIssued && (
                                <Badge variant="warning" className="text-[10px]">
                                  Repeat Issue
                                </Badge>
                              )}
                            </div>
                          </TableCell>
                          <TableCell>
                            {row.student ? (
                              <div className="space-y-0.5">
                                <Link
                                  href={`/students/${row.student.id}`}
                                  className="inline-flex items-center gap-1 font-medium text-primary hover:underline"
                                >
                                  {row.student.firstName} {row.student.lastName}
                                  <ArrowUpRight className="h-3 w-3" aria-hidden="true" />
                                </Link>
                                {(row.issuedByName || row.admissionTakenByName) && (
                                  <p className="text-[11px] text-muted-foreground">
                                    {[
                                      row.issuedByName ? `Issued by ${row.issuedByName}` : null,
                                      row.admissionTakenByName
                                        ? `Admitted by ${row.admissionTakenByName}`
                                        : null,
                                    ]
                                      .filter(Boolean)
                                      .join(' · ')}
                                  </p>
                                )}
                                {row.recipientNote && (
                                  <p className="text-xs text-muted-foreground">{row.recipientNote}</p>
                                )}
                              </div>
                            ) : (
                              <span className="text-xs text-muted-foreground">
                                {row.recipientNote || 'Branch store log'}
                              </span>
                            )}
                          </TableCell>
                          <TableCell className="numeric text-right font-semibold text-foreground">
                            {row.quantity} {row.item.unit || 'pcs'}
                          </TableCell>
                          <TableCell className="text-right">
                            {row.issueType === 'STUDENT_ISSUE' ? (
                              row.isSuperAdminDiscounted ? (
                                <div className="flex flex-col items-end gap-1">
                                  <span className="numeric font-semibold text-foreground">
                                    {formatCurrencyFromPaise(row.totalAmount)}
                                  </span>
                                  <Badge variant="primary" className="gap-1 text-[10px]">
                                    <ShieldCheck className="h-3 w-3" />
                                    Super Admin Settled
                                  </Badge>
                                  {row.superAdminDiscountRemark && (
                                    <span className="text-[10px] text-muted-foreground">
                                      {row.superAdminDiscountRemark}
                                    </span>
                                  )}
                                </div>
                              ) : row.isPaid && row.totalAmount > 0 ? (
                                <div className="flex flex-col items-end gap-1">
                                  <span className="numeric font-semibold text-foreground">
                                    {formatCurrencyFromPaise(row.totalAmount)}
                                  </span>
                                  {row.feeInstallment ? (
                                    <Link href={`/fees/${row.student?.id ?? ''}`}>
                                      <StatusBadge status={row.feeInstallment.status} />
                                    </Link>
                                  ) : (
                                    <Badge variant="warning">Billed</Badge>
                                  )}
                                </div>
                              ) : (
                                <Badge variant="success">
                                  {SETTLEMENT_LABELS.get(row.settlementStatus || '') ??
                                    'Free Issue'}
                                </Badge>
                              )
                            ) : (
                              <span className="text-xs text-muted-foreground">—</span>
                            )}
                          </TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                )}
              </div>
            </TabsContent>
          </Tabs>
        </>
      )}

      <IssueInventoryDialog
        isOpen={issueModalOpen}
        onClose={() => {
          setIssueModalOpen(false);
          setSelectedItem(null);
        }}
        item={selectedItem}
        activeBranchId={activeBranchId}
      />

      <RestockInventoryDialog
        isOpen={restockModalOpen}
        onClose={() => {
          setRestockModalOpen(false);
          setRestockInitialItem(null);
        }}
        inventory={inventory}
        initialItem={restockInitialItem}
        activeBranchId={activeBranchId}
      />

      <InventoryItemDialog
        isOpen={itemModalOpen}
        onClose={() => {
          setItemModalOpen(false);
          setEditingItem(null);
        }}
        editingItem={editingItem}
        activeBranchId={activeBranchId}
      />
    </div>
  );
}
