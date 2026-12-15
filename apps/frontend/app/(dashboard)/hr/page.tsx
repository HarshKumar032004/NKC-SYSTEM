'use client';

import { useMemo, useState } from 'react';
import Link from 'next/link';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import {
  ArrowUpRight,
  BookOpen,
  Calculator,
  Clock,
  IndianRupee,
  Plus,
  Search,
  ShieldCheck,
  UserCheck,
  Users,
  X,
} from 'lucide-react';
import {
  EMPLOYEE_CATEGORY_LABELS,
  type EmployeeCategory,
} from '@nkc/shared-types';

import { apiClient } from '@/lib/api/client';
import { formatCurrencyFromPaise } from '@/lib/formatters/currency';
import { AddTeacherModal } from './components/add-teacher-modal';
import {
  StaffCredentialsConfirmationDialog,
  type CreatedStaffCredentialsSummary,
} from '@/components/staff/credentials-confirmation-dialog';
import { useAuthStore } from '@/store/auth-store';
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { EmptyState } from '@/components/ui/empty-state';
import { Input } from '@/components/ui/input';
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
    userRole === 'ACCOUNTANT' ||
    userRole === 'HR_ADMIN' ||
    userRole === 'BRANCH_MANAGER';

  const [staffView, setStaffView] = useState<'TEACHING' | 'NON_TEACHING'>('TEACHING');
  const [isOpen, setIsOpen] = useState(false);
  const [createdCredentials, setCreatedCredentials] =
    useState<CreatedStaffCredentialsSummary | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [payFilter, setPayFilter] = useState<'ALL' | 'FIXED' | 'HOURLY'>('ALL');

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
    enabled: Boolean(activeBranchId) && staffView === 'TEACHING',
    placeholderData: keepPreviousData,
    staleTime: 5 * 60 * 1000,
  });

  const {
    data: overviewData,
    isLoading: isOverviewLoading,
  } = useQuery<HrOverviewResponse>({
    queryKey: ['hr-overview', activeBranchId],
    queryFn: async () => {
      const { data } = await apiClient.get<HrOverviewResponse>('/hr/overview');
      return data;
    },
    enabled: Boolean(activeBranchId) && staffView === 'NON_TEACHING',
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

            <Button size="sm" onClick={() => setIsOpen(true)}>
              <Plus className="h-4 w-4" aria-hidden="true" />
              Add Teacher
            </Button>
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
                Office &amp; Support{overviewData ? ` (${nonTeachingStaff.length})` : ''}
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
              isOverviewLoading ? (
                <TableSkeleton rows={5} columns={6} />
              ) : filteredNonTeaching.length === 0 ? (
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

      <AddTeacherModal
        isOpen={isOpen}
        onClose={() => setIsOpen(false)}
        onAccountCreated={(summary) => setCreatedCredentials(summary)}
      />

      <StaffCredentialsConfirmationDialog
        credentials={createdCredentials}
        onClose={() => setCreatedCredentials(null)}
      />
    </div>
  );
}
