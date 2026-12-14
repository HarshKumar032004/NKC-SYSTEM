'use client';

import { useMemo, useState } from 'react';
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { format } from 'date-fns';
import {
  Building2,
  CheckCircle2,
  Lock,
  Pencil,
  Phone,
  Plus,
  Search,
  Shield,
  ShieldCheck,
  ShieldOff,
  UserCheck,
  Users,
  X,
} from 'lucide-react';
import { toast } from 'sonner';

import { apiClient } from '@/lib/api/client';
import { getApiErrorMessage } from '@/lib/api-error';
import { getRoleDisplayName, isStudentRole } from '@/lib/rbac';
import { RolePermissionsOverviewPanel } from '@/components/staff/role-access-preview';
import {
  StaffCredentialsConfirmationDialog,
  type CreatedStaffCredentialsSummary,
} from '@/components/staff/credentials-confirmation-dialog';
import { useAuthStore } from '@/store/auth-store';
import { Avatar, AvatarFallback } from '@/components/ui/avatar';
import { Badge, StatusBadge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { EmptyState } from '@/components/ui/empty-state';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { PageHeader } from '@/components/ui/page-header';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Switch } from '@/components/ui/switch';
import { KpiCardSkeleton, TableSkeleton } from '@/components/ui/skeleton';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { CreateStaffDialog, EditStaffDialog } from './components/staff-form-dialogs';

interface RoleOption {
  id: string;
  name: string;
}

interface BranchOption {
  id: string;
  name: string;
  code: string;
  isActive?: boolean;
}

interface StaffUser {
  id: string;
  name?: string | null;
  phone?: string | null;
  designation?: string | null;
  email: string;
  branchId: string;
  isActive: boolean;
  createdAt: string;
  role?: RoleOption | null;
  branch?: { id: string; name: string; code: string } | null;
}

function getStaffInitials(name?: string | null, email?: string): string {
  const trimmedName = name?.trim();
  if (trimmedName) {
    const parts = trimmedName.split(/\s+/).filter(Boolean);
    if (parts.length >= 2) {
      return `${parts[0].charAt(0)}${parts[parts.length - 1].charAt(0)}`.toUpperCase();
    }
    return trimmedName.slice(0, 2).toUpperCase();
  }
  const local = email?.split('@')[0] || 'U';
  const parts = local.split(/[._-]+/).filter(Boolean);
  if (parts.length >= 2) {
    return `${parts[0].charAt(0)}${parts[1].charAt(0)}`.toUpperCase();
  }
  return local.slice(0, 2).toUpperCase();
}

function getRoleBadgeVariant(roleName?: string) {
  switch (roleName) {
    case 'SUPER_ADMIN':
      return 'warning' as const;
    case 'BRANCH_ADMIN':
      return 'primary' as const;
    case 'FACULTY':
    case 'TEACHER':
      return 'info' as const;
    case 'ACCOUNTANT':
      return 'success' as const;
    default:
      return 'default' as const;
  }
}

