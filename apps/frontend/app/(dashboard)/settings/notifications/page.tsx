'use client';

import { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  ArrowLeft,
  Bell,
  CheckCheck,
  Eye,
  Mail,
  MessageSquare,
  Pencil,
  Plus,
  Search,
  Sparkles,
  Trash2,
} from 'lucide-react';
import { toast } from 'sonner';

import { apiClient } from '@/lib/api/client';
import { getApiErrorMessage } from '@/lib/api-error';
import { useAuthStore } from '@/store/auth-store';
import { Badge } from '@/components/ui/badge';
import {
  Breadcrumb,
  BreadcrumbItem,
  BreadcrumbLink,
  BreadcrumbList,
  BreadcrumbPage,
  BreadcrumbSeparator,
} from '@/components/ui/breadcrumb';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { EmptyState } from '@/components/ui/empty-state';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { PageHeader } from '@/components/ui/page-header';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Skeleton } from '@/components/ui/skeleton';
import { Switch } from '@/components/ui/switch';
import { Textarea } from '@/components/ui/textarea';
import { cn } from '@/lib/utils';

type ActiveNotificationChannel = 'WHATSAPP' | 'EMAIL' | 'IN_APP';

interface NotificationTemplate {
  id: string;
  code: string;
  channel: string;
  subject: string | null;
  bodyTemplate: string;
  branchId: string;
  isArchived: boolean;
  createdAt: string;
  updatedAt: string;
}

interface TemplateFormValues {
  code: string;
  channel: ActiveNotificationChannel;
  subject: string;
  bodyTemplate: string;
  isArchived: boolean;
}

const ACTIVE_CHANNELS: Array<{
  value: ActiveNotificationChannel;
  label: string;
  variant: 'success' | 'info' | 'warning';
  icon: typeof MessageSquare;
}> = [
  { value: 'WHATSAPP', label: 'WhatsApp', variant: 'success', icon: MessageSquare },
  { value: 'EMAIL', label: 'Email', variant: 'info', icon: Mail },
  { value: 'IN_APP', label: 'In-App Alert', variant: 'warning', icon: Bell },
];

const CHANNEL_MAP = new Map(ACTIVE_CHANNELS.map((c) => [c.value, c]));

const AVAILABLE_VARIABLES = [
  '{{student_name}}',
  '{{amount_due}}',
  '{{due_date}}',
  '{{date}}',
  '{{exam_name}}',
  '{{total_marks}}',
];

const SAMPLE_VARIABLE_VALUES: ReadonlyArray<readonly [string, string]> = [
  ['{{student_name}}', 'Aarav Verma'],
  ['{{amount_due}}', '₹12,500.00'],
  ['{{due_date}}', '15 Nov 2026'],
  ['{{date}}', '01 Dec 2026'],
  ['{{exam_name}}', 'Physics Half-Yearly'],
  ['{{total_marks}}', '92 / 100'],
];

const INITIAL_FORM_VALUES: TemplateFormValues = {
  code: '',
  channel: 'WHATSAPP',
  subject: '',
  bodyTemplate: '',
  isArchived: false,
};

function normalizeActiveChannel(channel: string): ActiveNotificationChannel {
  if (channel === 'EMAIL' || channel === 'IN_APP' || channel === 'WHATSAPP') {
    return channel;
  }
  return 'WHATSAPP';
}

function renderSamplePreviewText(raw: string): string {
  let out = raw;
  for (const [token, sample] of SAMPLE_VARIABLE_VALUES) {
    out = out.replaceAll(token, sample);
  }
  return out;
}

