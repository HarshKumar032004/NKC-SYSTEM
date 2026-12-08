'use client';

import { useMemo, useState } from 'react';
import Link from 'next/link';
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  AlertTriangle,
  ArrowUpRight,
  Boxes,
  History,
  IdCard,
  IndianRupee,
  Package,
  PackagePlus,
  Pencil,
  Plus,
  Search,
  Send,
  X,
} from 'lucide-react';
import {
  INVENTORY_CATEGORIES,
  INVENTORY_CATEGORY_LABELS,
  INVENTORY_ISSUE_TYPE_LABELS,
  type InventoryCategory,
  type InventoryIssueType,
} from '@nkc/shared-types';
import { toast } from 'sonner';

import { apiClient } from '@/lib/api/client';
import { getApiErrorMessage } from '@/lib/api-error';
import { formatCurrencyFromPaise } from '@/lib/formatters/currency';
import { useAuthStore } from '@/store/auth-store';
import { StudentSearchCombobox } from '@/components/operations/entity-combobox';
import { Badge, StatusBadge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Checkbox } from '@/components/ui/checkbox';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { EmptyState } from '@/components/ui/empty-state';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { NumericInput } from '@/components/ui/numeric-input';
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
  ['ID_ACCESSORIES', 'warning'],
  ['MERCH', 'warning'],
]);

