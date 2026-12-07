'use client';

import Link from 'next/link';
import { ArrowLeft } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { PageHeader } from '@/components/ui/page-header';
import { EmployeeForm } from '@/components/employees/employee-form';

export default function NewEmployeePage() {
  return (
    <div className="space-y-6">
      <PageHeader
        title="Add Employee"
        description="Register teaching faculty or campus support staff with salary setup and photo ID."
      >
        <Button variant="outline" size="sm" asChild>
          <Link href="/employees">
            <ArrowLeft className="mr-1.5 h-4 w-4" />
            Back to Directory
          </Link>
        </Button>
      </PageHeader>
      <EmployeeForm mode="create" />
    </div>
  );
}
