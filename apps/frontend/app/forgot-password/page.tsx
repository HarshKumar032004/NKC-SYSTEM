'use client';

import { useState } from 'react';
import Link from 'next/link';
import { isAxiosError } from 'axios';
import { AlertCircle, ArrowLeft, KeyRound, Mail, MailCheck, RotateCcw } from 'lucide-react';
import { AuthShell } from '@/components/auth/auth-shell';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { apiClient } from '@/lib/api/client';

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export default function ForgotPasswordPage() {
  const [email, setEmail] = useState('');
  const [submittedEmail, setSubmittedEmail] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [emailError, setEmailError] = useState('');
  const [success, setSuccess] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = email.trim();
    if (!trimmed) {
      setEmailError('Email address is required.');
      return;
    }
    if (!EMAIL_PATTERN.test(trimmed)) {
      setEmailError('Enter a valid email address.');
      return;
    }

    setLoading(true);
    setError('');
    setEmailError('');

    try {
      await apiClient.post('/auth/forgot-password', { email: trimmed });
      setSubmittedEmail(trimmed);
      setSuccess(true);
    } catch (err: unknown) {
      const message = isAxiosError<{ message?: string }>(err)
        ? err.response?.data?.message
        : undefined;
      setError(message || 'Unable to process your request right now. Please try again.');
    } finally {
      setLoading(false);
    }
  };

  if (success) {
    return (
      <AuthShell
        eyebrow="Recovery Sent"
        title="Check your inbox"
        description={
          <>
            If an account matches <span className="font-medium text-foreground">{submittedEmail}</span>,
            you will receive password reset instructions shortly.
          </>
        }
        icon={<MailCheck className="h-5 w-5" aria-hidden="true" />}
        iconTone="success"
        footer={
          <div className="flex flex-col gap-2">
            <Button asChild className="h-10 w-full text-sm font-semibold">
              <Link href="/login">Back to sign in</Link>
            </Button>
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="w-full"
              onClick={() => {
                setSuccess(false);
                setError('');
              }}
            >
              <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
              Try a different email
            </Button>
          </div>
        }
      >
        <div className="rounded-xl border border-emerald-500/25 bg-emerald-500/10 px-4 py-3.5 text-sm leading-relaxed text-emerald-800 dark:text-emerald-300">
          Reset links expire after <span className="numeric font-semibold">15</span> minutes.
          Check your spam or junk folder if the message does not arrive within a minute.
        </div>
      </AuthShell>
    );
  }

  return (
    <AuthShell
      eyebrow="Account Recovery"
      title="Forgot your password?"
      description="Enter your registered email address and we will send you a password reset link."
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
          <Label htmlFor="email">Email address</Label>
          <div className="relative">
            <Mail
              className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground"
              aria-hidden="true"
            />
            <Input
              id="email"
              type="email"
              autoComplete="email"
              placeholder="admin@nkc.edu.in"
              value={email}
              onChange={(e) => {
                setEmail(e.target.value);
                if (emailError) setEmailError('');
              }}
              aria-invalid={!!emailError}
              aria-describedby={emailError ? 'forgot-email-error' : undefined}
              disabled={loading}
              className="pl-9"
              required
            />
          </div>
          {emailError && (
            <p id="forgot-email-error" role="alert" className="text-xs font-medium text-destructive">
              {emailError}
            </p>
          )}
        </div>

        <div className="pt-1">
          <Button type="submit" className="h-10 w-full text-sm font-semibold" isLoading={loading}>
            {loading ? 'Sending link…' : 'Send reset link'}
          </Button>
        </div>
      </form>
    </AuthShell>
  );
}
