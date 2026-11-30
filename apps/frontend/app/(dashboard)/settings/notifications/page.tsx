'use client';

import { useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Bell, Loader2, Plus, Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { Label } from '@/components/ui/label';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Badge } from '@/components/ui/badge';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Switch } from '@/components/ui/switch';
import { EmptyState, ErrorState, LoadingState } from '@/components/ui/state-patterns';
import { apiClient } from '@/lib/api/client';
import { useAuthStore } from '@/store/auth-store';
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

const ACTIVE_CHANNELS: Array<{ value: ActiveNotificationChannel; label: string }> = [
  { value: 'WHATSAPP', label: 'WhatsApp' },
  { value: 'EMAIL', label: 'Email' },
  { value: 'IN_APP', label: 'In-App Alert' },
];

const AVAILABLE_VARIABLES = [
  '{{student_name}}',
  '{{amount_due}}',
  '{{due_date}}',
  '{{date}}',
  '{{exam_name}}',
  '{{total_marks}}',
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

function getApiErrorMessage(error: any, fallback: string): string {
  const message = error?.response?.data?.message;
  if (Array.isArray(message)) {
    return message.join(', ');
  }
  if (typeof message === 'string' && message.trim()) {
    return message;
  }
  return fallback;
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

  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [isEditing, setIsEditing] = useState(false);
  const [editForm, setEditForm] = useState<TemplateFormValues>(INITIAL_FORM_VALUES);

  const [isCreateOpen, setIsCreateOpen] = useState(false);
  const [createForm, setCreateForm] = useState<TemplateFormValues>(INITIAL_FORM_VALUES);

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
      return (await apiClient.post<NotificationTemplate>('/notifications/templates', payload)).data;
    },
    onSuccess: (created) => {
      queryClient.invalidateQueries({ queryKey });
      setSelectedId(created.id);
      setIsCreateOpen(false);
      setCreateForm(INITIAL_FORM_VALUES);
      toast.success(`Template "${created.code}" created`);
    },
    onError: (err: any) => {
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
    onError: (err: any) => {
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
    onError: (err: any) => {
      toast.error(getApiErrorMessage(err, 'Failed to delete notification template'));
    },
  });

  const startEditing = (template: NotificationTemplate) => {
    setEditForm({
      code: template.code,
      channel: normalizeActiveChannel(template.channel),
      subject: template.subject ?? '',
      bodyTemplate: template.bodyTemplate,
      isArchived: template.isArchived,
    });
    setIsEditing(true);
  };

  const handleCreateSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!createForm.code.trim() || !createForm.bodyTemplate.trim()) {
      toast.error('Template code and message body are required');
      return;
    }
    createMutation.mutate(createForm);
  };

  const handleEditSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedTemplate) return;
    if (!editForm.code.trim() || !editForm.bodyTemplate.trim()) {
      toast.error('Template code and message body are required');
      return;
    }
    updateMutation.mutate({ id: selectedTemplate.id, values: editForm });
  };

  if (!activeBranchId) {
    return (
      <div className="p-6">
        <EmptyState
          icon={Bell}
          title="No active branch selected"
          description="Select a branch from the header switcher to configure notification templates."
        />
      </div>
    );
  }

  if (isLoading) {
    return (
      <div className="flex flex-col gap-6 p-6">
        <LoadingState type="list" count={1} className="w-1/3" />
        <div className="grid grid-cols-1 gap-6 md:grid-cols-3">
          <LoadingState type="list" count={4} className="md:col-span-1" />
          <LoadingState type="card" count={1} className="md:col-span-2" />
        </div>
      </div>
    );
  }

  if (isError) {
    return (
      <div className="p-6">
        <ErrorState
          title="Unable to load notification templates"
          description={getApiErrorMessage(
            error,
            'You may not have administrator permissions for notification templates.',
          )}
          onRetry={refetch}
        />
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-6 p-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Notification Templates</h1>
          <p className="text-sm text-content-muted">
            Manage automated message templates across WhatsApp, Email, and In-App Alerts.
          </p>
        </div>
        <Button onClick={() => setIsCreateOpen(true)}>
          <Plus className="mr-2 h-4 w-4" aria-hidden="true" />
          Create Template
        </Button>
      </div>

      {templates.length === 0 ? (
        <EmptyState
          icon={Bell}
          title="No notification templates configured"
          description="Create your first branch template for WhatsApp, Email, or In-App notifications."
          actionLabel="Create Template"
          onAction={() => setIsCreateOpen(true)}
        />
      ) : (
        <div className="grid grid-cols-1 gap-6 md:grid-cols-3">
          {/* Template List */}
          <div className="col-span-1 overflow-hidden rounded-lg border border-border bg-surface">
            <div className="border-b border-border bg-surface-muted px-4 py-3 text-sm font-semibold">
              Templates ({templates.length})
            </div>
            <div className="max-h-[600px] divide-y divide-border overflow-y-auto">
              {templates.map((t) => (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => {
                    setSelectedId(t.id);
                    setIsEditing(false);
                  }}
                  className={cn(
                    'w-full p-4 text-left transition-colors hover:bg-surface-muted focus-visible:bg-surface-muted focus-visible:outline-none',
                    selectedTemplate?.id === t.id && 'bg-surface-muted',
                  )}
                >
                  <div className="mb-2 flex items-start justify-between gap-2">
                    <span className="text-sm font-medium text-foreground">
                      {t.code.replace(/_/g, ' ')}
                    </span>
                    <div className="flex shrink-0 items-center gap-1">
                      {t.isArchived && (
                        <Badge variant="outline" className="text-[10px]">
                          Archived
                        </Badge>
                      )}
                      <Badge variant="outline" className="text-[10px]">
                        {t.channel}
                      </Badge>
                    </div>
                  </div>
                  <p className="line-clamp-2 text-xs text-content-muted">{t.bodyTemplate}</p>
                </button>
              ))}
            </div>
          </div>

          {/* Template Editor */}
          <div className="col-span-2">
            {selectedTemplate ? (
              <Card>
                <CardHeader>
                  <CardTitle className="flex flex-wrap items-center justify-between gap-2 text-lg">
                    <span>
                      {isEditing ? 'Edit Template' : 'Template'}: {selectedTemplate.code}
                    </span>
                    <div className="flex items-center gap-2">
                      {!isEditing && (
                        <Button
                          variant="outline"
                          size="sm"
                          onClick={() => startEditing(selectedTemplate)}
                        >
                          Edit
                        </Button>
                      )}
                      <Button
                        variant="outline"
                        size="sm"
                        className="text-destructive hover:bg-destructive/10 hover:text-destructive"
                        onClick={() => setTemplateToDelete(selectedTemplate)}
                      >
                        <Trash2 className="mr-1.5 h-3.5 w-3.5" aria-hidden="true" />
                        Delete
                      </Button>
                    </div>
                  </CardTitle>
                  <CardDescription>
                    Configure delivery channel and payload for {selectedTemplate.channel}
                  </CardDescription>
                </CardHeader>
                <CardContent>
                  <form onSubmit={handleEditSubmit} className="space-y-4">
                    <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                      <div className="space-y-2">
                        <Label htmlFor="edit-template-code">Event Code</Label>
                        <Input
                          id="edit-template-code"
                          disabled={!isEditing || updateMutation.isPending}
                          value={isEditing ? editForm.code : selectedTemplate.code}
                          onChange={(e) =>
                            setEditForm((prev) => ({
                              ...prev,
                              code: e.target.value.toUpperCase().replace(/\s+/g, '_'),
                            }))
                          }
                          placeholder="e.g. FEE_DUE_REMINDER"
                        />
                      </div>
                      <div className="space-y-2">
                        <Label htmlFor="edit-template-channel">Delivery Channel</Label>
                        <Select
                          disabled={!isEditing || updateMutation.isPending}
                          value={
                            isEditing
                              ? editForm.channel
                              : normalizeActiveChannel(selectedTemplate.channel)
                          }
                          onValueChange={(value) =>
                            setEditForm((prev) => ({
                              ...prev,
                              channel: value as ActiveNotificationChannel,
                            }))
                          }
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

                    {(isEditing ? editForm.channel : selectedTemplate.channel) === 'EMAIL' && (
                      <div className="space-y-2">
                        <Label htmlFor="edit-template-subject">Email Subject</Label>
                        <Input
                          id="edit-template-subject"
                          disabled={!isEditing || updateMutation.isPending}
                          value={isEditing ? editForm.subject : (selectedTemplate.subject ?? '')}
                          onChange={(e) =>
                            setEditForm((prev) => ({ ...prev, subject: e.target.value }))
                          }
                          placeholder="e.g. Exam Results Available"
                        />
                      </div>
                    )}

                    <div className="space-y-2">
                      <Label htmlFor="edit-template-body">Message Body</Label>
                      <Textarea
                        id="edit-template-body"
                        className="min-h-[150px] font-mono text-sm"
                        disabled={!isEditing || updateMutation.isPending}
                        value={isEditing ? editForm.bodyTemplate : selectedTemplate.bodyTemplate}
                        onChange={(e) =>
                          setEditForm((prev) => ({ ...prev, bodyTemplate: e.target.value }))
                        }
                      />
                      <div className="mt-2 text-xs text-content-muted">
                        <span className="mb-1 block font-semibold">
                          Available Variables {isEditing ? '(click to append)' : ''}:
                        </span>
                        <div className="flex flex-wrap gap-2">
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
                              className="rounded bg-surface-muted px-1.5 py-0.5 font-mono text-xs transition-colors hover:bg-muted disabled:cursor-default disabled:opacity-80"
                            >
                              {variable}
                            </button>
                          ))}
                        </div>
                      </div>
                    </div>

                    <div className="flex items-center justify-between rounded-md border border-border px-3 py-2.5">
                      <div>
                        <p className="text-sm font-medium text-foreground">Archived</p>
                        <p className="text-xs text-content-muted">
                          Archived templates remain saved but inactive for new dispatches.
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
                          variant="ghost"
                          disabled={updateMutation.isPending}
                          onClick={() => setIsEditing(false)}
                        >
                          Cancel
                        </Button>
                        <Button type="submit" disabled={updateMutation.isPending}>
                          {updateMutation.isPending && (
                            <Loader2 className="mr-2 h-4 w-4 animate-spin" aria-hidden="true" />
                          )}
                          Save Changes
                        </Button>
                      </div>
                    )}
                  </form>
                </CardContent>
              </Card>
            ) : (
              <div className="flex h-full items-center justify-center rounded-lg border border-dashed border-border text-sm text-content-muted">
                Select a template to view details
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
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Create Notification Template</DialogTitle>
            <DialogDescription>
              Define a reusable message template for this branch.
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={handleCreateSubmit} className="space-y-4">
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div className="space-y-2">
                <Label htmlFor="create-template-code">Event Code</Label>
                <Input
                  id="create-template-code"
                  required
                  disabled={createMutation.isPending}
                  value={createForm.code}
                  onChange={(e) =>
                    setCreateForm((prev) => ({
                      ...prev,
                      code: e.target.value.toUpperCase().replace(/\s+/g, '_'),
                    }))
                  }
                  placeholder="FEE_DUE_REMINDER"
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="create-template-channel">Delivery Channel</Label>
                <Select
                  disabled={createMutation.isPending}
                  value={createForm.channel}
                  onValueChange={(value) =>
                    setCreateForm((prev) => ({
                      ...prev,
                      channel: value as ActiveNotificationChannel,
                    }))
                  }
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
                <Label htmlFor="create-template-subject">Email Subject</Label>
                <Input
                  id="create-template-subject"
                  disabled={createMutation.isPending}
                  value={createForm.subject}
                  onChange={(e) =>
                    setCreateForm((prev) => ({ ...prev, subject: e.target.value }))
                  }
                  placeholder="Exam Results for {{exam_name}}"
                />
              </div>
            )}

            <div className="space-y-2">
              <Label htmlFor="create-template-body">Message Body</Label>
              <Textarea
                id="create-template-body"
                required
                className="min-h-[130px] font-mono text-sm"
                disabled={createMutation.isPending}
                value={createForm.bodyTemplate}
                onChange={(e) =>
                  setCreateForm((prev) => ({ ...prev, bodyTemplate: e.target.value }))
                }
                placeholder="Reminder: Fee installment of {{amount_due}} is due on {{due_date}} for {{student_name}}."
              />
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
                    className="rounded bg-surface-muted px-1.5 py-0.5 font-mono text-xs hover:bg-muted"
                  >
                    {variable}
                  </button>
                ))}
              </div>
            </div>

            <DialogFooter>
              <Button
                type="button"
                variant="ghost"
                disabled={createMutation.isPending}
                onClick={() => setIsCreateOpen(false)}
              >
                Cancel
              </Button>
              <Button type="submit" disabled={createMutation.isPending}>
                {createMutation.isPending && (
                  <Loader2 className="mr-2 h-4 w-4 animate-spin" aria-hidden="true" />
                )}
                Create Template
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
              variant="ghost"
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
            >
              {deleteMutation.isPending && (
                <Loader2 className="mr-2 h-4 w-4 animate-spin" aria-hidden="true" />
              )}
              Delete Template
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
