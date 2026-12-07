'use client';

import { useMemo, useState } from 'react';
import Link from 'next/link';
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  ArrowUpRight,
  BookOpen,
  Calculator,
  Clock,
  Eye,
  EyeOff,
  IndianRupee,
  Plus,
  Search,
  ShieldCheck,
  UserCheck,
  Users,
  X,
} from 'lucide-react';
import { toast } from 'sonner';
import {
  EMPLOYEE_CATEGORY_LABELS,
  type EmployeeCategory,
} from '@nkc/shared-types';

import { apiClient } from '@/lib/api/client';
import { getApiErrorMessage } from '@/lib/api-error';
import { formatCurrencyFromPaise } from '@/lib/formatters/currency';
import { useAuthStore } from '@/store/auth-store';
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar';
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
  DialogTrigger,
} from '@/components/ui/dialog';
import { EmptyState } from '@/components/ui/empty-state';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { NumericInput } from '@/components/ui/numeric-input';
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
import { Switch } from '@/components/ui/switch';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { Textarea } from '@/components/ui/textarea';

interface Teacher {
  id: string;
  name: string;
  phone: string | null;
  address: string | null;
  specialization: string | null;
  baseSalary: number;
  hourlyRate: number;
  user?: {
    email: string;
    isActive: boolean;
  } | null;
  employee?: {
    id: string;
    employeeCode: string;
    category: string;
    designation: string | null;
    department: string | null;
    status: string;
    photoUrl: string | null;
  } | null;
  teacherSubjects: Array<{ subject: { name: string } }>;
}

interface OverviewEmployee {
  id: string;
  employeeCode: string;
  firstName: string;
  lastName: string;
  category: EmployeeCategory;
  designation: string | null;
  department: string | null;
  phone: string;
  email: string | null;
  photoUrl: string | null;
  baseSalary: number;
  hourlyRate: number;
  status: string;
  staffGroup: 'TEACHING' | 'NON_TEACHING';
  teacherProfileId: string | null;
}

interface HrOverviewResponse {
  teaching: OverviewEmployee[];
  nonTeaching: OverviewEmployee[];
  summary: {
    total: number;
    active: number;
    teachingCount: number;
    nonTeachingCount: number;
    monthlySalaryTotal: number;
  };
}

const EMP_CATEGORY_LABELS = new Map<string, string>(Object.entries(EMPLOYEE_CATEGORY_LABELS));

const DEFAULT_FORM_DATA = {
  name: '',
  phone: '',
  address: '',
  createAccount: false,
  email: '',
  password: '',
  specialization: '',
  baseSalary: '',
  hourlyRate: '',
};

function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'T';
  if (parts.length === 1) return parts[0].charAt(0).toUpperCase();
  return `${parts[0].charAt(0)}${parts[parts.length - 1].charAt(0)}`.toUpperCase();
}

