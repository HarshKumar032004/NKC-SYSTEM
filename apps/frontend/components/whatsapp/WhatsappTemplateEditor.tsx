'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import {
  AlertTriangle,
  CheckCheck,
  Loader2,
  Lock,
  RotateCcw,
  Save,
  Sparkles,
} from 'lucide-react';
import { toast } from 'sonner';
import {
  renderWhatsappMessage,
  validateTemplateVariables,
  type WhatsappProviderMode,
  type WhatsappTemplateDto,
} from '@nkc/shared-types';

import { apiClient } from '@/lib/api/client';
import { getApiErrorMessage } from '@/lib/api-error';
import { useAuthStore } from '@/store/auth-store';
import { Badge, StatusBadge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import { Textarea } from '@/components/ui/textarea';

interface WhatsappTemplateEditorProps {
  template: WhatsappTemplateDto;
  providerMode: WhatsappProviderMode;
  canEdit: boolean;
  onSaved?: (updated: WhatsappTemplateDto) => void;
}

export function WhatsappTemplateEditor({
  template,
  providerMode,
  canEdit,
  onSaved,
}: WhatsappTemplateEditorProps) {
  const activeBranchId = useAuthStore((s) => s.activeBranchId);
  const queryClient = useQueryClient();
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);

  const [title, setTitle] = useState(template.title);
  const [body, setBody] = useState(template.body);
  const [isActive, setIsActive] = useState(template.isActive);

  useEffect(() => {
    setTitle(template.title);
    setBody(template.body);
    setIsActive(template.isActive);
  }, [template.id, template.title, template.body, template.isActive, template.version]);

  const varValidation = useMemo(
    () => validateTemplateVariables(template.category, body),
    [template.category, body],
  );

  const previewText = useMemo(
    () => renderWhatsappMessage(body, template.sampleValues),
    [body, template.sampleValues],
  );

  const hasChanges =
    title.trim() !== template.title.trim() ||
    body.trim() !== template.body.trim() ||
    isActive !== template.isActive;

  const insertVariableAtCursor = (varName: string) => {
    if (!canEdit) return;
    const token = `{{${varName}}}`;
    const el = textareaRef.current;
    if (!el) {
      setBody((prev) => (prev ? `${prev} ${token}` : token));
      return;
    }

    const start = el.selectionStart ?? body.length;
    const end = el.selectionEnd ?? body.length;
    const updated = `${body.slice(0, start)}${token}${body.slice(end)}`;
    setBody(updated);

    requestAnimationFrame(() => {
      el.focus();
      const nextPos = start + token.length;
      el.setSelectionRange(nextPos, nextPos);
    });
  };

  const saveMutation = useMutation<WhatsappTemplateDto, unknown>({
    mutationFn: async () => {
      const res = await apiClient.patch<WhatsappTemplateDto>(
        `/whatsapp/templates/${template.category}`,
        {
          title: title.trim(),
          body: body.trim(),
          isActive,
          submitToMeta: providerMode === 'CLOUD_API',
        },
        { params: activeBranchId ? { branchId: activeBranchId } : undefined },
      );
      return res.data;
    },
    onSuccess: (updated) => {
      void queryClient.invalidateQueries({ queryKey: ['whatsapp-templates', activeBranchId] });
      toast.success(
        providerMode === 'CLOUD_API'
          ? `Saved "${updated.title}" (v${updated.version}) and submitted to Meta.`
          : `Saved "${updated.title}" (v${updated.version}).`,
      );
      onSaved?.(updated);
    },
    onError: (err) => {
      toast.error(getApiErrorMessage(err, 'Failed to save WhatsApp template.'));
    },
  });

  const resetMutation = useMutation<WhatsappTemplateDto, unknown>({
    mutationFn: async () => {
      const res = await apiClient.post<WhatsappTemplateDto>(
        `/whatsapp/templates/${template.category}/reset`,
        {},
        { params: activeBranchId ? { branchId: activeBranchId } : undefined },
      );
      return res.data;
    },
    onSuccess: (updated) => {
      void queryClient.invalidateQueries({ queryKey: ['whatsapp-templates', activeBranchId] });
      toast.success(`Reset "${updated.title}" to canonical default text.`);
      onSaved?.(updated);
    },
    onError: (err) => {
      toast.error(getApiErrorMessage(err, 'Failed to reset WhatsApp template.'));
    },
  });

  const isBusy = saveMutation.isPending || resetMutation.isPending;

  return (
    <Card className="overflow-hidden">
      <CardHeader className="border-b border-border bg-muted/25 pb-3.5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <CardTitle className="text-base">{template.label}</CardTitle>
              <Badge variant="outline" className="numeric text-[10px]">
                {template.metaTemplateName} (v{template.version})
              </Badge>
              <StatusBadge status={template.metaStatus} />
            </div>
            <CardDescription>{template.description}</CardDescription>
          </div>

          <div className="flex items-center gap-2">
            <Label
              htmlFor={`wa-active-${template.category}`}
              className="text-xs text-muted-foreground"
            >
              Enabled
            </Label>
            <Switch
              id={`wa-active-${template.category}`}
              checked={isActive}
              onCheckedChange={setIsActive}
              disabled={!canEdit || isBusy}
            />
          </div>
        </div>
      </CardHeader>

      <CardContent className="space-y-4 pt-4">
        {template.metaRejectionNote && (
          <div className="flex items-start gap-2 rounded-lg border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-xs text-rose-800 dark:text-rose-200">
            <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            <div>
              <span className="font-semibold">Meta Note: </span>
              {template.metaRejectionNote}
            </div>
          </div>
        )}

        {!canEdit && (
          <div className="flex items-center gap-2 rounded-lg border border-border bg-muted/40 px-3 py-2 text-xs text-muted-foreground">
            <Lock className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            Read-only view — only Branch Admins or Super Admins can modify WhatsApp templates.
          </div>
        )}

        <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
          {/* Left: Editor & Clickable Variable Chips */}
          <div className="space-y-3 lg:col-span-7">
            <div className="space-y-1.5">
              <Label htmlFor={`wa-title-${template.category}`} className="text-xs font-medium">
                Template Title
              </Label>
              <Input
                id={`wa-title-${template.category}`}
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                disabled={!canEdit || isBusy}
                maxLength={150}
              />
            </div>

            <div className="space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <Label htmlFor={`wa-body-${template.category}`} className="text-xs font-medium">
                  Message Body
                </Label>
                <span className="numeric text-[11px] text-muted-foreground">
                  {body.length} / 1024
                </span>
              </div>
              <Textarea
                ref={textareaRef}
                id={`wa-body-${template.category}`}
                value={body}
                onChange={(e) => setBody(e.target.value)}
                disabled={!canEdit || isBusy}
                rows={4}
                maxLength={1024}
                className="resize-y text-sm"
              />
            </div>

            {/* Variable Insertion Chips */}
            <div className="space-y-1.5">
              <div className="text-[11px] font-medium text-muted-foreground">
                Click a variable chip to insert at cursor:
              </div>
              <div className="flex flex-wrap gap-1.5">
                {template.allowedVariables.map((varName) => (
                  <button
                    key={varName}
                    type="button"
                    disabled={!canEdit || isBusy}
                    onClick={() => insertVariableAtCursor(varName)}
                    className="inline-flex items-center gap-1 rounded-md border border-primary/25 bg-primary-subtle px-2 py-0.5 font-mono text-[11px] font-medium text-primary transition-colors hover:bg-primary/15 disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    <Sparkles className="h-2.5 w-2.5" aria-hidden="true" />
                    {`{{${varName}}}`}
                  </button>
                ))}
              </div>
            </div>

            {!varValidation.valid && (
              <p className="text-xs font-medium text-rose-600 dark:text-rose-400">
                Unsupported variable(s):{' '}
                {varValidation.invalidVars.map((v) => `{{${v}}}`).join(', ')}
              </p>
            )}
          </div>

          {/* Right: Live WhatsApp Bubble Preview */}
          <div className="flex flex-col justify-between rounded-xl border border-emerald-500/20 bg-emerald-950/[0.03] p-3.5 dark:bg-emerald-950/30 lg:col-span-5">
            <div className="space-y-2.5">
              <div className="flex items-center justify-between text-[11px] font-medium text-muted-foreground">
                <span>Live Parent Preview</span>
                <span className="numeric">UTILITY • {template.metaLanguage.toUpperCase()}</span>
              </div>
              <div className="rounded-2xl rounded-tl-xs border border-emerald-500/25 bg-emerald-50 px-3.5 py-2.5 text-sm leading-relaxed text-slate-900 shadow-xs dark:border-emerald-500/30 dark:bg-emerald-900/50 dark:text-slate-100">
                <p className="whitespace-pre-wrap">{previewText || 'Template body preview...'}</p>
                <div className="mt-1.5 flex items-center justify-end gap-1 text-[10px] text-emerald-700/80 dark:text-emerald-300/80">
                  <span>10:30 AM</span>
                  <CheckCheck className="h-3 w-3" aria-hidden="true" />
                </div>
              </div>
            </div>

            {canEdit && (
              <div className="mt-4 flex flex-wrap items-center justify-end gap-2 border-t border-border/60 pt-3">
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={isBusy}
                  onClick={() => resetMutation.mutate()}
                >
                  {resetMutation.isPending ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                  ) : (
                    <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                  )}
                  Reset Default
                </Button>
                <Button
                  type="button"
                  size="sm"
                  disabled={
                    isBusy ||
                    !hasChanges ||
                    !varValidation.valid ||
                    body.trim().length < 10
                  }
                  onClick={() => saveMutation.mutate()}
                >
                  {saveMutation.isPending ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                  ) : (
                    <Save className="h-3.5 w-3.5" aria-hidden="true" />
                  )}
                  {providerMode === 'CLOUD_API' ? 'Save & Sync to Meta' : 'Save Template'}
                </Button>
              </div>
            )}
          </div>
        </div>
      </CardContent>
    </Card>
  );
}
