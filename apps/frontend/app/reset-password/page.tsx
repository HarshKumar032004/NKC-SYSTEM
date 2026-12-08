'use client';

import { Suspense, useEffect, useMemo, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import Link from 'next/link';
import {
  AlertCircle,
  ArrowLeft,
  CheckCircle2,
  Eye,
  EyeOff,
  KeyRound,
  Lock,
  Mail,
} from 'lucide-react';
import { AuthShell } from '@/components/auth/auth-shell';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Loading } from '@/components/ui/loading';
import { apiClient } from '@/lib/api/client';
import { getApiErrorMessage } from '@/lib/api-error';
import { cn } from '@/lib/utils';

interface PasswordRequirement {
  id: string;
  label: string;
  met: boolean;
}

const STRENGTH_BAR_CLASSES = [
  'bg-border',
  'bg-rose-500',
  'bg-amber-500',
  'bg-amber-500',
  'bg-teal-500',
  'bg-emerald-500',
] as const;

const STRENGTH_LABELS = ['', 'Weak', 'Fair', 'Moderate', 'Good', 'Strong'] as const;

function ResetPasswordForm() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const token = searchParams.get('token');

  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showNewPassword, setShowNewPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState(false);

  useEffect(() => {
    if (!success) return;
    const timer = window.setTimeout(() => {
      router.replace('/login');
    }, 2500);
    return () => window.clearTimeout(timer);
  }, [success, router]);

  const requirements: PasswordRequirement[] = useMemo(
    () => [
      { id: 'length', label: 'At least 12 characters', met: newPassword.length >= 12 },
      { id: 'upper', label: 'One uppercase letter (A–Z)', met: /[A-Z]/.test(newPassword) },
      { id: 'lower', label: 'One lowercase letter (a–z)', met: /[a-z]/.test(newPassword) },
      { id: 'number', label: 'One number (0–9)', met: /[0-9]/.test(newPassword) },
      { id: 'symbol', label: 'One special character (!@#$…)', met: /[^A-Za-z0-9]/.test(newPassword) },
    ],
    [newPassword]
  );

  const metCount = requirements.filter((req) => req.met).length;
  const allRequirementsMet = metCount === requirements.length;
  const passwordsMatch = confirmPassword.length > 0 && newPassword === confirmPassword;
  const passwordsMismatch = confirmPassword.length > 0 && newPassword !== confirmPassword;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();

    if (!token) {
      setError('Invalid or missing reset token.');
      return;
    }

    if (!allRequirementsMet) {
      setError('Please meet all password strength requirements before continuing.');
      return;
    }

    if (newPassword !== confirmPassword) {
      setError('Passwords do not match.');
      return;
    }

    setLoading(true);
    setError('');

    try {
      await apiClient.post('/auth/reset-password', { token, newPassword });
      setSuccess(true);
    } catch (err: unknown) {
      setError(getApiErrorMessage(err, 'Invalid or expired reset token. Please request a new link.'));
    } finally {
      setLoading(false);
    }
  };

  if (!token) {
    return (
      <AuthShell
        eyebrow="Invalid Link"
        title="Reset link unavailable"
        description="This password reset link is missing a valid security token or has expired."
        icon={<AlertCircle className="h-5 w-5" aria-hidden="true" />}
        iconTone="destructive"
        footer={
          <div className="flex flex-col gap-2">
            <Button asChild className="h-10 w-full text-sm font-semibold">
              <Link href="/forgot-password">
                <Mail className="h-4 w-4" aria-hidden="true" />
                Request new reset link
              </Link>
            </Button>
            <Button variant="outline" size="sm" asChild className="w-full">
              <Link href="/login">Back to sign in</Link>
            </Button>
          </div>
        }
      >
        <div
          role="alert"
          className="rounded-xl border border-destructive/25 bg-destructive-subtle px-4 py-3 text-sm text-destructive"
        >
          Please request a fresh password reset email to continue.
        </div>
      </AuthShell>
    );
  }

  if (success) {
    return (
      <AuthShell
        eyebrow="Password Updated"
        title="Password reset complete"
        description="Your credentials have been updated across your NKC IMS account."
        icon={<CheckCircle2 className="h-5 w-5" aria-hidden="true" />}
        iconTone="success"
        footer={
          <Button asChild className="h-10 w-full text-sm font-semibold">
            <Link href="/login">Sign in with new password</Link>
          </Button>
        }
      >
        <div className="rounded-xl border border-emerald-500/25 bg-emerald-500/10 px-4 py-3.5 text-sm text-emerald-800 dark:text-emerald-300">
          All previous recovery tokens have been invalidated. Redirecting you to sign in…
        </div>
      </AuthShell>
    );
  }

  return (
    <AuthShell
      eyebrow="Create New Password"
      title="Reset your password"
      description="Choose a unique password meeting all security requirements."
      icon={<KeyRound className="h-5 w-5" aria-hidden="true" />}
      footer={
        <div className="text-center">
          <Button variant="ghost" size="sm" asChild className="text-muted-foreground">
            <Link href="/login">
              <ArrowLeft className="h-4 w-4" aria-hidden="true" />
              Back to sign in
            </Link>
          </Button>
        </div>
      }
    >
      <form onSubmit={handleSubmit} noValidate className="space-y-4">
        {error && (
          <div
            role="alert"
            aria-live="assertive"
            className="flex items-start gap-2.5 rounded-xl border border-destructive/25 bg-destructive-subtle px-3.5 py-3 text-sm text-destructive"
          >
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
            <span>{error}</span>
          </div>
        )}

        <div className="space-y-2">
          <Label htmlFor="newPassword">New password</Label>
          <div className="relative">
            <Lock
              className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground"
              aria-hidden="true"
            />
            <Input
              id="newPassword"
              type={showNewPassword ? 'text' : 'password'}
              autoComplete="new-password"
              placeholder="Minimum 12 characters"
              value={newPassword}
              onChange={(e) => {
                setNewPassword(e.target.value);
                if (error) setError('');
              }}
              disabled={loading}
              className="pl-9 pr-10"
              required
            />
            <button
              type="button"
              onClick={() => setShowNewPassword((prev) => !prev)}
              aria-label={showNewPassword ? 'Hide new password' : 'Show new password'}
              aria-pressed={showNewPassword}
              disabled={loading}
              className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded-md p-1 text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:pointer-events-none disabled:opacity-50"
            >
              {showNewPassword ? (
                <EyeOff className="h-4 w-4" aria-hidden="true" />
              ) : (
                <Eye className="h-4 w-4" aria-hidden="true" />
              )}
            </button>
          </div>
        </div>

        {/* Live Password Strength Meter & Checklist */}
        <div className="space-y-3 rounded-xl border border-border bg-muted/40 p-3.5">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-medium text-muted-foreground">Password strength</span>
            <span
              className={cn(
                'font-mono text-[11px] font-semibold uppercase tracking-wider',
                metCount === 5
                  ? 'text-emerald-700 dark:text-emerald-300'
                  : metCount >= 3
                    ? 'text-amber-700 dark:text-amber-300'
                    : metCount > 0
                      ? 'text-rose-700 dark:text-rose-300'
                      : 'text-muted-foreground'
              )}
            >
              {newPassword.length > 0 ? (STRENGTH_LABELS.at(metCount) ?? 'Pending') : 'Pending'}
            </span>
          </div>

          <div className="grid grid-cols-5 gap-1.5" aria-hidden="true">
            {[1, 2, 3, 4, 5].map((step) => (
              <span
                key={step}
                className={cn(
                  'h-1.5 rounded-full transition-colors duration-200',
                  metCount >= step ? (STRENGTH_BAR_CLASSES.at(metCount) ?? 'bg-border') : 'bg-border'
                )}
              />
            ))}
          </div>

          <ul className="space-y-1.5" aria-label="Password strength requirements">
            {requirements.map((req) => (
              <li key={req.id} className="flex items-center gap-2 text-xs">
                {req.met ? (
                  <CheckCircle2
                    className="h-3.5 w-3.5 shrink-0 text-emerald-600 dark:text-emerald-400"
                    aria-hidden="true"
                  />
                ) : (
                  <span
                    className="h-3.5 w-3.5 shrink-0 rounded-full border border-border-strong bg-card"
                    aria-hidden="true"
                  />
                )}
                <span
                  className={cn(
                    'transition-colors',
                    req.met
                      ? 'font-medium text-emerald-800 dark:text-emerald-300'
                      : 'text-muted-foreground'
                  )}
                >
                  {req.label}
                </span>
              </li>
            ))}
          </ul>
        </div>

        <div className="space-y-2">
          <Label htmlFor="confirmPassword">Confirm new password</Label>
          <div className="relative">
            <Lock
              className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground"
              aria-hidden="true"
            />
            <Input
              id="confirmPassword"
              type={showConfirmPassword ? 'text' : 'password'}
              autoComplete="new-password"
              placeholder="Re-enter your new password"
              value={confirmPassword}
              onChange={(e) => {
                setConfirmPassword(e.target.value);
                if (error) setError('');
              }}
              aria-invalid={passwordsMismatch}
              disabled={loading}
              className="pl-9 pr-10"
              required
            />
            <button
              type="button"
              onClick={() => setShowConfirmPassword((prev) => !prev)}
              aria-label={showConfirmPassword ? 'Hide confirm password' : 'Show confirm password'}
              aria-pressed={showConfirmPassword}
              disabled={loading}
              className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded-md p-1 text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:pointer-events-none disabled:opacity-50"
            >
              {showConfirmPassword ? (
                <EyeOff className="h-4 w-4" aria-hidden="true" />
              ) : (
                <Eye className="h-4 w-4" aria-hidden="true" />
              )}
            </button>
          </div>
          {passwordsMismatch && (
            <p role="alert" className="text-xs font-medium text-destructive">
              Passwords do not match.
            </p>
          )}
          {passwordsMatch && (
            <p className="text-xs font-medium text-emerald-700 dark:text-emerald-300">
              Passwords match.
            </p>
          )}
        </div>

        <div className="pt-1">
          <Button type="submit" className="h-10 w-full text-sm font-semibold" isLoading={loading}>
            {loading ? 'Updating password…' : 'Reset password'}
          </Button>
        </div>
      </form>
    </AuthShell>
  );
}

export default function ResetPasswordPage() {
  return (
    <Suspense
      fallback={
        <AuthShell
          eyebrow="Create New Password"
          title="Reset your password"
          description="Validating reset token…"
          icon={<KeyRound className="h-5 w-5" aria-hidden="true" />}
        >
          <div className="py-6">
            <Loading variant="inline" text="Loading reset form…" />
          </div>
        </AuthShell>
      }
    >
      <ResetPasswordForm />
    </Suspense>
  );
}
