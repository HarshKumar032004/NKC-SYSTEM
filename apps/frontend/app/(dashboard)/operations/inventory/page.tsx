'use client';

import { useMemo, useState } from 'react';
import Link from 'next/link';
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  AlertTriangle,
  Boxes,
  IdCard,
  Package,
  PackagePlus,
  Plus,
  Search,
  Send,
  X,
} from 'lucide-react';
import { toast } from 'sonner';

import { apiClient } from '@/lib/api/client';
import { getApiErrorMessage } from '@/lib/api-error';
import { formatCurrencyFromPaise } from '@/lib/formatters/currency';
import { useAuthStore } from '@/store/auth-store';
import { StudentSearchCombobox } from '@/components/operations/entity-combobox';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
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
import { cn } from '@/lib/utils';

type InventoryCategory = 'BOOK' | 'UNIFORM' | 'MERCH';

const CATEGORY_CONFIG = new Map<
  string,
  { label: string; variant: 'primary' | 'info' | 'warning' }
>([
  ['BOOK', { label: 'Books', variant: 'primary' }],
  ['UNIFORM', { label: 'Uniform', variant: 'info' }],
  ['MERCH', { label: 'Merchandise', variant: 'warning' }],
]);

interface InventoryItem {
  id: string;
  name: string;
  category: InventoryCategory | string;
  sku: string;
  stockQuantity: number;
  minStockThreshold: number;
  price: number;
}

