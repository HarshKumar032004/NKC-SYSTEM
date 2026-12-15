'use client';

import { useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  BookOpen,
  ChevronDown,
  ChevronRight,
  FolderOpen,
  Layers,
  Package,
  Pencil,
  Plus,
  Send,
  Sparkles,
} from 'lucide-react';
import {
  ADMISSION_KIT_CATEGORIES,
  ADMISSION_KIT_CATEGORY_LABELS,
  APPAREL_SIZES,
  type AdmissionKitCategory,
  type AdmissionKitNode,
} from '@nkc/shared-types';
import { toast } from 'sonner';

import { apiClient } from '@/lib/api/client';
import { getApiErrorMessage } from '@/lib/api-error';
import { formatCurrencyFromPaise } from '@/lib/formatters/currency';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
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
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { cn } from '@/lib/utils';
import type { InventoryCatalogItem } from './issue-inventory-dialog';

const KIT_CATEGORY_LABELS = new Map<string, string>(
  Object.entries(ADMISSION_KIT_CATEGORY_LABELS),
);

interface AdmissionKitDialogProps {
  isOpen: boolean;
  onClose: () => void;
  activeBranchId: string | null;
  parentNode: AdmissionKitNode | null;
  editingNode: AdmissionKitNode | null;
  inventory: InventoryCatalogItem[];
}