export default function StaffPage() {
  const queryClient = useQueryClient();
  const currentUser = useAuthStore((s) => s.user);
  const activeBranchId = useAuthStore((s) => s.activeBranchId);
  const isCallerSuperAdmin = currentUser?.role === 'SUPER_ADMIN';

  const [isOpen, setIsOpen] = useState(false);
  const [createdCredentials, setCreatedCredentials] =
    useState<CreatedStaffCredentialsSummary | null>(null);
  const [editingUser, setEditingUser] = useState<StaffUser | null>(null);
  const [togglingId, setTogglingId] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [roleFilter, setRoleFilter] = useState('ALL');
  const [statusFilter, setStatusFilter] = useState<'ALL' | 'ACTIVE' | 'INACTIVE'>('ALL');
  const [allBranchesView, setAllBranchesView] = useState(false);
  const [showRoleOverview, setShowRoleOverview] = useState(false);

  const {
    data: users = [],
    isLoading: usersLoading,
    isError,
    refetch,
  } = useQuery<StaffUser[]>({
    queryKey: ['staff-users', activeBranchId, isCallerSuperAdmin ? allBranchesView : false],
    queryFn: async () => {
      const { data } = await apiClient.get<StaffUser[]>('/users', {
        params: isCallerSuperAdmin && allBranchesView ? { allBranches: 'true' } : undefined,
      });
      return data;
    },
    enabled: Boolean(activeBranchId || (isCallerSuperAdmin && allBranchesView)),
    placeholderData: keepPreviousData,
  });

  const { data: rawRoles = [] } = useQuery<RoleOption[]>({
    queryKey: ['roles'],
    queryFn: async () => {
      const { data } = await apiClient.get<RoleOption[]>('/users/roles');
      return data;
    },
    staleTime: 5 * 60 * 1000,
  });

  const roles = useMemo(
    () => rawRoles.filter((role) => !isStudentRole(role.name)),
    [rawRoles],
  );

  const { data: branches = [] } = useQuery<BranchOption[]>({
    queryKey: ['branches'],
    queryFn: async () => {
      const { data } = await apiClient.get<BranchOption[]>('/branches');
      return data;
    },
    enabled: isCallerSuperAdmin,
    staleTime: 5 * 60 * 1000,
  });

  const activeBranches = useMemo(
    () => branches.filter((branch) => branch.isActive !== false),
    [branches],
  );

  const toggleStatusMutation = useMutation({
    mutationFn: async (id: string) => {
      return apiClient.patch(`/users/${id}/status`);
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['staff-users'] });
      toast.success('Account access status updated.');
    },
    onError: (err: unknown) => {
      toast.error(getApiErrorMessage(err, 'Failed to update account status.'));
    },
    onSettled: () => {
      setTogglingId(null);
    },
  });

  const openCreateDialog = () => {
    setIsOpen(true);
  };

  const openEditDialog = (staffUser: StaffUser) => {
    setEditingUser(staffUser);
  };

  const summary = useMemo(() => {
    let active = 0;
    let inactive = 0;
    const roleSet = new Set<string>();

    for (const u of users) {
      if (u.isActive) active += 1;
      else inactive += 1;
      if (u.role?.name) roleSet.add(u.role.name);
    }

    return {
      total: users.length,
      active,
      inactive,
      roleCount: roleSet.size,
    };
  }, [users]);

  const filteredUsers = useMemo(() => {
    const query = searchQuery.trim().toLowerCase();
    return users.filter((u) => {
      if (isStudentRole(u.role?.name)) return false;

      const matchesSearch =
        query === '' ||
        (u.name ?? '').toLowerCase().includes(query) ||
        u.email.toLowerCase().includes(query) ||
        (u.phone ?? '').toLowerCase().includes(query) ||
        (u.designation ?? '').toLowerCase().includes(query) ||
        (u.role?.name ?? '').toLowerCase().includes(query) ||
        (u.branch?.name ?? '').toLowerCase().includes(query);

      const matchesRole = roleFilter === 'ALL' || u.role?.name === roleFilter;
      const matchesStatus =
        statusFilter === 'ALL' ||
        (statusFilter === 'ACTIVE' && u.isActive) ||
        (statusFilter === 'INACTIVE' && !u.isActive);

      return matchesSearch && matchesRole && matchesStatus;
    });
  }, [roleFilter, searchQuery, statusFilter, users]);

  const hasActiveFilters = searchQuery !== '' || roleFilter !== 'ALL' || statusFilter !== 'ALL';

  const clearFilters = () => {
    setSearchQuery('');
    setRoleFilter('ALL');
    setStatusFilter('ALL');
  };

  const assignedBranchLabel =
    currentUser?.branchName ??
    branches.find((b) => b.id === activeBranchId)?.name ??
    (activeBranchId ? `Branch ${activeBranchId.slice(0, 8)}…` : 'Assigned branch');

  const defaultCreateBranchId =
    activeBranchId ?? currentUser?.branchId ?? activeBranches[0]?.id ?? '';

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title="Staff & Access Control"
        description="Provision institute staff credentials, assign branch placement, and enforce role-based access."
      >
        <Button
          type="button"
          variant={showRoleOverview ? 'secondary' : 'outline'}
          size="sm"
          aria-expanded={showRoleOverview}
          onClick={() => setShowRoleOverview((prev) => !prev)}
        >
          <Shield className="h-4 w-4" aria-hidden="true" />
          {showRoleOverview ? 'Hide Role Overview' : 'Role Permissions Overview'}
        </Button>

        <Button size="sm" onClick={openCreateDialog}>
          <Plus className="h-4 w-4" aria-hidden="true" />
          Add Staff Member
        </Button>
      </PageHeader>

      {usersLoading ? (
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
          {showRoleOverview ? <RolePermissionsOverviewPanel /> : null}

          {/* Summary KPI Strip */}
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <Card>
              <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
                <CardTitle className="text-xs font-medium uppercase tracking-wider text-muted-foreground">
                  Total Accounts
                </CardTitle>
                <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-primary-subtle text-primary">
                  <Users className="h-4 w-4" aria-hidden="true" />
                </div>
              </CardHeader>
              <CardContent>
                <div className="numeric text-2xl font-bold text-foreground">{summary.total}</div>
                <p className="mt-1 text-xs text-muted-foreground">
                  {isCallerSuperAdmin && allBranchesView
                    ? 'Across all institute branches'
                    : 'Staff scoped to branch'}
                </p>
              </CardContent>
            </Card>

            <Card>
              <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
                <CardTitle className="text-xs font-medium uppercase tracking-wider text-muted-foreground">
                  Active Access
                </CardTitle>
                <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-emerald-500/10 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300">
                  <UserCheck className="h-4 w-4" aria-hidden="true" />
                </div>
              </CardHeader>
              <CardContent>
                <div className="numeric text-2xl font-bold text-emerald-700 dark:text-emerald-400">
                  {summary.active}
                </div>
                <p className="mt-1 text-xs text-muted-foreground">Enabled login sessions</p>
              </CardContent>
            </Card>

            <Card>
              <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
                <CardTitle className="text-xs font-medium uppercase tracking-wider text-muted-foreground">
                  Suspended / Off
                </CardTitle>
                <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-muted text-muted-foreground">
                  <ShieldOff className="h-4 w-4" aria-hidden="true" />
                </div>
              </CardHeader>
              <CardContent>
                <div className="numeric text-2xl font-bold text-foreground">
                  {summary.inactive}
                </div>
                <p className="mt-1 text-xs text-muted-foreground">Revoked portal access</p>
              </CardContent>
            </Card>

            <Card>
              <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
                <CardTitle className="text-xs font-medium uppercase tracking-wider text-muted-foreground">
                  Active Roles
                </CardTitle>
                <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-teal-500/10 text-teal-700 dark:bg-teal-500/15 dark:text-teal-300">
                  <Shield className="h-4 w-4" aria-hidden="true" />
                </div>
              </CardHeader>
              <CardContent>
                <div className="numeric text-2xl font-bold text-foreground">
                  {summary.roleCount}
                </div>
                <p className="mt-1 text-xs text-muted-foreground">Distinct staff RBAC profiles</p>
              </CardContent>
            </Card>
          </div>

          {/* Search & Role Filter Strip */}
          <div className="flex flex-wrap items-center gap-3 rounded-xl border border-border bg-card p-3.5 shadow-xs">
            <div className="relative min-w-[220px] flex-1 sm:max-w-xs">
              <Search
                className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground"
                aria-hidden="true"
              />
              <Input
                placeholder="Search by name, email, phone, or role…"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className="bg-background pl-9"
                aria-label="Search staff accounts"
              />
            </div>

            <Select value={roleFilter} onValueChange={setRoleFilter}>
              <SelectTrigger className="w-44 bg-background" aria-label="Filter by role">
                <SelectValue placeholder="All roles" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="ALL">All Roles</SelectItem>
                {roles.map((role) => (
                  <SelectItem key={role.id} value={role.name}>
                    {getRoleDisplayName(role.name)}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>

            <Select
              value={statusFilter}
              onValueChange={(value) => setStatusFilter(value as 'ALL' | 'ACTIVE' | 'INACTIVE')}
            >
              <SelectTrigger className="w-36 bg-background" aria-label="Filter by access status">
                <SelectValue placeholder="Status" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="ALL">All Statuses</SelectItem>
                <SelectItem value="ACTIVE">Active</SelectItem>
                <SelectItem value="INACTIVE">Inactive</SelectItem>
              </SelectContent>
            </Select>

            {isCallerSuperAdmin && (
              <div className="flex items-center gap-2 rounded-lg border border-border bg-background px-3 py-1.5">
                <Switch
                  id="all-branches-toggle"
                  checked={allBranchesView}
                  onCheckedChange={setAllBranchesView}
                />
                <Label htmlFor="all-branches-toggle" className="cursor-pointer text-xs font-medium">
                  All branches
                </Label>
              </div>
            )}

            {hasActiveFilters && (
              <Button type="button" variant="ghost" size="sm" onClick={clearFilters}>
                <X className="h-3.5 w-3.5" aria-hidden="true" />
                Clear
              </Button>
            )}

            <Badge variant="secondary" className="numeric ml-auto">
              {filteredUsers.length} of {users.length} accounts
            </Badge>
          </div>

          {/* Staff Table */}
          <div className="overflow-hidden rounded-xl border border-border bg-card shadow-xs">
            {filteredUsers.length === 0 ? (
              <EmptyState
                type={hasActiveFilters ? 'search' : 'staff'}
                title={hasActiveFilters ? 'No matching staff accounts' : 'No staff accounts found'}
                description={
                  hasActiveFilters
                    ? 'Adjust your search query, role filter, or active status filter.'
                    : 'Provision your first branch staff or admin login.'
                }
                action={
                  hasActiveFilters
                    ? { label: 'Clear filters', onClick: clearFilters }
                    : { label: 'Add Staff Member', onClick: openCreateDialog }
                }
              />
            ) : (
              <Table aria-label="Staff and admin accounts">
                <TableHeader>
                  <TableRow>
                    <TableHead>Staff Member</TableHead>
                    <TableHead>Contact</TableHead>
                    <TableHead>Assigned Role</TableHead>
                    <TableHead>Branch</TableHead>
                    <TableHead>Joined</TableHead>
                    <TableHead>Status</TableHead>
                    <TableHead className="text-right">Actions</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {filteredUsers.map((staffUser) => {
                    const roleName = staffUser.role?.name || 'STAFF';
                    const isSelf = staffUser.id === currentUser?.id;
                    const isProtectedSuperAdmin =
                      roleName === 'SUPER_ADMIN' && !isCallerSuperAdmin;
                    const toggleDisabled = isSelf || isProtectedSuperAdmin;
                    const disabledReason = isSelf
                      ? 'You cannot deactivate your own active session'
                      : isProtectedSuperAdmin
                        ? 'Only SUPER_ADMIN callers can modify SUPER_ADMIN accounts'
                        : undefined;
                    const displayName = staffUser.name?.trim() || staffUser.email;

                    return (
                      <TableRow key={staffUser.id}>
                        <TableCell>
                          <div className="flex items-center gap-3">
                            <Avatar className="h-9 w-9 rounded-lg border border-border">
                              <AvatarFallback className="rounded-lg bg-primary-subtle text-xs font-bold text-primary">
                                {getStaffInitials(staffUser.name, staffUser.email)}
                              </AvatarFallback>
                            </Avatar>
                            <div className="min-w-0">
                              <div className="flex flex-wrap items-center gap-2">
                                <span className="truncate font-medium text-foreground">
                                  {displayName}
                                </span>
                                {isSelf && (
                                  <Badge variant="primary" className="text-[10px]">
                                    You
                                  </Badge>
                                )}
                              </div>
                              <div className="truncate text-xs text-muted-foreground">
                                {staffUser.email}
                                {staffUser.designation ? ` · ${staffUser.designation}` : ''}
                              </div>
                            </div>
                          </div>
                        </TableCell>
                        <TableCell className="numeric text-xs text-muted-foreground">
                          {staffUser.phone ? (
                            <span className="inline-flex items-center gap-1.5 text-foreground">
                              <Phone className="h-3 w-3 text-muted-foreground" aria-hidden="true" />
                              {staffUser.phone}
                            </span>
                          ) : (
                            '—'
                          )}
                        </TableCell>
                        <TableCell>
                          <Badge variant={getRoleBadgeVariant(roleName)} className="gap-1">
                            <ShieldCheck className="h-3 w-3" aria-hidden="true" />
                            {getRoleDisplayName(roleName)}
                          </Badge>
                        </TableCell>
                        <TableCell className="text-xs text-muted-foreground">
                          {staffUser.branch ? (
                            <span className="inline-flex items-center gap-1 font-medium text-foreground">
                              <Building2 className="h-3 w-3 text-primary" aria-hidden="true" />
                              {staffUser.branch.name}
                            </span>
                          ) : (
                            assignedBranchLabel
                          )}
                        </TableCell>
                        <TableCell className="numeric text-xs text-muted-foreground">
                          {format(new Date(staffUser.createdAt), 'dd MMM yyyy')}
                        </TableCell>
                        <TableCell>
                          <StatusBadge status={staffUser.isActive ? 'ACTIVE' : 'INACTIVE'} />
                        </TableCell>
                        <TableCell className="text-right">
                          <div className="flex items-center justify-end gap-2">
                            {!isProtectedSuperAdmin && (
                              <Button
                                type="button"
                                variant="ghost"
                                size="sm"
                                onClick={() => openEditDialog(staffUser)}
                                aria-label={`Edit ${displayName}`}
                              >
                                <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                                Edit
                              </Button>
                            )}
                            {toggleDisabled ? (
                              <Button
                                type="button"
                                variant="outline"
                                size="sm"
                                disabled
                                title={disabledReason}
                                className="cursor-not-allowed"
                              >
                                <Lock className="h-3.5 w-3.5" aria-hidden="true" />
                                {isSelf ? 'Self Protected' : 'Protected'}
                              </Button>
                            ) : (
                              <Button
                                type="button"
                                variant="outline"
                                size="sm"
                                isLoading={togglingId === staffUser.id}
                                disabled={toggleStatusMutation.isPending}
                                onClick={() => {
                                  setTogglingId(staffUser.id);
                                  toggleStatusMutation.mutate(staffUser.id);
                                }}
                                className={
                                  staffUser.isActive
                                    ? 'border-rose-500/30 text-rose-700 hover:bg-rose-500/10 hover:text-rose-800 dark:text-rose-300 dark:hover:text-rose-200'
                                    : 'border-emerald-500/30 text-emerald-700 hover:bg-emerald-500/10 hover:text-emerald-800 dark:text-emerald-300 dark:hover:text-emerald-200'
                                }
                              >
                                {togglingId !== staffUser.id &&
                                  (staffUser.isActive ? (
                                    <ShieldOff className="h-3.5 w-3.5" aria-hidden="true" />
                                  ) : (
                                    <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                                  ))}
                                {staffUser.isActive ? 'Deactivate' : 'Activate'}
                              </Button>
                            )}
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

      <CreateStaffDialog
        isOpen={isOpen}
        onClose={() => setIsOpen(false)}
        onCreated={(summary) => setCreatedCredentials(summary)}
        roles={roles}
        activeBranches={activeBranches}
        isCallerSuperAdmin={isCallerSuperAdmin}
        defaultBranchId={defaultCreateBranchId}
        assignedBranchLabel={assignedBranchLabel}
      />

      <StaffCredentialsConfirmationDialog
        credentials={createdCredentials}
        onClose={() => setCreatedCredentials(null)}
      />

      <EditStaffDialog
        editingUser={editingUser}
        onClose={() => setEditingUser(null)}
        roles={roles}
        activeBranches={activeBranches}
        isCallerSuperAdmin={isCallerSuperAdmin}
        currentUserId={currentUser?.id}
        assignedBranchLabel={assignedBranchLabel}
      />
    </div>
  );
}
