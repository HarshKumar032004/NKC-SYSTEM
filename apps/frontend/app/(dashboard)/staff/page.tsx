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
import {
  RolePermissionsOverviewPanel,
  RoleSidebarAccessPreview,
} from '@/components/staff/role-access-preview';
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

const PHONE_REGEX = /^[0-9+\-()\s]{7,20}$/;
const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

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
  const [editingUser, setEditingUser] = useState<StaffUser | null>(null);
  const [showPassword, setShowPassword] = useState(false);
  const [togglingId, setTogglingId] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [roleFilter, setRoleFilter] = useState('ALL');
  const [statusFilter, setStatusFilter] = useState<'ALL' | 'ACTIVE' | 'INACTIVE'>('ALL');
  const [allBranchesView, setAllBranchesView] = useState(false);
  const [showRoleOverview, setShowRoleOverview] = useState(false);

  const [formData, setFormData] = useState({
    name: '',
    phone: '',
    designation: '',
    email: '',
    password: '',
    roleId: '',
    branchId: '',
  });
  const [formErrors, setFormErrors] = useState<{
    name?: string;
    phone?: string;
    email?: string;
    roleId?: string;
    branchId?: string;
    password?: string;
  }>({});

  const [editData, setEditData] = useState({
    name: '',
    phone: '',
    designation: '',
    roleId: '',
    branchId: '',
  });
  const [editErrors, setEditErrors] = useState<{
    name?: string;
    phone?: string;
    roleId?: string;
    branchId?: string;
  }>({});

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

  const createMutation = useMutation({
    mutationFn: async (payload: {
      name: string;
      phone: string;
      designation?: string;
      email: string;
      password: string;
      roleId: string;
      branchId?: string;
    }) => {
      return apiClient.post('/users', payload);
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['staff-users'] });
      setIsOpen(false);
      setShowPassword(false);
      setFormData({
        name: '',
        phone: '',
        designation: '',
        email: '',
        password: '',
        roleId: '',
        branchId: '',
      });
      setFormErrors({});
      toast.success('Staff account created successfully.');
    },
    onError: (err: unknown) => {
      toast.error(getApiErrorMessage(err, 'Failed to create staff account.'));
    },
  });

  const updateMutation = useMutation({
    mutationFn: async ({
      id,
      payload,
    }: {
      id: string;
      payload: {
        name: string;
        phone: string;
        designation?: string;
        roleId?: string;
        branchId?: string;
      };
    }) => {
      return apiClient.patch(`/users/${id}`, payload);
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['staff-users'] });
      setEditingUser(null);
      setEditErrors({});
      toast.success('Staff member details updated.');
    },
    onError: (err: unknown) => {
      toast.error(getApiErrorMessage(err, 'Failed to update staff member.'));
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

  const openCreateDialog = () => {
    setFormErrors({});
    setShowPassword(false);
    setFormData({
      name: '',
      phone: '',
      designation: '',
      email: '',
      password: '',
      roleId: '',
      branchId: activeBranchId ?? currentUser?.branchId ?? activeBranches[0]?.id ?? '',
    });
    setIsOpen(true);
  };

  const openEditDialog = (staffUser: StaffUser) => {
    setEditingUser(staffUser);
    setEditErrors({});
    setEditData({
      name: staffUser.name ?? '',
      phone: staffUser.phone ?? '',
      designation: staffUser.designation ?? '',
      roleId: staffUser.role?.id ?? '',
      branchId: staffUser.branchId,
    });
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const errors: typeof formErrors = {};
    const trimmedName = formData.name.trim();
    const trimmedPhone = formData.phone.trim();
    const trimmedEmail = formData.email.trim();
    const resolvedBranchId = isCallerSuperAdmin
      ? formData.branchId || activeBranchId || ''
      : currentUser?.branchId || activeBranchId || '';

    if (trimmedName.length < 2) {
      errors.name = 'Full name must be at least 2 characters.';
    }
    if (!trimmedPhone || !PHONE_REGEX.test(trimmedPhone) || trimmedPhone.replace(/\D/g, '').length < 7) {
      errors.phone = 'Enter a valid phone number.';
    }
    if (!trimmedEmail || !EMAIL_REGEX.test(trimmedEmail)) {
      errors.email = 'Enter a valid email address.';
    }
    if (!formData.roleId) {
      errors.roleId = 'Please assign a staff role.';
    }
    if (!resolvedBranchId) {
      errors.branchId = 'Please assign an active branch.';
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
      name: trimmedName,
      phone: trimmedPhone,
      designation: formData.designation.trim() || undefined,
      email: trimmedEmail,
      password: formData.password,
      roleId: formData.roleId,
      branchId: resolvedBranchId,
    });
  };

  const handleEditSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingUser) return;

    const errors: typeof editErrors = {};
    const trimmedName = editData.name.trim();
    const trimmedPhone = editData.phone.trim();
    const isSelf = editingUser.id === currentUser?.id;

    if (trimmedName.length < 2) {
      errors.name = 'Full name must be at least 2 characters.';
    }
    if (!trimmedPhone || !PHONE_REGEX.test(trimmedPhone) || trimmedPhone.replace(/\D/g, '').length < 7) {
      errors.phone = 'Enter a valid phone number.';
    }
    if (!isSelf && !editData.roleId) {
      errors.roleId = 'Please select a staff role.';
    }
    if (isCallerSuperAdmin && !isSelf && !editData.branchId) {
      errors.branchId = 'Please select an active branch.';
    }

    if (Object.keys(errors).length > 0) {
      setEditErrors(errors);
      toast.error(Object.values(errors)[0] ?? 'Please fix the highlighted fields.');
      return;
    }

    setEditErrors({});
    updateMutation.mutate({
      id: editingUser.id,
      payload: {
        name: trimmedName,
        phone: trimmedPhone,
        designation: editData.designation.trim(),
        ...(!isSelf && editData.roleId ? { roleId: editData.roleId } : {}),
        ...(isCallerSuperAdmin && !isSelf && editData.branchId
          ? { branchId: editData.branchId }
          : {}),
      },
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

  const selectedCreateRoleName = useMemo(
    () => roles.find((r) => r.id === formData.roleId)?.name ?? null,
    [formData.roleId, roles],
  );

  const selectedCreateBranchName = useMemo(
    () =>
      isCallerSuperAdmin
        ? (activeBranches.find((b) => b.id === formData.branchId)?.name ?? null)
        : assignedBranchLabel,
    [activeBranches, assignedBranchLabel, formData.branchId, isCallerSuperAdmin],
  );

  const selectedEditRoleName = useMemo(
    () => roles.find((r) => r.id === editData.roleId)?.name ?? editingUser?.role?.name ?? null,
    [editData.roleId, editingUser?.role?.name, roles],
  );

  const selectedEditBranchName = useMemo(
    () =>
      isCallerSuperAdmin && editingUser?.id !== currentUser?.id
        ? (activeBranches.find((b) => b.id === editData.branchId)?.name ??
          editingUser?.branch?.name ??
          null)
        : (editingUser?.branch?.name ?? assignedBranchLabel),
    [
      activeBranches,
      assignedBranchLabel,
      currentUser?.id,
      editData.branchId,
      editingUser?.branch?.name,
      editingUser?.id,
      isCallerSuperAdmin,
    ],
  );

  const editingIsSelf = editingUser?.id === currentUser?.id;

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

        <Dialog
          open={isOpen}
          onOpenChange={(open) => {
            setIsOpen(open);
            if (!open) setShowPassword(false);
          }}
        >
          <DialogTrigger asChild>
            <Button size="sm" onClick={openCreateDialog}>
              <Plus className="h-4 w-4" aria-hidden="true" />
              Add Staff Member
            </Button>
          </DialogTrigger>
          <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-lg">
            <DialogHeader>
              <DialogTitle>Create Staff Account</DialogTitle>
              <DialogDescription>
                Every staff account requires verified contact details, role assignment, and a branch scope.
              </DialogDescription>
            </DialogHeader>

            <form onSubmit={handleSubmit} className="space-y-4 pt-1">
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <Label htmlFor="staff-name">
                    Full Name <span className="text-destructive">*</span>
                  </Label>
                  <Input
                    id="staff-name"
                    required
                    aria-invalid={!!formErrors.name}
                    value={formData.name}
                    onChange={(e) => {
                      setFormErrors((prev) => ({ ...prev, name: undefined }));
                      setFormData({ ...formData, name: e.target.value });
                    }}
                    placeholder="Priya Sharma"
                  />
                  {formErrors.name && (
                    <p className="text-xs font-medium text-destructive">{formErrors.name}</p>
                  )}
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="staff-phone">
                    Phone Number <span className="text-destructive">*</span>
                  </Label>
                  <Input
                    id="staff-phone"
                    type="tel"
                    required
                    aria-invalid={!!formErrors.phone}
                    className="numeric"
                    value={formData.phone}
                    onChange={(e) => {
                      setFormErrors((prev) => ({ ...prev, phone: undefined }));
                      setFormData({ ...formData, phone: e.target.value });
                    }}
                    placeholder="+91 9876543210"
                  />
                  {formErrors.phone && (
                    <p className="text-xs font-medium text-destructive">{formErrors.phone}</p>
                  )}
                </div>
              </div>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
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

                <div className="space-y-1.5">
                  <Label htmlFor="staff-designation">Designation (Optional)</Label>
                  <Input
                    id="staff-designation"
                    value={formData.designation}
                    onChange={(e) => setFormData({ ...formData, designation: e.target.value })}
                    placeholder="e.g. Admissions Counselor"
                  />
                </div>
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
                            {getRoleDisplayName(role.name)}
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
                  <Label htmlFor="staff-branch">
                    Assigned Branch <span className="text-destructive">*</span>
                  </Label>
                  {isCallerSuperAdmin ? (
                    <Select
                      value={formData.branchId}
                      onValueChange={(value) => {
                        setFormErrors((prev) => ({ ...prev, branchId: undefined }));
                        setFormData({ ...formData, branchId: value });
                      }}
                    >
                      <SelectTrigger
                        id="staff-branch"
                        aria-label="Assigned branch"
                        aria-invalid={!!formErrors.branchId}
                      >
                        <SelectValue placeholder="Select branch…" />
                      </SelectTrigger>
                      <SelectContent>
                        {activeBranches.map((branch) => (
                          <SelectItem key={branch.id} value={branch.id}>
                            {branch.name} ({branch.code})
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  ) : (
                    <div className="flex h-9 items-center gap-2 rounded-md border border-border bg-muted/50 px-3 text-xs text-muted-foreground">
                      <Building2 className="h-3.5 w-3.5 shrink-0 text-primary" aria-hidden="true" />
                      <span className="truncate font-medium text-foreground">
                        {assignedBranchLabel}
                      </span>
                    </div>
                  )}
                  {formErrors.branchId && (
                    <p className="text-xs font-medium text-destructive">{formErrors.branchId}</p>
                  )}
                </div>
              </div>

              <RoleSidebarAccessPreview
                roleName={selectedCreateRoleName}
                branchName={selectedCreateBranchName}
              />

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

      {/* Edit Staff Modal */}
      <Dialog
        open={Boolean(editingUser)}
        onOpenChange={(open) => {
          if (!open && !updateMutation.isPending) {
            setEditingUser(null);
            setEditErrors({});
          }
        }}
      >
        <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>Edit Staff Member</DialogTitle>
            <DialogDescription>
              Update profile details, contact information, role, or branch assignment for{' '}
              {editingUser?.email}.
            </DialogDescription>
          </DialogHeader>

          <form onSubmit={handleEditSubmit} className="space-y-4 pt-1">
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label htmlFor="edit-staff-name">
                  Full Name <span className="text-destructive">*</span>
                </Label>
                <Input
                  id="edit-staff-name"
                  required
                  aria-invalid={!!editErrors.name}
                  value={editData.name}
                  onChange={(e) => {
                    setEditErrors((prev) => ({ ...prev, name: undefined }));
                    setEditData({ ...editData, name: e.target.value });
                  }}
                />
                {editErrors.name && (
                  <p className="text-xs font-medium text-destructive">{editErrors.name}</p>
                )}
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="edit-staff-phone">
                  Phone Number <span className="text-destructive">*</span>
                </Label>
                <Input
                  id="edit-staff-phone"
                  type="tel"
                  required
                  aria-invalid={!!editErrors.phone}
                  className="numeric"
                  value={editData.phone}
                  onChange={(e) => {
                    setEditErrors((prev) => ({ ...prev, phone: undefined }));
                    setEditData({ ...editData, phone: e.target.value });
                  }}
                />
                {editErrors.phone && (
                  <p className="text-xs font-medium text-destructive">{editErrors.phone}</p>
                )}
              </div>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="edit-staff-designation">Designation (Optional)</Label>
              <Input
                id="edit-staff-designation"
                value={editData.designation}
                onChange={(e) => setEditData({ ...editData, designation: e.target.value })}
                placeholder="e.g. Senior Accountant"
              />
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label htmlFor="edit-staff-role">Role</Label>
                <Select
                  value={editData.roleId}
                  disabled={editingIsSelf}
                  onValueChange={(value) => {
                    setEditErrors((prev) => ({ ...prev, roleId: undefined }));
                    setEditData({ ...editData, roleId: value });
                  }}
                >
                  <SelectTrigger
                    id="edit-staff-role"
                    aria-label="Edit staff role"
                    aria-invalid={!!editErrors.roleId}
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
                          {getRoleDisplayName(role.name)}
                        </SelectItem>
                      );
                    })}
                  </SelectContent>
                </Select>
                {editingIsSelf && (
                  <p className="text-[11px] text-muted-foreground">
                    Your own role cannot be changed here.
                  </p>
                )}
                {editErrors.roleId && (
                  <p className="text-xs font-medium text-destructive">{editErrors.roleId}</p>
                )}
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="edit-staff-branch">Assigned Branch</Label>
                {isCallerSuperAdmin && !editingIsSelf ? (
                  <Select
                    value={editData.branchId}
                    onValueChange={(value) => {
                      setEditErrors((prev) => ({ ...prev, branchId: undefined }));
                      setEditData({ ...editData, branchId: value });
                    }}
                  >
                    <SelectTrigger
                      id="edit-staff-branch"
                      aria-label="Edit assigned branch"
                      aria-invalid={!!editErrors.branchId}
                    >
                      <SelectValue placeholder="Select branch…" />
                    </SelectTrigger>
                    <SelectContent>
                      {activeBranches.map((branch) => (
                        <SelectItem key={branch.id} value={branch.id}>
                          {branch.name} ({branch.code})
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                ) : (
                  <div className="flex h-9 items-center gap-2 rounded-md border border-border bg-muted/50 px-3 text-xs text-muted-foreground">
                    <Building2 className="h-3.5 w-3.5 shrink-0 text-primary" aria-hidden="true" />
                    <span className="truncate font-medium text-foreground">
                      {editingUser?.branch?.name ?? assignedBranchLabel}
                    </span>
                  </div>
                )}
                {editErrors.branchId && (
                  <p className="text-xs font-medium text-destructive">{editErrors.branchId}</p>
                )}
              </div>
            </div>

            <RoleSidebarAccessPreview
              roleName={selectedEditRoleName}
              branchName={selectedEditBranchName}
            />

            <DialogFooter className="border-t border-border pt-4">
              <Button
                type="button"
                variant="outline"
                onClick={() => setEditingUser(null)}
                disabled={updateMutation.isPending}
              >
                Cancel
              </Button>
              <Button type="submit" isLoading={updateMutation.isPending}>
                {updateMutation.isPending ? 'Saving…' : 'Save Changes'}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