export default function InventoryDashboardPage() {
  const queryClient = useQueryClient();
  const activeBranchId = useAuthStore((s) => s.activeBranchId);

  const [searchQuery, setSearchQuery] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('ALL');

  const [issueModalOpen, setIssueModalOpen] = useState(false);
  const [restockModalOpen, setRestockModalOpen] = useState(false);
  const [addModalOpen, setAddModalOpen] = useState(false);
  const [selectedItem, setSelectedItem] = useState<InventoryItem | null>(null);

  // Issue Material State
  const [studentId, setStudentId] = useState('');
  const [issueQuantity, setIssueQuantity] = useState('1');
  const [issueRemarks, setIssueRemarks] = useState('');
  const [issueErrors, setIssueErrors] = useState<{ studentId?: string; quantity?: string }>({});

  // Add Stock State
  const [restockItemId, setRestockItemId] = useState('');
  const [restockQty, setRestockQty] = useState('10');
  const [restockRemarks, setRestockRemarks] = useState('');
  const [restockErrors, setRestockErrors] = useState<{ itemId?: string; quantity?: string }>({});

  // Add New Item State
  const [newItemData, setNewItemData] = useState<{
    name: string;
    category: InventoryCategory;
    sku: string;
    price: string;
    minStockThreshold: string;
    initialStock: string;
  }>({
    name: '',
    category: 'BOOK',
    sku: '',
    price: '0',
    minStockThreshold: '10',
    initialStock: '0',
  });
  const [addErrors, setAddErrors] = useState<{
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

  const issueMutation = useMutation({
    mutationFn: async (payload: {
      studentId: string;
      itemId: string;
      quantity: number;
      remarks?: string;
    }) => {
      const { data } = await apiClient.post('/operations/inventory/issue', payload);
      return data;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['inventory', activeBranchId] });
      setIssueModalOpen(false);
      setSelectedItem(null);
      setStudentId('');
      setIssueQuantity('1');
      setIssueRemarks('');
      toast.success('Material issued to student.');
    },
    onError: (err: unknown) => {
      toast.error(getApiErrorMessage(err, 'Failed to issue material.'));
    },
  });

  const restockMutation = useMutation({
    mutationFn: async (payload: { itemId: string; quantity: number; remarks?: string }) => {
      const { data } = await apiClient.post('/operations/inventory/stock', payload);
      return data;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['inventory', activeBranchId] });
      setRestockModalOpen(false);
      setRestockItemId('');
      setRestockQty('10');
      setRestockRemarks('');
      toast.success('Stock replenished.');
    },
    onError: (err: unknown) => {
      toast.error(getApiErrorMessage(err, 'Failed to replenish stock.'));
    },
  });

  const addMutation = useMutation({
    mutationFn: async (payload: {
      name: string;
      category: InventoryCategory;
      sku: string;
      price: number;
      minStockThreshold: number;
      initialStock: number;
    }) => {
      const { data } = await apiClient.post('/operations/inventory', payload);
      return data;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['inventory', activeBranchId] });
      setAddModalOpen(false);
      toast.success('Inventory item created.');
      setNewItemData({
        name: '',
        category: 'BOOK',
        sku: '',
        price: '0',
        minStockThreshold: '10',
        initialStock: '0',
      });
    },
    onError: (err: unknown) => {
      toast.error(getApiErrorMessage(err, 'Failed to add inventory item.'));
    },
  });

  const stats = useMemo(() => {
    let totalUnits = 0;
    let lowStockCount = 0;
    let stockValuePaise = 0;

    for (const item of inventory) {
      totalUnits += item.stockQuantity;
      stockValuePaise += item.stockQuantity * (item.price || 0);
      if (item.stockQuantity <= item.minStockThreshold) {
        lowStockCount += 1;
      }
    }

    return {
      totalSkus: inventory.length,
      totalUnits,
      lowStockCount,
      stockValuePaise,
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
      return matchesQuery && matchesCategory;
    });
  }, [categoryFilter, inventory, searchQuery]);

  const openIssueModal = (item: InventoryItem) => {
    setSelectedItem(item);
    setStudentId('');
    setIssueQuantity('1');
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
    const errors: { studentId?: string; quantity?: string } = {};
    const parsedQuantity = Number(issueQuantity);
    if (!selectedItem || !studentId) {
      errors.studentId = 'Please select a student before issuing material.';
    }
    if (issueQuantity.trim() === '' || !Number.isInteger(parsedQuantity) || parsedQuantity < 1) {
      errors.quantity = 'Enter a whole quantity of at least 1.';
    } else if (selectedItem && parsedQuantity > selectedItem.stockQuantity) {
      errors.quantity = `Cannot exceed available stock (${selectedItem.stockQuantity}).`;
    }
    if (Object.keys(errors).length > 0) {
      setIssueErrors(errors);
      toast.error(Object.values(errors)[0] ?? 'Check issuance details.');
      return;
    }
    setIssueErrors({});
    issueMutation.mutate({
      studentId,
      itemId: selectedItem!.id,
      quantity: parsedQuantity,
      remarks: issueRemarks.trim() || undefined,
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

  const handleAdd = (e: React.FormEvent) => {
    e.preventDefault();
    const errors: {
      name?: string;
      sku?: string;
      price?: string;
      initialStock?: string;
      minStockThreshold?: string;
    } = {};

    const trimmedName = newItemData.name.trim();
    const trimmedSku = newItemData.sku.trim().toUpperCase();
    const parsedPriceRupees = Number.parseFloat(newItemData.price);
    const parsedInitialStock = Number(newItemData.initialStock);
    const parsedMinThreshold = Number(newItemData.minStockThreshold);

    if (trimmedName.length < 2) {
      errors.name = 'Item name must be at least 2 characters.';
    }
    if (trimmedSku.length < 2) {
      errors.sku = 'SKU / code must be at least 2 characters.';
    }
    if (
      newItemData.price.trim() === '' ||
      !Number.isFinite(parsedPriceRupees) ||
      parsedPriceRupees < 0
    ) {
      errors.price = 'Unit price must be zero or positive.';
    }
    if (
      newItemData.initialStock.trim() === '' ||
      !Number.isInteger(parsedInitialStock) ||
      parsedInitialStock < 0
    ) {
      errors.initialStock = 'Initial stock must be a non-negative whole number.';
    }
    if (
      newItemData.minStockThreshold.trim() === '' ||
      !Number.isInteger(parsedMinThreshold) ||
      parsedMinThreshold < 0
    ) {
      errors.minStockThreshold = 'Threshold must be a non-negative whole number.';
    }

    if (Object.keys(errors).length > 0) {
      setAddErrors(errors);
      toast.error(Object.values(errors)[0] ?? 'Check inventory item fields.');
      return;
    }

    setAddErrors({});
    addMutation.mutate({
      name: trimmedName,
      category: newItemData.category,
      sku: trimmedSku,
      price: Math.round(parsedPriceRupees * 100),
      initialStock: parsedInitialStock,
      minStockThreshold: parsedMinThreshold,
    });
  };

  const hasActiveFilters = searchQuery !== '' || categoryFilter !== 'ALL';

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title="Inventory & Material Issuance"
        description="Track study books, uniforms, and merchandise stock with instant student issuance."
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
            Add Stock
          </Button>
        )}
        <Button size="sm" onClick={() => setAddModalOpen(true)}>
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
          {/* Stock Health KPI Strip */}
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <Card>
              <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
                <CardTitle className="text-xs font-medium uppercase tracking-wider text-muted-foreground">
                  Total SKUs
                </CardTitle>
                <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-primary-subtle text-primary">
                  <Package className="h-4 w-4" aria-hidden="true" />
                </div>
              </CardHeader>
              <CardContent>
                <div className="numeric text-2xl font-bold text-foreground">{stats.totalSkus}</div>
                <p className="mt-1 text-xs text-muted-foreground">Tracked catalog items</p>
              </CardContent>
            </Card>

            <Card>
              <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
                <CardTitle className="text-xs font-medium uppercase tracking-wider text-muted-foreground">
                  Units in Stock
                </CardTitle>
                <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-emerald-500/10 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300">
                  <Boxes className="h-4 w-4" aria-hidden="true" />
                </div>
              </CardHeader>
              <CardContent>
                <div className="numeric text-2xl font-bold text-emerald-700 dark:text-emerald-400">
                  {stats.totalUnits}
                </div>
                <p className="mt-1 text-xs text-muted-foreground">Available across branch</p>
              </CardContent>
            </Card>

            <Card className={stats.lowStockCount > 0 ? 'border-amber-500/40' : undefined}>
              <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
                <CardTitle className="text-xs font-medium uppercase tracking-wider text-muted-foreground">
                  Low-Stock Alerts
                </CardTitle>
                <div
                  className={cn(
                    'flex h-8 w-8 items-center justify-center rounded-lg',
                    stats.lowStockCount > 0
                      ? 'bg-rose-500/10 text-rose-700 dark:bg-rose-500/15 dark:text-rose-300'
                      : 'bg-muted text-muted-foreground',
                  )}
                >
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
                  <PackagePlus className="h-4 w-4" aria-hidden="true" />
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

          {/* Search & Category Filter */}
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
              <SelectTrigger className="w-44 bg-background" aria-label="Filter by category">
                <SelectValue placeholder="All categories" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="ALL">All Categories</SelectItem>
                <SelectItem value="BOOK">Books</SelectItem>
                <SelectItem value="UNIFORM">Uniform</SelectItem>
                <SelectItem value="MERCH">Merchandise</SelectItem>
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

          {/* Inventory Table */}
          <div className="overflow-hidden rounded-xl border border-border bg-card shadow-xs">
            {filteredInventory.length === 0 ? (
              <EmptyState
                type={hasActiveFilters ? 'search' : 'inventory'}
                title={hasActiveFilters ? 'No matching catalog items' : 'No inventory items yet'}
                description={
                  hasActiveFilters
                    ? 'Clear your SKU search or category filter.'
                    : 'Add books, uniforms, or kits to start tracking stock distribution.'
                }
                action={
                  hasActiveFilters
                    ? {
                        label: 'Clear filters',
                        onClick: () => {
                          setSearchQuery('');
                          setCategoryFilter('ALL');
                        },
                      }
                    : { label: 'Add Item', onClick: () => setAddModalOpen(true) }
                }
              />
            ) : (
              <Table aria-label="Branch inventory list">
                <TableHeader>
                  <TableRow>
                    <TableHead>SKU</TableHead>
                    <TableHead>Item Name</TableHead>
                    <TableHead>Category</TableHead>
                    <TableHead>Stock Health</TableHead>
                    <TableHead className="text-right">Unit Price</TableHead>
                    <TableHead className="text-right">Actions</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {filteredInventory.map((item) => {
                    const cat = CATEGORY_CONFIG.get(item.category) ?? {
                      label: item.category,
                      variant: 'default' as const,
                    };
                    const isOut = item.stockQuantity <= 0;
                    const isLow = item.stockQuantity <= item.minStockThreshold;
                    const benchmark = Math.max(item.minStockThreshold * 2, item.stockQuantity, 1);
                    const stockPct = Math.min(100, Math.round((item.stockQuantity / benchmark) * 100));

                    return (
                      <TableRow key={item.id}>
                        <TableCell>
                          <span className="numeric rounded border border-border bg-muted/60 px-2 py-0.5 text-xs font-medium text-foreground">
                            {item.sku}
                          </span>
                        </TableCell>
                        <TableCell className="font-medium text-foreground">{item.name}</TableCell>
                        <TableCell>
                          <Badge variant={cat.variant}>{cat.label}</Badge>
                        </TableCell>
                        <TableCell>
                          <div className="w-36 space-y-1">
                            <div className="flex items-center justify-between text-xs">
                              <span
                                className={cn(
                                  'numeric font-bold',
                                  isOut
                                    ? 'text-rose-700 dark:text-rose-400'
                                    : isLow
                                      ? 'text-amber-700 dark:text-amber-300'
                                      : 'text-emerald-700 dark:text-emerald-400',
                                )}
                              >
                                {item.stockQuantity} units
                              </span>
                              {isLow && (
                                <Badge variant={isOut ? 'error' : 'warning'} className="px-1.5 py-0 text-[10px]">
                                  {isOut ? 'Out' : 'Low'}
                                </Badge>
                              )}
                            </div>
                            <div className="h-1.5 w-full overflow-hidden rounded-full bg-muted">
                              <div
                                className={cn(
                                  'h-full rounded-full transition-[width] duration-300',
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
                          {item.price > 0 ? formatCurrencyFromPaise(item.price) : 'Free'}
                        </TableCell>
                        <TableCell className="text-right">
                          <div className="flex items-center justify-end gap-1.5">
                            <Button
                              type="button"
                              variant="ghost"
                              size="sm"
                              onClick={() => openRestockModal(item)}
                            >
                              <PackagePlus className="h-3.5 w-3.5" aria-hidden="true" />
                              Restock
                            </Button>
                            <Button
                              type="button"
                              variant="outline"
                              size="sm"
                              onClick={() => openIssueModal(item)}
                              disabled={item.stockQuantity <= 0}
                            >
                              <Send className="h-3.5 w-3.5" aria-hidden="true" />
                              Issue Material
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
        </>
      )}

      {/* Issue Material Modal */}
      <Dialog
        open={issueModalOpen}
        onOpenChange={(open) => {
          if (!issueMutation.isPending) {
            setIssueModalOpen(open);
          }
        }}
      >
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Issue Material</DialogTitle>
            <DialogDescription>
              {selectedItem
                ? `Distribute "${selectedItem.name}" (${selectedItem.stockQuantity} available) to an enrolled student.`
                : 'Select a student and quantity to record material distribution.'}
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={handleIssue} className="space-y-4 pt-1">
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
            <div className="space-y-2">
              <Label htmlFor="quantity">
                Quantity <span className="text-destructive">*</span>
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
            <div className="space-y-2">
              <Label htmlFor="remarks">Remarks (Optional)</Label>
              <Input
                id="remarks"
                disabled={issueMutation.isPending}
                value={issueRemarks}
                onChange={(e) => setIssueRemarks(e.target.value)}
                placeholder="e.g. Uniform kit or Semester 1 textbook"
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
                disabled={!studentId || issueMutation.isPending}
                isLoading={issueMutation.isPending}
              >
                {!issueMutation.isPending && <Send className="h-3.5 w-3.5" aria-hidden="true" />}
                {issueMutation.isPending ? 'Issuing…' : 'Confirm Issue'}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Add Stock / Restock Modal */}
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
                      {item.name} ({item.stockQuantity} left)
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

      {/* Add New Item Modal */}
      <Dialog
        open={addModalOpen}
        onOpenChange={(open) => {
          if (!addMutation.isPending) {
            setAddModalOpen(open);
          }
        }}
      >
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>Add New Inventory Item</DialogTitle>
            <DialogDescription>
              Create a SKU item for tracking branch stock and student issuance.
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={handleAdd} className="space-y-4 pt-1">
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div className="space-y-2">
                <Label htmlFor="name">
                  Item Name <span className="text-destructive">*</span>
                </Label>
                <Input
                  id="name"
                  required
                  aria-invalid={!!addErrors.name}
                  disabled={addMutation.isPending}
                  value={newItemData.name}
                  onChange={(e) => {
                    setAddErrors((prev) => ({ ...prev, name: undefined }));
                    setNewItemData({ ...newItemData, name: e.target.value });
                  }}
                  placeholder="e.g. Physics Module Vol. 1"
                />
                {addErrors.name && (
                  <p className="text-xs font-medium text-destructive">{addErrors.name}</p>
                )}
              </div>
              <div className="space-y-2">
                <Label htmlFor="sku">
                  SKU / Code <span className="text-destructive">*</span>
                </Label>
                <Input
                  id="sku"
                  required
                  aria-invalid={!!addErrors.sku}
                  className="numeric"
                  disabled={addMutation.isPending}
                  value={newItemData.sku}
                  onChange={(e) => {
                    setAddErrors((prev) => ({ ...prev, sku: undefined }));
                    setNewItemData({ ...newItemData, sku: e.target.value });
                  }}
                  placeholder="e.g. PHY-M1-100"
                />
                {addErrors.sku && (
                  <p className="text-xs font-medium text-destructive">{addErrors.sku}</p>
                )}
              </div>
            </div>
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div className="space-y-2">
                <Label htmlFor="category">
                  Category <span className="text-destructive">*</span>
                </Label>
                <Select
                  disabled={addMutation.isPending}
                  value={newItemData.category}
                  onValueChange={(value) =>
                    setNewItemData({
                      ...newItemData,
                      category: value as InventoryCategory,
                    })
                  }
                >
                  <SelectTrigger id="category" aria-label="Item category">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="BOOK">Books</SelectItem>
                    <SelectItem value="UNIFORM">Uniform</SelectItem>
                    <SelectItem value="MERCH">Merchandise</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-2">
                <Label htmlFor="price">
                  Unit Price (₹) <span className="text-destructive">*</span>
                </Label>
                <div className="relative">
                  <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 font-mono text-sm text-muted-foreground">
                    ₹
                  </span>
                  <NumericInput
                    id="price"
                    allowDecimal
                    maxDecimals={2}
                    placeholder="0.00"
                    required
                    aria-invalid={!!addErrors.price}
                    className="pl-7"
                    disabled={addMutation.isPending}
                    value={newItemData.price}
                    onValueChange={(value) => {
                      setAddErrors((prev) => ({ ...prev, price: undefined }));
                      setNewItemData({
                        ...newItemData,
                        price: value,
                      });
                    }}
                  />
                </div>
                {addErrors.price && (
                  <p className="text-xs font-medium text-destructive">{addErrors.price}</p>
                )}
              </div>
            </div>
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div className="space-y-2">
                <Label htmlFor="initialStock">
                  Initial Stock <span className="text-destructive">*</span>
                </Label>
                <NumericInput
                  id="initialStock"
                  allowDecimal={false}
                  placeholder="0"
                  required
                  aria-invalid={!!addErrors.initialStock}
                  disabled={addMutation.isPending}
                  value={newItemData.initialStock}
                  onValueChange={(value) => {
                    setAddErrors((prev) => ({ ...prev, initialStock: undefined }));
                    setNewItemData({ ...newItemData, initialStock: value });
                  }}
                />
                {addErrors.initialStock && (
                  <p className="text-xs font-medium text-destructive">{addErrors.initialStock}</p>
                )}
              </div>
              <div className="space-y-2">
                <Label htmlFor="minThreshold">
                  Low Stock Alert Threshold <span className="text-destructive">*</span>
                </Label>
                <NumericInput
                  id="minThreshold"
                  allowDecimal={false}
                  placeholder="10"
                  required
                  aria-invalid={!!addErrors.minStockThreshold}
                  disabled={addMutation.isPending}
                  value={newItemData.minStockThreshold}
                  onValueChange={(value) => {
                    setAddErrors((prev) => ({ ...prev, minStockThreshold: undefined }));
                    setNewItemData({
                      ...newItemData,
                      minStockThreshold: value,
                    });
                  }}
                />
                {addErrors.minStockThreshold && (
                  <p className="text-xs font-medium text-destructive">
                    {addErrors.minStockThreshold}
                  </p>
                )}
              </div>
            </div>
            <DialogFooter className="border-t border-border pt-4">
              <Button
                type="button"
                variant="outline"
                disabled={addMutation.isPending}
                onClick={() => setAddModalOpen(false)}
              >
                Cancel
              </Button>
              <Button type="submit" isLoading={addMutation.isPending}>
                {addMutation.isPending ? 'Creating…' : 'Create Item'}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
