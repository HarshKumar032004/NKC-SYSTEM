'use client';

import { use } from 'react';
import Link from 'next/link';
import { useQuery } from '@tanstack/react-query';
import { ArrowLeft } from 'lucide-react';

import { apiClient } from '@/lib/api/client';
import { Button } from '@/components/ui/button';
import { EmptyState } from '@/components/ui/empty-state';
import { PageHeader } from '@/components/ui/page-header';
import { Skeleton } from '@/components/ui/skeleton';
import {
  EmployeeForm,
  type EmployeeFormInitialData,
} from '@/components/employees/employee-form';

export default function EditEmployeePage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = use(params);

  const { data: employee, isLoading, isError, refetch } = useQuery<EmployeeFormInitialData>({
    queryKey: ['employee', id],
    queryFn: async () => {
      const { data } = await apiClient.get<EmployeeFormInitialData>(`/employees/${id}`);
      return data;
    },
    enabled: Boolean(id),
  });

  if (isLoading) {
    return (
      <div className="space-y-4">
        <Skeleton className="h-10 w-64" />
        <Skeleton className="h-80 w-full rounded-xl" />
      </div>
    );
  }

  if (isError || !employee) {
    return (
      <EmptyState
        type={isError ? 'error' : 'staff'}
        title="Employee profile unavailable"
        description="Unable to load this employee record for editing."
        retry={refetch}
      />
    );
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title={`Edit ${employee.firstName} ${employee.lastName}`}
        description={`Employee Code: ${employee.employeeCode}`}
      >
        <Button variant="outline" size="sm" asChild>
          <Link href={`/employees/${id}`}>
            <ArrowLeft className="mr-1.5 h-4 w-4" />
            Back to Profile
          </Link>
        </Button>
      </PageHeader>
      <EmployeeForm mode="edit" initialData={employee} />
    </div>
  );
}
