'use client';

import { useState, useMemo } from 'react';
import Link from 'next/link';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import {
  ColumnDef,
  flexRender,
  getCoreRowModel,
  useReactTable,
} from '@tanstack/react-table';
import { Package, AlertTriangle, IdCard, Send, Loader2 } from 'lucide-react';
import { toast } from 'sonner';
import { apiClient } from '@/lib/api/client';
import { useAuthStore } from '@/store/auth-store';
import { formatCurrencyFromPaise } from '@/lib/formatters/currency';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Loading } from '@/components/ui/loading';
import { StudentSearchCombobox } from '@/components/operations/entity-combobox';

type InventoryCategory = 'BOOK' | 'UNIFORM' | 'MERCH';

const INVENTORY_CATEGORY_LABELS: Record<InventoryCategory, string> = {
  BOOK: 'Books',
  UNIFORM: 'Uniform',
  MERCH: 'Merchandise',
};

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
  const [issueModalOpen, setIssueModalOpen] = useState(false);
  const [addModalOpen, setAddModalOpen] = useState(false);
  const [selectedItemId, setSelectedItemId] = useState<string | null>(null);

  // Issue Modal State
  const [studentId, setStudentId] = useState('');
  const [issueQuantity, setIssueQuantity] = useState(1);
  const [issueRemarks, setIssueRemarks] = useState('');

  // Add Modal State
  const [newItemData, setNewItemData] = useState<{
    name: string;
    category: InventoryCategory;
    sku: string;
    price: number;
    minStockThreshold: number;
    initialStock: number;
  }>({
    name: '',
    category: 'BOOK',
    sku: '',
    price: 0,
    minStockThreshold: 10,
    initialStock: 0,
  });

  const { data: inventory, isLoading } = useQuery({
    queryKey: ['inventory', activeBranchId],
    queryFn: async () => {
      const { data } = await apiClient.get<InventoryItem[]>('/operations/inventory');
      return data;
    },
    enabled: !!activeBranchId,
  });

  const issueMutation = useMutation({
    mutationFn: async (payload: {
      studentId: string;
      itemId: string;
      quantity: number;
      remarks: string;
    }) => {
      const { data } = await apiClient.post('/operations/inventory/issue', payload);
      return data;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['inventory', activeBranchId] });
      setIssueModalOpen(false);
      setStudentId('');
      setIssueQuantity(1);
      setIssueRemarks('');
      toast.success('Material issued to student successfully');
    },
    onError: (err: any) => {
      const message = err?.response?.data?.message;
      toast.error(
        Array.isArray(message) ? message.join(', ') : message || 'Failed to issue material',
      );
    },
  });

  const addMutation = useMutation({
    mutationFn: async (payload: typeof newItemData) => {
      const { data } = await apiClient.post('/operations/inventory', payload);
      return data;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['inventory', activeBranchId] });
      setAddModalOpen(false);
      toast.success('Inventory item created successfully');
      setNewItemData({
        name: '',
        category: 'BOOK',
        sku: '',
        price: 0,
        minStockThreshold: 10,
        initialStock: 0,
      });
    },
    onError: (err: any) => {
      const message = err?.response?.data?.message;
      toast.error(
        Array.isArray(message) ? message.join(', ') : message || 'Failed to add inventory item',
      );
    },
  });

  const columns = useMemo<ColumnDef<InventoryItem>[]>(
    () => [
      {
        accessorKey: 'sku',
        header: 'SKU',
        cell: ({ row }) => <span className="font-mono text-sm">{row.getValue('sku')}</span>,
      },
      {
        accessorKey: 'name',
        header: 'Item Name',
        cell: ({ row }) => <span className="font-medium">{row.getValue('name')}</span>,
      },
      {
        accessorKey: 'category',
        header: 'Category',
        cell: ({ row }) => {
          const category = row.getValue('category') as string;
          const label = INVENTORY_CATEGORY_LABELS[category as InventoryCategory] ?? category;
          return (
            <span className="inline-flex items-center rounded-full bg-surface-muted px-2 py-1 text-xs font-medium text-foreground">
              {label}
            </span>
          );
        },
      },
      {
        accessorKey: 'stockQuantity',
        header: 'In Stock',
        cell: ({ row }) => {
          const qty = row.original.stockQuantity;
          const min = row.original.minStockThreshold;
          const isLow = qty <= min;

          return (
            <div className="flex items-center gap-2">
              <span className={`numeric font-bold ${isLow ? 'text-destructive' : ''}`}>{qty}</span>
              {isLow && (
                <span title="Low Stock">
                  <AlertTriangle className="h-4 w-4 text-destructive" aria-hidden="true" />
                </span>
              )}
            </div>
          );
        },
      },
      {
        accessorKey: 'price',
        header: 'Price',
        cell: ({ row }) => {
          const price = row.getValue('price') as number;
          return (
            <span className="numeric">{price > 0 ? formatCurrencyFromPaise(price) : 'Free'}</span>
          );
        },
      },
      {
        id: 'actions',
        header: 'Actions',
        cell: ({ row }) => (
          <Button
            variant="outline"
            size="sm"
            onClick={() => {
              setSelectedItemId(row.original.id);
              setStudentId('');
              setIssueModalOpen(true);
            }}
            disabled={row.original.stockQuantity <= 0}
          >
            <Send className="mr-2 h-4 w-4" aria-hidden="true" />
            Issue to Student
          </Button>
        ),
      },
    ],
    [],
  );

  const table = useReactTable({
    data: inventory || [],
    columns,
    getCoreRowModel: getCoreRowModel(),
  });

  const handleIssue = (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedItemId || !studentId) {
      toast.error('Please select a student before issuing material');
      return;
    }
    issueMutation.mutate({
      studentId,
      itemId: selectedItemId,
      quantity: issueQuantity,
      remarks: issueRemarks,
    });
  };

  const handleAdd = (e: React.FormEvent) => {
    e.preventDefault();
    addMutation.mutate(newItemData);
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="flex items-center gap-2 text-2xl font-bold tracking-tight sm:text-3xl">
            <Package className="h-7 w-7 text-primary" aria-hidden="true" />
            Inventory Management
          </h1>
          <p className="text-sm text-content-muted">Track stock levels and issue materials.</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button variant="outline" asChild>
            <Link href="/operations/id-cards">
              <IdCard className="mr-2 h-4 w-4" aria-hidden="true" />
              ID Card Print Center
            </Link>
          </Button>
          <Button onClick={() => setAddModalOpen(true)}>
            <Package className="mr-2 h-4 w-4" aria-hidden="true" />
            Add New Item
          </Button>
        </div>
      </div>

      <div className="overflow-x-auto rounded-lg border border-border bg-surface">
        <Table>
          <TableHeader>
            {table.getHeaderGroups().map((headerGroup) => (
              <TableRow key={headerGroup.id}>
                {headerGroup.headers.map((header) => (
                  <TableHead key={header.id}>
                    {header.isPlaceholder
                      ? null
                      : flexRender(header.column.columnDef.header, header.getContext())}
                  </TableHead>
                ))}
              </TableRow>
            ))}
          </TableHeader>
          <TableBody>
            {isLoading ? (
              <TableRow>
                <TableCell colSpan={columns.length} className="px-4 py-8">
                  <Loading variant="inline" text="Loading inventory..." />
                </TableCell>
              </TableRow>
            ) : table.getRowModel().rows?.length ? (
              table.getRowModel().rows.map((row) => (
                <TableRow key={row.id}>
                  {row.getVisibleCells().map((cell) => (
                    <TableCell key={cell.id}>
                      {flexRender(cell.column.columnDef.cell, cell.getContext())}
                    </TableCell>
                  ))}
                </TableRow>
              ))
            ) : (
              <TableRow>
                <TableCell colSpan={columns.length} className="h-24 text-center text-content-muted">
                  No inventory items found.
                </TableCell>
              </TableRow>
            )}
          </TableBody>
        </Table>
      </div>

      <Dialog
        open={issueModalOpen}
        onOpenChange={(open) => {
          if (!issueMutation.isPending) {
            setIssueModalOpen(open);
          }
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Issue Material</DialogTitle>
            <DialogDescription>
              Select a student and quantity to record material distribution from available stock.
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={handleIssue}>
            <div className="space-y-4 py-4">
              <div className="space-y-2">
                <Label htmlFor="issue-student-select">Student *</Label>
                <StudentSearchCombobox
                  id="issue-student-select"
                  value={studentId}
                  onChange={setStudentId}
                  disabled={issueMutation.isPending}
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="quantity">Quantity</Label>
                <Input
                  id="quantity"
                  type="number"
                  min="1"
                  required
                  disabled={issueMutation.isPending}
                  value={issueQuantity}
                  onChange={(e) => setIssueQuantity(Number(e.target.value))}
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="remarks">Remarks (Optional)</Label>
                <Input
                  id="remarks"
                  disabled={issueMutation.isPending}
                  value={issueRemarks}
                  onChange={(e) => setIssueRemarks(e.target.value)}
                  placeholder="e.g. Uniform bundle"
                />
              </div>
            </div>
            <DialogFooter>
              <Button
                type="button"
                variant="outline"
                disabled={issueMutation.isPending}
                onClick={() => setIssueModalOpen(false)}
              >
                Cancel
              </Button>
              <Button type="submit" disabled={!studentId || issueMutation.isPending}>
                {issueMutation.isPending && (
                  <Loader2 className="mr-2 h-4 w-4 animate-spin" aria-hidden="true" />
                )}
                Issue Item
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
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Add New Inventory Item</DialogTitle>
            <DialogDescription>
              Create a new item to track in the inventory system.
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={handleAdd}>
            <div className="space-y-4 py-4">
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div className="space-y-2">
                  <Label htmlFor="name">Item Name</Label>
                  <Input
                    id="name"
                    required
                    disabled={addMutation.isPending}
                    value={newItemData.name}
                    onChange={(e) => setNewItemData({ ...newItemData, name: e.target.value })}
                    placeholder="e.g. NoteBook A4"
                  />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="sku">SKU / Code</Label>
                  <Input
                    id="sku"
                    required
                    disabled={addMutation.isPending}
                    value={newItemData.sku}
                    onChange={(e) => setNewItemData({ ...newItemData, sku: e.target.value })}
                    placeholder="e.g. NB-A4-100"
                  />
                </div>
              </div>
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div className="space-y-2">
                  <Label htmlFor="category">Category</Label>
                  <select
                    id="category"
                    disabled={addMutation.isPending}
                    className="flex h-10 w-full items-center justify-between rounded-md border border-border bg-surface px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-focus disabled:cursor-not-allowed disabled:opacity-50"
                    value={newItemData.category}
                    onChange={(e) =>
                      setNewItemData({
                        ...newItemData,
                        category: e.target.value as InventoryCategory,
                      })
                    }
                  >
                    <option value="BOOK">Books</option>
                    <option value="UNIFORM">Uniform</option>
                    <option value="MERCH">Merchandise</option>
                  </select>
                </div>
                <div className="space-y-2">
                  <Label htmlFor="price">Price (₹)</Label>
                  <Input
                    id="price"
                    type="number"
                    min="0"
                    step="0.01"
                    required
                    disabled={addMutation.isPending}
                    value={newItemData.price / 100}
                    onChange={(e) =>
                      setNewItemData({
                        ...newItemData,
                        price: Math.round(Number(e.target.value) * 100),
                      })
                    }
                  />
                </div>
              </div>
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div className="space-y-2">
                  <Label htmlFor="initialStock">Initial Stock</Label>
                  <Input
                    id="initialStock"
                    type="number"
                    min="0"
                    required
                    disabled={addMutation.isPending}
                    value={newItemData.initialStock}
                    onChange={(e) =>
                      setNewItemData({ ...newItemData, initialStock: Number(e.target.value) })
                    }
                  />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="minThreshold">Low Stock Alert at</Label>
                  <Input
                    id="minThreshold"
                    type="number"
                    min="0"
                    required
                    disabled={addMutation.isPending}
                    value={newItemData.minStockThreshold}
                    onChange={(e) =>
                      setNewItemData({
                        ...newItemData,
                        minStockThreshold: Number(e.target.value),
                      })
                    }
                  />
                </div>
              </div>
            </div>
            <DialogFooter>
              <Button
                type="button"
                variant="outline"
                disabled={addMutation.isPending}
                onClick={() => setAddModalOpen(false)}
              >
                Cancel
              </Button>
              <Button type="submit" disabled={addMutation.isPending}>
                {addMutation.isPending && (
                  <Loader2 className="mr-2 h-4 w-4 animate-spin" aria-hidden="true" />
                )}
                Create Item
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
