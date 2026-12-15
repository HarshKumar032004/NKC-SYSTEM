'use client';

import { useEffect, useState } from 'react';
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  Copy,
  Eye,
  EyeOff,
  KeyRound,
  Mail,
  ShieldAlert,
} from 'lucide-react';
import { toast } from 'sonner';
import type { CredentialEmailDeliveryResult } from '@nkc/shared-types';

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

export interface CreatedStaffCredentialsSummary {
  name: string;
  email: string;
  roleLabel: string;
  branchName?: string | null;
  temporaryPassword: string;
  loginUrl: string;
  credentialEmail: CredentialEmailDeliveryResult;
}

interface StaffCredentialsConfirmationDialogProps {
  credentials: CreatedStaffCredentialsSummary | null;
  onClose: () => void;
}

export function StaffCredentialsConfirmationDialog({
  credentials,
  onClose,
}: StaffCredentialsConfirmationDialogProps) {
  const [revealPassword, setRevealPassword] = useState(false);
  const [copiedKey, setCopiedKey] = useState<'email' | 'password' | 'url' | 'bundle' | null>(null);

  useEffect(() => {
    setRevealPassword(false);
    setCopiedKey(null);
  }, [credentials]);

  if (!credentials) return null;

  const emailSent = credentials.credentialEmail.sent;
  const emailAttempted = credentials.credentialEmail.attempted;

  const handleCopy = async (
    value: string,
    target: 'email' | 'password' | 'url' | 'bundle',
    toastMessage: string,
  ) => {
    try {
      await navigator.clipboard.writeText(value);
      setCopiedKey(target);
      setTimeout(() => setCopiedKey(null), 1800);
      toast.success(toastMessage);
    } catch {
      toast.error('Clipboard access denied.');
    }
  };

  const shareableMessage = [
    `Hello ${credentials.name}, your NKC IMS portal login has been created.`,
    `Role: ${credentials.roleLabel}${credentials.branchName ? ` (${credentials.branchName})` : ''}`,
    `Login Portal: ${credentials.loginUrl}`,
    `Email: ${credentials.email}`,
    `Temporary Password: ${credentials.temporaryPassword}`,
    'Please sign in and change your password promptly for security.',
  ].join('\n');

  return (
    <Dialog
      open={Boolean(credentials)}
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <DialogContent className="max-h-[90vh] overflow-y-auto w-[95vw] sm:max-w-2xl">
        <DialogHeader>
          <div className="flex items-center gap-2">
            <span className="flex h-8 w-8 items-center justify-center rounded-lg border border-primary/25 bg-primary-subtle text-primary">
              <KeyRound className="h-4 w-4" aria-hidden="true" />
            </span>
            <div>
              <DialogTitle>Staff Login Credentials Ready</DialogTitle>
              <DialogDescription>
                One-time credential summary for {credentials.name}.
              </DialogDescription>
            </div>
          </div>
        </DialogHeader>

        <div className="space-y-4 pt-1">
          {emailSent ? (
            <div className="flex items-start gap-2.5 rounded-xl border border-emerald-500/30 bg-emerald-500/10 p-3.5 text-xs text-emerald-900 dark:border-emerald-400/25 dark:bg-emerald-500/15 dark:text-emerald-200">
              <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-400" aria-hidden="true" />
              <div className="space-y-0.5">
                <p className="font-semibold">
                  Credentials automatically emailed to {credentials.credentialEmail.recipient}
                </p>
                <p className="text-[11px] opacity-90">
                  The staff member can log in immediately using the link and temporary password sent to their inbox.
                </p>
              </div>
            </div>
          ) : (
            <div className="flex items-start gap-2.5 rounded-xl border border-amber-500/30 bg-amber-500/10 p-3.5 text-xs text-amber-900 dark:border-amber-400/25 dark:bg-amber-500/15 dark:text-amber-200">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600 dark:text-amber-400" aria-hidden="true" />
              <div className="space-y-0.5">
                <p className="font-semibold">
                  {emailAttempted
                    ? `Automatic email could not be sent (${credentials.credentialEmail.errorMessage || 'Email delivery failed'}). Share these credentials manually.`
                    : 'Automatic email dispatch was turned off. Share these credentials manually.'}
                </p>
              </div>
            </div>
          )}

          <div className="space-y-3 rounded-xl border border-border bg-muted/35 p-4 text-xs">
            <div className="flex items-center justify-between gap-2">
              <span className="text-muted-foreground">Staff Name</span>
              <span className="font-semibold text-foreground">{credentials.name}</span>
            </div>

            <div className="flex items-center justify-between gap-2">
              <span className="text-muted-foreground">Assigned Role</span>
              <div className="flex items-center gap-1.5">
                <Badge variant="primary">{credentials.roleLabel}</Badge>
                {credentials.branchName ? (
                  <span className="text-[11px] text-muted-foreground">
                    · {credentials.branchName}
                  </span>
                ) : null}
              </div>
            </div>

            <div className="flex items-center justify-between gap-2 border-t border-border/70 pt-2.5">
              <span className="flex items-center gap-1.5 text-muted-foreground">
                <Mail className="h-3.5 w-3.5" aria-hidden="true" />
                Login Email
              </span>
              <div className="flex items-center gap-1.5">
                <code className="font-mono font-semibold text-foreground">{credentials.email}</code>
                <button
                  type="button"
                  onClick={() =>
                    void handleCopy(credentials.email, 'email', 'Email copied to clipboard.')
                  }
                  aria-label="Copy login email"
                  className="rounded-md p-1 text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
                >
                  {copiedKey === 'email' ? (
                    <Check className="h-3.5 w-3.5 text-emerald-600" aria-hidden="true" />
                  ) : (
                    <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                  )}
                </button>
              </div>
            </div>

            <div className="flex items-center justify-between gap-2 border-t border-border/70 pt-2.5">
              <span className="text-muted-foreground">Temporary Password</span>
              <div className="flex items-center gap-1">
                <code className="rounded bg-card px-2 py-0.5 font-mono text-xs font-bold tracking-wider text-foreground">
                  {revealPassword ? credentials.temporaryPassword : '••••••••••••'}
                </code>
                <button
                  type="button"
                  onClick={() => setRevealPassword((prev) => !prev)}
                  aria-label={revealPassword ? 'Hide temporary password' : 'Reveal temporary password'}
                  aria-pressed={revealPassword}
                  className="rounded-md p-1 text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
                >
                  {revealPassword ? (
                    <EyeOff className="h-3.5 w-3.5" aria-hidden="true" />
                  ) : (
                    <Eye className="h-3.5 w-3.5" aria-hidden="true" />
                  )}
                </button>
                <button
                  type="button"
                  onClick={() =>
                    void handleCopy(
                      credentials.temporaryPassword,
                      'password',
                      'Password copied to clipboard.',
                    )
                  }
                  aria-label="Copy temporary password"
                  className="rounded-md p-1 text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
                >
                  {copiedKey === 'password' ? (
                    <Check className="h-3.5 w-3.5 text-emerald-600" aria-hidden="true" />
                  ) : (
                    <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                  )}
                </button>
              </div>
            </div>

            <div className="flex items-center justify-between gap-2 border-t border-border/70 pt-2.5">
              <span className="text-muted-foreground">Login Portal</span>
              <div className="flex min-w-0 items-center gap-1.5">
                <code className="max-w-[230px] truncate font-mono text-[11px] text-primary">
                  {credentials.loginUrl}
                </code>
                <button
                  type="button"
                  onClick={() =>
                    void handleCopy(credentials.loginUrl, 'url', 'Login URL copied to clipboard.')
                  }
                  aria-label="Copy login portal URL"
                  className="rounded-md p-1 text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
                >
                  {copiedKey === 'url' ? (
                    <Check className="h-3.5 w-3.5 text-emerald-600" aria-hidden="true" />
                  ) : (
                    <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                  )}
                </button>
              </div>
            </div>
          </div>

          <div className="flex items-start gap-2 rounded-lg border border-border bg-card px-3 py-2.5 text-[11px] text-muted-foreground">
            <ShieldAlert className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-600 dark:text-amber-400" aria-hidden="true" />
            <span>
              For security, this password is shown only once and will not be visible after closing this message.
            </span>
          </div>
        </div>

        <DialogFooter className="border-t border-border pt-4">
          <Button
            type="button"
            variant="outline"
            onClick={() =>
              void handleCopy(shareableMessage, 'bundle', 'Credentials copied to clipboard')
            }
          >
            {copiedKey === 'bundle' ? (
              <Check className="mr-1.5 h-4 w-4 text-emerald-600" aria-hidden="true" />
            ) : (
              <Copy className="mr-1.5 h-4 w-4" aria-hidden="true" />
            )}
            Copy Shareable Message
          </Button>
          <Button type="button" onClick={onClose}>
            Done
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