export default function NotificationSettingsPage() {
  const queryClient = useQueryClient();
  const activeBranchId = useAuthStore((s) => s.activeBranchId);
  const queryKey = ['notification-templates', activeBranchId] as const;

  const {
    data: templates = [],
    isLoading,
    isError,
    error,
    refetch,
  } = useQuery<NotificationTemplate[]>({
    queryKey,
    queryFn: async () =>
      (await apiClient.get<NotificationTemplate[]>('/notifications/templates')).data,
    enabled: !!activeBranchId,
  });

  const [searchQuery, setSearchQuery] = useState('');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [isEditing, setIsEditing] = useState(false);
  const [editForm, setEditForm] = useState<TemplateFormValues>(INITIAL_FORM_VALUES);
  const [editErrors, setEditErrors] = useState<{
    code?: string;
    subject?: string;
    bodyTemplate?: string;
  }>({});

  const [isCreateOpen, setIsCreateOpen] = useState(false);
  const [createForm, setCreateForm] = useState<TemplateFormValues>(INITIAL_FORM_VALUES);
  const [createErrors, setCreateErrors] = useState<{
    code?: string;
    subject?: string;
    bodyTemplate?: string;
  }>({});
  const [templateToDelete, setTemplateToDelete] = useState<NotificationTemplate | null>(null);

  const selectedTemplate = templates.find((t) => t.id === selectedId) ?? templates[0] ?? null;

  useEffect(() => {
    if (!selectedId && templates.length > 0) {
      setSelectedId(templates[0].id);
    } else if (selectedId && templates.length > 0 && !templates.some((t) => t.id === selectedId)) {
      setSelectedId(templates[0].id);
    } else if (templates.length === 0) {
      setSelectedId(null);
      setIsEditing(false);
    }
  }, [selectedId, templates]);

  useEffect(() => {
    if (selectedTemplate && !isEditing) {
      setEditForm({
        code: selectedTemplate.code,
        channel: normalizeActiveChannel(selectedTemplate.channel),
        subject: selectedTemplate.subject ?? '',
        bodyTemplate: selectedTemplate.bodyTemplate,
        isArchived: selectedTemplate.isArchived,
      });
    }
  }, [selectedTemplate, isEditing]);

  const filteredTemplates = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return templates;
    return templates.filter(
      (t) =>
        t.code.toLowerCase().includes(q) ||
        t.channel.toLowerCase().includes(q) ||
        t.bodyTemplate.toLowerCase().includes(q),
    );
  }, [searchQuery, templates]);

  const createMutation = useMutation({
    mutationFn: async (values: TemplateFormValues) => {
      const payload = {
        code: values.code.trim().toUpperCase(),
        channel: values.channel,
        ...(values.channel === 'EMAIL' && values.subject.trim()
          ? { subject: values.subject.trim() }
          : {}),
        bodyTemplate: values.bodyTemplate.trim(),
        isArchived: values.isArchived,
      };
      return (await apiClient.post<NotificationTemplate>('/notifications/templates', payload))
        .data;
    },
    onSuccess: (created) => {
      queryClient.invalidateQueries({ queryKey });
      setSelectedId(created.id);
      setIsCreateOpen(false);
      setCreateForm(INITIAL_FORM_VALUES);
      toast.success(`Template "${created.code}" created`);
    },
    onError: (err: unknown) => {
      toast.error(getApiErrorMessage(err, 'Failed to create notification template'));
    },
  });

  const updateMutation = useMutation({
    mutationFn: async ({ id, values }: { id: string; values: TemplateFormValues }) => {
      const payload = {
        code: values.code.trim().toUpperCase(),
        channel: values.channel,
        subject: values.channel === 'EMAIL' ? values.subject.trim() : '',
        bodyTemplate: values.bodyTemplate.trim(),
        isArchived: values.isArchived,
      };
      return (
        await apiClient.patch<NotificationTemplate>(`/notifications/templates/${id}`, payload)
      ).data;
    },
    onSuccess: (updated) => {
      queryClient.invalidateQueries({ queryKey });
      setSelectedId(updated.id);
      setIsEditing(false);
      toast.success(`Template "${updated.code}" saved`);
    },
    onError: (err: unknown) => {
      toast.error(getApiErrorMessage(err, 'Failed to update notification template'));
    },
  });

  const deleteMutation = useMutation({
    mutationFn: async (id: string) =>
      (await apiClient.delete(`/notifications/templates/${id}`)).data,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey });
      setTemplateToDelete(null);
      setIsEditing(false);
      toast.success('Notification template deleted');
    },
    onError: (err: unknown) => {
      toast.error(getApiErrorMessage(err, 'Failed to delete notification template'));
    },
  });

  const startEditing = (template: NotificationTemplate) => {
    setEditErrors({});
    setEditForm({
      code: template.code,
      channel: normalizeActiveChannel(template.channel),
      subject: template.subject ?? '',
      bodyTemplate: template.bodyTemplate,
      isArchived: template.isArchived,
    });
    setIsEditing(true);
  };

  const validateTemplateForm = (values: TemplateFormValues) => {
    const errors: { code?: string; subject?: string; bodyTemplate?: string } = {};
    if (values.code.trim().length < 2) {
      errors.code = 'Event code must be at least 2 characters.';
    }
    if (values.channel === 'EMAIL' && values.subject.trim().length < 2) {
      errors.subject = 'Email subject is required for email templates.';
    }
    if (values.bodyTemplate.trim().length < 3) {
      errors.bodyTemplate = 'Message body must be at least 3 characters.';
    }
    return errors;
  };

  const handleCreateSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const errors = validateTemplateForm(createForm);
    if (Object.keys(errors).length > 0) {
      setCreateErrors(errors);
      toast.error(Object.values(errors)[0] ?? 'Please check template fields.');
      return;
    }
    setCreateErrors({});
    createMutation.mutate(createForm);
  };

  const handleEditSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedTemplate) return;
    const errors = validateTemplateForm(editForm);
    if (Object.keys(errors).length > 0) {
      setEditErrors(errors);
      toast.error(Object.values(errors)[0] ?? 'Please check template fields.');
      return;
    }
    setEditErrors({});
    updateMutation.mutate({ id: selectedTemplate.id, values: editForm });
  };

  const activeChannel = isEditing
    ? editForm.channel
    : normalizeActiveChannel(selectedTemplate?.channel ?? 'WHATSAPP');
  const activeSubject = isEditing ? editForm.subject : (selectedTemplate?.subject ?? '');
  const activeBody = isEditing ? editForm.bodyTemplate : (selectedTemplate?.bodyTemplate ?? '');
  const activeCode = isEditing ? editForm.code : (selectedTemplate?.code ?? '');
  const renderedBody = renderSamplePreviewText(
    activeBody || 'Message preview appears here as you edit template content.',
  );
  const renderedSubject = renderSamplePreviewText(
    activeSubject || `${activeCode.replaceAll('_', ' ') || 'Notification Update'}`,
  );

  if (!activeBranchId) {
    return (
      <Card>
        <CardContent className="p-0">
          <EmptyState
            type="notices"
            title="No active branch selected"
            description="Select a branch from the header switcher to configure notification templates."
          />
        </CardContent>
      </Card>
    );
  }

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        breadcrumbs={
          <Breadcrumb>
            <BreadcrumbList>
              <BreadcrumbItem>
                <BreadcrumbLink asChild>
                  <Link href="/settings">Account &amp; Security</Link>
                </BreadcrumbLink>
              </BreadcrumbItem>
              <BreadcrumbSeparator />
              <BreadcrumbItem>
                <BreadcrumbPage>Notification Templates</BreadcrumbPage>
              </BreadcrumbItem>
            </BreadcrumbList>
          </Breadcrumb>
        }
        title="Notification Templates Studio"
        description="Author branch templates with dynamic variable interpolation and live channel previews."
      >
        <Button variant="outline" size="sm" asChild>
          <Link href="/settings">
            <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
            Security Settings
          </Link>
        </Button>
        <Button size="sm" onClick={() => setIsCreateOpen(true)}>
          <Plus className="h-4 w-4" aria-hidden="true" />
          Create Template
        </Button>
      </PageHeader>

      {isLoading ? (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
          <Skeleton className="h-[520px] rounded-xl lg:col-span-4" />
          <Skeleton className="h-[520px] rounded-xl lg:col-span-8" />
        </div>
      ) : isError ? (
        <Card>
          <CardContent className="p-0">
            <EmptyState
              type="error"
              title="Unable to load notification templates"
              description={getApiErrorMessage(
                error,
                'Administrator permissions are required to configure branch templates.',
              )}
              retry={refetch}
            />
          </CardContent>
        </Card>
      ) : templates.length === 0 ? (
        <Card>
          <CardContent className="p-0">
            <EmptyState
              type="notices"
              title="No notification templates configured"
              description="Create your first branch template for WhatsApp, Email, or In-App notifications."
              action={{ label: 'Create Template', onClick: () => setIsCreateOpen(true) }}
            />
          </CardContent>
        </Card>
      ) : (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
          {/* Template List */}
          <Card className="flex flex-col overflow-hidden lg:col-span-4">
            <CardHeader className="space-y-3 border-b border-border bg-muted/30 p-4">
              <div className="flex items-center justify-between">
                <CardTitle className="text-sm font-semibold">Templates</CardTitle>
                <Badge variant="secondary" className="numeric">
                  {templates.length}
                </Badge>
              </div>
              <div className="relative">
                <Search
                  className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground"
                  aria-hidden="true"
                />
                <Input
                  placeholder="Filter by code or text..."
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  className="h-8 bg-card pl-8 text-xs"
                  aria-label="Filter notification templates"
                />
              </div>
            </CardHeader>

            <div className="max-h-[600px] divide-y divide-border overflow-y-auto">
              {filteredTemplates.length === 0 ? (
                <div className="p-8 text-center text-xs text-muted-foreground">
                  No matching templates found.
                </div>
              ) : (
                filteredTemplates.map((t) => {
                  const chMeta = CHANNEL_MAP.get(normalizeActiveChannel(t.channel));
                  const isSelected = selectedTemplate?.id === t.id;

                  return (
                    <button
                      key={t.id}
                      type="button"
                      onClick={() => {
                        setSelectedId(t.id);
                        setIsEditing(false);
                      }}
                      className={cn(
                        'w-full p-4 text-left transition-colors hover:bg-muted/50 focus-visible:bg-muted/50 focus-visible:outline-none',
                        isSelected && 'border-l-2 border-l-primary bg-primary-subtle/50',
                      )}
                    >
                      <div className="mb-1.5 flex items-start justify-between gap-2">
                        <span className="truncate font-mono text-xs font-semibold text-foreground">
                          {t.code}
                        </span>
                        <div className="flex shrink-0 items-center gap-1">
                          {t.isArchived && (
                            <Badge variant="inactive" className="text-[10px]">
                              Archived
                            </Badge>
                          )}
                          <Badge
                            variant={chMeta?.variant ?? 'default'}
                            className="text-[10px]"
                          >
                            {chMeta?.label ?? t.channel}
                          </Badge>
                        </div>
                      </div>
                      <p className="line-clamp-2 text-xs text-muted-foreground">
                        {t.bodyTemplate}
                      </p>
                    </button>
                  );
                })
              )}
            </div>
          </Card>

          {/* Split Editor + Live Preview */}
          <div className="space-y-6 lg:col-span-8">
            {selectedTemplate ? (
              <>
                <Card>
                  <CardHeader className="border-b border-border">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <CardTitle className="flex items-center gap-2 text-base">
                          <span>{isEditing ? 'Edit Template' : 'Template Configuration'}</span>
                          <Badge variant="outline" className="numeric">
                            {selectedTemplate.code}
                          </Badge>
                        </CardTitle>
                        <CardDescription className="mt-0.5">
                          Configure delivery channel, variables, and archive state.
                        </CardDescription>
                      </div>

                      <div className="flex items-center gap-2">
                        {!isEditing && (
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            onClick={() => startEditing(selectedTemplate)}
                          >
                            <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                            Edit
                          </Button>
                        )}
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          className="text-destructive hover:bg-destructive-subtle hover:text-destructive"
                          onClick={() => setTemplateToDelete(selectedTemplate)}
                        >
                          <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                          Delete
                        </Button>
                      </div>
                    </div>
                  </CardHeader>

                  <CardContent className="pt-5">
                    <form onSubmit={handleEditSubmit} className="space-y-4">
                      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                        <div className="space-y-2">
                          <Label htmlFor="edit-template-code">
                            Event Code <span className="text-destructive">*</span>
                          </Label>
                          <Input
                            id="edit-template-code"
                            className="numeric"
                            aria-invalid={!!editErrors.code}
                            disabled={!isEditing || updateMutation.isPending}
                            value={isEditing ? editForm.code : selectedTemplate.code}
                            onChange={(e) => {
                              setEditErrors((prev) => ({ ...prev, code: undefined }));
                              setEditForm((prev) => ({
                                ...prev,
                                code: e.target.value.toUpperCase().replace(/\s+/g, '_'),
                              }));
                            }}
                            placeholder="FEE_DUE_REMINDER"
                          />
                          {isEditing && editErrors.code && (
                            <p className="text-xs font-medium text-destructive">
                              {editErrors.code}
                            </p>
                          )}
                        </div>
                        <div className="space-y-2">
                          <Label htmlFor="edit-template-channel">
                            Delivery Channel <span className="text-destructive">*</span>
                          </Label>
                          <Select
                            disabled={!isEditing || updateMutation.isPending}
                            value={
                              isEditing
                                ? editForm.channel
                                : normalizeActiveChannel(selectedTemplate.channel)
                            }
                            onValueChange={(value) => {
                              setEditErrors((prev) => ({ ...prev, subject: undefined }));
                              setEditForm((prev) => ({
                                ...prev,
                                channel: value as ActiveNotificationChannel,
                              }));
                            }}
                          >
                            <SelectTrigger id="edit-template-channel">
                              <SelectValue />
                            </SelectTrigger>
                            <SelectContent>
                              {ACTIVE_CHANNELS.map((ch) => (
                                <SelectItem key={ch.value} value={ch.value}>
                                  {ch.label}
                                </SelectItem>
                              ))}
                            </SelectContent>
                          </Select>
                        </div>
                      </div>

                      {activeChannel === 'EMAIL' && (
                        <div className="space-y-2">
                          <Label htmlFor="edit-template-subject">
                            Email Subject <span className="text-destructive">*</span>
                          </Label>
                          <Input
                            id="edit-template-subject"
                            aria-invalid={!!editErrors.subject}
                            disabled={!isEditing || updateMutation.isPending}
                            value={isEditing ? editForm.subject : (selectedTemplate.subject ?? '')}
                            onChange={(e) => {
                              setEditErrors((prev) => ({ ...prev, subject: undefined }));
                              setEditForm((prev) => ({ ...prev, subject: e.target.value }));
                            }}
                            placeholder="e.g. Exam Results Available for {{student_name}}"
                          />
                          {isEditing && editErrors.subject && (
                            <p className="text-xs font-medium text-destructive">
                              {editErrors.subject}
                            </p>
                          )}
                        </div>
                      )}

                      <div className="space-y-2">
                        <Label htmlFor="edit-template-body">
                          Message Body <span className="text-destructive">*</span>
                        </Label>
                        <Textarea
                          id="edit-template-body"
                          className="min-h-[140px] font-mono text-sm"
                          aria-invalid={!!editErrors.bodyTemplate}
                          disabled={!isEditing || updateMutation.isPending}
                          value={
                            isEditing ? editForm.bodyTemplate : selectedTemplate.bodyTemplate
                          }
                          onChange={(e) => {
                            setEditErrors((prev) => ({ ...prev, bodyTemplate: undefined }));
                            setEditForm((prev) => ({ ...prev, bodyTemplate: e.target.value }));
                          }}
                        />
                        {isEditing && editErrors.bodyTemplate && (
                          <p className="text-xs font-medium text-destructive">
                            {editErrors.bodyTemplate}
                          </p>
                        )}
                        <div className="pt-1 text-xs text-muted-foreground">
                          <span className="mb-1.5 flex items-center gap-1 font-medium text-foreground">
                            <Sparkles className="h-3 w-3 text-primary" aria-hidden="true" />
                            Template Variables {isEditing ? '(click to insert)' : ''}
                          </span>
                          <div className="flex flex-wrap gap-1.5">
                            {AVAILABLE_VARIABLES.map((variable) => (
                              <button
                                key={variable}
                                type="button"
                                disabled={!isEditing || updateMutation.isPending}
                                onClick={() =>
                                  setEditForm((prev) => ({
                                    ...prev,
                                    bodyTemplate: prev.bodyTemplate
                                      ? `${prev.bodyTemplate} ${variable}`
                                      : variable,
                                  }))
                                }
                                className="numeric rounded-md border border-border bg-muted px-2 py-0.5 text-xs text-foreground transition-colors hover:border-primary/40 hover:bg-primary-subtle hover:text-primary disabled:cursor-default disabled:opacity-70"
                              >
                                {variable}
                              </button>
                            ))}
                          </div>
                        </div>
                      </div>

                      <div className="flex items-center justify-between rounded-xl border border-border bg-muted/35 px-4 py-3">
                        <div>
                          <p className="text-sm font-medium text-foreground">Archive Template</p>
                          <p className="text-xs text-muted-foreground">
                            Archived templates stay stored but are skipped during automated dispatches.
                          </p>
                        </div>
                        <Switch
                          aria-label="Archive template"
                          disabled={!isEditing || updateMutation.isPending}
                          checked={isEditing ? editForm.isArchived : selectedTemplate.isArchived}
                          onCheckedChange={(checked) =>
                            setEditForm((prev) => ({ ...prev, isArchived: checked }))
                          }
                        />
                      </div>

                      {isEditing && (
                        <div className="flex justify-end gap-2 border-t border-border pt-4">
                          <Button
                            type="button"
                            variant="outline"
                            disabled={updateMutation.isPending}
                            onClick={() => setIsEditing(false)}
                          >
                            Cancel
                          </Button>
                          <Button type="submit" isLoading={updateMutation.isPending}>
                            {updateMutation.isPending ? 'Saving…' : 'Save Changes'}
                          </Button>
                        </div>
                      )}
                    </form>
                  </CardContent>
                </Card>

                {/* Live Channel Preview Card */}
                <Card>
                  <CardHeader className="pb-3">
                    <div className="flex items-center justify-between gap-2">
                      <CardTitle className="flex items-center gap-2 text-sm font-semibold">
                        <Eye className="h-4 w-4 text-primary" aria-hidden="true" />
                        Live Channel Preview
                      </CardTitle>
                      <Badge variant={CHANNEL_MAP.get(activeChannel)?.variant ?? 'default'}>
                        {CHANNEL_MAP.get(activeChannel)?.label ?? activeChannel} Preview
                      </Badge>
                    </div>
                  </CardHeader>
                  <CardContent>
                    {activeChannel === 'WHATSAPP' ? (
                      <div className="rounded-xl border border-border bg-muted/50 p-4">
                        <div className="ml-auto max-w-md rounded-2xl rounded-tr-sm border border-emerald-500/25 bg-emerald-500/10 px-4 py-3 text-sm text-foreground shadow-xs dark:bg-emerald-500/15">
                          <p className="whitespace-pre-wrap leading-relaxed">{renderedBody}</p>
                          <div className="mt-1.5 flex items-center justify-end gap-1 font-mono text-[10px] text-muted-foreground">
                            <span>10:30 AM</span>
                            <CheckCheck
                              className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400"
                              aria-hidden="true"
                            />
                          </div>
                        </div>
                      </div>
                    ) : activeChannel === 'EMAIL' ? (
                      <div className="overflow-hidden rounded-xl border border-border bg-card shadow-xs">
                        <div className="border-b border-border bg-muted/40 px-4 py-2.5 text-xs">
                          <p className="text-muted-foreground">
                            From:{' '}
                            <span className="font-medium text-foreground">
                              NKC Institute &lt;noreply@nkcims.com&gt;
                            </span>
                          </p>
                          <p className="mt-1 font-semibold text-foreground">
                            Subject: {renderedSubject}
                          </p>
                        </div>
                        <div className="whitespace-pre-wrap p-4 text-sm leading-relaxed text-foreground">
                          {renderedBody}
                        </div>
                      </div>
                    ) : (
                      <div className="flex items-start gap-3 rounded-xl border border-amber-500/30 bg-amber-500/10 p-4 text-sm">
                        <div className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-amber-500/20 text-amber-700 dark:text-amber-300">
                          <Bell className="h-4 w-4" aria-hidden="true" />
                        </div>
                        <div className="space-y-1">
                          <p className="font-semibold text-foreground">
                            {activeCode.replaceAll('_', ' ') || 'System Notification'}
                          </p>
                          <p className="whitespace-pre-wrap text-xs leading-relaxed text-muted-foreground">
                            {renderedBody}
                          </p>
                        </div>
                      </div>
                    )}
                  </CardContent>
                </Card>
              </>
            ) : (
              <div className="flex h-64 items-center justify-center rounded-xl border border-dashed border-border text-sm text-muted-foreground">
                Select a template to inspect and edit its payload.
              </div>
            )}
          </div>
        </div>
      )}

      {/* Create Template Dialog */}
      <Dialog
        open={isCreateOpen}
        onOpenChange={(open) => {
          if (!createMutation.isPending) {
            setIsCreateOpen(open);
            if (!open) setCreateForm(INITIAL_FORM_VALUES);
          }
        }}
      >
        <DialogContent className="w-[95vw] sm:max-w-3xl">
          <DialogHeader>
            <DialogTitle>Create Notification Template</DialogTitle>
            <DialogDescription>
              Define a reusable branch message template with variable placeholders.
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={handleCreateSubmit} className="space-y-4">
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div className="space-y-2">
                <Label htmlFor="create-template-code">
                  Event Code <span className="text-destructive">*</span>
                </Label>
                <Input
                  id="create-template-code"
                  required
                  aria-invalid={!!createErrors.code}
                  className="numeric"
                  disabled={createMutation.isPending}
                  value={createForm.code}
                  onChange={(e) => {
                    setCreateErrors((prev) => ({ ...prev, code: undefined }));
                    setCreateForm((prev) => ({
                      ...prev,
                      code: e.target.value.toUpperCase().replace(/\s+/g, '_'),
                    }));
                  }}
                  placeholder="FEE_DUE_REMINDER"
                />
                {createErrors.code && (
                  <p className="text-xs font-medium text-destructive">{createErrors.code}</p>
                )}
              </div>
              <div className="space-y-2">
                <Label htmlFor="create-template-channel">
                  Delivery Channel <span className="text-destructive">*</span>
                </Label>
                <Select
                  disabled={createMutation.isPending}
                  value={createForm.channel}
                  onValueChange={(value) => {
                    setCreateErrors((prev) => ({ ...prev, subject: undefined }));
                    setCreateForm((prev) => ({
                      ...prev,
                      channel: value as ActiveNotificationChannel,
                    }));
                  }}
                >
                  <SelectTrigger id="create-template-channel">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {ACTIVE_CHANNELS.map((ch) => (
                      <SelectItem key={ch.value} value={ch.value}>
                        {ch.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </div>

            {createForm.channel === 'EMAIL' && (
              <div className="space-y-2">
                <Label htmlFor="create-template-subject">
                  Email Subject <span className="text-destructive">*</span>
                </Label>
                <Input
                  id="create-template-subject"
                  aria-invalid={!!createErrors.subject}
                  disabled={createMutation.isPending}
                  value={createForm.subject}
                  onChange={(e) => {
                    setCreateErrors((prev) => ({ ...prev, subject: undefined }));
                    setCreateForm((prev) => ({ ...prev, subject: e.target.value }));
                  }}
                  placeholder="Exam Results for {{exam_name}}"
                />
                {createErrors.subject && (
                  <p className="text-xs font-medium text-destructive">{createErrors.subject}</p>
                )}
              </div>
            )}

            <div className="space-y-2">
              <Label htmlFor="create-template-body">
                Message Body <span className="text-destructive">*</span>
              </Label>
              <Textarea
                id="create-template-body"
                required
                aria-invalid={!!createErrors.bodyTemplate}
                className="min-h-[130px] font-mono text-sm"
                disabled={createMutation.isPending}
                value={createForm.bodyTemplate}
                onChange={(e) => {
                  setCreateErrors((prev) => ({ ...prev, bodyTemplate: undefined }));
                  setCreateForm((prev) => ({ ...prev, bodyTemplate: e.target.value }));
                }}
                placeholder="Reminder: Fee installment of {{amount_due}} is due on {{due_date}} for {{student_name}}."
              />
              {createErrors.bodyTemplate && (
                <p className="text-xs font-medium text-destructive">
                  {createErrors.bodyTemplate}
                </p>
              )}
              <div className="flex flex-wrap gap-1.5 pt-1">
                {AVAILABLE_VARIABLES.map((variable) => (
                  <button
                    key={variable}
                    type="button"
                    disabled={createMutation.isPending}
                    onClick={() =>
                      setCreateForm((prev) => ({
                        ...prev,
                        bodyTemplate: prev.bodyTemplate
                          ? `${prev.bodyTemplate} ${variable}`
                          : variable,
                      }))
                    }
                    className="numeric rounded-md border border-border bg-muted px-2 py-0.5 text-xs hover:border-primary/40 hover:bg-primary-subtle hover:text-primary"
                  >
                    {variable}
                  </button>
                ))}
              </div>
            </div>

            <DialogFooter className="border-t border-border pt-4">
              <Button
                type="button"
                variant="outline"
                disabled={createMutation.isPending}
                onClick={() => setIsCreateOpen(false)}
              >
                Cancel
              </Button>
              <Button type="submit" isLoading={createMutation.isPending}>
                {createMutation.isPending ? 'Creating…' : 'Create Template'}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Delete Confirmation Dialog */}
      <Dialog
        open={!!templateToDelete}
        onOpenChange={(open) => {
          if (!open && !deleteMutation.isPending) {
            setTemplateToDelete(null);
          }
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Delete Notification Template</DialogTitle>
            <DialogDescription>
              Are you sure you want to permanently delete{' '}
              <span className="font-semibold text-foreground">
                {templateToDelete?.code} ({templateToDelete?.channel})
              </span>
              ? This action cannot be undone.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              disabled={deleteMutation.isPending}
              onClick={() => setTemplateToDelete(null)}
            >
              Cancel
            </Button>
            <Button
              type="button"
              variant="destructive"
              disabled={deleteMutation.isPending}
              onClick={() => {
                if (templateToDelete) {
                  deleteMutation.mutate(templateToDelete.id);
                }
              }}
              isLoading={deleteMutation.isPending}
            >
              {deleteMutation.isPending ? 'Deleting…' : 'Delete Template'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