function AdmissionKitItemDialog({
  isOpen,
  onClose,
  activeBranchId,
  parentNode,
  editingNode,
  inventory,
}: AdmissionKitDialogProps) {
  const queryClient = useQueryClient();

  const [name, setName] = useState('');
  const [category, setCategory] = useState<AdmissionKitCategory>('MODULE');
  const [subjectName, setSubjectName] = useState('');
  const [size, setSize] = useState('');
  const [color, setColor] = useState('');
  const [unitPriceRupees, setUnitPriceRupees] = useState('500');
  const [initialStock, setInitialStock] = useState('25');
  const [isGroupOnly, setIsGroupOnly] = useState(false);
  const [isIncludedFree, setIsIncludedFree] = useState(true);
  const [linkedInventoryId, setLinkedInventoryId] = useState('AUTO');
  const [errorMsg, setErrorMsg] = useState('');

  useEffect(() => {
    if (!isOpen) return;
    setErrorMsg('');
    if (editingNode) {
      setName(editingNode.name);
      setCategory(editingNode.category);
      setSubjectName(editingNode.subjectName ?? '');
      setSize(editingNode.size ?? '');
      setColor(editingNode.color ?? '');
      setUnitPriceRupees(
        editingNode.unitPrice > 0
          ? (editingNode.unitPrice / 100).toFixed(editingNode.unitPrice % 100 === 0 ? 0 : 2)
          : '0',
      );
      setInitialStock(String(editingNode.stockQuantity ?? 0));
      setIsGroupOnly(!editingNode.inventoryItemId);
      setIsIncludedFree(editingNode.isIncludedFreeOnAdmission);
      setLinkedInventoryId(editingNode.inventoryItemId ?? 'AUTO');
    } else {
      setName('');
      setCategory(parentNode?.category ?? 'MODULE');
      setSubjectName(parentNode?.subjectName ?? parentNode?.name ?? '');
      setSize('');
      setColor('');
      setUnitPriceRupees('350');
      setInitialStock('25');
      setIsGroupOnly(false);
      setIsIncludedFree(true);
      setLinkedInventoryId('AUTO');
    }
  }, [isOpen, editingNode, parentNode]);

  const saveMutation = useMutation({
    mutationFn: async () => {
      const pricePaise = Math.max(0, Math.round(Number.parseFloat(unitPriceRupees || '0') * 100));
      if (editingNode) {
        const { data } = await apiClient.patch(`/operations/inventory/admission-kits/${editingNode.id}`, {
          name: name.trim(),
          category,
          subjectName: subjectName.trim() || undefined,
          size: size.trim() || undefined,
          color: color.trim() || undefined,
          unitPrice: pricePaise,
          isIncludedFreeOnAdmission: isIncludedFree,
        });
        return data;
      }

      const { data } = await apiClient.post('/operations/inventory/admission-kits', {
        name: name.trim(),
        category,
        ...(parentNode ? { parentId: parentNode.id } : {}),
        ...(linkedInventoryId !== 'AUTO' ? { inventoryItemId: linkedInventoryId } : {}),
        subjectName: subjectName.trim() || undefined,
        size: size.trim() || undefined,
        color: color.trim() || undefined,
        unitPrice: pricePaise,
        initialStock: isGroupOnly ? 0 : Math.max(0, Number.parseInt(initialStock || '0', 10) || 0),
        isIncludedFreeOnAdmission: isIncludedFree,
        isGroupOnly,
      });
      return data;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['admission-kits', activeBranchId] });
      queryClient.invalidateQueries({ queryKey: ['inventory', activeBranchId] });
      queryClient.invalidateQueries({ queryKey: ['inventory-kpis', activeBranchId] });
      toast.success(editingNode ? 'Admission kit item updated.' : 'Admission kit item added.');
      onClose();
    },
    onError: (err: unknown) => {
      const msg = getApiErrorMessage(err, 'Failed to save admission kit item.');
      setErrorMsg(msg);
      toast.error(msg);
    },
  });

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (name.trim().length < 2) {
      setErrorMsg('Name must be at least 2 characters.');
      return;
    }
    setErrorMsg('');
    saveMutation.mutate();
  };

  return (
    <Dialog
      open={isOpen}
      onOpenChange={(open) => {
        if (!open && !saveMutation.isPending) onClose();
      }}
    >
      <DialogContent className="max-h-[90vh] overflow-y-auto w-[95vw] sm:max-w-3xl">
        <DialogHeader>
          <DialogTitle>
            {editingNode
              ? `Edit ${editingNode.name}`
              : parentNode
                ? `Add Sub-Item under "${parentNode.name}"`
                : 'Add Admission Kit Item / Group'}
          </DialogTitle>
          <DialogDescription>
            Build a hierarchical tree (e.g., Modules → Subject → Booklets) with automatic stock &amp; repeat-issue pricing.
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={handleSubmit} className="space-y-4 pt-1">
          {errorMsg && (
            <div className="rounded-lg border border-destructive/40 bg-destructive/10 px-3 py-2 text-xs text-destructive">
              {errorMsg}
            </div>
          )}

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div className="space-y-2">
              <Label htmlFor="kit-name">
                Item / Folder Name <span className="text-destructive">*</span>
              </Label>
              <Input
                id="kit-name"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="e.g. Module 1: Mechanics"
                required
              />
            </div>

            <div className="space-y-2">
              <Label htmlFor="kit-category">Category</Label>
              <Select
                value={category}
                onValueChange={(val) => setCategory(val as AdmissionKitCategory)}
              >
                <SelectTrigger id="kit-category">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {ADMISSION_KIT_CATEGORIES.map((cat) => (
                    <SelectItem key={cat} value={cat}>
                      {KIT_CATEGORY_LABELS.get(cat) ?? cat}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            <div className="space-y-2">
              <Label htmlFor="kit-subject">Subject (Optional)</Label>
              <Input
                id="kit-subject"
                value={subjectName}
                onChange={(e) => setSubjectName(e.target.value)}
                placeholder="Physics / Chemistry"
              />
            </div>

            <div className="space-y-2">
              <Label htmlFor="kit-size">Size (T-Shirt / Kit)</Label>
              <Select
                value={size || 'NONE'}
                onValueChange={(val) => setSize(val === 'NONE' ? '' : val)}
              >
                <SelectTrigger id="kit-size">
                  <SelectValue placeholder="None" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="NONE">None</SelectItem>
                  {APPAREL_SIZES.map((sz) => (
                    <SelectItem key={sz} value={sz}>
                      Size {sz}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <div className="space-y-2">
              <Label htmlFor="kit-color">Color (Optional)</Label>
              <Input
                id="kit-color"
                value={color}
                onChange={(e) => setColor(e.target.value)}
                placeholder="Emerald"
              />
            </div>
          </div>

          {!editingNode && (
            <div className="flex items-start gap-2.5 rounded-xl border border-border bg-muted/35 p-3">
              <Checkbox
                id="kit-group-only"
                checked={isGroupOnly}
                onChange={(e) => setIsGroupOnly(e.target.checked)}
                className="mt-0.5"
              />
              <div className="space-y-0.5 text-xs">
                <Label htmlFor="kit-group-only" className="cursor-pointer font-semibold">
                  Create as Subject / Category Folder Only
                </Label>
                <p className="text-muted-foreground">
                  Folder nodes organize sub-modules cleanly without creating an inventory SKU.
                </p>
              </div>
            </div>
          )}

          {!isGroupOnly && (
            <>
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div className="space-y-2">
                  <Label htmlFor="kit-repeat-price">Repeat Issue Price (₹)</Label>
                  <NumericInput
                    id="kit-repeat-price"
                    allowDecimal
                    maxDecimals={2}
                    placeholder="500"
                    value={unitPriceRupees}
                    onValueChange={setUnitPriceRupees}
                  />
                </div>

                {!editingNode && linkedInventoryId === 'AUTO' && (
                  <div className="space-y-2">
                    <Label htmlFor="kit-initial-stock">Opening Stock</Label>
                    <NumericInput
                      id="kit-initial-stock"
                      allowDecimal={false}
                      placeholder="25"
                      value={initialStock}
                      onValueChange={setInitialStock}
                    />
                  </div>
                )}
              </div>

              {!editingNode && inventory.length > 0 && (
                <div className="space-y-2">
                  <Label htmlFor="kit-inv-link">Stock Mapping</Label>
                  <Select value={linkedInventoryId} onValueChange={setLinkedInventoryId}>
                    <SelectTrigger id="kit-inv-link">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="AUTO">
                        Auto-create new tracked Inventory SKU
                      </SelectItem>
                      {inventory.map((item) => (
                        <SelectItem key={item.id} value={item.id}>
                          Link existing: {item.name} ({item.sku} · {item.stockQuantity} in stock)
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
              )}
            </>
          )}

          <div className="flex items-start gap-2.5 rounded-xl border border-emerald-500/25 bg-emerald-500/5 p-3">
            <Checkbox
              id="kit-free-admission"
              checked={isIncludedFree}
              onChange={(e) => setIsIncludedFree(e.target.checked)}
              className="mt-0.5"
            />
            <div className="space-y-0.5 text-xs">
              <Label htmlFor="kit-free-admission" className="cursor-pointer font-semibold">
                Included FREE on First-Time Admission
              </Label>
              <p className="text-muted-foreground">
                First allotment to any student is ₹0; issuing the same item again automatically bills Repeat Issue Price to Fee Ledger.
              </p>
            </div>
          </div>

          <DialogFooter className="border-t border-border pt-4">
            <Button
              type="button"
              variant="outline"
              onClick={onClose}
              disabled={saveMutation.isPending}
            >
              Cancel
            </Button>
            <Button type="submit" isLoading={saveMutation.isPending}>
              {editingNode ? 'Save Changes' : 'Add to Catalog'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

export function AdmissionKitsTab({
  activeBranchId,
  inventory,
  onOpenIssueForInventoryId,
}: {
  activeBranchId: string | null;
  inventory: InventoryCatalogItem[];
  onOpenIssueForInventoryId: (inventoryItemId: string) => void;
}) {
  const queryClient = useQueryClient();
  const [expandedIds, setExpandedIds] = useState<Set<string>>(new Set());
  const [dialogOpen, setDialogOpen] = useState(false);
  const [parentNode, setParentNode] = useState<AdmissionKitNode | null>(null);
  const [editingNode, setEditingNode] = useState<AdmissionKitNode | null>(null);

  const { data: kitTree = [], isLoading } = useQuery<AdmissionKitNode[]>({
    queryKey: ['admission-kits', activeBranchId],
    queryFn: async () => {
      const { data } = await apiClient.get<AdmissionKitNode[]>(
        '/operations/inventory/admission-kits',
      );
      return Array.isArray(data) ? data : [];
    },
    enabled: !!activeBranchId,
    staleTime: 60_000,
  });

  useEffect(() => {
    if (kitTree.length > 0 && expandedIds.size === 0) {
      const initial = new Set<string>();
      for (const root of kitTree) {
        initial.add(root.id);
        for (const child of root.children ?? []) {
          initial.add(child.id);
        }
      }
      setExpandedIds(initial);
    }
  }, [expandedIds.size, kitTree]);

  const bootstrapMutation = useMutation({
    mutationFn: async () => {
      const { data } = await apiClient.post('/operations/inventory/admission-kits/bootstrap');
      return data;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['admission-kits', activeBranchId] });
      queryClient.invalidateQueries({ queryKey: ['inventory', activeBranchId] });
      queryClient.invalidateQueries({ queryKey: ['inventory-kpis', activeBranchId] });
      toast.success('Default Admission Kit hierarchy provisioned (Bag, Modules, T-Shirt, Umbrella).');
    },
    onError: (err: unknown) => {
      toast.error(getApiErrorMessage(err, 'Failed to provision default admission kit.'));
    },
  });

  const toggleExpand = (id: string) => {
    setExpandedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const renderNode = (node: AdmissionKitNode, depth = 0) => {
    const hasChildren = (node.children?.length ?? 0) > 0;
    const isExpanded = expandedIds.has(node.id);
    const isFolder = !node.inventoryItemId;

    return (
      <div key={node.id} className="space-y-1.5">
        <div
          className={cn(
            'flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border px-3.5 py-2.5 transition-colors',
            depth === 0 ? 'bg-card shadow-xs' : 'bg-muted/25',
            !node.isActive && 'opacity-60',
          )}
          style={{ marginLeft: depth > 0 ? `${Math.min(depth, 3) * 20}px` : undefined }}
        >
          <div className="flex min-w-0 items-center gap-2.5">
            {hasChildren || isFolder ? (
              <button
                type="button"
                onClick={() => toggleExpand(node.id)}
                className="flex h-6 w-6 items-center justify-center rounded-md text-muted-foreground hover:bg-muted hover:text-foreground"
                aria-label={isExpanded ? `Collapse ${node.name}` : `Expand ${node.name}`}
              >
                {isExpanded ? (
                  <ChevronDown className="h-4 w-4" />
                ) : (
                  <ChevronRight className="h-4 w-4" />
                )}
              </button>
            ) : (
              <span className="flex h-6 w-6 items-center justify-center text-muted-foreground">
                <BookOpen className="h-3.5 w-3.5" />
              </span>
            )}

            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                {isFolder ? (
                  <FolderOpen className="h-4 w-4 text-primary" aria-hidden="true" />
                ) : (
                  <Package className="h-4 w-4 text-emerald-600 dark:text-emerald-400" aria-hidden="true" />
                )}
                <span className="font-semibold text-foreground">{node.name}</span>
                <Badge variant="outline" className="text-[10px]">
                  {KIT_CATEGORY_LABELS.get(node.category) ?? node.category}
                </Badge>
                {node.subjectName && node.subjectName !== node.name && (
                  <Badge variant="secondary" className="text-[10px]">
                    {node.subjectName}
                  </Badge>
                )}
                {(node.size || node.color) && (
                  <span className="text-xs text-muted-foreground">
                    {[node.size ? `Size ${node.size}` : null, node.color]
                      .filter(Boolean)
                      .join(' · ')}
                  </span>
                )}
              </div>

              {!isFolder && (
                <div className="mt-0.5 flex flex-wrap items-center gap-3 text-xs text-muted-foreground">
                  {node.sku && <span className="numeric">SKU: {node.sku}</span>}
                  <span>
                    Repeat Price:{' '}
                    <strong className="numeric text-foreground">
                      {formatCurrencyFromPaise(node.unitPrice)}
                    </strong>
                  </span>
                  {node.isIncludedFreeOnAdmission && (
                    <Badge variant="success" className="text-[10px]">
                      1st Time Free
                    </Badge>
                  )}
                </div>
              )}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            {!isFolder && (
              <Badge
                variant={node.stockQuantity > 0 ? 'secondary' : 'destructive'}
                className="numeric"
              >
                {node.stockQuantity} in stock
              </Badge>
            )}
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="h-8 gap-1 px-2 text-xs"
              onClick={() => {
                setEditingNode(null);
                setParentNode(node);
                setDialogOpen(true);
              }}
            >
              <Plus className="h-3.5 w-3.5" />
              Sub-item
            </Button>
            {node.inventoryItemId && (
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="h-8 gap-1 px-2 text-xs"
                onClick={() => onOpenIssueForInventoryId(node.inventoryItemId!)}
              >
                <Send className="h-3 w-3" />
                Issue
              </Button>
            )}
            <Button
              type="button"
              variant="ghost"
              size="icon-sm"
              onClick={() => {
                setParentNode(null);
                setEditingNode(node);
                setDialogOpen(true);
              }}
              aria-label={`Edit ${node.name}`}
            >
              <Pencil className="h-3.5 w-3.5" />
            </Button>
          </div>
        </div>

        {hasChildren && isExpanded && (
          <div className="space-y-1.5">
            {node.children.map((child) => renderNode(child, depth + 1))}
          </div>
        )}
      </div>
    );
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border bg-card p-3.5 shadow-xs">
        <div className="flex items-center gap-2.5 text-sm">
          <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-primary-subtle text-primary">
            <Layers className="h-4 w-4" aria-hidden="true" />
          </div>
          <div>
            <p className="font-semibold text-foreground">Hierarchical Admission Kit Catalog</p>
            <p className="text-xs text-muted-foreground">
              Free 1st-time entitlement on admission; automatic Fee Ledger billing on any repeat issue.
            </p>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {kitTree.length === 0 && (
            <Button
              type="button"
              variant="outline"
              size="sm"
              isLoading={bootstrapMutation.isPending}
              onClick={() => bootstrapMutation.mutate()}
            >
              <Sparkles className="h-4 w-4" aria-hidden="true" />
              Setup Default Kit
            </Button>
          )}
          <Button
            type="button"
            size="sm"
            onClick={() => {
              setEditingNode(null);
              setParentNode(null);
              setDialogOpen(true);
            }}
          >
            <Plus className="h-4 w-4" aria-hidden="true" />
            Add Kit Item
          </Button>
        </div>
      </div>

      {isLoading ? (
        <Card>
          <CardContent className="py-10 text-center text-sm text-muted-foreground">
            Loading admission kit hierarchy…
          </CardContent>
        </Card>
      ) : kitTree.length === 0 ? (
        <Card>
          <CardContent className="p-0">
            <EmptyState
              type="inventory"
              title="No Admission Kit Configured Yet"
              description="Click 'Setup Default Kit' to create Bag, Modules (Physics, Chemistry, Biology, Math), T-Shirt, and Umbrella — or build your own tree."
            />
          </CardContent>
        </Card>
      ) : (
        <div className="space-y-2.5">{kitTree.map((node) => renderNode(node, 0))}</div>
      )}

      <AdmissionKitItemDialog
        isOpen={dialogOpen}
        onClose={() => {
          setDialogOpen(false);
          setParentNode(null);
          setEditingNode(null);
        }}
        activeBranchId={activeBranchId}
        parentNode={parentNode}
        editingNode={editingNode}
        inventory={inventory}
      />
    </div>
  );
}
