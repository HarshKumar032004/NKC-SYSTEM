'use client';

import { useMemo, useState } from 'react';
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { format } from 'date-fns';
import {
  Building2,
  CheckCircle2,
  Eye,
  EyeOff,
  Lock,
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
import { useAuthStore } from '@/store/auth-store';
import { Avatar, AvatarFallback } from '@/components/ui/avatar';
import { Badge, StatusBadge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/dialog';
import { EmptyState } from '@/components/ui/empty-state';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { PageHeader } from '@/components/ui/page-header';
import {
  isStrongPassword,
  PasswordStrengthChecklist,
} from '@/components/auth/password-strength';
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

interface RoleOption {
  id: string;
  name: string;
}

interface StaffUser {
  id: string;
  email: string;
  branchId: string;
  isActive: boolean;
  createdAt: string;
  role?: RoleOption | null;
}

function getEmailInitials(email: string): string {
  const local = email.split('@')[0] || 'U';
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

  const [isOpen, setIsOpen] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const [togglingId, setTogglingId] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [roleFilter, setRoleFilter] = useState('ALL');
  const [statusFilter, setStatusFilter] = useState<'ALL' | 'ACTIVE' | 'INACTIVE'>('ALL');

  const [formData, setFormData] = useState({
    email: '',
    password: '',
    roleId: '',
  });
  const [formErrors, setFormErrors] = useState<{
    email?: string;
    roleId?: string;
    password?: string;
  }>({});

  const {
    data: users = [],
    isLoading: usersLoading,
    isError,
    refetch,
  } = useQuery<StaffUser[]>({
    queryKey: ['staff-users', activeBranchId],
    queryFn: async () => {
      const { data } = await apiClient.get<StaffUser[]>('/users');
      return data;
    },
    enabled: !!activeBranchId,
    placeholderData: keepPreviousData,
  });

  const { data: roles = [] } = useQuery<RoleOption[]>({
    queryKey: ['roles'],
    queryFn: async () => {
      const { data } = await apiClient.get<RoleOption[]>('/users/roles');
      return data;
    },
    staleTime: 5 * 60 * 1000,
  });

  const createMutation = useMutation({
    mutationFn: async (data: typeof formData) => {
      return apiClient.post('/users', data);
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['staff-users'] });
      setIsOpen(false);
      setShowPassword(false);
      setFormData({ email: '', password: '', roleId: '' });
      setFormErrors({});
      toast.success('Staff account created.');
    },
    onError: (err: unknown) => {
      toast.error(getApiErrorMessage(err, 'Failed to create staff account.'));
    },
  });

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

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const errors: { email?: string; roleId?: string; password?: string } = {};
    const trimmedEmail = formData.email.trim();

    if (!trimmedEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmedEmail)) {
      errors.email = 'Enter a valid email address.';
    }
    if (!formData.roleId) {
      errors.roleId = 'Please assign a role before creating the account.';
    }
    if (!isStrongPassword(formData.password)) {
      errors.password =
        'Password must be at least 12 characters with uppercase, lowercase, number, and special character.';
    }

    if (Object.keys(errors).length > 0) {
      setFormErrors(errors);
      toast.error(Object.values(errors)[0] ?? 'Please fix the highlighted fields.');
      return;
    }

    setFormErrors({});
    createMutation.mutate({
      ...formData,
      email: trimmedEmail,
    });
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
      const matchesSearch =
        query === '' ||
        u.email.toLowerCase().includes(query) ||
        u.role?.name?.toLowerCase().includes(query);

      const matchesRole = roleFilter === 'ALL' || u.role?.name === roleFilter;
      const matchesStatus =
        statusFilter === 'ALL' ||
        (statusFilter === 'ACTIVE' && u.isActive) ||
        (statusFilter === 'INACTIVE' && !u.isActive);

      return matchesSearch && matchesRole && matchesStatus;
    });
  }, [roleFilter, searchQuery, statusFilter, users]);

  const isCallerSuperAdmin = currentUser?.role === 'SUPER_ADMIN';
  const hasActiveFilters = searchQuery !== '' || roleFilter !== 'ALL' || statusFilter !== 'ALL';

  const clearFilters = () => {
    setSearchQuery('');
    setRoleFilter('ALL');
    setStatusFilter('ALL');
  };

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title="Staff & Access Control"
        description="Provision administrative credentials, assign RBAC roles, and enforce branch access states."
      >
        <Dialog
          open={isOpen}
          onOpenChange={(open) => {
            setIsOpen(open);
            if (!open) setShowPassword(false);
          }}
        >
          <DialogTrigger asChild>
            <Button size="sm">
              <Plus className="h-4 w-4" aria-hidden="true" />
              Add Staff Member
            </Button>
          </DialogTrigger>
          <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-lg">
            <DialogHeader>
              <DialogTitle>Create Staff Account</DialogTitle>
              <DialogDescription>
                Accounts are scoped to your active branch with mandatory 12-character strong passwords.
              </DialogDescription>
            </DialogHeader>

            <form onSubmit={handleSubmit} className="space-y-4 pt-1">
              <div className="space-y-1.5">
                <Label htmlFor="staff-email">
                  Email Address <span className="text-destructive">*</span>
                </Label>
                <Input
                  id="staff-email"
                  type="email"
                  required
                  aria-invalid={!!formErrors.email}
                  value={formData.email}
                  onChange={(e) => {
                    setFormErrors((prev) => ({ ...prev, email: undefined }));
                    setFormData({ ...formData, email: e.target.value });
                  }}
                  placeholder="staff@nkcinstitute.in"
                />
                {formErrors.email && (
                  <p className="text-xs font-medium text-destructive">{formErrors.email}</p>
                )}
              </div>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <Label htmlFor="staff-role">
                    Assign Role <span className="text-destructive">*</span>
                  </Label>
                  <Select
                    value={formData.roleId}
                    onValueChange={(value) => {
                      setFormErrors((prev) => ({ ...prev, roleId: undefined }));
                      setFormData({ ...formData, roleId: value });
                    }}
                  >
                    <SelectTrigger
                      id="staff-role"
                      aria-label="Assign role"
                      aria-invalid={!!formErrors.roleId}
                    >
                      <SelectValue placeholder="Select role…" />
                    </SelectTrigger>
                    <SelectContent>
                      {roles.map((role) => {
                        const restrictedSuperAdmin =
                          role.name === 'SUPER_ADMIN' && !isCallerSuperAdmin;
                        return (
                          <SelectItem
                            key={role.id}
                            value={role.id}
                            disabled={restrictedSuperAdmin}
                          >
                            {role.name}
                            {restrictedSuperAdmin ? ' (Super Admin only)' : ''}
                          </SelectItem>
                        );
                      })}
                    </SelectContent>
                  </Select>
                  {formErrors.roleId && (
                    <p className="text-xs font-medium text-destructive">{formErrors.roleId}</p>
                  )}
                </div>

                <div className="space-y-1.5">
                  <Label>Active Branch Scope</Label>
                  <div className="flex h-9 items-center gap-2 rounded-md border border-border bg-muted/50 px-3 text-xs text-muted-foreground">
                    <Building2 className="h-3.5 w-3.5 text-primary" aria-hidden="true" />
                    <span className="truncate font-mono">
                      {activeBranchId ? `Branch ${activeBranchId.slice(0, 8)}…` : 'Current branch'}
                    </span>
                  </div>
                </div>
              </div>

              <div className="space-y-2">
                <Label htmlFor="staff-password">
                  Temporary Password <span className="text-destructive">*</span>
                </Label>
                <div className="relative">
                  <Input
                    id="staff-password"
                    type={showPassword ? 'text' : 'password'}
                    required
                    aria-invalid={!!formErrors.password}
                    placeholder="Minimum 12 characters"
                    className="pr-10"
                    value={formData.password}
                    onChange={(e) => {
                      setFormErrors((prev) => ({ ...prev, password: undefined }));
                      setFormData({ ...formData, password: e.target.value });
                    }}
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((prev) => !prev)}
                    aria-label={showPassword ? 'Hide password' : 'Show password'}
                    aria-pressed={showPassword}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded-md p-1 text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    {showPassword ? (
                      <EyeOff className="h-4 w-4" aria-hidden="true" />
                    ) : (
                      <Eye className="h-4 w-4" aria-hidden="true" />
                    )}
                  </button>
                </div>
                <PasswordStrengthChecklist password={formData.password} />
                {formErrors.password && (
                  <p className="text-xs font-medium text-destructive">{formErrors.password}</p>
                )}
              </div>

              <DialogFooter className="border-t border-border pt-4">
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => setIsOpen(false)}
                  disabled={createMutation.isPending}
                >
                  Cancel
                </Button>
                <Button type="submit" isLoading={createMutation.isPending}>
                  {createMutation.isPending ? 'Creating…' : 'Create Account'}
                </Button>
              </DialogFooter>
            </form>
          </DialogContent>
        </Dialog>
      </PageHeader>

      {usersLoading ? (
        <div className="space-y-6">
          <KpiCardSkeleton count={4} />
          <div className="overflow-hidden rounded-xl border border-border bg-card">
            <TableSkeleton rows={6} columns={5} />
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
                <p className="mt-1 text-xs text-muted-foreground">Users scoped to active branch</p>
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
                <p className="mt-1 text-xs text-muted-foreground">Distinct CASL RBAC profiles</p>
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
                placeholder="Search staff by email or role..."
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
                    {role.name}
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
                    ? 'Adjust your email search, role filter, or active status filter.'
                    : 'Provision your first branch staff or admin login.'
                }
                action={
                  hasActiveFilters
                    ? { label: 'Clear filters', onClick: clearFilters }
                    : { label: 'Add Staff Member', onClick: () => setIsOpen(true) }
                }
              />
            ) : (
              <Table aria-label="Staff and admin accounts">
                <TableHeader>
                  <TableRow>
                    <TableHead>User Account</TableHead>
                    <TableHead>Assigned Role</TableHead>
                    <TableHead>Joined Date</TableHead>
                    <TableHead>Access Status</TableHead>
                    <TableHead className="text-right">Access Control</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {filteredUsers.map((staffUser) => {
                    const roleName = staffUser.role?.name || 'UNKNOWN';
                    const isSelf = staffUser.id === currentUser?.id;
                    const isProtectedSuperAdmin =
                      roleName === 'SUPER_ADMIN' && !isCallerSuperAdmin;
                    const toggleDisabled = isSelf || isProtectedSuperAdmin;
                    const disabledReason = isSelf
                      ? 'You cannot deactivate your own active session'
                      : isProtectedSuperAdmin
                        ? 'Only SUPER_ADMIN callers can modify SUPER_ADMIN accounts'
                        : undefined;

                    return (
                      <TableRow key={staffUser.id}>
                        <TableCell>
                          <div className="flex items-center gap-3">
                            <Avatar className="h-9 w-9 rounded-lg border border-border">
                              <AvatarFallback className="rounded-lg bg-primary-subtle text-xs font-bold text-primary">
                                {getEmailInitials(staffUser.email)}
                              </AvatarFallback>
                            </Avatar>
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="font-medium text-foreground">{staffUser.email}</span>
                              {isSelf && (
                                <Badge variant="primary" className="text-[10px]">
                                  You
                                </Badge>
                              )}
                            </div>
                          </div>
                        </TableCell>
                        <TableCell>
                          <Badge variant={getRoleBadgeVariant(roleName)} className="gap-1">
                            <ShieldCheck className="h-3 w-3" aria-hidden="true" />
                            {roleName}
                          </Badge>
                        </TableCell>
                        <TableCell className="numeric text-xs text-muted-foreground">
                          {format(new Date(staffUser.createdAt), 'dd MMM yyyy')}
                        </TableCell>
                        <TableCell>
                          <StatusBadge status={staffUser.isActive ? 'ACTIVE' : 'INACTIVE'} />
                        </TableCell>
                        <TableCell className="text-right">
                          <div className="flex items-center justify-end gap-2">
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
                                {isSelf ? 'Self Protected' : 'Super Admin Protected'}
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
                                {staffUser.isActive ? 'Deactivate Access' : 'Activate Access'}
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
    </div>
  );
}
