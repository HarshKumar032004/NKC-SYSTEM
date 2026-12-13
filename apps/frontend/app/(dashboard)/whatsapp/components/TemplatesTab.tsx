'use client';

import { useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';
import { CreditCard, MessageSquare } from 'lucide-react';
import type { WhatsappProviderMode, WhatsappTemplateDto } from '@nkc/shared-types';

import { apiClient } from '@/lib/api/client';
import { useAuthStore } from '@/store/auth-store';
import { WhatsappTemplateEditor } from '@/components/whatsapp/WhatsappTemplateEditor';
import { Badge } from '@/components/ui/badge';
import { EmptyState } from '@/components/ui/empty-state';
import { TableSkeleton } from '@/components/ui/skeleton';

interface TemplatesTabProps {
  providerMode: WhatsappProviderMode;
}

export function TemplatesTab({ providerMode }: TemplatesTabProps) {
  const activeBranchId = useAuthStore((s) => s.activeBranchId);
  const userRole = useAuthStore((s) => s.user?.role);
  const canEdit = userRole === 'SUPER_ADMIN' || userRole === 'BRANCH_ADMIN';

  const {
    data: templates = [],
    isLoading,
    isError,
    refetch,
  } = useQuery<WhatsappTemplateDto[]>({
    queryKey: ['whatsapp-templates', activeBranchId],
    queryFn: async () => {
      const res = await apiClient.get<WhatsappTemplateDto[]>('/whatsapp/templates', {
        params: { branchId: activeBranchId },
      });
      return res.data;
    },
    enabled: Boolean(activeBranchId),
    staleTime: 60 * 1000,
  });

  const generalTemplates = useMemo(
    () => templates.filter((t) => t.group === 'GENERAL'),
    [templates],
  );
  const feeTemplates = useMemo(
    () => templates.filter((t) => t.group === 'FEE'),
    [templates],
  );

  if (isLoading) {
    return <TableSkeleton rows={6} columns={3} />;
  }

  if (isError) {
    return <EmptyState type="error" retry={refetch} />;
  }

  return (
    <div className="space-y-8">
      {/* General Alerts Group (4) */}
      <section className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <MessageSquare className="h-4 w-4 text-primary" aria-hidden="true" />
            <h2 className="text-base font-semibold text-foreground">General Alerts</h2>
            <Badge variant="secondary" className="numeric">
              {generalTemplates.length}
            </Badge>
          </div>
          <p className="text-xs text-muted-foreground">
            Dispatched from Send Alerts tab on this page
          </p>
        </div>

        <div className="space-y-4">
          {generalTemplates.map((tpl) => (
            <WhatsappTemplateEditor
              key={tpl.id}
              template={tpl}
              providerMode={providerMode}
              canEdit={canEdit}
            />
          ))}
        </div>
      </section>

      {/* Fee Alerts Group (2) */}
      <section className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <CreditCard className="h-4 w-4 text-primary" aria-hidden="true" />
            <h2 className="text-base font-semibold text-foreground">Fee Defaulter Alerts</h2>
            <Badge variant="secondary" className="numeric">
              {feeTemplates.length}
            </Badge>
          </div>
          <p className="text-xs text-muted-foreground">
            Dispatched directly from Fees &amp; Payments Defaulters tables
          </p>
        </div>

        <div className="space-y-4">
          {feeTemplates.map((tpl) => (
            <WhatsappTemplateEditor
              key={tpl.id}
              template={tpl}
              providerMode={providerMode}
              canEdit={canEdit}
            />
          ))}
        </div>
      </section>
    </div>
  );
}
