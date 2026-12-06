'use client';

import { Suspense, useCallback, useEffect, useRef, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import Link from 'next/link';
import { useQueryClient } from '@tanstack/react-query';
import { AlertCircle, ArrowLeft, KeyRound, ShieldCheck } from 'lucide-react';
import { AuthShell } from '@/components/auth/auth-shell';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { startRouteProgress } from '@/components/ui/route-progress';
import { apiClient } from '@/lib/api/client';
import { getApiErrorMessage } from '@/lib/api-error';
import { getDefaultRouteForRole, isStudentRole } from '@/lib/rbac';
import { markTabSessionActive } from '@/lib/session-guard';
import { useAuthStore } from '@/store/auth-store';
import { cn } from '@/lib/utils';

const OTP_SLOTS = [0, 1, 2, 3, 4, 5] as const;

function MFAVerificationForm() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const mfaChallengeToken = searchParams.get('challenge');
  const queryClient = useQueryClient();

  const [token, setToken] = useState('');
  const [isBackupMode, setIsBackupMode] = useState(false);
  const [isFocused, setIsFocused] = useState(false);
  const [activeSlot, setActiveSlot] = useState(0);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  const inputRef = useRef<HTMLInputElement>(null);
  const backupInputRef = useRef<HTMLInputElement>(null);
  const isSubmittingRef = useRef(false);

  // Pause background queries during intermediate MFA step and focus initial input
  useEffect(() => {
    queryClient.cancelQueries();
    if (isBackupMode) {
      backupInputRef.current?.focus();
    } else {
      inputRef.current?.focus();
    }
  }, [queryClient, isBackupMode]);

  const submitVerification = useCallback(
    async (codeToVerify: string) => {
      if (isSubmittingRef.current) return;

      const requiredLength = isBackupMode ? 8 : 6;
      if (codeToVerify.length < requiredLength) {
        setError(
          isBackupMode
            ? 'Please enter the full 8-character backup code.'
            : 'Please enter the 6-digit verification code.'
        );
        return;
      }

      if (!mfaChallengeToken) {
        setError('Invalid or expired session. Please sign in again.');
        return;
      }

      isSubmittingRef.current = true;
      setLoading(true);

      try {
        setError('');
        const response = await apiClient.post('/auth/mfa/verify', {
          mfaChallengeToken,
          token: codeToVerify,
        });

        if (response.data?.user) {
          if (isStudentRole(response.data.user.role)) {
            setError('Student accounts cannot access the staff ERP portal.');
            isSubmittingRef.current = false;
            setLoading(false);
            return;
          }
          markTabSessionActive();
          useAuthStore.getState().setAuth(response.data.user);
        }

        queryClient.clear();

        // Keep button & input locked while Next.js completes navigation
        startRouteProgress();
        router.push(getDefaultRouteForRole(response.data?.user?.role));
        router.refresh();
      } catch (err: unknown) {
        setError(getApiErrorMessage(err, 'Invalid verification code. Please try again.'));
        setToken('');
        setActiveSlot(0);
        isSubmittingRef.current = false;
        setLoading(false);
        setTimeout(() => {
          if (isBackupMode) {
            backupInputRef.current?.focus();
          } else {
            inputRef.current?.focus();
          }
        }, 0);
      }
    },
    [isBackupMode, mfaChallengeToken, queryClient, router]
  );

  // Auto-submit once all 6 TOTP digits are entered
  useEffect(() => {
    if (!isBackupMode && token.length === 6 && !loading && !isSubmittingRef.current) {
      void submitVerification(token);
    }
  }, [isBackupMode, token, loading, submitVerification]);

  const handleVerify = (e: React.FormEvent) => {
    e.preventDefault();
    void submitVerification(token);
  };

  const handleOtpChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const cleaned = e.target.value.replace(/\D/g, '').slice(0, 6);
    setToken(cleaned);
    if (error) setError('');
    const cursor = e.target.selectionStart ?? cleaned.length;
    setActiveSlot(Math.min(Math.max(cursor, 0), 5));
  };

  const syncSelectionSlot = () => {
    const el = inputRef.current;
    if (!el) return;
    const cursor = el.selectionStart ?? token.length;
    setActiveSlot(Math.min(Math.max(cursor, 0), 5));
  };

  const handleModeToggle = () => {
    if (loading || isSubmittingRef.current) return;
    setIsBackupMode((prev) => !prev);
    setToken('');
    setActiveSlot(0);
    setError('');
  };

  return (
    <AuthShell
      eyebrow="Super Admin Two-Factor Verification"
      title={isBackupMode ? 'Use a backup code' : 'Verify Super Admin identity'}
      description={
        isBackupMode
          ? 'Enter one of your single-use 8-character recovery codes.'
          : 'Open Google Authenticator or your TOTP app and enter the 6-digit code to finish signing in.'
      }
      icon={
        isBackupMode ? (
          <KeyRound className="h-5 w-5" aria-hidden="true" />
        ) : (
          <ShieldCheck className="h-5 w-5" aria-hidden="true" />
        )
      }
      footer={
        <div className="flex flex-col gap-2">
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={handleModeToggle}
            disabled={loading}
            className="w-full"
          >
            {isBackupMode
              ? 'Use 6-digit Google Authenticator code'
              : 'Use an 8-character backup code'}
          </Button>
          <Button
            variant="ghost"
            type="button"
            size="sm"
            asChild
            disabled={loading}
            className="w-full text-muted-foreground"
          >
            <Link href="/login">
              <ArrowLeft className="h-4 w-4" aria-hidden="true" />
              Back to sign in
            </Link>
          </Button>
        </div>
      }
    >
      <form onSubmit={handleVerify} className="space-y-5">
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

        {!isBackupMode ? (
          <div className="space-y-2.5">
            <Label htmlFor="token" className="block text-center text-xs font-medium uppercase tracking-wider text-muted-foreground">
              6-Digit Google Authenticator Code
            </Label>

            {/* Segmented 6-box visual OTP with accessible single-input overlay */}
            <div className="relative mx-auto max-w-[320px]">
              <input
                id="token"
                ref={inputRef}
                type="text"
                inputMode="numeric"
                autoComplete="one-time-code"
                placeholder="000000"
                maxLength={6}
                value={token}
                onChange={handleOtpChange}
                onFocus={() => {
                  setIsFocused(true);
                  syncSelectionSlot();
                }}
                onBlur={() => setIsFocused(false)}
                onClick={syncSelectionSlot}
                onKeyUp={syncSelectionSlot}
                onSelect={syncSelectionSlot}
                disabled={loading}
                aria-label="6-digit authentication code"
                style={{ WebkitTextFillColor: 'transparent' }}
                className="absolute inset-0 z-10 h-full w-full cursor-text border-0 bg-transparent text-transparent caret-transparent shadow-none selection:bg-transparent placeholder:text-transparent focus:outline-none focus-visible:!border-0 focus-visible:!shadow-none"
              />

              <div className="grid grid-cols-6 gap-2 sm:gap-2.5" aria-hidden="true">
                {OTP_SLOTS.map((slotIdx) => {
                  const char = token.charAt(slotIdx);
                  const isCurrent = isFocused && activeSlot === slotIdx;
                  const isFilled = char !== '';
                  return (
                    <div
                      key={slotIdx}
                      className={cn(
                        'flex h-13 min-h-[3.25rem] items-center justify-center rounded-xl border bg-background font-mono text-2xl font-semibold tracking-tight transition-[border-color,box-shadow,background-color] duration-150',
                        isCurrent
                          ? 'border-primary bg-primary-subtle/40 ring-2 ring-focus/25'
                          : isFilled
                            ? 'border-border-strong bg-card text-foreground'
                            : 'border-border bg-muted/40 text-muted-foreground',
                        loading && 'opacity-60'
                      )}
                    >
                      {isFilled ? (
                        <span className="numeric text-foreground">{char}</span>
                      ) : isCurrent ? (
                        <span className="h-5 w-0.5 animate-pulse rounded-full bg-primary" />
                      ) : (
                        <span className="h-1.5 w-1.5 rounded-full bg-border-strong" />
                      )}
                    </div>
                  );
                })}
              </div>
            </div>

            <p className="text-center text-xs text-muted-foreground">
              Paste or enter all 6 digits — submits automatically.
            </p>
          </div>
        ) : (
          <div className="space-y-2">
            <Label htmlFor="backup-code">8-Character Backup Code</Label>
            <Input
              id="backup-code"
              ref={backupInputRef}
              type="text"
              autoComplete="off"
              spellCheck={false}
              maxLength={8}
              placeholder="A1B2C3D4"
              value={token}
              onChange={(e) => {
                setToken(e.target.value.replace(/[^a-zA-Z0-9]/g, '').toUpperCase().slice(0, 8));
                if (error) setError('');
              }}
              disabled={loading}
              className="numeric h-12 text-center text-lg font-semibold uppercase tracking-[0.28em]"
            />
            <p className="text-center text-xs text-muted-foreground">
              Each recovery code can only be used once.
            </p>
          </div>
        )}

        <Button type="submit" className="h-10 w-full text-sm font-semibold" isLoading={loading}>
          {loading ? 'Verifying…' : isBackupMode ? 'Verify Backup Code' : 'Verify Code'}
        </Button>
      </form>
    </AuthShell>
  );
}

export default function MFAPage() {
  return (
    <Suspense
      fallback={
        <AuthShell
          eyebrow="Super Admin Two-Factor Verification"
          title="Verify Super Admin identity"
          description="Preparing security verification…"
          icon={<ShieldCheck className="h-5 w-5" aria-hidden="true" />}
        >
          <div className="space-y-3 py-4" aria-busy="true" aria-label="Loading verification form">
            <div className="mx-auto h-11 w-full rounded-lg bg-muted animate-pulse" />
            <div className="h-10 w-full rounded-lg bg-muted animate-pulse" />
          </div>
        </AuthShell>
      }
    >
      <MFAVerificationForm />
    </Suspense>
  );
}