function getDefaultDueDatePlusDays(days = 7): string {
  const target = new Date();
  target.setDate(target.getDate() + days);
  const year = target.getFullYear();
  const month = String(target.getMonth() + 1).padStart(2, '0');
  const day = String(target.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

interface InventoryItem {
  id: string;
  name: string;
  category: InventoryCategory | string;
  sku: string;
  stockQuantity: number;
  minStockThreshold: number;
  price: number;
  isStudentIssuable: boolean;
  isPaidForStudent: boolean;
  unit: string;
  _count?: { issuances: number };
}

interface InventoryIssuanceRecord {
  id: string;
  issueType: InventoryIssueType | string;
  quantity: number;
  isPaid: boolean;
  unitPrice: number;
  totalAmount: number;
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

export default function InventoryDashboardPage() {
  const queryClient = useQueryClient();
  const activeBranchId = useAuthStore((s) => s.activeBranchId);

  const [activeTab, setActiveTab] = useState<'catalog' | 'history'>('catalog');
  const [searchQuery, setSearchQuery] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('ALL');
  const [issuableFilter, setIssuableFilter] = useState<'ALL' | 'STUDENT' | 'INTERNAL' | 'LOW'>('ALL');
  const [historyTypeFilter, setHistoryTypeFilter] = useState<string>('ALL');

  const [issueModalOpen, setIssueModalOpen] = useState(false);
  const [restockModalOpen, setRestockModalOpen] = useState(false);
  const [itemModalOpen, setItemModalOpen] = useState(false);
  const [editingItem, setEditingItem] = useState<InventoryItem | null>(null);
  const [selectedItem, setSelectedItem] = useState<InventoryItem | null>(null);

  // Issue Modal State
  const [issueMode, setIssueMode] = useState<'STUDENT_ISSUE' | 'INTERNAL_USE'>('STUDENT_ISSUE');
  const [studentId, setStudentId] = useState('');
  const [issueQuantity, setIssueQuantity] = useState('1');
  const [issuePaidOverride, setIssuePaidOverride] = useState(false);
  const [issueDueDate, setIssueDueDate] = useState(() => getDefaultDueDatePlusDays(7));
  const [issueRemarks, setIssueRemarks] = useState('');
  const [issueErrors, setIssueErrors] = useState<{
    studentId?: string;
    quantity?: string;
    form?: string;
  }>({});

  // Restock State
  const [restockItemId, setRestockItemId] = useState('');
  const [restockQty, setRestockQty] = useState('10');
  const [restockRemarks, setRestockRemarks] = useState('');
  const [restockErrors, setRestockErrors] = useState<{ itemId?: string; quantity?: string }>({});

  // Add / Edit Item State
  const [itemForm, setItemForm] = useState<{
    name: string;
    category: InventoryCategory;
    sku: string;
    unit: string;
    price: string;
    minStockThreshold: string;
    initialStock: string;
    isStudentIssuable: boolean;
    isPaidForStudent: boolean;
  }>({
    name: '',
    category: 'BOOK',
    sku: '',
    unit: 'pcs',
    price: '0',
    minStockThreshold: '10',
    initialStock: '0',
    isStudentIssuable: true,
    isPaidForStudent: false,
  });
  const [itemErrors, setItemErrors] = useState<{
    name?: string;
    sku?: string;
    price?: string;
    initialStock?: string;
    minStockThreshold?: string;
  }>({});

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

  const historyBadgeCount = useMemo(() => {
    if (issuancesLoaded) return issuances.length;
    return inventory.reduce((sum, item) => sum + (item._count?.issuances ?? 0), 0);
  }, [inventory, issuances.length, issuancesLoaded]);

  const issueMutation = useMutation({
    mutationFn: async (payload: {
      itemId: string;
      issueType: 'STUDENT_ISSUE' | 'INTERNAL_USE';
      studentId?: string;
      quantity: number;
      isPaidOverride?: boolean;
      dueDate?: string;
      recipientNote?: string;
    }) => {
      const { itemId, ...body } = payload;
      const { data } = await apiClient.post(`/operations/inventory/${itemId}/issue`, body);
      return data;
    },
    onSuccess: (_data, vars) => {
      queryClient.invalidateQueries({ queryKey: ['inventory', activeBranchId] });
      queryClient.invalidateQueries({ queryKey: ['inventory-issuances', activeBranchId] });
      queryClient.invalidateQueries({ queryKey: ['fees-ledger'] });
      if (vars.studentId) {
        queryClient.invalidateQueries({ queryKey: ['student-ledger', vars.studentId] });
        queryClient.invalidateQueries({ queryKey: ['student', vars.studentId] });
      }
      setIssueModalOpen(false);
      setSelectedItem(null);
      setStudentId('');
      setIssueQuantity('1');
      setIssueRemarks('');
      toast.success(
        vars.issueType === 'STUDENT_ISSUE'
          ? vars.isPaidOverride
            ? 'Item issued to student and charge posted to fee ledger.'
            : 'Free study material issued to student.'
          : 'Internal stock consumption recorded.',
      );
    },
    onError: (err: unknown) => {
      const msg = getApiErrorMessage(err, 'Failed to issue inventory item.');
      setIssueErrors((prev) => ({ ...prev, form: msg }));
      toast.error(msg);
    },
  });

  const restockMutation = useMutation({
    mutationFn: async (payload: { itemId: string; quantity: number; remarks?: string }) => {
      const { itemId, ...body } = payload;
      const { data } = await apiClient.post(`/operations/inventory/${itemId}/restock`, body);
      return data;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['inventory', activeBranchId] });
      queryClient.invalidateQueries({ queryKey: ['inventory-issuances', activeBranchId] });
      setRestockModalOpen(false);
      setRestockItemId('');
      setRestockQty('10');
      setRestockRemarks('');
      toast.success('Stock replenished and logged.');
    },
    onError: (err: unknown) => {
      toast.error(getApiErrorMessage(err, 'Failed to replenish stock.'));
    },
  });

  const saveItemMutation = useMutation({
    mutationFn: async (payload: {
      id?: string;
      name: string;
      category: InventoryCategory;
      sku: string;
      unit: string;
      price: number;
      minStockThreshold: number;
      initialStock?: number;
      isStudentIssuable: boolean;
      isPaidForStudent: boolean;
    }) => {
      const { id, ...body } = payload;
      if (id) {
        const { data } = await apiClient.patch(`/operations/inventory/${id}`, body);
        return data;
      }
      const { data } = await apiClient.post('/operations/inventory', body);
      return data;
    },
    onSuccess: (_data, vars) => {
      queryClient.invalidateQueries({ queryKey: ['inventory', activeBranchId] });
      setItemModalOpen(false);
      setEditingItem(null);
      toast.success(vars.id ? 'Inventory item updated.' : 'Inventory item created.');
    },
    onError: (err: unknown) => {
      toast.error(getApiErrorMessage(err, 'Failed to save inventory item.'));
    },
  });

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
        item.sku.toLowerCase().includes(q);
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
    setItemForm({
      name: '',
      category: 'STUDY_MATERIAL',
      sku: '',
      unit: 'pcs',
      price: '0',
      minStockThreshold: '10',
      initialStock: '0',
      isStudentIssuable: true,
      isPaidForStudent: false,
    });
    setItemErrors({});
    setItemModalOpen(true);
  };

  const openEditItemModal = (item: InventoryItem) => {
    setEditingItem(item);
    const pricePaise = item.price || 0;
    setItemForm({
      name: item.name,
      category: (INVENTORY_CATEGORIES.includes(item.category as InventoryCategory)
        ? item.category
        : 'OTHER') as InventoryCategory,
      sku: item.sku,
      unit: item.unit || 'pcs',
      price: (pricePaise / 100).toFixed(pricePaise % 100 === 0 ? 0 : 2),
      minStockThreshold: String(item.minStockThreshold),
      initialStock: String(item.stockQuantity),
      isStudentIssuable: Boolean(item.isStudentIssuable),
      isPaidForStudent: Boolean(item.isPaidForStudent),
    });
    setItemErrors({});
    setItemModalOpen(true);
  };

  const openIssueModal = (item: InventoryItem) => {
    setSelectedItem(item);
    setIssueMode(item.isStudentIssuable ? 'STUDENT_ISSUE' : 'INTERNAL_USE');
    setStudentId('');
    setIssueQuantity('1');
    setIssuePaidOverride(Boolean(item.isPaidForStudent));
    setIssueDueDate(getDefaultDueDatePlusDays(7));
    setIssueRemarks('');
    setIssueErrors({});
    setIssueModalOpen(true);
  };

  const openRestockModal = (item?: InventoryItem) => {
    setRestockItemId(item?.id ?? inventory.at(0)?.id ?? '');
    setRestockQty('10');
    setRestockRemarks('');
    setRestockErrors({});
    setRestockModalOpen(true);
  };

  const handleIssue = (e: React.FormEvent) => {
    e.preventDefault();
    const errors: { studentId?: string; quantity?: string; form?: string } = {};
    const parsedQuantity = Number.parseInt(issueQuantity.trim(), 10);
    const trimmedStudentId = studentId.trim();
    if (issueMode === 'STUDENT_ISSUE') {
      if (!selectedItem?.isStudentIssuable) {
        errors.form = "Mark this item as 'Issuable to Students' in Edit Item before issuing it to a student.";
      }
      if (!trimmedStudentId) {
        errors.studentId = 'Please select a student before issuing to a student.';
      }
    }
    if (issueQuantity.trim() === '' || !Number.isInteger(parsedQuantity) || parsedQuantity < 1) {
      errors.quantity = 'Enter a whole quantity of at least 1.';
    } else if (selectedItem && parsedQuantity > selectedItem.stockQuantity) {
      errors.quantity = `Cannot exceed available stock (${selectedItem.stockQuantity} ${selectedItem.unit}).`;
    }
    if (Object.keys(errors).length > 0) {
      setIssueErrors(errors);
      toast.error(errors.form ?? errors.studentId ?? errors.quantity ?? 'Check issuance details.');
      return;
    }
    const trimmedNote = issueRemarks.trim();
    const trimmedDueDate = issueDueDate.trim();
    setIssueErrors({});
    issueMutation.mutate({
      itemId: selectedItem!.id,
      issueType: issueMode,
      quantity: parsedQuantity,
      ...(issueMode === 'STUDENT_ISSUE'
        ? {
            studentId: trimmedStudentId,
            isPaidOverride: issuePaidOverride,
            ...(issuePaidOverride && trimmedDueDate ? { dueDate: trimmedDueDate } : {}),
          }
        : {}),
      ...(trimmedNote ? { recipientNote: trimmedNote } : {}),
    });
  };

  const handleRestock = (e: React.FormEvent) => {
    e.preventDefault();
    const errors: { itemId?: string; quantity?: string } = {};
    const parsedQuantity = Number(restockQty);
    if (!restockItemId) {
      errors.itemId = 'Please select an inventory item.';
    }
    if (restockQty.trim() === '' || !Number.isInteger(parsedQuantity) || parsedQuantity < 1) {
      errors.quantity = 'Enter a positive whole quantity.';
    }
    if (Object.keys(errors).length > 0) {
      setRestockErrors(errors);
      toast.error(Object.values(errors)[0] ?? 'Check replenishment details.');
      return;
    }
    setRestockErrors({});
    restockMutation.mutate({
      itemId: restockItemId,
      quantity: parsedQuantity,
      remarks: restockRemarks.trim() || undefined,
    });
  };

  const handleSaveItem = (e: React.FormEvent) => {
    e.preventDefault();
    const errors: {
      name?: string;
      sku?: string;
      price?: string;
      initialStock?: string;
      minStockThreshold?: string;
    } = {};

    const trimmedName = itemForm.name.trim();
    const trimmedSku = itemForm.sku.trim().toUpperCase();
    const parsedPriceRupees = Number.parseFloat(itemForm.price || '0');
    const parsedInitialStock = Number(itemForm.initialStock || '0');
    const parsedMinThreshold = Number(itemForm.minStockThreshold || '0');

    if (trimmedName.length < 2) {
      errors.name = 'Item name must be at least 2 characters.';
    }
    if (trimmedSku.length < 2) {
      errors.sku = 'SKU / code must be at least 2 characters.';
    }
    if (!Number.isFinite(parsedPriceRupees) || parsedPriceRupees < 0) {
      errors.price = 'Unit price must be zero or positive.';
    }
    if (!editingItem && (!Number.isInteger(parsedInitialStock) || parsedInitialStock < 0)) {
      errors.initialStock = 'Initial stock must be a non-negative whole number.';
    }
    if (!Number.isInteger(parsedMinThreshold) || parsedMinThreshold < 0) {
      errors.minStockThreshold = 'Threshold must be a non-negative whole number.';
    }

    if (Object.keys(errors).length > 0) {
      setItemErrors(errors);
      toast.error(Object.values(errors)[0] ?? 'Check inventory item fields.');
      return;
    }

    setItemErrors({});
    saveItemMutation.mutate({
      ...(editingItem ? { id: editingItem.id } : {}),
      name: trimmedName,
      category: itemForm.category,
      sku: trimmedSku,
      unit: itemForm.unit.trim() || 'pcs',
      price: Math.round(parsedPriceRupees * 100),
      ...(!editingItem ? { initialStock: parsedInitialStock } : {}),
      minStockThreshold: parsedMinThreshold,
      isStudentIssuable: itemForm.isStudentIssuable,
      isPaidForStudent: itemForm.isStudentIssuable ? itemForm.isPaidForStudent : false,
    });
  };

  const hasActiveFilters =
    searchQuery !== '' || categoryFilter !== 'ALL' || issuableFilter !== 'ALL';

  const estimatedIssueTotalPaise =
    selectedItem && issueMode === 'STUDENT_ISSUE' && issuePaidOverride
      ? (selectedItem.price || 0) * Math.max(1, Number(issueQuantity) || 0)
      : 0;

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
                  Catalog Items
                </CardTitle>
                <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-primary-subtle text-primary">
                  <Boxes className="h-4 w-4" aria-hidden="true" />
                </div>
              </CardHeader>
              <CardContent>
                <div className="numeric text-2xl font-bold text-foreground">{stats.totalSkus}</div>
                <p className="mt-1 text-xs text-muted-foreground">
                  {stats.studentIssuableCount} student-issuable SKUs
                </p>
              </CardContent>
            </Card>

            <Card>
              <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
                <CardTitle className="text-xs font-medium uppercase tracking-wider text-muted-foreground">
                  Units On Hand
                </CardTitle>
                <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-emerald-500/10 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300">
                  <Package className="h-4 w-4" aria-hidden="true" />
                </div>
              </CardHeader>
              <CardContent>
                <div className="numeric text-2xl font-bold text-foreground">
                  {stats.totalUnits}
                </div>
                <p className="mt-1 text-xs text-muted-foreground">Available stock across store</p>
              </CardContent>
            </Card>

            <Card>
              <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
                <CardTitle className="text-xs font-medium uppercase tracking-wider text-muted-foreground">
                  Low Stock Alerts
                </CardTitle>
                <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-rose-500/10 text-rose-700 dark:bg-rose-500/15 dark:text-rose-300">
                  <AlertTriangle className="h-4 w-4" aria-hidden="true" />
                </div>
              </CardHeader>
              <CardContent>
                <div
                  className={cn(
                    'numeric text-2xl font-bold',
                    stats.lowStockCount > 0
                      ? 'text-rose-700 dark:text-rose-400'
                      : 'text-foreground',
                  )}
                >
                  {stats.lowStockCount}
                </div>
                <p className="mt-1 text-xs text-muted-foreground">At or below reorder threshold</p>
              </CardContent>
            </Card>

            <Card>
              <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
                <CardTitle className="text-xs font-medium uppercase tracking-wider text-muted-foreground">
                  Stock Valuation
                </CardTitle>
                <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-teal-500/10 text-teal-700 dark:bg-teal-500/15 dark:text-teal-300">
                  <IndianRupee className="h-4 w-4" aria-hidden="true" />
                </div>
              </CardHeader>
              <CardContent>
                <div className="numeric text-2xl font-bold text-foreground">
                  {formatCurrencyFromPaise(stats.stockValuePaise)}
                </div>
                <p className="mt-1 text-xs text-muted-foreground">On-hand catalog value</p>
              </CardContent>
            </Card>
          </div>

          <Tabs
            value={activeTab}
            onValueChange={(val) => setActiveTab(val as 'catalog' | 'history')}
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
                        const catLabel = CATEGORY_LABEL_MAP.get(item.category) ?? item.category;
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
                            <div className="font-medium text-foreground">{row.item.name}</div>
                            <div className="numeric text-xs text-muted-foreground">
                              {row.item.sku}
                            </div>
                          </TableCell>
                          <TableCell>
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
                              row.isPaid && row.totalAmount > 0 ? (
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
                                <Badge variant="success">Free Issue</Badge>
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

      {/* Atomic Issue Modal */}
      <Dialog
        open={issueModalOpen}
        onOpenChange={(open) => {
          if (!issueMutation.isPending) {
            setIssueModalOpen(open);
          }
        }}
      >
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>Issue Stock Item</DialogTitle>
            <DialogDescription>
              {selectedItem
                ? `${selectedItem.name} · ${selectedItem.stockQuantity} ${selectedItem.unit || 'pcs'} in stock`
                : 'Select distribution recipient and quantity.'}
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={handleIssue} className="space-y-4 pt-1">
            {issueErrors.form && (
              <div
                role="alert"
                className="rounded-lg border border-destructive/40 bg-destructive/10 px-3 py-2 text-xs font-medium text-destructive"
              >
                {issueErrors.form}
              </div>
            )}
            {selectedItem && (
              <div className="space-y-2">
                <div className="grid grid-cols-2 gap-2 rounded-xl border border-border bg-muted/35 p-1">
                  <button
                    type="button"
                    disabled={!selectedItem.isStudentIssuable}
                    title={
                      !selectedItem.isStudentIssuable
                        ? "Mark this item as 'Issuable to Students' in Edit Item before issuing it to a student."
                        : undefined
                    }
                    onClick={() => {
                      setIssueErrors((prev) => ({ ...prev, form: undefined }));
                      setIssueMode('STUDENT_ISSUE');
                    }}
                    className={cn(
                      'rounded-lg px-3 py-2 text-xs font-semibold transition-colors',
                      issueMode === 'STUDENT_ISSUE'
                        ? 'bg-card text-foreground shadow-xs'
                        : 'text-muted-foreground hover:text-foreground',
                      !selectedItem.isStudentIssuable && 'cursor-not-allowed opacity-50',
                    )}
                  >
                    Issue to Student
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setIssueErrors((prev) => ({ ...prev, form: undefined }));
                      setIssueMode('INTERNAL_USE');
                    }}
                    className={cn(
                      'rounded-lg px-3 py-2 text-xs font-semibold transition-colors',
                      issueMode === 'INTERNAL_USE'
                        ? 'bg-card text-foreground shadow-xs'
                        : 'text-muted-foreground hover:text-foreground',
                    )}
                  >
                    Internal Branch Use
                  </button>
                </div>
                {!selectedItem.isStudentIssuable && (
                  <p className="rounded-lg border border-border bg-muted/40 px-3 py-2 text-[11px] text-muted-foreground">
                    Mark this item as &apos;Issuable to Students&apos; in Edit Item before issuing it to a student.
                  </p>
                )}
              </div>
            )}

            {issueMode === 'STUDENT_ISSUE' && (
              <div className="space-y-2">
                <Label htmlFor="issue-student-select">
                  Student <span className="text-destructive">*</span>
                </Label>
                <StudentSearchCombobox
                  id="issue-student-select"
                  value={studentId}
                  onChange={(val) => {
                    setIssueErrors((prev) => ({ ...prev, studentId: undefined }));
                    setStudentId(val);
                  }}
                  disabled={issueMutation.isPending}
                />
                {issueErrors.studentId && (
                  <p className="text-xs font-medium text-destructive">{issueErrors.studentId}</p>
                )}
              </div>
            )}

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div className="space-y-2">
                <Label htmlFor="quantity">
                  Quantity ({selectedItem?.unit || 'pcs'}) <span className="text-destructive">*</span>
                </Label>
                <NumericInput
                  id="quantity"
                  allowDecimal={false}
                  placeholder="1"
                  required
                  aria-invalid={!!issueErrors.quantity}
                  disabled={issueMutation.isPending}
                  value={issueQuantity}
                  onValueChange={(value) => {
                    setIssueErrors((prev) => ({ ...prev, quantity: undefined }));
                    setIssueQuantity(value);
                  }}
                />
                {issueErrors.quantity && (
                  <p className="text-xs font-medium text-destructive">{issueErrors.quantity}</p>
                )}
              </div>

              {issueMode === 'STUDENT_ISSUE' && issuePaidOverride && (
                <div className="space-y-2">
                  <Label htmlFor="issue-due-date">Fee Due Date</Label>
                  <Input
                    id="issue-due-date"
                    type="date"
                    value={issueDueDate}
                    onChange={(e) => setIssueDueDate(e.target.value)}
                    className="numeric"
                  />
                </div>
              )}
            </div>

            {issueMode === 'STUDENT_ISSUE' && selectedItem && (
              <div className="space-y-2 rounded-xl border border-border bg-muted/35 p-3.5">
                <div className="flex items-start gap-2.5">
                  <Checkbox
                    id="issue-paid-toggle"
                    checked={issuePaidOverride}
                    onChange={(e) => setIssuePaidOverride(e.target.checked)}
                    className="mt-0.5"
                  />
                  <div className="space-y-0.5 text-xs">
                    <Label htmlFor="issue-paid-toggle" className="cursor-pointer font-semibold">
                      Bill Student Fee Ledger ({formatCurrencyFromPaise(selectedItem.price)}/
                      {selectedItem.unit || 'pcs'})
                    </Label>
                    <p className="text-muted-foreground">
                      {issuePaidOverride && estimatedIssueTotalPaise > 0
                        ? `Automatically posts a ${formatCurrencyFromPaise(estimatedIssueTotalPaise)} Inventory Charge installment to this student's fees.`
                        : 'Recorded as a free student issuance with ₹0 fee charge.'}
                    </p>
                  </div>
                </div>
              </div>
            )}

            <div className="space-y-2">
              <Label htmlFor="remarks">Note / Remarks (Optional)</Label>
              <Input
                id="remarks"
                disabled={issueMutation.isPending}
                value={issueRemarks}
                onChange={(e) => setIssueRemarks(e.target.value)}
                placeholder={
                  issueMode === 'STUDENT_ISSUE'
                    ? 'e.g. Semester 1 printed module kit'
                    : 'e.g. Classroom A3 lab setup'
                }
              />
            </div>

            <DialogFooter className="border-t border-border pt-4">
              <Button
                type="button"
                variant="outline"
                disabled={issueMutation.isPending}
                onClick={() => setIssueModalOpen(false)}
              >
                Cancel
              </Button>
              <Button
                type="submit"
                disabled={
                  (issueMode === 'STUDENT_ISSUE' &&
                    (!selectedItem?.isStudentIssuable || !studentId)) ||
                  issueMutation.isPending
                }
                isLoading={issueMutation.isPending}
              >
                {!issueMutation.isPending && <Send className="h-3.5 w-3.5" aria-hidden="true" />}
                {issueMutation.isPending ? 'Issuing…' : 'Confirm Issue'}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Restock Modal */}
      <Dialog
        open={restockModalOpen}
        onOpenChange={(open) => {
          if (!restockMutation.isPending) {
            setRestockModalOpen(open);
          }
        }}
      >
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Replenish Stock</DialogTitle>
            <DialogDescription>
              Add newly received units to existing catalog stock levels.
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={handleRestock} className="space-y-4 pt-1">
            <div className="space-y-2">
              <Label htmlFor="restock-item">
                Inventory Item <span className="text-destructive">*</span>
              </Label>
              <Select
                value={restockItemId}
                onValueChange={(value) => {
                  setRestockErrors((prev) => ({ ...prev, itemId: undefined }));
                  setRestockItemId(value);
                }}
              >
                <SelectTrigger id="restock-item" aria-label="Select item to restock">
                  <SelectValue placeholder="Choose item..." />
                </SelectTrigger>
                <SelectContent>
                  {inventory.map((item) => (
                    <SelectItem key={item.id} value={item.id}>
                      {item.name} ({item.stockQuantity} {item.unit || 'pcs'} left)
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              {restockErrors.itemId && (
                <p className="text-xs font-medium text-destructive">{restockErrors.itemId}</p>
              )}
            </div>
            <div className="space-y-2">
              <Label htmlFor="restock-qty">
                Units Received <span className="text-destructive">*</span>
              </Label>
              <NumericInput
                id="restock-qty"
                allowDecimal={false}
                placeholder="10"
                required
                aria-invalid={!!restockErrors.quantity}
                value={restockQty}
                onValueChange={(value) => {
                  setRestockErrors((prev) => ({ ...prev, quantity: undefined }));
                  setRestockQty(value);
                }}
              />
              {restockErrors.quantity && (
                <p className="text-xs font-medium text-destructive">{restockErrors.quantity}</p>
              )}
            </div>
            <div className="space-y-2">
              <Label htmlFor="restock-remarks">Supplier / PO Note (Optional)</Label>
              <Input
                id="restock-remarks"
                value={restockRemarks}
                onChange={(e) => setRestockRemarks(e.target.value)}
                placeholder="e.g. Vendor invoice #PO-402"
              />
            </div>
            <DialogFooter className="border-t border-border pt-4">
              <Button
                type="button"
                variant="outline"
                onClick={() => setRestockModalOpen(false)}
                disabled={restockMutation.isPending}
              >
                Cancel
              </Button>
              <Button type="submit" isLoading={restockMutation.isPending}>
                {restockMutation.isPending ? 'Adding Stock…' : 'Add Stock'}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Add / Edit Catalog Item Modal */}
      <Dialog
        open={itemModalOpen}
        onOpenChange={(open) => {
          if (!saveItemMutation.isPending) {
            setItemModalOpen(open);
          }
        }}
      >
        <DialogContent className="max-h-[92vh] overflow-y-auto sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>{editingItem ? 'Edit Inventory Item' : 'Add Inventory Item'}</DialogTitle>
            <DialogDescription>
              Configure SKU pricing, unit of measure, and student fee auto-billing policy.
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={handleSaveItem} className="space-y-4 pt-1">
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div className="space-y-2">
                <Label htmlFor="item-name">
                  Item Name <span className="text-destructive">*</span>
                </Label>
                <Input
                  id="item-name"
                  required
                  aria-invalid={!!itemErrors.name}
                  value={itemForm.name}
                  onChange={(e) => {
                    setItemErrors((prev) => ({ ...prev, name: undefined }));
                    setItemForm({ ...itemForm, name: e.target.value });
                  }}
                  placeholder="e.g. JEE Physics Module Set"
                />
                {itemErrors.name && (
                  <p className="text-xs font-medium text-destructive">{itemErrors.name}</p>
                )}
              </div>

              <div className="space-y-2">
                <Label htmlFor="item-category">
                  Category <span className="text-destructive">*</span>
                </Label>
                <Select
                  value={itemForm.category}
                  onValueChange={(value) =>
                    setItemForm({ ...itemForm, category: value as InventoryCategory })
                  }
                >
                  <SelectTrigger id="item-category">
                    <SelectValue placeholder="Category" />
                  </SelectTrigger>
                  <SelectContent>
                    {INVENTORY_CATEGORIES.map((cat) => (
                      <SelectItem key={cat} value={cat}>
                        {CATEGORY_LABEL_MAP.get(cat) ?? cat}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-4 sm:grid-cols-3">
              <div className="space-y-2">
                <Label htmlFor="item-sku">
                  SKU / Code <span className="text-destructive">*</span>
                </Label>
                <Input
                  id="item-sku"
                  required
                  aria-invalid={!!itemErrors.sku}
                  value={itemForm.sku}
                  onChange={(e) => {
                    setItemErrors((prev) => ({ ...prev, sku: undefined }));
                    setItemForm({ ...itemForm, sku: e.target.value });
                  }}
                  placeholder="PHY-MOD-01"
                  className="numeric uppercase"
                />
                {itemErrors.sku && (
                  <p className="text-xs font-medium text-destructive">{itemErrors.sku}</p>
                )}
              </div>

              <div className="space-y-2">
                <Label htmlFor="item-unit">Unit</Label>
                <Input
                  id="item-unit"
                  value={itemForm.unit}
                  onChange={(e) => setItemForm({ ...itemForm, unit: e.target.value })}
                  placeholder="pcs / set / kit"
                />
              </div>

              <div className="col-span-2 space-y-2 sm:col-span-1">
                <Label htmlFor="item-price">
                  Unit Price (₹) <span className="text-destructive">*</span>
                </Label>
                <NumericInput
                  id="item-price"
                  allowDecimal
                  maxDecimals={2}
                  placeholder="500"
                  aria-invalid={!!itemErrors.price}
                  value={itemForm.price}
                  onValueChange={(value) => {
                    setItemErrors((prev) => ({ ...prev, price: undefined }));
                    setItemForm({ ...itemForm, price: value });
                  }}
                />
                {itemErrors.price && (
                  <p className="text-xs font-medium text-destructive">{itemErrors.price}</p>
                )}
              </div>
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              {!editingItem && (
                <div className="space-y-2">
                  <Label htmlFor="item-stock">Opening Stock</Label>
                  <NumericInput
                    id="item-stock"
                    allowDecimal={false}
                    placeholder="50"
                    aria-invalid={!!itemErrors.initialStock}
                    value={itemForm.initialStock}
                    onValueChange={(value) => {
                      setItemErrors((prev) => ({ ...prev, initialStock: undefined }));
                      setItemForm({ ...itemForm, initialStock: value });
                    }}
                  />
                  {itemErrors.initialStock && (
                    <p className="text-xs font-medium text-destructive">
                      {itemErrors.initialStock}
                    </p>
                  )}
                </div>
              )}

              <div className="space-y-2">
                <Label htmlFor="item-threshold">Low Stock Threshold</Label>
                <NumericInput
                  id="item-threshold"
                  allowDecimal={false}
                  placeholder="10"
                  aria-invalid={!!itemErrors.minStockThreshold}
                  value={itemForm.minStockThreshold}
                  onValueChange={(value) => {
                    setItemErrors((prev) => ({ ...prev, minStockThreshold: undefined }));
                    setItemForm({ ...itemForm, minStockThreshold: value });
                  }}
                />
                {itemErrors.minStockThreshold && (
                  <p className="text-xs font-medium text-destructive">
                    {itemErrors.minStockThreshold}
                  </p>
                )}
              </div>
            </div>

            <div className="space-y-3 rounded-xl border border-border bg-muted/35 p-4">
              <div className="flex items-start gap-2.5">
                <Checkbox
                  id="item-issuable-toggle"
                  checked={itemForm.isStudentIssuable}
                  onChange={(e) =>
                    setItemForm({
                      ...itemForm,
                      isStudentIssuable: e.target.checked,
                      isPaidForStudent: e.target.checked ? itemForm.isPaidForStudent : false,
                    })
                  }
                  className="mt-0.5"
                />
                <div className="space-y-0.5 text-xs">
                  <Label htmlFor="item-issuable-toggle" className="cursor-pointer font-semibold">
                    Issuable to Students
                  </Label>
                  <p className="text-muted-foreground">
                    Enable for study books, uniforms, lab kits, or ID accessories distributed to learners.
                  </p>
                </div>
              </div>

              {itemForm.isStudentIssuable && (
                <div className="flex items-start gap-2.5 border-t border-border/70 pt-3">
                  <Checkbox
                    id="item-paid-toggle"
                    checked={itemForm.isPaidForStudent}
                    onChange={(e) =>
                      setItemForm({ ...itemForm, isPaidForStudent: e.target.checked })
                    }
                    className="mt-0.5"
                  />
                  <div className="space-y-0.5 text-xs">
                    <Label htmlFor="item-paid-toggle" className="cursor-pointer font-semibold">
                      Paid Item (Auto-bill student Fee Ledger on issue)
                    </Label>
                    <p className="text-muted-foreground">
                      When enabled, issuing this item to a student automatically posts an Inventory Charge fee installment.
                    </p>
                  </div>
                </div>
              )}
            </div>

            <DialogFooter className="border-t border-border pt-4">
              <Button
                type="button"
                variant="outline"
                onClick={() => setItemModalOpen(false)}
                disabled={saveItemMutation.isPending}
              >
                Cancel
              </Button>
              <Button type="submit" isLoading={saveItemMutation.isPending}>
                {saveItemMutation.isPending
                  ? 'Saving…'
                  : editingItem
                    ? 'Save Changes'
                    : 'Create Item'}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
