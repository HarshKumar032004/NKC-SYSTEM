'use client';

import { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Briefcase,
  Building2,
  Eye,
  FileText,
  IndianRupee,
  Pencil,
  Phone,
  Plus,
  Search,
  UserCheck,
  Users,
} from 'lucide-react';
import { toast } from 'sonner';
import {
  EMPLOYEE_CATEGORIES,
  EMPLOYEE_CATEGORY_LABELS,
  EMPLOYEE_STATUSES,
  EMPLOYEE_STATUS_LABELS,
  type EmployeeCategory,
  type EmployeeStatus,
} from '@nkc/shared-types';

import { apiClient } from '@/lib/api/client';
import { getApiErrorMessage } from '@/lib/api-error';
import { formatCurrencyFromPaise } from '@/lib/formatters/currency';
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

interface EmployeeListItem {
  id: string;
  employeeCode: string;
  firstName: string;
  lastName: string;
  category: EmployeeCategory;
  designation: string | null;
  department: string | null;
  photoUrl: string | null;
  phone: string;
  email: string | null;
  baseSalary: number;
  status: EmployeeStatus;
  staffGroup: 'TEACHING' | 'NON_TEACHING';
  teacherProfileId: string | null;
  _count?: {
    documents: number;
    payrollRecords: number;
  };
}

interface EmployeesResponse {
  data: EmployeeListItem[];
  summary: {
    total: number;
    active: number;
    teachingCount: number;
    supportCount: number;
    monthlySalaryTotal: number;
  };
}

const CATEGORY_LABELS = new Map<string, string>(Object.entries(EMPLOYEE_CATEGORY_LABELS));
const STATUS_LABELS = new Map<string, string>(Object.entries(EMPLOYEE_STATUS_LABELS));

function getStatusVariant(status: EmployeeStatus): 'success' | 'warning' | 'secondary' | 'destructive' {
  switch (status) {
    case 'ACTIVE':
      return 'success';
    case 'ON_LEAVE':
      return 'warning';
    case 'TERMINATED':
      return 'destructive';
    default:
      return 'secondary';
  }
}

