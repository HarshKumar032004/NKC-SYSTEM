'use client';

import { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Activity,
  AlertTriangle,
  ArrowUpRight,
  Check,
  CheckCircle2,
  Copy,
  FlaskConical,
  IndianRupee,
  Loader2,
  MessageSquare,
  RefreshCw,
  Server,
  ShieldCheck,
  Webhook,
  XCircle,
} from 'lucide-react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { toast } from 'sonner';
import {
  WHATSAPP_META_GST_MULTIPLIER,
  WHATSAPP_META_UTILITY_BASE_INR,
  WHATSAPP_TEMPLATE_DEFAULTS,
  type WhatsappCategory,
  type WhatsappConnectionStatus,
  type WhatsappQualityRating,
  type WhatsappSettingsStatusResponse,
  type WhatsappSyncTemplatesResponse,
  type WhatsappTestConnectionResponse,
  type WhatsappUsageStatsResponse,
} from '@nkc/shared-types';

import { apiClient } from '@/lib/api/client';
import { getApiErrorMessage } from '@/lib/api-error';
import { useAuthStore } from '@/store/auth-store';
import { useTheme } from '@/components/theme/theme-provider';
import { Badge, type BadgeProps } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import { EmptyState } from '@/components/ui/empty-state';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Skeleton } from '@/components/ui/skeleton';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { cn } from '@/lib/utils';

const CATEGORY_LABEL_MAP = new Map<WhatsappCategory, string>(
  (
    Object.entries(WHATSAPP_TEMPLATE_DEFAULTS) as Array<
      [WhatsappCategory, (typeof WHATSAPP_TEMPLATE_DEFAULTS)[WhatsappCategory]]
    >
  ).map(([cat, def]) => [cat, def.label]),
);

const CONNECTION_BADGE_MAP = new Map<
  WhatsappConnectionStatus,
  { label: string; variant: BadgeProps['variant'] }
>([
  ['CONNECTED', { label: 'Connected', variant: 'success' }],
  ['MOCK_ACTIVE', { label: 'Mock Active', variant: 'info' }],
  ['MISCONFIGURED', { label: 'Misconfigured', variant: 'warning' }],
  ['ERROR', { label: 'Error', variant: 'error' }],
]);

const QUALITY_BADGE_MAP = new Map<
  WhatsappQualityRating,
  { label: string; variant: BadgeProps['variant'] }
>([
  ['GREEN', { label: 'GREEN (High Quality)', variant: 'success' }],
  ['YELLOW', { label: 'YELLOW (Medium Quality)', variant: 'warning' }],
  ['RED', { label: 'RED (Low Quality)', variant: 'error' }],
  ['UNKNOWN', { label: 'UNKNOWN', variant: 'outline' }],
]);

function formatTierLabel(tier?: string): string {
  if (!tier) return '—';
  switch (tier.toUpperCase()) {
    case 'TIER_250':
      return '250 / 24h';
    case 'TIER_1K':
      return '1K / 24h';
    case 'TIER_10K':
      return '10K / 24h';
    case 'TIER_100K':
      return '100K / 24h';
    case 'TIER_UNLIMITED':
      return 'Unlimited';
    default:
      return tier;
  }
}

function getCurrentIstMonth(): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date()).slice(0, 7);
}

function buildRecentMonthOptions(currentMonth: string, count = 6): Array<{ value: string; label: string }> {
  const [yStr, mStr] = currentMonth.split('-');
  const baseYear = Number(yStr) || new Date().getFullYear();
  const baseMonth = (Number(mStr) || 1) - 1;
  const options: Array<{ value: string; label: string }> = [];

  for (let i = 0; i < count; i += 1) {
    const dt = new Date(Date.UTC(baseYear, baseMonth - i, 1));
    const value = `${dt.getUTCFullYear()}-${String(dt.getUTCMonth() + 1).padStart(2, '0')}`;
    const label = dt.toLocaleDateString('en-IN', {
      month: 'long',
      year: 'numeric',
      timeZone: 'UTC',
    });
    options.push({
      value,
      label: i === 0 ? `${label} (Current)` : label,
    });
  }
  return options;
}

