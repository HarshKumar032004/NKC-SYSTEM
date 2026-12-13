'use client';

import { useEffect, useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  AlertTriangle,
  CheckCheck,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  FlaskConical,
  Loader2,
  MessageSquare,
  Send,
  ShieldCheck,
  Users,
  XCircle,
} from 'lucide-react';
import { toast } from 'sonner';
import {
  WHATSAPP_TEMPLATE_DEFAULTS,
  type WhatsappCategory,
  type WhatsappDispatchContext,
  type WhatsappDispatchResponseDto,
  type WhatsappPreviewResponseDto,
} from '@nkc/shared-types';

import { apiClient } from '@/lib/api/client';
import { getApiErrorMessage } from '@/lib/api-error';
import { useAuthStore } from '@/store/auth-store';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Skeleton } from '@/components/ui/skeleton';

interface WhatsappPreviewModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  category: WhatsappCategory;
  studentIds: string[];
  context?: WhatsappDispatchContext;
  title?: string;
  onDispatched?: (response: WhatsappDispatchResponseDto) => void;
}

const TEMPLATE_DEFAULTS_MAP = new Map<
  WhatsappCategory,
  (typeof WHATSAPP_TEMPLATE_DEFAULTS)[WhatsappCategory]
>(Object.entries(WHATSAPP_TEMPLATE_DEFAULTS) as Array<[WhatsappCategory, (typeof WHATSAPP_TEMPLATE_DEFAULTS)[WhatsappCategory]]>);