export default function EmployeesDirectoryPage() {
  const activeBranchId = useAuthStore((s) => s.activeBranchId);
  const userRole = useAuthStore((s) => s.user?.role);
  const canEdit =
    userRole === 'SUPER_ADMIN' || userRole === 'BRANCH_ADMIN' || userRole === 'ACCOUNTANT';

  const queryClient = useQueryClient();
  const [groupFilter, setGroupFilter] = useState<'ALL' | 'TEACHING' | 'NON_TEACHING'>('ALL');
  const [categoryFilter, setCategoryFilter] = useState<string>('ALL');
  const [statusFilter, setStatusFilter] = useState<string>('ALL');
  const [search, setSearch] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');

  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedSearch(search);
    }, 300);
    return () => clearTimeout(timer);
  }, [search]);

  const { data, isLoading, isError, refetch } = useQuery<EmployeesResponse>({
    queryKey: ['employees', activeBranchId, groupFilter, categoryFilter, statusFilter, debouncedSearch],
    queryFn: async () => {
      const { data: res } = await apiClient.get<EmployeesResponse>('/employees', {
        params: {
          group: groupFilter,
          ...(categoryFilter !== 'ALL' ? { category: categoryFilter } : {}),
          ...(statusFilter !== 'ALL' ? { status: statusFilter } : {}),
          ...(debouncedSearch.trim() ? { search: debouncedSearch.trim() } : {}),
        },
      });
      return res;
    },
    enabled: Boolean(activeBranchId),
    placeholderData: keepPreviousData,
  });

  const statusMutation = useMutation({
    mutationFn: async ({ id, status }: { id: string; status: EmployeeStatus }) => {
      await apiClient.patch(`/employees/${id}/status`, { status });
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['employees'] });
      queryClient.invalidateQueries({ queryKey: ['hr-overview'] });
      toast.success('Employee status updated.');
    },
    onError: (err: unknown) => {
      toast.error(getApiErrorMessage(err, 'Failed to update employee status.'));
    },
  });

  const employees = data?.data ?? [];
  const summary = useMemo(
    () =>
      data?.summary ?? {
        total: 0,
        active: 0,
        teachingCount: 0,
        supportCount: 0,
        monthlySalaryTotal: 0,
      },
    [data?.summary],
  );

  return (
    <div className="space-y-6">
      <PageHeader
        title="Employees Directory"
        description="Unified directory for teaching faculty, office staff, security guards, cooks, drivers, and campus support."
      >
        {canEdit ? (
          <div className="flex flex-wrap items-center gap-2">
            <Button variant="outline" size="sm" asChild>
              <Link href="/hr/payroll">Payroll Runs</Link>
            </Button>
            <Button size="sm" asChild>
              <Link href="/employees/new">
                <Plus className="mr-1.5 h-4 w-4" />
                Add Employee
              </Link>
            </Button>
          </div>
        ) : (
          <Button variant="outline" size="sm" asChild>
            <Link href="/hr/payroll">Payroll Runs</Link>
          </Button>
        )}
      </PageHeader>

      {/* KPI Row */}
      {isLoading && !data ? (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <KpiCardSkeleton />
          <KpiCardSkeleton />
          <KpiCardSkeleton />
          <KpiCardSkeleton />
        </div>
      ) : (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <Card>
            <CardHeader className="flex flex-row items-center justify-between pb-2">
              <CardTitle className="text-xs font-medium uppercase tracking-wider text-muted-foreground">
                Total Staff
              </CardTitle>
              <Users className="h-4 w-4 text-primary" />
            </CardHeader>
            <CardContent>
              <div className="text-2xl font-bold tabular-nums">{summary.total}</div>
              <p className="text-xs text-muted-foreground">{summary.active} currently active</p>
            </CardContent>
          </Card>

          <Card>
            <CardHeader className="flex flex-row items-center justify-between pb-2">
              <CardTitle className="text-xs font-medium uppercase tracking-wider text-muted-foreground">
                Teaching Faculty
              </CardTitle>
              <Briefcase className="h-4 w-4 text-primary" />
            </CardHeader>
            <CardContent>
              <div className="text-2xl font-bold tabular-nums">{summary.teachingCount}</div>
              <p className="text-xs text-muted-foreground">Teachers &amp; Lab Assistants</p>
            </CardContent>
          </Card>

          <Card>
            <CardHeader className="flex flex-row items-center justify-between pb-2">
              <CardTitle className="text-xs font-medium uppercase tracking-wider text-muted-foreground">
                Office &amp; Support
              </CardTitle>
              <Building2 className="h-4 w-4 text-primary" />
            </CardHeader>
            <CardContent>
              <div className="text-2xl font-bold tabular-nums">{summary.supportCount}</div>
              <p className="text-xs text-muted-foreground">Office, Mess, Transport, Security</p>
            </CardContent>
          </Card>

          <Card>
            <CardHeader className="flex flex-row items-center justify-between pb-2">
              <CardTitle className="text-xs font-medium uppercase tracking-wider text-muted-foreground">
                Active Base Payroll
              </CardTitle>
              <IndianRupee className="h-4 w-4 text-primary" />
            </CardHeader>
            <CardContent>
              <div className="text-2xl font-bold tabular-nums">
                {formatCurrencyFromPaise(summary.monthlySalaryTotal)}
              </div>
              <p className="text-xs text-muted-foreground">Monthly fixed base commitments</p>
            </CardContent>
          </Card>
        </div>
      )}

      {/* Filters */}
      <Card>
        <CardContent className="flex flex-col gap-3 pt-6 lg:flex-row lg:items-center lg:justify-between">
          <div className="flex flex-wrap items-center gap-1.5 rounded-lg border border-border bg-muted/40 p-1">
            {(
              [
                { value: 'ALL', label: 'All Staff' },
                { value: 'TEACHING', label: 'Teaching' },
                { value: 'NON_TEACHING', label: 'Office & Support' },
              ] as const
            ).map((tab) => (
              <Button
                key={tab.value}
                type="button"
                variant={groupFilter === tab.value ? 'default' : 'ghost'}
                size="sm"
                onClick={() => setGroupFilter(tab.value)}
                className="h-8 text-xs"
              >
                {tab.label}
              </Button>
            ))}
          </div>

          <div className="flex flex-1 flex-wrap items-center justify-end gap-2">
            <div className="relative min-w-[220px] flex-1 lg:max-w-xs">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
              <Input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search name, EMP code, phone..."
                className="pl-9"
              />
            </div>

            <Select value={categoryFilter} onValueChange={setCategoryFilter}>
              <SelectTrigger className="w-[190px]">
                <SelectValue placeholder="All categories" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="ALL">All Categories</SelectItem>
                {EMPLOYEE_CATEGORIES.map((cat) => (
                  <SelectItem key={cat} value={cat}>
                    {CATEGORY_LABELS.get(cat) ?? cat}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>

            <Select value={statusFilter} onValueChange={setStatusFilter}>
              <SelectTrigger className="w-[140px]">
                <SelectValue placeholder="All statuses" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="ALL">All Statuses</SelectItem>
                {EMPLOYEE_STATUSES.map((st) => (
                  <SelectItem key={st} value={st}>
                    {STATUS_LABELS.get(st) ?? st}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        </CardContent>
      </Card>

      {/* Table */}
      <Card>
        <CardContent className="p-0">
          {isLoading && !data ? (
            <div className="p-6">
              <TableSkeleton rows={6} columns={6} />
            </div>
          ) : isError ? (
            <EmptyState
              type="error"
              title="Unable to load employees"
              description="There was a problem fetching the staff directory."
              retry={refetch}
            />
          ) : employees.length === 0 ? (
            <EmptyState
              title="No employees match these filters"
              description="Add teaching faculty or support staff to build your branch roster."
              action={
                canEdit
                  ? { label: 'Add First Employee', href: '/employees/new' }
                  : undefined
              }
            />
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Employee</TableHead>
                  <TableHead>Role &amp; Category</TableHead>
                  <TableHead>Contact</TableHead>
                  <TableHead className="text-right">Monthly Salary</TableHead>
                  <TableHead>Docs</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead className="text-right">Actions</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {employees.map((emp) => {
                  const initials = `${emp.firstName.charAt(0)}${emp.lastName.charAt(0)}`.toUpperCase();
                  return (
                    <TableRow key={emp.id}>
                      <TableCell>
                        <div className="flex items-center gap-3">
                          <Avatar className="h-9 w-9 border border-border">
                            {emp.photoUrl ? (
                              <AvatarImage
                                src={emp.photoUrl}
                                alt={`${emp.firstName} ${emp.lastName}`}
                              />
                            ) : null}
                            <AvatarFallback className="text-xs font-semibold">
                              {initials}
                            </AvatarFallback>
                          </Avatar>
                          <div>
                            <Link
                              href={`/employees/${emp.id}`}
                              className="font-medium text-foreground hover:text-primary hover:underline"
                            >
                              {emp.firstName} {emp.lastName}
                            </Link>
                            <div className="flex items-center gap-1.5 text-xs text-muted-foreground">
                              <span className="font-mono">{emp.employeeCode}</span>
                              {emp.designation ? <span>• {emp.designation}</span> : null}
                            </div>
                          </div>
                        </div>
                      </TableCell>

                      <TableCell>
                        <div className="flex flex-col gap-1">
                          <span className="text-sm font-medium">
                            {CATEGORY_LABELS.get(emp.category) ?? emp.category}
                          </span>
                          <Badge
                            variant={emp.staffGroup === 'TEACHING' ? 'info' : 'secondary'}
                            className="w-fit text-[10px]"
                          >
                            {emp.staffGroup === 'TEACHING' ? 'Teaching' : 'Support Staff'}
                          </Badge>
                        </div>
                      </TableCell>

                      <TableCell>
                        <div className="space-y-0.5 text-xs">
                          <div className="flex items-center gap-1 text-foreground">
                            <Phone className="h-3 w-3 text-muted-foreground" />
                            <span className="tabular-nums">{emp.phone}</span>
                          </div>
                          {emp.email ? (
                            <p className="text-muted-foreground">{emp.email}</p>
                          ) : null}
                        </div>
                      </TableCell>

                      <TableCell className="text-right font-medium tabular-nums">
                        {formatCurrencyFromPaise(emp.baseSalary)}
                      </TableCell>

                      <TableCell>
                        <Badge variant="outline" className="gap-1 tabular-nums">
                          <FileText className="h-3 w-3" />
                          {emp._count?.documents ?? 0}
                        </Badge>
                      </TableCell>

                      <TableCell>
                        {canEdit ? (
                          <Select
                            value={emp.status}
                            onValueChange={(nextStatus) =>
                              statusMutation.mutate({
                                id: emp.id,
                                status: nextStatus as EmployeeStatus,
                              })
                            }
                          >
                            <SelectTrigger className="h-7 w-[124px] text-xs">
                              <SelectValue />
                            </SelectTrigger>
                            <SelectContent>
                              {EMPLOYEE_STATUSES.map((st) => (
                                <SelectItem key={st} value={st}>
                                  {STATUS_LABELS.get(st) ?? st}
                                </SelectItem>
                              ))}
                            </SelectContent>
                          </Select>
                        ) : (
                          <Badge variant={getStatusVariant(emp.status)}>
                            {STATUS_LABELS.get(emp.status) ?? emp.status}
                          </Badge>
                        )}
                      </TableCell>

                      <TableCell className="text-right">
                        <div className="flex items-center justify-end gap-1.5">
                          <Button variant="ghost" size="icon" asChild title="View profile">
                            <Link href={`/employees/${emp.id}`}>
                              <Eye className="h-4 w-4" />
                            </Link>
                          </Button>
                          {canEdit ? (
                            <Button variant="ghost" size="icon" asChild title="Edit employee">
                              <Link href={`/employees/${emp.id}/edit`}>
                                <Pencil className="h-4 w-4" />
                              </Link>
                            </Button>
                          ) : null}
                          {emp.teacherProfileId ? (
                            <Button variant="ghost" size="icon" asChild title="HR Faculty View">
                              <Link href={`/hr/${emp.teacherProfileId}`}>
                                <UserCheck className="h-4 w-4 text-primary" />
                              </Link>
                            </Button>
                          ) : null}
                        </div>
                      </TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