function formatIstTimestamp(iso?: string | null): string {
  if (!iso) return 'No events recorded yet';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return 'No events recorded yet';
  return d.toLocaleString('en-IN', {
    timeZone: 'Asia/Kolkata',
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function formatInrAmount(amount: number): string {
  const safe = Number.isFinite(amount) ? amount : 0;
  return `₹${safe.toLocaleString('en-IN', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

interface DailyTooltipItem {
  payload?: {
    date?: string;
    sent?: number;
    delivered?: number;
    failed?: number;
  };
}

function DailyUsageTooltip({
  active,
  payload,
}: {
  active?: boolean;
  payload?: ReadonlyArray<DailyTooltipItem>;
}) {
  if (!active || !payload?.length) return null;
  const row = payload.at(0)?.payload;
  if (!row) return null;

  return (
    <div className="rounded-xl border border-border bg-popover px-3.5 py-2.5 text-xs text-popover-foreground shadow-md">
      <p className="font-semibold text-foreground">{row.date}</p>
      <div className="mt-1 space-y-0.5">
        <p className="numeric text-primary font-medium">Sent: {row.sent ?? 0}</p>
        <p className="numeric text-emerald-700 dark:text-emerald-300 font-medium">
          Delivered / Read: {row.delivered ?? 0}
        </p>
        <p className="numeric text-rose-700 dark:text-rose-300 font-medium">
          Failed: {row.failed ?? 0}
        </p>
      </div>
    </div>
  );
}

export function WhatsappSettingsTab() {
  const activeBranchId = useAuthStore((s) => s.activeBranchId);
  const queryClient = useQueryClient();
  const { resolvedTheme, mounted } = useTheme();
  const isDark = mounted && resolvedTheme === 'dark';

  const currentMonth = useMemo(() => getCurrentIstMonth(), []);
  const monthOptions = useMemo(() => buildRecentMonthOptions(currentMonth, 6), [currentMonth]);
  const [selectedMonth, setSelectedMonth] = useState<string>(currentMonth);
  const [copiedWebhook, setCopiedWebhook] = useState(false);
  const [originUrl, setOriginUrl] = useState('');

  useEffect(() => {
    if (typeof window !== 'undefined') {
      setOriginUrl(window.location.origin);
    }
  }, []);

  const {
    data: statusData,
    isLoading: statusLoading,
    isError: statusError,
    error: statusErrorObj,
    refetch: refetchStatus,
  } = useQuery<WhatsappSettingsStatusResponse>({
    queryKey: ['whatsapp-settings-status', activeBranchId],
    queryFn: async () => {
      const res = await apiClient.get<WhatsappSettingsStatusResponse>('/whatsapp/settings/status', {
        params: { branchId: activeBranchId, refresh: false },
      });
      return res.data;
    },
    enabled: Boolean(activeBranchId),
    staleTime: 60 * 1000,
  });

  const {
    data: usageData,
    isLoading: usageLoading,
    isFetching: usageFetching,
    isError: usageError,
    refetch: refetchUsage,
  } = useQuery<WhatsappUsageStatsResponse>({
    queryKey: ['whatsapp-settings-usage', activeBranchId, selectedMonth],
    queryFn: async () => {
      const res = await apiClient.get<WhatsappUsageStatsResponse>('/whatsapp/settings/usage', {
        params: { branchId: activeBranchId, month: selectedMonth },
      });
      return res.data;
    },
    enabled: Boolean(activeBranchId),
    staleTime: 30 * 1000,
  });

  const testConnectionMutation = useMutation<WhatsappTestConnectionResponse, unknown, void>({
    mutationFn: async () => {
      const res = await apiClient.post<WhatsappTestConnectionResponse>(
        '/whatsapp/settings/test-connection',
        {},
        { params: { branchId: activeBranchId } },
      );
      return res.data;
    },
    onSuccess: (res) => {
      void queryClient.invalidateQueries({ queryKey: ['whatsapp-settings-status'] });
      if (res.ok) {
        toast.success(
          res.providerMode === 'MOCK'
            ? `Mock WhatsApp sandbox active (${res.latencyMs}ms)`
            : `Meta Cloud API connected (${res.latencyMs}ms)`,
        );
      } else {
        toast.error(res.error || res.connection.errorMessage || 'Meta connection check failed.');
      }
    },
    onError: (err) => {
      toast.error(getApiErrorMessage(err, 'Failed to test WhatsApp Cloud API connection.'));
    },
  });

  const syncTemplatesMutation = useMutation<WhatsappSyncTemplatesResponse, unknown, void>({
    mutationFn: async () => {
      const res = await apiClient.post<WhatsappSyncTemplatesResponse>(
        '/whatsapp/settings/sync-templates',
        {},
        { params: { branchId: activeBranchId } },
      );
      return res.data;
    },
    onSuccess: (res) => {
      void queryClient.invalidateQueries({ queryKey: ['whatsapp-settings-status'] });
      void queryClient.invalidateQueries({ queryKey: ['whatsapp-templates'] });
      if (res.ok) {
        toast.success(res.message);
      } else {
        toast.error(res.message || 'Unable to sync templates from Meta.');
      }
    },
    onError: (err) => {
      toast.error(getApiErrorMessage(err, 'Failed to sync WhatsApp templates from Meta.'));
    },
  });

  const webhookCallbackPath = statusData?.webhook.callbackPath ?? '/api/v1/whatsapp/webhook';
  const fullWebhookUrl = originUrl ? `${originUrl}${webhookCallbackPath}` : webhookCallbackPath;

  const handleCopyWebhookUrl = async () => {
    try {
      await navigator.clipboard.writeText(fullWebhookUrl);
      setCopiedWebhook(true);
      setTimeout(() => setCopiedWebhook(false), 2000);
      toast.success('Webhook callback URL copied to clipboard.');
    } catch {
      toast.error('Clipboard access denied.');
    }
  };

  const chartSeries = useMemo(() => {
    if (!usageData?.dailySeries) return [];
    return usageData.dailySeries.map((point) => ({
      ...point,
      dayLabel: point.date.slice(8, 10),
    }));
  }, [usageData]);

  const chartPalette = isDark
    ? {
        sent: '#38BDF8',
        delivered: '#14B8A6',
        failed: '#FB7185',
        grid: '#272B2F',
        tick: '#A8A29E',
      }
    : {
        sent: '#0284C7',
        delivered: '#0F766E',
        failed: '#E11D48',
        grid: '#E7E5E0',
        tick: '#64605A',
      };

  const gstRatePerMessage = WHATSAPP_META_UTILITY_BASE_INR * WHATSAPP_META_GST_MULTIPLIER;

  if (statusLoading && !statusData) {
    return (
      <div className="space-y-6">
        <Skeleton className="h-20 w-full rounded-xl" />
        <div className="grid gap-4 lg:grid-cols-12">
          <Skeleton className="h-60 rounded-xl lg:col-span-7" />
          <Skeleton className="h-60 rounded-xl lg:col-span-5" />
        </div>
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
          <Skeleton className="h-28 rounded-xl" />
          <Skeleton className="h-28 rounded-xl" />
          <Skeleton className="h-28 rounded-xl" />
          <Skeleton className="h-28 rounded-xl" />
        </div>
      </div>
    );
  }

  if (statusError || !statusData) {
    return (
      <Card>
        <CardContent className="py-10">
          <EmptyState
            type="error"
            title="Unable to load WhatsApp API diagnostics"
            description={getApiErrorMessage(
              statusErrorObj,
              'Ensure you are signed in as Super Admin or Branch Admin and retry.',
            )}
            retry={() => void refetchStatus()}
          />
        </CardContent>
      </Card>
    );
  }

  const connectionBadge = CONNECTION_BADGE_MAP.get(statusData.connection.status) ?? {
    label: statusData.connection.status,
    variant: 'default' as const,
  };
  const qualityBadge = statusData.connection.qualityRating
    ? QUALITY_BADGE_MAP.get(statusData.connection.qualityRating)
    : undefined;

  const envItems: Array<{ key: string; label: string; ok: boolean }> = [
    { key: 'accessToken', label: 'WHATSAPP_ACCESS_TOKEN', ok: statusData.envChecklist.accessToken },
    {
      key: 'phoneNumberId',
      label: 'WHATSAPP_PHONE_NUMBER_ID',
      ok: statusData.envChecklist.phoneNumberId,
    },
    { key: 'wabaId', label: 'WHATSAPP_WABA_ID', ok: statusData.envChecklist.wabaId },
    { key: 'appSecret', label: 'WHATSAPP_APP_SECRET', ok: statusData.envChecklist.appSecret },
    { key: 'verifyToken', label: 'WHATSAPP_VERIFY_TOKEN', ok: statusData.envChecklist.verifyToken },
  ];

  const totals = usageData?.totals;

  return (
    <div className="space-y-6">
      {/* 1. Header Status Strip & Quick Actions */}
      <Card>
        <CardContent className="flex flex-col gap-4 pt-6 sm:flex-row sm:items-center sm:justify-between">
          <div className="space-y-1.5">
            <div className="flex flex-wrap items-center gap-2">
              <Badge
                variant={statusData.providerMode === 'CLOUD_API' ? 'success' : 'warning'}
                className="gap-1.5 px-2.5 py-1 text-xs uppercase"
              >
                {statusData.providerMode === 'CLOUD_API' ? (
                  <>
                    <ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" />
                    Official Meta Cloud API
                  </>
                ) : (
                  <>
                    <FlaskConical className="h-3.5 w-3.5" aria-hidden="true" />
                    Mock Test Mode
                  </>
                )}
              </Badge>
              <Badge variant={connectionBadge.variant} showDot>
                {connectionBadge.label}
              </Badge>
              <span className="numeric text-xs text-muted-foreground">
                Checked {formatIstTimestamp(statusData.connection.lastCheckedAt)}
              </span>
            </div>
            <p className="text-sm text-muted-foreground">
              Monitor WhatsApp Cloud API health, webhook callbacks, BullMQ throughput, and monthly Meta utility usage.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <Button
              variant="outline"
              size="sm"
              onClick={() => testConnectionMutation.mutate()}
              disabled={testConnectionMutation.isPending}
            >
              {testConnectionMutation.isPending ? (
                <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" aria-hidden="true" />
              ) : (
                <Activity className="mr-1.5 h-3.5 w-3.5" aria-hidden="true" />
              )}
              Test Connection
            </Button>
            <Button
              size="sm"
              onClick={() => syncTemplatesMutation.mutate()}
              disabled={syncTemplatesMutation.isPending}
            >
              {syncTemplatesMutation.isPending ? (
                <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" aria-hidden="true" />
              ) : (
                <RefreshCw className="mr-1.5 h-3.5 w-3.5" aria-hidden="true" />
              )}
              Sync Templates from Meta
            </Button>
          </div>
        </CardContent>
      </Card>

      {/* 2. API Account Health & Server Env Checklist */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        <Card className="lg:col-span-7">
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-base">
              <MessageSquare className="h-4 w-4 text-primary" aria-hidden="true" />
              Meta Business Account &amp; Health
            </CardTitle>
            <CardDescription>
              Sender identity, Graph API v21.0 health tier, and masked Cloud API identifiers.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            {statusData.connection.errorMessage ? (
              <div className="flex items-start gap-2.5 rounded-xl border border-rose-500/25 bg-rose-500/10 p-3 text-xs text-rose-800 dark:text-rose-200">
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                <span>{statusData.connection.errorMessage}</span>
              </div>
            ) : null}

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div className="rounded-xl border border-border bg-muted/35 p-3">
                <p className="text-[11px] font-medium uppercase tracking-wide text-muted-foreground">
                  Verified Business Name
                </p>
                <p className="mt-1 truncate text-sm font-semibold text-foreground">
                  {statusData.connection.verifiedBusinessName || '—'}
                </p>
              </div>
              <div className="rounded-xl border border-border bg-muted/35 p-3">
                <p className="text-[11px] font-medium uppercase tracking-wide text-muted-foreground">
                  Display Phone Number
                </p>
                <p className="numeric mt-1 font-mono text-sm font-semibold text-foreground">
                  {statusData.connection.displayPhoneNumber || '—'}
                </p>
              </div>
              <div className="rounded-xl border border-border bg-muted/35 p-3">
                <p className="text-[11px] font-medium uppercase tracking-wide text-muted-foreground">
                  Phone Number ID
                </p>
                <p className="numeric mt-1 font-mono text-sm font-semibold text-foreground">
                  {statusData.connection.maskedPhoneNumberId || 'Not configured'}
                </p>
              </div>
              <div className="rounded-xl border border-border bg-muted/35 p-3">
                <p className="text-[11px] font-medium uppercase tracking-wide text-muted-foreground">
                  WABA ID
                </p>
                <p className="numeric mt-1 font-mono text-sm font-semibold text-foreground">
                  {statusData.connection.maskedWabaId || 'Not configured'}
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border bg-card px-3.5 py-2.5 text-xs">
              <div className="flex items-center gap-2">
                <span className="font-medium text-muted-foreground">Quality Rating:</span>
                {qualityBadge ? (
                  <Badge variant={qualityBadge.variant} showDot>
                    {qualityBadge.label}
                  </Badge>
                ) : (
                  <span className="text-muted-foreground">—</span>
                )}
              </div>
              <div className="flex items-center gap-2">
                <span className="font-medium text-muted-foreground">Daily Tier:</span>
                <Badge variant="outline" className="numeric font-mono">
                  {formatTierLabel(statusData.connection.messagingLimitTier)}
                </Badge>
              </div>
            </div>
          </CardContent>
        </Card>

        <Card className="lg:col-span-5">
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-base">
              <Server className="h-4 w-4 text-primary" aria-hidden="true" />
              Server Config Checklist
            </CardTitle>
            <CardDescription>
              Backend environment readiness for Meta Cloud API dispatch and webhook verification.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-2.5">
            {envItems.map((item) => (
              <div
                key={item.key}
                className="flex items-center justify-between gap-2 rounded-lg border border-border bg-muted/30 px-3 py-2 text-xs"
              >
                <span className="font-mono font-medium text-foreground">{item.label}</span>
                {item.ok ? (
                  <span className="inline-flex items-center gap-1 font-semibold text-emerald-700 dark:text-emerald-300">
                    <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                    Configured
                  </span>
                ) : (
                  <span className="inline-flex items-center gap-1 font-semibold text-rose-700 dark:text-rose-300">
                    <XCircle className="h-3.5 w-3.5" aria-hidden="true" />
                    Missing
                  </span>
                )}
              </div>
            ))}
            <p className="pt-1 text-[11px] text-muted-foreground">
              Secret tokens stay strictly on the server and are never exposed in API payloads.
            </p>
          </CardContent>
        </Card>
      </div>

      {/* 3. Monthly Usage & Estimated Cost Analytics */}
      <div className="space-y-4">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h3 className="text-base font-semibold text-foreground">
              Monthly Usage &amp; Estimated Meta Spend
            </h3>
            <p className="text-xs text-muted-foreground">
              Branch-scoped message volume, delivery efficiency, and estimated Meta Utility spend (IST).
            </p>
          </div>
          <div className="flex items-center gap-2">
            <Select value={selectedMonth} onValueChange={setSelectedMonth}>
              <SelectTrigger className="w-56" aria-label="Select usage month">
                <SelectValue placeholder="Select month" />
              </SelectTrigger>
              <SelectContent>
                {monthOptions.map((opt) => (
                  <SelectItem key={opt.value} value={opt.value}>
                    {opt.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <Button
              variant="outline"
              size="sm"
              onClick={() => void refetchUsage()}
              disabled={usageFetching}
              aria-label="Refresh usage analytics"
            >
              <RefreshCw
                className={cn('h-3.5 w-3.5', usageFetching && 'animate-spin')}
                aria-hidden="true"
              />
            </Button>
          </div>
        </div>

        {usageLoading && !usageData ? (
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
            <Skeleton className="h-28 rounded-xl" />
            <Skeleton className="h-28 rounded-xl" />
            <Skeleton className="h-28 rounded-xl" />
            <Skeleton className="h-28 rounded-xl" />
          </div>
        ) : usageError || !totals ? (
          <Card>
            <CardContent className="py-8">
              <EmptyState
                type="error"
                title="Unable to load WhatsApp usage stats"
                description="Try refreshing the monthly metrics or switching months."
                retry={() => void refetchUsage()}
              />
            </CardContent>
          </Card>
        ) : (
          <>
            {/* 4 KPI Cards */}
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
              <Card>
                <CardContent className="pt-5">
                  <p className="text-xs font-medium text-muted-foreground">Sent Today</p>
                  <p className="numeric mt-2 text-2xl font-bold text-foreground">
                    {totals.todaySent.toLocaleString('en-IN')}
                  </p>
                  <p className="mt-1 text-[11px] text-muted-foreground">
                    Dispatched messages today (IST)
                  </p>
                </CardContent>
              </Card>

              <Card>
                <CardContent className="pt-5">
                  <p className="text-xs font-medium text-muted-foreground">Sent This Month</p>
                  <p className="numeric mt-2 text-2xl font-bold text-foreground">
                    {totals.monthTotal.toLocaleString('en-IN')}
                  </p>
                  <p className="numeric mt-1 text-[11px] text-muted-foreground">
                    {totals.queued} queued · {totals.sent} sent · {totals.delivered + totals.read} delivered
                  </p>
                </CardContent>
              </Card>

              <Card>
                <CardContent className="pt-5">
                  <p className="text-xs font-medium text-muted-foreground">Delivery / Read Rate</p>
                  <p className="numeric mt-2 text-2xl font-bold text-emerald-700 dark:text-emerald-300">
                    {totals.deliveryRatePercent.toFixed(1)}%
                  </p>
                  <p className="numeric mt-1 text-[11px] text-muted-foreground">
                    Read rate: {totals.readRatePercent.toFixed(1)}% ({totals.read} read)
                  </p>
                </CardContent>
              </Card>

              <Link
                href="/whatsapp?tab=logs&status=FAILED"
                className="group block rounded-xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                <Card className="h-full transition-colors group-hover:border-rose-500/45 group-hover:bg-rose-500/5">
                  <CardContent className="pt-5">
                    <div className="flex items-center justify-between gap-2">
                      <p className="text-xs font-medium text-muted-foreground">Failed Messages</p>
                      <ArrowUpRight
                        className="h-3.5 w-3.5 text-muted-foreground transition-transform group-hover:-translate-y-0.5 group-hover:translate-x-0.5 group-hover:text-rose-600"
                        aria-hidden="true"
                      />
                    </div>
                    <p
                      className={cn(
                        'numeric mt-2 text-2xl font-bold',
                        totals.failed > 0
                          ? 'text-rose-700 dark:text-rose-300'
                          : 'text-foreground',
                      )}
                    >
                      {totals.failed.toLocaleString('en-IN')}
                    </p>
                    <p className="mt-1 text-[11px] text-muted-foreground">
                      Click to inspect &amp; retry failed logs
                    </p>
                  </CardContent>
                </Card>
              </Link>
            </div>

            {/* Estimated Meta Spend Card */}
            <Card>
              <CardContent className="flex flex-col gap-4 pt-5 md:flex-row md:items-center md:justify-between">
                <div className="space-y-1">
                  <div className="flex items-center gap-2">
                    <IndianRupee className="h-4 w-4 text-primary" aria-hidden="true" />
                    <span className="text-sm font-semibold text-foreground">
                      Estimated Meta Utility Spend ({usageData.period.month})
                    </span>
                  </div>
                  <p className="text-xs text-muted-foreground">
                    Estimate uses India Meta Utility rate (₹{WHATSAPP_META_UTILITY_BASE_INR.toFixed(2)} + 18% GST ={' '}
                    <span className="numeric font-mono">₹{gstRatePerMessage.toFixed(4)}</span>/message).
                    Official invoices are settled directly in Meta Business Manager.
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-4">
                  <div className="rounded-xl border border-border bg-muted/35 px-4 py-2.5">
                    <p className="text-[11px] font-medium uppercase tracking-wide text-muted-foreground">
                      Actual Cloud Spend
                    </p>
                    <p className="numeric mt-0.5 text-lg font-bold text-foreground">
                      {formatInrAmount(totals.actualEstimatedCostInr)}
                    </p>
                  </div>
                  <div className="rounded-xl border border-primary/25 bg-primary-subtle/50 px-4 py-2.5">
                    <p className="text-[11px] font-medium uppercase tracking-wide text-primary">
                      Projected Cloud Spend
                    </p>
                    <p className="numeric mt-0.5 text-lg font-bold text-primary">
                      {formatInrAmount(totals.projectedCloudCostInr)}
                    </p>
                  </div>
                </div>
              </CardContent>
            </Card>

            {/* Category Breakdown + Daily Volume Chart */}
            <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
              <Card className="lg:col-span-5">
                <CardHeader>
                  <CardTitle className="text-base">Category Breakdown</CardTitle>
                  <CardDescription>
                    Monthly dispatches across all 6 academic &amp; fee alert categories.
                  </CardDescription>
                </CardHeader>
                <CardContent>
                  <div className="overflow-x-auto">
                    <Table>
                      <TableHeader>
                        <TableRow>
                          <TableHead>Category</TableHead>
                          <TableHead className="text-right">Total</TableHead>
                          <TableHead className="text-right">Delivered</TableHead>
                          <TableHead className="text-right">Failed</TableHead>
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {usageData.byCategory.map((row) => (
                          <TableRow key={row.category}>
                            <TableCell className="text-xs font-medium text-foreground">
                              {CATEGORY_LABEL_MAP.get(row.category) ?? row.category}
                            </TableCell>
                            <TableCell className="numeric text-right font-mono text-xs font-semibold">
                              {row.total}
                            </TableCell>
                            <TableCell className="numeric text-right font-mono text-xs text-emerald-700 dark:text-emerald-300">
                              {row.delivered}
                            </TableCell>
                            <TableCell className="numeric text-right font-mono text-xs text-rose-700 dark:text-rose-300">
                              {row.failed}
                            </TableCell>
                          </TableRow>
                        ))}
                      </TableBody>
                    </Table>
                  </div>
                </CardContent>
              </Card>

              <Card className="lg:col-span-7">
                <CardHeader>
                  <CardTitle className="text-base">Daily Message Volume</CardTitle>
                  <CardDescription>
                    Daily sent, delivered/read, and failed messages for {usageData.period.month}.
                  </CardDescription>
                </CardHeader>
                <CardContent>
                  {chartSeries.length === 0 ? (
                    <div className="py-12 text-center text-sm text-muted-foreground">
                      No calendar days available to plot for {usageData.period.month}.
                    </div>
                  ) : (
                    <div className="h-72 w-full">
                      <ResponsiveContainer width="100%" height="100%">
                        <BarChart
                          data={chartSeries}
                          margin={{ top: 8, right: 12, left: -12, bottom: 0 }}
                        >
                          <CartesianGrid
                            strokeDasharray="3 3"
                            stroke={chartPalette.grid}
                            vertical={false}
                          />
                          <XAxis
                            dataKey="dayLabel"
                            tick={{ fill: chartPalette.tick, fontSize: 11 }}
                            tickLine={false}
                            axisLine={false}
                          />
                          <YAxis
                            allowDecimals={false}
                            tick={{ fill: chartPalette.tick, fontSize: 11 }}
                            tickLine={false}
                            axisLine={false}
                          />
                          <Tooltip
                            content={(tooltipProps) => (
                              <DailyUsageTooltip
                                active={tooltipProps.active}
                                payload={tooltipProps.payload as ReadonlyArray<DailyTooltipItem>}
                              />
                            )}
                          />
                          <Legend wrapperStyle={{ fontSize: 12 }} />
                          <Bar
                            dataKey="sent"
                            name="Sent"
                            fill={chartPalette.sent}
                            radius={[4, 4, 0, 0]}
                          />
                          <Bar
                            dataKey="delivered"
                            name="Delivered / Read"
                            fill={chartPalette.delivered}
                            radius={[4, 4, 0, 0]}
                          />
                          <Bar
                            dataKey="failed"
                            name="Failed"
                            fill={chartPalette.failed}
                            radius={[4, 4, 0, 0]}
                          />
                        </BarChart>
                      </ResponsiveContainer>
                    </div>
                  )}
                </CardContent>
              </Card>
            </div>
          </>
        )}
      </div>

      {/* 4. Webhook, Queue & Template Health Row */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-base">
              <Webhook className="h-4 w-4 text-primary" aria-hidden="true" />
              Webhook Diagnostics
            </CardTitle>
            <CardDescription>
              Configure this callback URL in Meta App Dashboard → WhatsApp → Configuration.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-3 text-xs">
            <div className="flex items-center gap-2 rounded-lg border border-border bg-muted/40 p-2">
              <code className="min-w-0 flex-1 truncate font-mono text-[11px] text-foreground">
                {fullWebhookUrl}
              </code>
              <Button
                variant="outline"
                size="sm"
                className="h-7 shrink-0 px-2"
                onClick={() => void handleCopyWebhookUrl()}
                aria-label="Copy webhook callback URL"
              >
                {copiedWebhook ? (
                  <Check className="h-3.5 w-3.5 text-emerald-600" aria-hidden="true" />
                ) : (
                  <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                )}
              </Button>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <Badge variant={statusData.webhook.verifyTokenConfigured ? 'success' : 'warning'}>
                Verify Token: {statusData.webhook.verifyTokenConfigured ? 'Set' : 'Missing'}
              </Badge>
              <Badge variant={statusData.webhook.signatureCheckEnabled ? 'success' : 'warning'}>
                HMAC Check: {statusData.webhook.signatureCheckEnabled ? 'Enabled' : 'Disabled'}
              </Badge>
            </div>

            <div className="rounded-lg border border-border bg-muted/25 px-3 py-2">
              <p className="text-[11px] text-muted-foreground">Last Event Received</p>
              <p className="numeric mt-0.5 font-medium text-foreground">
                {formatIstTimestamp(statusData.webhook.lastWebhookReceivedAt)}
              </p>
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="flex items-center justify-between gap-2 text-base">
              <span>BullMQ Dispatch Queue</span>
              <Badge variant="outline" className="numeric font-mono">
                {statusData.queue.rateLimitPerSec} msgs/sec
              </Badge>
            </CardTitle>
            <CardDescription>
              Live job counters for <code className="font-mono">{statusData.queue.name}</code>.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <div className="grid grid-cols-2 gap-2.5 text-xs">
              <div className="rounded-lg border border-border bg-muted/35 p-2.5">
                <p className="text-[11px] text-muted-foreground">Waiting</p>
                <p className="numeric mt-0.5 font-mono text-base font-bold text-foreground">
                  {statusData.queue.waiting}
                </p>
              </div>
              <div className="rounded-lg border border-border bg-muted/35 p-2.5">
                <p className="text-[11px] text-muted-foreground">Active</p>
                <p className="numeric mt-0.5 font-mono text-base font-bold text-primary">
                  {statusData.queue.active}
                </p>
              </div>
              <div className="rounded-lg border border-border bg-muted/35 p-2.5">
                <p className="text-[11px] text-muted-foreground">Completed</p>
                <p className="numeric mt-0.5 font-mono text-base font-bold text-emerald-700 dark:text-emerald-300">
                  {statusData.queue.completed}
                </p>
              </div>
              <div className="rounded-lg border border-border bg-muted/35 p-2.5">
                <p className="text-[11px] text-muted-foreground">Failed</p>
                <p className="numeric mt-0.5 font-mono text-base font-bold text-rose-700 dark:text-rose-300">
                  {statusData.queue.failed}
                </p>
              </div>
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="text-base">Templates Health</CardTitle>
            <CardDescription>
              Approval summary across all {statusData.templateSummary.total} branch WhatsApp categories.
            </CardDescription>
          </CardHeader>
          <CardContent className="flex flex-col justify-between gap-4">
            <div className="flex flex-wrap items-center gap-2">
              <Badge variant="success" showDot>
                Approved: {statusData.templateSummary.approved}
              </Badge>
              <Badge variant="pending" showDot>
                Pending: {statusData.templateSummary.pending}
              </Badge>
              <Badge variant="error" showDot>
                Rejected: {statusData.templateSummary.rejected}
              </Badge>
              <Badge variant="inactive" showDot>
                Draft: {statusData.templateSummary.draft}
              </Badge>
            </div>

            <Button variant="outline" size="sm" asChild className="w-full justify-between">
              <Link href="/whatsapp?tab=templates">
                <span>Manage Templates</span>
                <ArrowUpRight className="h-3.5 w-3.5" aria-hidden="true" />
              </Link>
            </Button>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