function createIdempotencyKey(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `wa_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
}

function formatDisplayPhone(digits: string): string {
  if (digits.length === 12 && digits.startsWith('91')) {
    return `+91 ${digits.slice(2, 7)} ${digits.slice(7)}`;
  }
  return `+${digits}`;
}

export function WhatsappPreviewModal({
  open,
  onOpenChange,
  category,
  studentIds,
  context,
  title,
  onDispatched,
}: WhatsappPreviewModalProps) {
  const activeBranchId = useAuthStore((s) => s.activeBranchId);
  const queryClient = useQueryClient();

  const [idempotencyKey, setIdempotencyKey] = useState<string>(() => createIdempotencyKey());
  const [showSkippedList, setShowSkippedList] = useState(false);
  const [recipientIndex, setRecipientIndex] = useState(0);

  useEffect(() => {
    if (open) {
      setIdempotencyKey(createIdempotencyKey());
      setShowSkippedList(false);
      setRecipientIndex(0);
    }
  }, [open, category, studentIds.length]);

  const contextKey = useMemo(() => JSON.stringify(context ?? {}), [context]);
  const studentKey = useMemo(() => studentIds.join(','), [studentIds]);

  const {
    data: preview,
    isLoading,
    isError,
    error,
    refetch,
  } = useQuery<WhatsappPreviewResponseDto>({
    queryKey: ['whatsapp-preview', activeBranchId, category, studentKey, contextKey],
    queryFn: async () => {
      const res = await apiClient.post<WhatsappPreviewResponseDto>('/whatsapp/preview', {
        category,
        studentIds,
        ...(context ? { context } : {}),
      });
      return res.data;
    },
    enabled: Boolean(open && activeBranchId && studentIds.length > 0),
    staleTime: 0,
    retry: false,
  });

  const dispatchMutation = useMutation<WhatsappDispatchResponseDto, unknown>({
    mutationFn: async () => {
      const res = await apiClient.post<WhatsappDispatchResponseDto>('/whatsapp/dispatch', {
        category,
        studentIds,
        ...(context ? { context } : {}),
        idempotencyKey,
      });
      return res.data;
    },
    onSuccess: (data) => {
      void queryClient.invalidateQueries({ queryKey: ['whatsapp-logs'] });
      const modeTag = data.providerMode === 'MOCK' ? 'Mock Mode: ' : '';
      const skippedPart =
        data.skippedCount > 0 ? ` (${data.skippedCount} skipped without valid phone/data)` : '';
      toast.success(
        `${modeTag}Queued ${data.queuedCount} WhatsApp alert${data.queuedCount === 1 ? '' : 's'}${skippedPart}.`,
      );
      onDispatched?.(data);
      onOpenChange(false);
    },
    onError: (err) => {
      toast.error(getApiErrorMessage(err, 'Failed to queue WhatsApp alerts.'));
    },
  });

  const categoryMeta = TEMPLATE_DEFAULTS_MAP.get(category) ?? WHATSAPP_TEMPLATE_DEFAULTS.ABSENT;
  const validList = preview?.validRecipients ?? [];
  const activeRecipient =
    validList.at(Math.min(recipientIndex, Math.max(0, validList.length - 1))) ?? null;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-2xl">
        <DialogHeader>
          <div className="flex flex-wrap items-center gap-2">
            <DialogTitle className="flex items-center gap-2">
              <MessageSquare className="h-5 w-5 text-emerald-600 dark:text-emerald-400" aria-hidden="true" />
              {title || `Confirm ${categoryMeta.label}`}
            </DialogTitle>
            {preview && (
              <Badge
                variant={preview.providerMode === 'CLOUD_API' ? 'success' : 'warning'}
                className="gap-1 uppercase"
              >
                {preview.providerMode === 'CLOUD_API' ? (
                  <>
                    <ShieldCheck className="h-3 w-3" aria-hidden="true" />
                    Official Meta API
                  </>
                ) : (
                  <>
                    <FlaskConical className="h-3 w-3" aria-hidden="true" />
                    Mock Test Mode
                  </>
                )}
              </Badge>
            )}
          </div>
          <DialogDescription>
            Review validated parent phone numbers, skipped students, and rendered WhatsApp message before queueing bulk dispatch.
          </DialogDescription>
        </DialogHeader>

        {isLoading ? (
          <div className="space-y-4 py-2">
            <div className="grid grid-cols-3 gap-3">
              <Skeleton className="h-16 rounded-lg" />
              <Skeleton className="h-16 rounded-lg" />
              <Skeleton className="h-16 rounded-lg" />
            </div>
            <Skeleton className="h-36 rounded-xl" />
          </div>
        ) : isError ? (
          <div className="rounded-xl border border-rose-500/30 bg-rose-500/10 p-4 text-sm text-rose-800 dark:text-rose-200">
            <div className="flex items-start gap-2.5">
              <XCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
              <div className="space-y-2">
                <p className="font-medium">Unable to prepare WhatsApp preview</p>
                <p className="text-xs opacity-90">
                  {getApiErrorMessage(error, 'Please verify the selected students and template.')}
                </p>
                <Button type="button" size="sm" variant="outline" onClick={() => void refetch()}>
                  Retry Preview
                </Button>
              </div>
            </div>
          </div>
        ) : preview ? (
          <div className="space-y-4">
            {/* KPI Counters */}
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <div className="rounded-lg border border-border bg-muted/40 p-3">
                <div className="flex items-center justify-between text-xs font-medium text-muted-foreground">
                  <span>Selected Students</span>
                  <Users className="h-3.5 w-3.5" aria-hidden="true" />
                </div>
                <div className="numeric mt-1 text-xl font-bold text-foreground">
                  {preview.totalSelected}
                </div>
              </div>

              <div className="rounded-lg border border-emerald-500/25 bg-emerald-500/10 p-3">
                <div className="text-xs font-medium text-emerald-800 dark:text-emerald-300">
                  Ready to Send
                </div>
                <div className="numeric mt-1 text-xl font-bold text-emerald-700 dark:text-emerald-300">
                  {preview.validCount}
                </div>
              </div>

              <div
                className={
                  preview.skippedCount > 0
                    ? 'rounded-lg border border-amber-500/30 bg-amber-500/10 p-3'
                    : 'rounded-lg border border-border bg-muted/40 p-3'
                }
              >
                <div
                  className={
                    preview.skippedCount > 0
                      ? 'text-xs font-medium text-amber-800 dark:text-amber-300'
                      : 'text-xs font-medium text-muted-foreground'
                  }
                >
                  Skipped (No Phone / Ineligible)
                </div>
                <div
                  className={
                    preview.skippedCount > 0
                      ? 'numeric mt-1 text-xl font-bold text-amber-700 dark:text-amber-300'
                      : 'numeric mt-1 text-xl font-bold text-muted-foreground'
                  }
                >
                  {preview.skippedCount}
                </div>
              </div>
            </div>

            {/* Expandable Skipped Recipients List */}
            {preview.skippedCount > 0 && (
              <div className="rounded-xl border border-amber-500/30 bg-amber-500/5">
                <button
                  type="button"
                  onClick={() => setShowSkippedList((prev) => !prev)}
                  className="flex w-full items-center justify-between px-3.5 py-2.5 text-left text-xs font-medium text-amber-900 dark:text-amber-200"
                >
                  <span className="flex items-center gap-2">
                    <AlertTriangle className="h-3.5 w-3.5 shrink-0 text-amber-600 dark:text-amber-400" aria-hidden="true" />
                    {preview.skippedCount} selected student{preview.skippedCount === 1 ? '' : 's'} will be skipped automatically
                  </span>
                  <span className="inline-flex items-center gap-1 font-semibold">
                    {showSkippedList ? 'Hide' : 'Inspect'}
                    {showSkippedList ? (
                      <ChevronUp className="h-3.5 w-3.5" aria-hidden="true" />
                    ) : (
                      <ChevronDown className="h-3.5 w-3.5" aria-hidden="true" />
                    )}
                  </span>
                </button>

                {showSkippedList && (
                  <div className="max-h-40 divide-y divide-amber-500/15 overflow-y-auto border-t border-amber-500/20 px-3.5 py-1.5 text-xs">
                    {preview.skippedRecipients.map((sk) => (
                      <div
                        key={sk.studentId}
                        className="flex flex-wrap items-center justify-between gap-2 py-1.5"
                      >
                        <div>
                          <span className="font-medium text-foreground">{sk.studentName}</span>{' '}
                          <span className="numeric text-muted-foreground">
                            ({sk.enrollmentNumber})
                          </span>
                        </div>
                        <span className="text-amber-800 dark:text-amber-300">{sk.reason}</span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}

            {/* Live WhatsApp Chat Bubble Preview */}
            {activeRecipient ? (
              <div className="space-y-2 rounded-xl border border-border bg-muted/25 p-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="text-xs text-muted-foreground">
                    Previewing{' '}
                    <span className="font-semibold text-foreground">
                      {activeRecipient.studentName}
                    </span>{' '}
                    • Parent: {activeRecipient.recipientName} ({activeRecipient.recipientRelation}) •{' '}
                    <span className="numeric font-medium text-foreground">
                      {formatDisplayPhone(activeRecipient.normalizedPhone)}
                    </span>
                  </div>
                  {validList.length > 1 && (
                    <div className="flex items-center gap-1">
                      <Button
                        type="button"
                        size="icon-sm"
                        variant="ghost"
                        disabled={recipientIndex === 0}
                        onClick={() => setRecipientIndex((i) => Math.max(0, i - 1))}
                        aria-label="Previous recipient preview"
                      >
                        <ChevronLeft className="h-3.5 w-3.5" />
                      </Button>
                      <span className="numeric text-[11px] text-muted-foreground">
                        {recipientIndex + 1} / {validList.length}
                      </span>
                      <Button
                        type="button"
                        size="icon-sm"
                        variant="ghost"
                        disabled={recipientIndex >= validList.length - 1}
                        onClick={() =>
                          setRecipientIndex((i) => Math.min(validList.length - 1, i + 1))
                        }
                        aria-label="Next recipient preview"
                      >
                        <ChevronRight className="h-3.5 w-3.5" />
                      </Button>
                    </div>
                  )}
                </div>

                <div className="rounded-lg border border-emerald-500/20 bg-emerald-950/[0.03] p-3.5 dark:bg-emerald-950/30">
                  <div className="ml-auto max-w-lg rounded-2xl rounded-tr-xs border border-emerald-500/25 bg-emerald-50 px-3.5 py-2.5 text-sm leading-relaxed text-slate-900 shadow-xs dark:border-emerald-500/30 dark:bg-emerald-900/50 dark:text-slate-100">
                    <p className="whitespace-pre-wrap">{activeRecipient.renderedMessage}</p>
                    <div className="mt-1.5 flex items-center justify-end gap-1 text-[10px] text-emerald-700/80 dark:text-emerald-300/80">
                      <span className="numeric">{preview.template.metaTemplateName}</span>
                      <CheckCheck className="h-3 w-3" aria-hidden="true" />
                    </div>
                  </div>
                </div>
              </div>
            ) : (
              <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 p-4 text-sm text-amber-900 dark:text-amber-200">
                No valid parent phone numbers were found among the selected students. Please update guardian contact details before dispatching.
              </div>
            )}
          </div>
        ) : null}

        <DialogFooter>
          <Button
            type="button"
            variant="outline"
            onClick={() => onOpenChange(false)}
            disabled={dispatchMutation.isPending}
          >
            Cancel
          </Button>
          <Button
            type="button"
            disabled={
              isLoading ||
              isError ||
              !preview ||
              preview.validCount === 0 ||
              dispatchMutation.isPending
            }
            onClick={() => dispatchMutation.mutate()}
          >
            {dispatchMutation.isPending ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                Queueing Alerts...
              </>
            ) : (
              <>
                <Send className="h-4 w-4" aria-hidden="true" />
                Send All Now ({preview?.validCount ?? 0})
              </>
            )}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
