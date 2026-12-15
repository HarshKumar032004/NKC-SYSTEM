'use client';

import { useMemo, useState } from 'react';
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Archive,
  Building2,
  CheckCircle2,
  Home,
  Mail,
  MapPin,
  MoreHorizontal,
  Pencil,
  Phone,
  Plus,
  Search,
  Trash2,
  UserCheck,
  Utensils,
  X,
} from 'lucide-react';
import { toast } from 'sonner';

import { apiClient } from '@/lib/api/client';
import { getApiErrorMessage } from '@/lib/api-error';
import { useAuthStore } from '@/store/auth-store';
import { Badge, StatusBadge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardFooter, CardHeader, CardTitle } from '@/components/ui/card';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { EmptyState } from '@/components/ui/empty-state';
import { Input } from '@/components/ui/input';
import { PageHeader } from '@/components/ui/page-header';
import { KpiCardSkeleton, Skeleton } from '@/components/ui/skeleton';
import { BranchFormDialog, type BranchRecord } from './components/branch-form-dialog';

export default function BranchesPage() {
  const user = useAuthStore((s) => s.user);
  const queryClient = useQueryClient();

  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<'ALL' | 'ACTIVE' | 'INACTIVE'>('ALL');
  const [isCreateOpen, setIsCreateOpen] = useState(false);
  const [isEditOpen, setIsEditOpen] = useState(false);
  const [isDeleteOpen, setIsDeleteOpen] = useState(false);
  const [selectedBranch, setSelectedBranch] = useState<BranchRecord | null>(null);

  const isSuperAdmin = user?.role === 'SUPER_ADMIN';

  const {
    data: branches = [],
    isLoading,
    isError,
    refetch,
  } = useQuery<BranchRecord[]>({
    queryKey: ['branches'],
    queryFn: async () => {
      const res = await apiClient.get<BranchRecord[]>('/branches');
      return res.data;
    },
    enabled: Boolean(user) && isSuperAdmin,
    staleTime: 5 * 60 * 1000,
    placeholderData: keepPreviousData,
  });

  const toggleStatusMutation = useMutation({
    mutationFn: (data: { id: string; isActive: boolean }) =>
      apiClient.patch(`/branches/${data.id}`, { isActive: data.isActive }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['branches'] });
      toast.success('Branch status updated.');
    },
    onError: (error: unknown) => {
      toast.error(getApiErrorMessage(error, 'Failed to update branch status.'));
    },
  });

  const deleteMutation = useMutation({
    mutationFn: (id: string) => apiClient.delete(`/branches/${id}`),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['branches'] });
      setIsDeleteOpen(false);
      toast.success('Branch deactivated.');
    },
    onError: (error: unknown) => {
      toast.error(getApiErrorMessage(error, 'Failed to deactivate branch.'));
    },
  });

  const handleEditClick = (branch: BranchRecord) => {
    setSelectedBranch(branch);
    setIsEditOpen(true);
  };

  const handleDeleteClick = (branch: BranchRecord) => {
    setSelectedBranch(branch);
    setIsDeleteOpen(true);
  };

  const stats = useMemo(() => {
    let active = 0;
    let inactive = 0;
    for (const b of branches) {
      if (b.isActive) active += 1;
      else inactive += 1;
    }
    return { total: branches.length, active, inactive };
  }, [branches]);

  const filteredBranches = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return branches.filter((b) => {
      const matchesQuery =
        q === '' ||
        b.name.toLowerCase().includes(q) ||
        b.code.toLowerCase().includes(q) ||
        b.address?.toLowerCase().includes(q) ||
        b.city?.toLowerCase().includes(q) ||
        b.receiptDisplayName?.toLowerCase().includes(q) ||
        b.academicLevel?.toLowerCase().includes(q) ||
        b.managerName?.toLowerCase().includes(q);
      const matchesStatus =
        statusFilter === 'ALL' ||
        (statusFilter === 'ACTIVE' && b.isActive) ||
        (statusFilter === 'INACTIVE' && !b.isActive);
      return matchesQuery && matchesStatus;
    });
  }, [branches, searchQuery, statusFilter]);

  const hasActiveFilters = searchQuery !== '' || statusFilter !== 'ALL';

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title="Branches Management"
        description="Configure institute campuses, boarding rates, and branch operational status."
        actions={
          isSuperAdmin
            ? [
                {
                  label: 'New Branch',
                  onClick: () => setIsCreateOpen(true),
                  icon: <Plus className="h-4 w-4" aria-hidden="true" />,
                },
              ]
            : []
        }
      />

      {isLoading ? (
        <div className="space-y-6">
          <KpiCardSkeleton count={3} />
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
            {Array.from({ length: 6 }).map((_, i) => (
              <Skeleton key={i} className="h-52 rounded-xl" />
            ))}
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
          {/* Branch Summary Strip */}
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            <Card>
              <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
                <CardTitle className="text-xs font-medium uppercase tracking-wider text-muted-foreground">
                  Total Branches
                </CardTitle>
                <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-primary-subtle text-primary">
                  <Building2 className="h-4 w-4" aria-hidden="true" />
                </div>
              </CardHeader>
              <CardContent>
                <div className="numeric text-2xl font-bold text-foreground">{stats.total}</div>
                <p className="mt-1 text-xs text-muted-foreground">Registered campuses</p>
              </CardContent>
            </Card>

            <Card>
              <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
                <CardTitle className="text-xs font-medium uppercase tracking-wider text-muted-foreground">
                  Active Branches
                </CardTitle>
                <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-emerald-500/10 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300">
                  <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
                </div>
              </CardHeader>
              <CardContent>
                <div className="numeric text-2xl font-bold text-emerald-700 dark:text-emerald-400">
                  {stats.active}
                </div>
                <p className="mt-1 text-xs text-muted-foreground">Accepting enrollments</p>
              </CardContent>
            </Card>

            <Card>
              <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
                <CardTitle className="text-xs font-medium uppercase tracking-wider text-muted-foreground">
                  Inactive / Archived
                </CardTitle>
                <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-muted text-muted-foreground">
                  <Archive className="h-4 w-4" aria-hidden="true" />
                </div>
              </CardHeader>
              <CardContent>
                <div className="numeric text-2xl font-bold text-foreground">{stats.inactive}</div>
                <p className="mt-1 text-xs text-muted-foreground">Suspended campuses</p>
              </CardContent>
            </Card>
          </div>

          {/* Filter Strip */}
          <div className="flex flex-wrap items-center gap-3 rounded-xl border border-border bg-card p-3.5 shadow-xs">
            <div className="relative min-w-[220px] flex-1 sm:max-w-xs">
              <Search
                className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground"
                aria-hidden="true"
              />
              <Input
                placeholder="Search branch name, code, or city..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className="bg-background pl-9"
                aria-label="Search branches"
              />
            </div>

            <div className="flex items-center gap-1 rounded-lg border border-border bg-muted/50 p-1">
              {(['ALL', 'ACTIVE', 'INACTIVE'] as const).map((statusKey) => (
                <button
                  key={statusKey}
                  type="button"
                  onClick={() => setStatusFilter(statusKey)}
                  className={
                    statusFilter === statusKey
                      ? 'rounded-md bg-card px-2.5 py-1 text-xs font-semibold text-foreground shadow-xs'
                      : 'rounded-md px-2.5 py-1 text-xs font-medium text-muted-foreground hover:text-foreground'
                  }
                >
                  {statusKey === 'ALL' ? 'All' : statusKey === 'ACTIVE' ? 'Active' : 'Inactive'}
                </button>
              ))}
            </div>

            {hasActiveFilters && (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={() => {
                  setSearchQuery('');
                  setStatusFilter('ALL');
                }}
              >
                <X className="h-3.5 w-3.5" aria-hidden="true" />
                Clear
              </Button>
            )}

            <Badge variant="secondary" className="numeric ml-auto">
              {filteredBranches.length} of {branches.length}
            </Badge>
          </div>

          {/* Branch Cards Grid */}
          {filteredBranches.length === 0 ? (
            <Card>
              <CardContent className="p-0">
                <EmptyState
                  type={hasActiveFilters ? 'search' : 'generic'}
                  title={hasActiveFilters ? 'No matching branches' : 'No branches configured'}
                  description={
                    hasActiveFilters
                      ? 'Try clearing your search or status filter.'
                      : 'Add your first institute branch to begin multi-campus operations.'
                  }
                  action={
                    hasActiveFilters
                      ? {
                          label: 'Clear filters',
                          onClick: () => {
                            setSearchQuery('');
                            setStatusFilter('ALL');
                          },
                        }
                      : isSuperAdmin
                        ? { label: 'New Branch', onClick: () => setIsCreateOpen(true) }
                        : undefined
                  }
                />
              </CardContent>
            </Card>
          ) : (
            <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
              {filteredBranches.map((branch) => {
                const locationLine = [branch.city, branch.state, branch.zipCode]
                  .filter(Boolean)
                  .join(', ');

                return (
                  <Card
                    key={branch.id}
                    variant="interactive"
                    className="flex flex-col justify-between overflow-hidden"
                  >
                    <CardHeader className="space-y-3 pb-3">
                      <div className="flex items-start justify-between gap-2">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <Badge variant="primary" className="numeric font-semibold uppercase">
                            {branch.code}
                          </Badge>
                          <Badge
                            variant={branch.academicLevel === 'JUNIOR' ? 'info' : 'secondary'}
                            className="text-[10px]"
                          >
                            {branch.academicLevel === 'JUNIOR' ? 'Junior' : 'Senior'}
                          </Badge>
                        </div>
                        <div className="flex items-center gap-1.5">
                          <StatusBadge status={branch.isActive ? 'ACTIVE' : 'INACTIVE'} />
                          {isSuperAdmin && (
                            <DropdownMenu>
                              <DropdownMenuTrigger asChild>
                                <Button
                                  variant="ghost"
                                  size="icon-sm"
                                  aria-label={`Actions for ${branch.name}`}
                                >
                                  <MoreHorizontal className="h-4 w-4" aria-hidden="true" />
                                </Button>
                              </DropdownMenuTrigger>
                              <DropdownMenuContent align="end">
                                <DropdownMenuLabel>Branch Actions</DropdownMenuLabel>
                                <DropdownMenuItem onClick={() => handleEditClick(branch)}>
                                  <Pencil className="mr-2 h-4 w-4" aria-hidden="true" />
                                  Edit Branch
                                </DropdownMenuItem>
                                {branch.isActive && (
                                  <DropdownMenuItem
                                    className="text-destructive focus:text-destructive"
                                    onClick={() => handleDeleteClick(branch)}
                                  >
                                    <Trash2 className="mr-2 h-4 w-4" aria-hidden="true" />
                                    Deactivate
                                  </DropdownMenuItem>
                                )}
                              </DropdownMenuContent>
                            </DropdownMenu>
                          )}
                        </div>
                      </div>

                      <div>
                        <CardTitle className="text-base font-semibold text-foreground">
                          {branch.name}
                        </CardTitle>
                        {branch.receiptDisplayName && (
                          <div className="mt-1">
                            <Badge variant="outline" className="text-[10px]">
                              Receipt Branch: {branch.receiptDisplayName}
                            </Badge>
                          </div>
                        )}
                        <p className="mt-1 flex items-start gap-1.5 text-xs text-muted-foreground">
                          <MapPin className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                          <span className="line-clamp-2">
                            {locationLine || branch.address}
                          </span>
                        </p>
                      </div>
                    </CardHeader>

                    <CardContent className="space-y-3 pb-4">
                      <div className="space-y-1.5 text-xs text-muted-foreground">
                        <div className="numeric flex items-center gap-2 text-foreground">
                          <Phone className="h-3.5 w-3.5 text-muted-foreground" aria-hidden="true" />
                          {branch.contactPhone}
                        </div>
                        {branch.email && (
                          <div className="flex items-center gap-2 truncate">
                            <Mail className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                            <span className="truncate">{branch.email}</span>
                          </div>
                        )}
                        {branch.managerName && (
                          <div className="flex items-center gap-2">
                            <UserCheck className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                            <span>{branch.managerName}</span>
                          </div>
                        )}
                      </div>

                      <div className="grid grid-cols-2 gap-2 pt-1">
                        <div className="rounded-lg border border-border bg-muted/40 p-2.5">
                          <div className="flex items-center gap-1 text-[11px] text-muted-foreground">
                            <Home className="h-3 w-3" aria-hidden="true" />
                            Hostel Fee
                          </div>
                          <div className="numeric mt-0.5 text-sm font-semibold text-foreground">
                            ₹{Number(branch.hostelFee || 0).toLocaleString('en-IN')}
                          </div>
                        </div>
                        <div className="rounded-lg border border-border bg-muted/40 p-2.5">
                          <div className="flex items-center gap-1 text-[11px] text-muted-foreground">
                            <Utensils className="h-3 w-3" aria-hidden="true" />
                            Mess Fee
                          </div>
                          <div className="numeric mt-0.5 text-sm font-semibold text-foreground">
                            ₹{Number(branch.messFee || 0).toLocaleString('en-IN')}
                          </div>
                        </div>
                      </div>
                    </CardContent>

                    {isSuperAdmin && (
                      <CardFooter className="flex items-center justify-between gap-2 border-t border-border/70 bg-muted/25 px-6 py-2.5">
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          onClick={() => handleEditClick(branch)}
                        >
                          <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                          Edit
                        </Button>
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          isLoading={
                            toggleStatusMutation.isPending && selectedBranch?.id === branch.id
                          }
                          onClick={() => {
                            setSelectedBranch(branch);
                            toggleStatusMutation.mutate({
                              id: branch.id,
                              isActive: !branch.isActive,
                            });
                          }}
                        >
                          {branch.isActive ? 'Disable' : 'Enable'}
                        </Button>
                      </CardFooter>
                    )}
                  </Card>
                );
              })}
            </div>
          )}
        </>
      )}

      {/* CREATE MODAL */}
      <BranchFormDialog mode="create" isOpen={isCreateOpen} onOpenChange={setIsCreateOpen} />

      {/* EDIT MODAL */}
      <BranchFormDialog
        mode="edit"
        isOpen={isEditOpen}
        onOpenChange={setIsEditOpen}
        branch={selectedBranch}
      />

      {/* DEACTIVATE CONFIRMATION */}
      <Dialog open={isDeleteOpen} onOpenChange={setIsDeleteOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Deactivate branch?</DialogTitle>
            <DialogDescription>
              This action will mark &ldquo;{selectedBranch?.name}&rdquo; inactive. You can re-enable
              it later from the branch list.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => setIsDeleteOpen(false)}>
              Cancel
            </Button>
            <Button
              variant="destructive"
              onClick={() => {
                if (selectedBranch?.id) {
                  deleteMutation.mutate(selectedBranch.id);
                }
              }}
              isLoading={deleteMutation.isPending}
            >
              {deleteMutation.isPending ? 'Deactivating…' : 'Deactivate Branch'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
