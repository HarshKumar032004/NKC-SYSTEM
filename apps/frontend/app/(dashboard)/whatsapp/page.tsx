'use client';

import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import {
  FileText,
  FlaskConical,
  History,
  Send,
  ShieldCheck,
} from 'lucide-react';
import type { WhatsappLogsListResponseDto, WhatsappProviderMode } from '@nkc/shared-types';

import { apiClient } from '@/lib/api/client';
import { useAuthStore } from '@/store/auth-store';
import { Badge } from '@/components/ui/badge';
import { PageHeader } from '@/components/ui/page-header';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { SendAlertsTab } from './components/SendAlertsTab';
import { TemplatesTab } from './components/TemplatesTab';
import { DeliveryLogsTab } from './components/DeliveryLogsTab';

export default function WhatsappAlertsPage() {
  const activeBranchId = useAuthStore((s) => s.activeBranchId);
  const [activeTab, setActiveTab] = useState<'send' | 'templates' | 'logs'>('send');

  const { data: logsProbe } = useQuery<WhatsappLogsListResponseDto>({
    queryKey: ['whatsapp-logs', activeBranchId, 'probe'],
    queryFn: async () => {
      const res = await apiClient.get<WhatsappLogsListResponseDto>('/whatsapp/logs', {
        params: { branchId: activeBranchId, page: 1, limit: 1 },
      });
      return res.data;
    },
    enabled: Boolean(activeBranchId),
    staleTime: 60 * 1000,
  });

  const providerMode: WhatsappProviderMode = logsProbe?.providerMode ?? 'MOCK';

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title="WhatsApp Alerts"
        description="Dispatch high-volume parent notifications via Official Meta Cloud API + BullMQ queue, manage UTILITY templates, and audit delivery statuses."
      >
        <Badge
          variant={providerMode === 'CLOUD_API' ? 'success' : 'warning'}
          className="gap-1.5 px-2.5 py-1 text-xs uppercase"
        >
          {providerMode === 'CLOUD_API' ? (
            <>
              <ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" />
              Official Meta Cloud API
            </>
          ) : (
            <>
              <FlaskConical className="h-3.5 w-3.5" aria-hidden="true" />
              Mock Test Mode Active
            </>
          )}
        </Badge>
      </PageHeader>

      <Tabs
        value={activeTab}
        onValueChange={(v) => setActiveTab(v as 'send' | 'templates' | 'logs')}
        className="w-full space-y-4"
      >
        <TabsList className="grid w-full max-w-md grid-cols-3">
          <TabsTrigger value="send" className="gap-1.5">
            <Send className="h-3.5 w-3.5" aria-hidden="true" />
            Send Alerts
          </TabsTrigger>
          <TabsTrigger value="templates" className="gap-1.5">
            <FileText className="h-3.5 w-3.5" aria-hidden="true" />
            Templates
          </TabsTrigger>
          <TabsTrigger value="logs" className="gap-1.5">
            <History className="h-3.5 w-3.5" aria-hidden="true" />
            Delivery Logs
          </TabsTrigger>
        </TabsList>

        <TabsContent value="send">
          <SendAlertsTab onDispatched={() => setActiveTab('logs')} />
        </TabsContent>

        <TabsContent value="templates">
          <TemplatesTab providerMode={providerMode} />
        </TabsContent>

        <TabsContent value="logs">
          <DeliveryLogsTab />
        </TabsContent>
      </Tabs>
    </div>
  );
}