export default function TeacherDirectoryPage() {
  const activeBranchId = useAuthStore((s) => s.activeBranchId);
  const userRole = useAuthStore((s) => s.user?.role);
  const canManageHR =
    userRole === 'SUPER_ADMIN' ||
    userRole === 'BRANCH_ADMIN' ||
    userRole === 'HR_ADMIN' ||
    userRole === 'BRANCH_MANAGER';

  const queryClient = useQueryClient();
  const [staffView, setStaffView] = useState<'TEACHING' | 'NON_TEACHING'>('TEACHING');
  const [isOpen, setIsOpen] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [payFilter, setPayFilter] = useState<'ALL' | 'FIXED' | 'HOURLY'>('ALL');
  const [formData, setFormData] = useState(DEFAULT_FORM_DATA);
  const [formErrors, setFormErrors] = useState<{
    name?: string;
    phone?: string;
    email?: string;
    password?: string;
  }>({});

  const {
    data: teachers = [],
    isLoading,
    isError,
    refetch,
  } = useQuery<Teacher[]>({
    queryKey: ['teachers', activeBranchId],
    queryFn: async () => {
      const { data } = await apiClient.get<Teacher[]>('/hr/teachers');
      return data;
    },
    enabled: !!activeBranchId,
    placeholderData: keepPreviousData,
  });

  const { data: overviewData } = useQuery<HrOverviewResponse>({
    queryKey: ['hr-overview', activeBranchId],
    queryFn: async () => {
      const { data } = await apiClient.get<HrOverviewResponse>('/hr/overview');
      return data;
    },
    enabled: !!activeBranchId,
    placeholderData: keepPreviousData,
  });

  const nonTeachingStaff = useMemo(
    () => overviewData?.nonTeaching ?? [],
    [overviewData?.nonTeaching],
  );

  const filteredNonTeaching = useMemo(() => {
    const query = searchQuery.trim().toLowerCase();
    return nonTeachingStaff.filter((emp) => {
      if (!query) return true;
      const fullName = `${emp.firstName} ${emp.lastName}`.toLowerCase();
      return (
        fullName.includes(query) ||
        emp.employeeCode.toLowerCase().includes(query) ||
        (EMP_CATEGORY_LABELS.get(emp.category) ?? emp.category).toLowerCase().includes(query) ||
        emp.designation?.toLowerCase().includes(query) ||
        emp.phone.toLowerCase().includes(query)
      );
    });
  }, [nonTeachingStaff, searchQuery]);

  const createMutation = useMutation({
    mutationFn: async (data: {
      name: string;
      phone: string;
      address: string;
      createAccount: boolean;
      email: string;
      password: string;
      specialization: string;
      baseSalary: number;
      hourlyRate: number;
    }) => {
      return apiClient.post('/hr/teachers', data);
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['teachers'] });
      queryClient.invalidateQueries({ queryKey: ['hr-overview'] });
      queryClient.invalidateQueries({ queryKey: ['employees'] });
      queryClient.invalidateQueries({ queryKey: ['payroll-ledger'] });
      setIsOpen(false);
      setShowPassword(false);
      setFormData(DEFAULT_FORM_DATA);
      setFormErrors({});
      toast.success('Teacher created and synced to Employees directory.');
    },
    onError: (error: unknown) => {
      toast.error(getApiErrorMessage(error, 'Failed to create teacher. Please check inputs.'));
    },
  });

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const errors: {
      name?: string;
      phone?: string;
      email?: string;
      password?: string;
    } = {};

    const trimmedName = formData.name.trim();
    const trimmedPhone = formData.phone.trim();
    const trimmedEmail = formData.email.trim();

    if (trimmedName.length < 2) {
      errors.name = 'Full name must be at least 2 characters.';
    }
    if (trimmedPhone && !/^[+\d\s()-]{7,20}$/.test(trimmedPhone)) {
      errors.phone = 'Enter a valid phone number (7–20 digits/symbols).';
    }
    if (formData.createAccount) {
      if (!trimmedEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmedEmail)) {
        errors.email = 'Enter a valid faculty email address.';
      }
      if (!isStrongPassword(formData.password)) {
        errors.password =
          'Password must be at least 12 characters with uppercase, lowercase, number, and special character.';
      }
    }

    if (Object.keys(errors).length > 0) {
      setFormErrors(errors);
      toast.error(Object.values(errors)[0] ?? 'Please fix the highlighted fields.');
      return;
    }

    setFormErrors({});
    createMutation.mutate({
      ...formData,
      name: trimmedName,
      phone: trimmedPhone,
      address: formData.address.trim(),
      specialization: formData.specialization.trim(),
      email: trimmedEmail,
      baseSalary: Math.max(0, Math.round((Number(formData.baseSalary) || 0) * 100)),
      hourlyRate: Math.max(0, Math.round((Number(formData.hourlyRate) || 0) * 100)),
    });
  };

  const summary = useMemo(() => {
    let activeAccounts = 0;
    let fixedCount = 0;
    let hourlyCount = 0;

    for (const t of teachers) {
      if (t.user?.isActive) activeAccounts += 1;
      if (t.hourlyRate > 0) hourlyCount += 1;
      else fixedCount += 1;
    }

    return {
      total: teachers.length,
      activeAccounts,
      fixedCount,
      hourlyCount,
    };
  }, [teachers]);

  const filteredTeachers = useMemo(() => {
    const query = searchQuery.trim().toLowerCase();
    return teachers.filter((teacher) => {
      const matchesSearch =
        query === '' ||
        teacher.name.toLowerCase().includes(query) ||
        teacher.specialization?.toLowerCase().includes(query) ||
        teacher.user?.email.toLowerCase().includes(query) ||
        teacher.phone?.toLowerCase().includes(query);

      const isHourly = teacher.hourlyRate > 0;
      const matchesPay =
        payFilter === 'ALL' ||
        (payFilter === 'HOURLY' && isHourly) ||
        (payFilter === 'FIXED' && !isHourly);

      return matchesSearch && matchesPay;
    });
  }, [payFilter, searchQuery, teachers]);

  const hasActiveFilters = searchQuery !== '' || payFilter !== 'ALL';

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title="HR & Workforce Directory"
        description="Manage teaching faculty, office & support staff compensation, portal access, and payroll."
      >
        <Button variant="outline" size="sm" asChild>
          <Link href="/employees">
            <Users className="h-4 w-4" aria-hidden="true" />
            All Employees
          </Link>
        </Button>
        {canManageHR && (
          <>
            <Button variant="outline" size="sm" asChild>
              <Link href="/hr/payroll">
                <Calculator className="h-4 w-4" aria-hidden="true" />
                Payroll Processing
              </Link>
            </Button>
            <Button variant="outline" size="sm" asChild>
              <Link href="/employees/new">
                <Plus className="h-4 w-4" aria-hidden="true" />
                Add Support Staff
              </Link>
            </Button>

            <Dialog
              open={isOpen}
              onOpenChange={(open) => {
                setIsOpen(open);
                if (!open) {
                  setShowPassword(false);
                  setFormErrors({});
                }
              }}
            >
              <DialogTrigger asChild>
                <Button size="sm">
                  <Plus className="h-4 w-4" aria-hidden="true" />
                  Add Teacher
                </Button>
              </DialogTrigger>
              <DialogContent className="max-h-[90vh] max-w-2xl overflow-y-auto">
                <DialogHeader>
                  <DialogTitle>Add New Teacher</DialogTitle>
                  <DialogDescription>
                    Register faculty profile details, monthly/hourly compensation, and optional login access.
                  </DialogDescription>
                </DialogHeader>

                <form onSubmit={handleSubmit} className="space-y-5 pt-1">
                  <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                    <div className="space-y-2">
                      <Label htmlFor="teacher-name">
                        Full Name <span className="text-destructive">*</span>
                      </Label>
                      <Input
                        id="teacher-name"
                        type="text"
                        required
                        aria-invalid={!!formErrors.name}
                        value={formData.name}
                        onChange={(e) => {
                          setFormErrors((prev) => ({ ...prev, name: undefined }));
                          setFormData({ ...formData, name: e.target.value });
                        }}
                        placeholder="Jane Doe"
                      />
                      {formErrors.name && (
                        <p className="text-xs font-medium text-destructive">{formErrors.name}</p>
                      )}
                    </div>
                    <div className="space-y-2">
                      <Label htmlFor="teacher-phone">Phone</Label>
                      <Input
                        id="teacher-phone"
                        type="tel"
                        className="numeric"
                        aria-invalid={!!formErrors.phone}
                        value={formData.phone}
                        onChange={(e) => {
                          setFormErrors((prev) => ({ ...prev, phone: undefined }));
                          setFormData({ ...formData, phone: e.target.value });
                        }}
                        placeholder="+91 98765 43210"
                      />
                      {formErrors.phone && (
                        <p className="text-xs font-medium text-destructive">{formErrors.phone}</p>
                      )}
                    </div>
                  </div>

                  <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                    <div className="space-y-2">
                      <Label htmlFor="teacher-spec">Specialization</Label>
                      <Input
                        id="teacher-spec"
                        type="text"
                        value={formData.specialization}
                        onChange={(e) =>
                          setFormData({ ...formData, specialization: e.target.value })
                        }
                        placeholder="e.g. Organic Chemistry, Physics"
                      />
                    </div>
                    <div className="space-y-2">
                      <Label htmlFor="teacher-address">Residential Address</Label>
                      <Textarea
                        id="teacher-address"
                        rows={1}
                        value={formData.address}
                        onChange={(e) => setFormData({ ...formData, address: e.target.value })}
                        placeholder="City, Street address"
                      />
                    </div>
                  </div>

                  <div className="space-y-3 rounded-xl border border-border bg-muted/35 p-4">
                    <div>
                      <h4 className="text-sm font-semibold text-foreground">Compensation Model</h4>
                      <p className="text-xs text-muted-foreground">
                        Configure either a fixed monthly salary OR an hourly session rate. Leave 0 if unused.
                      </p>
                    </div>
                    <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                      <div className="space-y-1.5">
                        <Label htmlFor="teacher-salary">Base Salary (₹/month)</Label>
                        <div className="relative">
                          <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 font-mono text-sm text-muted-foreground">
                            ₹
                          </span>
                          <NumericInput
                            id="teacher-salary"
                            allowDecimal
                            maxDecimals={2}
                            placeholder="0"
                            className="bg-card pl-7"
                            value={formData.baseSalary}
                            onValueChange={(value) => setFormData({ ...formData, baseSalary: value })}
                          />
                        </div>
                      </div>
                      <div className="space-y-1.5">
                        <Label htmlFor="teacher-hourly">Hourly Rate (₹/hr)</Label>
                        <div className="relative">
                          <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 font-mono text-sm text-muted-foreground">
                            ₹
                          </span>
                          <NumericInput
                            id="teacher-hourly"
                            allowDecimal
                            maxDecimals={2}
                            placeholder="0"
                            className="bg-card pl-7"
                            value={formData.hourlyRate}
                            onValueChange={(value) => setFormData({ ...formData, hourlyRate: value })}
                          />
                        </div>
                      </div>
                    </div>
                  </div>

                  <div className="space-y-4 rounded-xl border border-border bg-muted/35 p-4">
                    <div className="flex items-center justify-between gap-3">
                      <div className="space-y-0.5">
                        <Label htmlFor="create-account" className="cursor-pointer font-semibold">
                          Create Login Account
                        </Label>
                        <p className="text-xs text-muted-foreground">
                          Provision a Faculty portal login with 12-character strong password rules.
                        </p>
                      </div>
                      <Switch
                        id="create-account"
                        checked={formData.createAccount}
                        onCheckedChange={(checked) =>
                          setFormData({ ...formData, createAccount: checked })
                        }
                      />
                    </div>

                    {formData.createAccount && (
                      <div className="space-y-3 border-t border-border/80 pt-3">
                        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                          <div className="space-y-1.5">
                            <Label htmlFor="teacher-email">
                              Email Address <span className="text-destructive">*</span>
                            </Label>
                            <Input
                              id="teacher-email"
                              type="email"
                              required={formData.createAccount}
                              aria-invalid={!!formErrors.email}
                              className="bg-card"
                              value={formData.email}
                              onChange={(e) => {
                                setFormErrors((prev) => ({ ...prev, email: undefined }));
                                setFormData({ ...formData, email: e.target.value });
                              }}
                              placeholder="faculty@nkcinstitute.in"
                            />
                            {formErrors.email && (
                              <p className="text-xs font-medium text-destructive">
                                {formErrors.email}
                              </p>
                            )}
                          </div>
                          <div className="space-y-1.5">
                            <Label htmlFor="teacher-password">
                              Temporary Password <span className="text-destructive">*</span>
                            </Label>
                            <div className="relative">
                              <Input
                                id="teacher-password"
                                type={showPassword ? 'text' : 'password'}
                                required={formData.createAccount}
                                aria-invalid={!!formErrors.password}
                                className="bg-card pr-10"
                                placeholder="Minimum 12 characters"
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
                          </div>
                        </div>
                        <PasswordStrengthChecklist password={formData.password} />
                        {formErrors.password && (
                          <p className="text-xs font-medium text-destructive">
                            {formErrors.password}
                          </p>
                        )}
                      </div>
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
                      {createMutation.isPending ? 'Creating…' : 'Create Teacher'}
                    </Button>
                  </DialogFooter>
                </form>
              </DialogContent>
            </Dialog>
          </>
        )}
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
          {/* Summary KPI Strip */}
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <Card>
              <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
                <CardTitle className="text-xs font-medium uppercase tracking-wider text-muted-foreground">
                  Total Faculty
                </CardTitle>
                <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-primary-subtle text-primary">
                  <Users className="h-4 w-4" aria-hidden="true" />
                </div>
              </CardHeader>
              <CardContent>
                <div className="numeric text-2xl font-bold text-foreground">{summary.total}</div>
                <p className="mt-1 text-xs text-muted-foreground">Active branch directory</p>
              </CardContent>
            </Card>

            <Card>
              <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
                <CardTitle className="text-xs font-medium uppercase tracking-wider text-muted-foreground">
                  Portal Access
                </CardTitle>
                <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-emerald-500/10 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300">
                  <UserCheck className="h-4 w-4" aria-hidden="true" />
                </div>
              </CardHeader>
              <CardContent>
                <div className="numeric text-2xl font-bold text-emerald-700 dark:text-emerald-400">
                  {summary.activeAccounts}
                </div>
                <p className="mt-1 text-xs text-muted-foreground">Enabled faculty logins</p>
              </CardContent>
            </Card>

            <Card>
              <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
                <CardTitle className="text-xs font-medium uppercase tracking-wider text-muted-foreground">
                  Fixed Salary
                </CardTitle>
                <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-teal-500/10 text-teal-700 dark:bg-teal-500/15 dark:text-teal-300">
                  <IndianRupee className="h-4 w-4" aria-hidden="true" />
                </div>
              </CardHeader>
              <CardContent>
                <div className="numeric text-2xl font-bold text-foreground">
                  {summary.fixedCount}
                </div>
                <p className="mt-1 text-xs text-muted-foreground">Monthly salaried staff</p>
              </CardContent>
            </Card>

            <Card>
              <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
                <CardTitle className="text-xs font-medium uppercase tracking-wider text-muted-foreground">
                  Hourly Visiting
                </CardTitle>
                <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-amber-500/10 text-amber-700 dark:bg-amber-500/15 dark:text-amber-300">
                  <Clock className="h-4 w-4" aria-hidden="true" />
                </div>
              </CardHeader>
              <CardContent>
                <div className="numeric text-2xl font-bold text-foreground">
                  {summary.hourlyCount}
                </div>
                <p className="mt-1 text-xs text-muted-foreground">Session-rate compensated</p>
              </CardContent>
            </Card>
          </div>

          {/* Search & Filter Toolbar */}
          <div className="flex flex-wrap items-center gap-3 rounded-xl border border-border bg-card p-3.5 shadow-xs">
            <div className="flex items-center gap-1 rounded-lg border border-border bg-muted/40 p-1">
              <Button
                type="button"
                size="sm"
                variant={staffView === 'TEACHING' ? 'default' : 'ghost'}
                className="h-7 text-xs"
                onClick={() => setStaffView('TEACHING')}
              >
                Teaching Faculty ({teachers.length})
              </Button>
              <Button
                type="button"
                size="sm"
                variant={staffView === 'NON_TEACHING' ? 'default' : 'ghost'}
                className="h-7 text-xs"
                onClick={() => setStaffView('NON_TEACHING')}
              >
                Office &amp; Support ({nonTeachingStaff.length})
              </Button>
            </div>

            <div className="relative min-w-[220px] flex-1 sm:max-w-xs">
              <Search
                className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground"
                aria-hidden="true"
              />
              <Input
                placeholder={
                  staffView === 'TEACHING'
                    ? 'Search faculty by name, specialization, or phone...'
                    : 'Search staff by name, EMP code, role, or phone...'
                }
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className="bg-background pl-9"
                aria-label="Search HR directory"
              />
            </div>

            {staffView === 'TEACHING' ? (
              <Select
                value={payFilter}
                onValueChange={(value) => setPayFilter(value as 'ALL' | 'FIXED' | 'HOURLY')}
              >
                <SelectTrigger className="w-44 bg-background" aria-label="Filter by compensation model">
                  <SelectValue placeholder="Compensation model" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="ALL">All Models</SelectItem>
                  <SelectItem value="FIXED">Fixed Salary</SelectItem>
                  <SelectItem value="HOURLY">Hourly Rate</SelectItem>
                </SelectContent>
              </Select>
            ) : null}

            {hasActiveFilters && (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={() => {
                  setSearchQuery('');
                  setPayFilter('ALL');
                }}
              >
                <X className="h-3.5 w-3.5" aria-hidden="true" />
                Clear
              </Button>
            )}

            <Badge variant="secondary" className="numeric ml-auto">
              {staffView === 'TEACHING'
                ? `${filteredTeachers.length} of ${teachers.length} faculty`
                : `${filteredNonTeaching.length} of ${nonTeachingStaff.length} staff`}
            </Badge>
          </div>

          {/* Directory Table */}
          <div className="overflow-hidden rounded-xl border border-border bg-card shadow-xs">
            {staffView === 'NON_TEACHING' ? (
              filteredNonTeaching.length === 0 ? (
                <EmptyState
                  type={searchQuery ? 'search' : 'staff'}
                  title={
                    searchQuery ? 'No matching support staff' : 'No non-teaching staff added yet'
                  }
                  description="Add security guards, cooks, drivers, receptionists, or office staff from the unified Employees directory."
                  action={
                    canManageHR
                      ? { label: 'Add Support Staff', href: '/employees/new' }
                      : undefined
                  }
                />
              ) : (
                <Table aria-label="Office and support staff directory">
                  <TableHeader>
                    <TableRow>
                      <TableHead>Employee</TableHead>
                      <TableHead>Category</TableHead>
                      <TableHead>Phone</TableHead>
                      <TableHead className="text-right">Monthly Salary</TableHead>
                      <TableHead>Status</TableHead>
                      <TableHead className="text-right">Profile</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {filteredNonTeaching.map((emp) => {
                      const fullName = `${emp.firstName} ${emp.lastName}`.trim();
                      return (
                        <TableRow key={emp.id}>
                          <TableCell>
                            <div className="flex items-center gap-3">
                              <Avatar className="h-9 w-9 rounded-lg border border-border">
                                {emp.photoUrl ? (
                                  <AvatarImage src={emp.photoUrl} alt={fullName} />
                                ) : null}
                                <AvatarFallback className="rounded-lg bg-primary-subtle text-xs font-bold text-primary">
                                  {getInitials(fullName)}
                                </AvatarFallback>
                              </Avatar>
                              <div>
                                <Link
                                  href={`/employees/${emp.id}`}
                                  className="font-semibold text-foreground transition-colors hover:text-primary"
                                >
                                  {fullName}
                                </Link>
                                <div className="text-xs text-muted-foreground">
                                  <span className="font-mono">{emp.employeeCode}</span>
                                  {emp.designation ? ` • ${emp.designation}` : ''}
                                </div>
                              </div>
                            </div>
                          </TableCell>
                          <TableCell>
                            <Badge variant="outline">
                              {EMP_CATEGORY_LABELS.get(emp.category) ?? emp.category}
                            </Badge>
                          </TableCell>
                          <TableCell className="numeric text-xs text-muted-foreground">
                            {emp.phone}
                          </TableCell>
                          <TableCell className="numeric text-right font-semibold">
                            {formatCurrencyFromPaise(emp.baseSalary)}/mo
                          </TableCell>
                          <TableCell>
                            <Badge variant={emp.status === 'ACTIVE' ? 'success' : 'secondary'}>
                              {emp.status}
                            </Badge>
                          </TableCell>
                          <TableCell className="text-right">
                            <Button variant="ghost" size="sm" asChild>
                              <Link href={`/employees/${emp.id}`}>
                                View
                                <ArrowUpRight className="h-3.5 w-3.5" aria-hidden="true" />
                              </Link>
                            </Button>
                          </TableCell>
                        </TableRow>
                      );
                    })}
                  </TableBody>
                </Table>
              )
            ) : filteredTeachers.length === 0 ? (
              <EmptyState
                type={hasActiveFilters ? 'search' : 'staff'}
                title={hasActiveFilters ? 'No matching faculty profiles' : 'No teachers added yet'}
                description={
                  hasActiveFilters
                    ? 'Try clearing your search query or payroll model filter.'
                    : 'Add your first teacher profile to track workload and payroll.'
                }
                action={
                  hasActiveFilters
                    ? {
                        label: 'Clear filters',
                        onClick: () => {
                          setSearchQuery('');
                          setPayFilter('ALL');
                        },
                      }
                    : canManageHR
                      ? { label: 'Add Teacher', onClick: () => setIsOpen(true) }
                      : undefined
                }
              />
            ) : (
              <Table aria-label="Faculty directory">
                <TableHeader>
                  <TableRow>
                    <TableHead>Faculty Member</TableHead>
                    <TableHead>Contact Phone</TableHead>
                    <TableHead>Portal Account</TableHead>
                    <TableHead>Pay Model</TableHead>
                    <TableHead className="text-right">Compensation</TableHead>
                    <TableHead>Subjects</TableHead>
                    <TableHead className="text-right">Profile</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {filteredTeachers.map((teacher) => {
                    const isHourly = teacher.hourlyRate > 0;
                    const primaryComp = isHourly
                      ? `${formatCurrencyFromPaise(teacher.hourlyRate)}/hr`
                      : teacher.baseSalary > 0
                        ? `${formatCurrencyFromPaise(teacher.baseSalary)}/mo`
                        : '—';

                    return (
                      <TableRow key={teacher.id}>
                        <TableCell>
                          <div className="flex items-center gap-3">
                            <Avatar className="h-9 w-9 rounded-lg border border-border">
                              {teacher.employee?.photoUrl ? (
                                <AvatarImage src={teacher.employee.photoUrl} alt={teacher.name} />
                              ) : null}
                              <AvatarFallback className="rounded-lg bg-primary-subtle text-xs font-bold text-primary">
                                {getInitials(teacher.name)}
                              </AvatarFallback>
                            </Avatar>
                            <div>
                              <Link
                                href={`/hr/${teacher.id}`}
                                className="font-semibold text-foreground transition-colors hover:text-primary"
                              >
                                {teacher.name}
                              </Link>
                              <div className="flex items-center gap-1.5 text-xs text-muted-foreground">
                                {teacher.employee?.employeeCode ? (
                                  <span className="font-mono">{teacher.employee.employeeCode}</span>
                                ) : null}
                                <span>{teacher.specialization || 'General Faculty'}</span>
                              </div>
                            </div>
                          </div>
                        </TableCell>
                        <TableCell className="numeric text-xs text-muted-foreground">
                          {teacher.phone || 'N/A'}
                        </TableCell>
                        <TableCell>
                          {teacher.user ? (
                            <div className="flex items-center gap-1.5 text-xs">
                              <ShieldCheck
                                className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400"
                                aria-hidden="true"
                              />
                              <span className="truncate max-w-[180px] text-foreground">
                                {teacher.user.email}
                              </span>
                            </div>
                          ) : (
                            <Badge variant="secondary">Profile only</Badge>
                          )}
                        </TableCell>
                        <TableCell>
                          <Badge variant={isHourly ? 'warning' : 'info'}>
                            {isHourly ? 'Hourly' : 'Fixed'}
                          </Badge>
                        </TableCell>
                        <TableCell className="numeric text-right font-semibold text-foreground">
                          {primaryComp}
                        </TableCell>
                        <TableCell>
                          <Badge variant="outline" className="gap-1">
                            <BookOpen className="h-3 w-3 text-muted-foreground" aria-hidden="true" />
                            <span className="numeric">{teacher.teacherSubjects?.length ?? 0}</span>
                          </Badge>
                        </TableCell>
                        <TableCell className="text-right">
                          <div className="flex items-center justify-end gap-1">
                            {teacher.employee?.id ? (
                              <Button variant="ghost" size="sm" asChild>
                                <Link href={`/employees/${teacher.employee.id}`}>HR File</Link>
                              </Button>
                            ) : null}
                            <Button variant="ghost" size="sm" asChild>
                              <Link href={`/hr/${teacher.id}`}>
                                View
                                <ArrowUpRight className="h-3.5 w-3.5" aria-hidden="true" />
                              </Link>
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
    </div>
  );
}
