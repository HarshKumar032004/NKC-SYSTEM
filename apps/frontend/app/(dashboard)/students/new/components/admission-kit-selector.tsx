'use client';

import { useMemo, useState } from 'react';
import {
  APPAREL_SIZES,
  type AdmissionKitNode,
  type AdmissionKitSelectionInput,
} from '@nkc/shared-types';
import {
  BookOpen,
  ChevronDown,
  ChevronRight,
  FolderOpen,
  Layers,
  Package,
} from 'lucide-react';

import { Badge } from '@/components/ui/badge';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { cn } from '@/lib/utils';

interface AdmissionKitSelectorProps {
  kitTree: AdmissionKitNode[];
  selections: AdmissionKitSelectionInput[];
  onChange: (next: AdmissionKitSelectionInput[]) => void;
}

function collectLeaves(nodes: AdmissionKitNode[]): AdmissionKitNode[] {
  const out: AdmissionKitNode[] = [];
  for (const node of nodes) {
    if (node.inventoryItemId && node.isIncludedFreeOnAdmission) {
      out.push(node);
    }
    if (node.children?.length) {
      out.push(...collectLeaves(node.children));
    }
  }
  return out;
}

export function AdmissionKitSelector({
  kitTree,
  selections,
  onChange,
}: AdmissionKitSelectorProps) {
  const [expandedIds, setExpandedIds] = useState<Set<string>>(
    () => new Set(kitTree.map((n) => n.id)),
  );

  const selectionMap = useMemo(() => {
    const map = new Map<string, AdmissionKitSelectionInput>();
    for (const sel of selections) {
      if (sel.kitItemId) map.set(sel.kitItemId, sel);
    }
    return map;
  }, [selections]);

  const activeFreeLeaves = useMemo(
    () => collectLeaves(kitTree).filter((n) => n.isActive),
    [kitTree],
  );

  if (kitTree.length === 0 || activeFreeLeaves.length === 0) {
    return null;
  }

  const toggleExpand = (id: string) => {
    setExpandedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const toggleLeaf = (node: AdmissionKitNode, checked: boolean) => {
    if (checked) {
      if (selectionMap.has(node.id)) return;
      onChange([
        ...selections,
        {
          kitItemId: node.id,
          inventoryItemId: node.inventoryItemId ?? undefined,
          quantity: 1,
          variantSize: node.size || undefined,
          variantColor: node.color || undefined,
        },
      ]);
    } else {
      onChange(selections.filter((s) => s.kitItemId !== node.id));
    }
  };

  const updateSelectionVariant = (
    kitItemId: string,
    patch: Partial<Pick<AdmissionKitSelectionInput, 'variantSize' | 'variantColor'>>,
  ) => {
    onChange(
      selections.map((s) => (s.kitItemId === kitItemId ? { ...s, ...patch } : s)),
    );
  };

  const toggleGroupSelection = (groupNode: AdmissionKitNode, selectAll: boolean) => {
    const groupLeaves = collectLeaves([groupNode]).filter(
      (n) => n.isActive && n.stockQuantity > 0,
    );
    const leafIds = new Set(groupLeaves.map((n) => n.id));
    if (selectAll) {
      const kept = selections.filter((s) => !s.kitItemId || !leafIds.has(s.kitItemId));
      const added: AdmissionKitSelectionInput[] = groupLeaves.map((leaf) => ({
        kitItemId: leaf.id,
        inventoryItemId: leaf.inventoryItemId ?? undefined,
        quantity: 1,
        variantSize: leaf.size || undefined,
        variantColor: leaf.color || undefined,
      }));
      onChange([...kept, ...added]);
    } else {
      onChange(selections.filter((s) => !s.kitItemId || !leafIds.has(s.kitItemId)));
    }
  };

  const renderNode = (node: AdmissionKitNode, depth = 0) => {
    if (!node.isActive) return null;
    const isFolder = !node.inventoryItemId;
    const hasChildren = (node.children?.length ?? 0) > 0;
    const isExpanded = expandedIds.has(node.id);
    const currentSel = selectionMap.get(node.id);
    const isChecked = Boolean(currentSel);
    const outOfStock = !isFolder && node.stockQuantity <= 0;

    if (isFolder && !hasChildren) return null;

    if (isFolder) {
      const groupLeaves = collectLeaves([node]).filter(
        (n) => n.isActive && n.stockQuantity > 0,
      );
      if (groupLeaves.length === 0 && collectLeaves([node]).length === 0) return null;
      const allGroupSelected =
        groupLeaves.length > 0 && groupLeaves.every((l) => selectionMap.has(l.id));

      return (
        <div key={node.id} className="space-y-1.5" style={{ marginLeft: depth > 0 ? 18 : 0 }}>
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border bg-card px-3 py-2">
            <button
              type="button"
              onClick={() => toggleExpand(node.id)}
              className="flex min-w-0 items-center gap-2 text-left text-xs font-semibold text-foreground hover:text-primary"
            >
              {isExpanded ? (
                <ChevronDown className="h-3.5 w-3.5 text-muted-foreground" />
              ) : (
                <ChevronRight className="h-3.5 w-3.5 text-muted-foreground" />
              )}
              <FolderOpen className="h-3.5 w-3.5 text-primary" />
              <span>{node.name}</span>
              <Badge variant="outline" className="numeric text-[10px]">
                {groupLeaves.filter((l) => selectionMap.has(l.id)).length}/{groupLeaves.length}
              </Badge>
            </button>
            {groupLeaves.length > 0 && (
              <button
                type="button"
                onClick={() => toggleGroupSelection(node, !allGroupSelected)}
                className="text-[11px] font-medium text-primary hover:underline"
              >
                {allGroupSelected ? 'Clear all' : 'Select available'}
              </button>
            )}
          </div>
          {isExpanded && (
            <div className="space-y-1.5">
              {node.children.map((child) => renderNode(child, depth + 1))}
            </div>
          )}
        </div>
      );
    }

    if (!node.isIncludedFreeOnAdmission) return null;

    return (
      <div
        key={node.id}
        className={cn(
          'flex flex-col gap-2 rounded-lg border border-border px-3 py-2 transition-colors',
          isChecked ? 'border-emerald-500/40 bg-emerald-500/5' : 'bg-card',
          outOfStock && 'opacity-60',
        )}
        style={{ marginLeft: depth > 0 ? 18 : 0 }}
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <label className="flex min-w-0 cursor-pointer items-center gap-2.5 text-xs">
            <Checkbox
              checked={isChecked}
              disabled={outOfStock}
              onChange={(e) => toggleLeaf(node, e.target.checked)}
            />
            {node.category === 'MODULE' ? (
              <BookOpen className="h-3.5 w-3.5 shrink-0 text-primary" />
            ) : (
              <Package className="h-3.5 w-3.5 shrink-0 text-emerald-600 dark:text-emerald-400" />
            )}
            <span className="font-medium text-foreground">{node.name}</span>
            {node.subjectName && node.subjectName !== node.name && (
              <Badge variant="secondary" className="text-[10px]">
                {node.subjectName}
              </Badge>
            )}
          </label>
          <div className="flex items-center gap-2">
            <Badge
              variant={outOfStock ? 'destructive' : 'secondary'}
              className="numeric text-[10px]"
            >
              {outOfStock ? 'Out of stock' : `${node.stockQuantity} left`}
            </Badge>
            <Badge variant="success" className="text-[10px]">
              Free Kit
            </Badge>
          </div>
        </div>

        {isChecked && node.category === 'APPAREL' && (
          <div className="grid grid-cols-1 gap-2 border-t border-border/60 pt-2 sm:grid-cols-2">
            <Select
              value={currentSel?.variantSize || node.size || 'M'}
              onValueChange={(val) =>
                updateSelectionVariant(node.id, { variantSize: val })
              }
            >
              <SelectTrigger className="h-8 text-xs" aria-label={`Size for ${node.name}`}>
                <SelectValue placeholder="Size" />
              </SelectTrigger>
              <SelectContent>
                {APPAREL_SIZES.map((sz) => (
                  <SelectItem key={sz} value={sz}>
                    T-Shirt Size {sz}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <Input
              className="h-8 text-xs"
              placeholder="Color (optional)"
              value={currentSel?.variantColor ?? node.color ?? ''}
              onChange={(e) =>
                updateSelectionVariant(node.id, { variantColor: e.target.value })
              }
            />
          </div>
        )}
      </div>
    );
  };

  return (
    <div className="space-y-3 rounded-xl border border-border bg-muted/25 p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <div className="flex h-7 w-7 items-center justify-center rounded-lg bg-emerald-500/15 text-emerald-700 dark:text-emerald-300">
            <Layers className="h-4 w-4" aria-hidden="true" />
          </div>
          <div>
            <p className="text-xs font-semibold uppercase tracking-wider text-foreground">
              Admission Kit Issuance (Free First-Time Allotment)
            </p>
            <p className="text-[11px] text-muted-foreground">
              Issue Bag, Subject Modules, T-Shirt (with size), or Umbrella right during admission at ₹0.
            </p>
          </div>
        </div>
        <Badge variant="outline" className="numeric text-xs">
          {selections.length} selected
        </Badge>
      </div>

      <div className="space-y-2">{kitTree.map((node) => renderNode(node, 0))}</div>
    </div>
  );
}
