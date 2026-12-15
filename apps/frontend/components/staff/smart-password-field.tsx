'use client';

import { useState } from 'react';
import { Check, Copy, Eye, EyeOff, Mail, Sparkles, Wand2 } from 'lucide-react';
import { toast } from 'sonner';
import { generateStaffPassword } from '@nkc/shared-types';

import { PasswordStrengthChecklist } from '@/components/auth/password-strength';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import { cn } from '@/lib/utils';

interface SmartPasswordFieldProps {
  id?: string;
  label?: string;
  required?: boolean;
  password: string;
  onPasswordChange: (nextPassword: string) => void;
  email: string;
  error?: string;
  inputClassName?: string;
  showEmailToggle?: boolean;
  sendCredentialsEmail?: boolean;
  onSendCredentialsEmailChange?: (checked: boolean) => void;
}

export function SmartPasswordField({
  id = 'staff-password',
  label = 'Temporary Password',
  required = true,
  password,
  onPasswordChange,
  email,
  error,
  inputClassName,
  showEmailToggle = true,
  sendCredentialsEmail = true,
  onSendCredentialsEmailChange,
}: SmartPasswordFieldProps) {
  const [showPassword, setShowPassword] = useState(false);
  const [copied, setCopied] = useState(false);

  const trimmedEmail = email.trim();
  const hasUsableEmailPrefix = /^[a-zA-Z0-9._%+-]+@[^\s@]*$/.test(trimmedEmail) ||
    (trimmedEmail.length >= 3 && /^[a-zA-Z0-9._%+-]+$/.test(trimmedEmail));

  const handleGenerateRandom = () => {
    const generated = generateStaffPassword({ mode: 'RANDOM' });
    onPasswordChange(generated);
    setShowPassword(true);
    toast.success('Strong random password generated.');
  };

  const handleGenerateFromEmail = () => {
    if (!hasUsableEmailPrefix) return;
    const generated = generateStaffPassword({
      mode: 'EMAIL_REFERENCE',
      email: trimmedEmail,
    });
    onPasswordChange(generated);
    setShowPassword(true);
    toast.success('Email-referenced strong password generated.');
  };

  const handleCopyPassword = async () => {
    if (!password) return;
    try {
      await navigator.clipboard.writeText(password);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
      toast.success('Password copied to clipboard.');
    } catch {
      toast.error('Clipboard access denied.');
    }
  };

  return (
    <div className="space-y-2.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Label htmlFor={id}>
          {label} {required ? <span className="text-destructive">*</span> : null}
        </Label>
        <div className="flex flex-wrap items-center gap-1.5">
          <Button
            type="button"
            variant="secondary"
            size="sm"
            onClick={handleGenerateRandom}
            className="h-7 gap-1.5 border border-primary/25 bg-primary-subtle px-2.5 text-xs font-medium text-primary hover:bg-primary/15"
          >
            <Wand2 className="h-3.5 w-3.5" aria-hidden="true" />
            Generate Password
          </Button>
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={!hasUsableEmailPrefix}
            onClick={handleGenerateFromEmail}
            title={
              hasUsableEmailPrefix
                ? `Generate strong password prefixed from "${trimmedEmail}"`
                : 'Enter an email address above to generate an email-referenced password'
            }
            className="h-7 gap-1.5 px-2.5 text-xs"
          >
            <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
            From Email
          </Button>
        </div>
      </div>

      <div className="relative">
        <Input
          id={id}
          name={`${id}-input`}
          type={showPassword ? 'text' : 'password'}
          autoComplete="new-password"
          required={required}
          aria-invalid={!!error}
          placeholder="Minimum 12 characters or click Generate Password"
          className={cn('font-mono pr-20', inputClassName)}
          value={password}
          onChange={(e) => onPasswordChange(e.target.value)}
        />
        <div className="absolute right-2 top-1/2 flex -translate-y-1/2 items-center gap-0.5">
          {password.length > 0 ? (
            <button
              type="button"
              onClick={() => void handleCopyPassword()}
              aria-label="Copy temporary password"
              className="rounded-md p-1.5 text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              {copied ? (
                <Check className="h-4 w-4 text-emerald-600 dark:text-emerald-400" aria-hidden="true" />
              ) : (
                <Copy className="h-4 w-4" aria-hidden="true" />
              )}
            </button>
          ) : null}
          <button
            type="button"
            onClick={() => setShowPassword((prev) => !prev)}
            aria-label={showPassword ? 'Hide password' : 'Show password'}
            aria-pressed={showPassword}
            className="rounded-md p-1.5 text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            {showPassword ? (
              <EyeOff className="h-4 w-4" aria-hidden="true" />
            ) : (
              <Eye className="h-4 w-4" aria-hidden="true" />
            )}
          </button>
        </div>
      </div>

      {!hasUsableEmailPrefix ? (
        <p className="text-[11px] text-muted-foreground">
          Tip: Enter an email address above to unlock the <span className="font-medium text-foreground">From Email</span> generator option.
        </p>
      ) : null}

      <PasswordStrengthChecklist password={password} />

      {error ? <p className="text-xs font-medium text-destructive">{error}</p> : null}

      {showEmailToggle && onSendCredentialsEmailChange ? (
        <div className="flex items-center justify-between gap-3 rounded-lg border border-border bg-muted/35 px-3 py-2.5">
          <div className="flex items-start gap-2.5">
            <Mail className="mt-0.5 h-4 w-4 shrink-0 text-primary" aria-hidden="true" />
            <div className="space-y-0.5">
              <Label
                htmlFor={`${id}-email-toggle`}
                className="cursor-pointer text-xs font-semibold text-foreground"
              >
                Automatically email login credentials to staff member
              </Label>
              <p className="text-[11px] text-muted-foreground">
                {trimmedEmail
                  ? `Sends login portal URL & temporary password to ${trimmedEmail}.`
                  : 'Will email login portal URL & temporary password upon creation.'}
              </p>
            </div>
          </div>
          <Switch
            id={`${id}-email-toggle`}
            checked={sendCredentialsEmail}
            onCheckedChange={onSendCredentialsEmailChange}
          />
        </div>
      ) : null}
    </div>
  );
}
