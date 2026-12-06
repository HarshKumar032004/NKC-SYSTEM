'use client';

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import { AlertCircle, Eye, EyeOff, Lock, Mail } from 'lucide-react';
import { getApiErrorMessage } from '@/lib/api-error';
import { AuthShell } from '@/components/auth/auth-shell';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { startRouteProgress } from '@/components/ui/route-progress';
import { apiClient } from '@/lib/api/client';
import { getDefaultRouteForRole, isStudentRole } from '@/lib/rbac';
import { markTabSessionActive } from '@/lib/session-guard';
import { useAuthStore, type UserProfile } from '@/store/auth-store';

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export default function LoginPage() {
  const router = useRouter();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [fieldErrors, setFieldErrors] = useState<{ email?: string; password?: string }>({});

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const params = new URLSearchParams(window.location.search);
    const urlError = params.get('error');
    const reason = params.get('reason');
    if (urlError === 'portal_restricted') {
      setError('Student accounts cannot access the staff ERP portal. Please sign in with a staff account.');
    } else if (reason === 'session_ended') {
      setError('Your previous browser session ended. Sign in again to continue.');
    }
  }, []);

  const validateForm = () => {
    const nextErrors: { email?: string; password?: string } = {};
    const trimmedEmail = email.trim();
    if (!trimmedEmail) {
      nextErrors.email = 'Email address is required.';
    } else if (!EMAIL_PATTERN.test(trimmedEmail)) {
      nextErrors.email = 'Enter a valid email address.';
    }
    if (!password) {
      nextErrors.password = 'Password is required.';
    }
    setFieldErrors(nextErrors);
    return Object.keys(nextErrors).length === 0;
  };

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    if (loading || !validateForm()) return;

    setLoading(true);
    try {
      setError('');
      const response = await apiClient.post<{
        user?: UserProfile;
        mfa_required?: boolean;
        mfaChallengeToken?: string;
      }>('/auth/login', {
        email: email.trim(),
        password,
      });

      if (response.data.user) {
        if (isStudentRole(response.data.user.role)) {
          setError('Student accounts cannot access the staff ERP portal.');
          setLoading(false);
          return;
        }
        markTabSessionActive();
        useAuthStore.getState().setAuth(response.data.user);
        startRouteProgress();
        router.push(getDefaultRouteForRole(response.data.user.role));
        router.refresh();
      } else if (response.data.mfa_required && response.data.mfaChallengeToken) {
        startRouteProgress();
        router.push(`/login/mfa?challenge=${encodeURIComponent(response.data.mfaChallengeToken)}`);
      } else {
        setError('Unexpected response from server. Please try again.');
        setLoading(false);
      }
    } catch (err: unknown) {
      setError(getApiErrorMessage(err, 'Invalid credentials. Please check your email and password.'));
      setLoading(false);
    }
  };

  return (
    <AuthShell
      eyebrow="Staff &amp; Admin Access"
      title="Welcome back"
      description="Sign in to access your branch workspace."
      icon={<Lock className="h-5 w-5" aria-hidden="true" />}
    >
      <form onSubmit={handleLogin} noValidate className="space-y-4">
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
                if (fieldErrors.email) setFieldErrors((prev) => ({ ...prev, email: undefined }));
              }}
              aria-invalid={!!fieldErrors.email}
              aria-describedby={fieldErrors.email ? 'email-error' : undefined}
              disabled={loading}
              className="pl-9"
              required
            />
          </div>
          {fieldErrors.email && (
            <p id="email-error" role="alert" className="text-xs font-medium text-destructive">
              {fieldErrors.email}
            </p>
          )}
        </div>

        <div className="space-y-2">
          <div className="flex items-center justify-between gap-2">
            <Label htmlFor="password">Password</Label>
            <Link
              href="/forgot-password"
              className="rounded text-xs font-medium text-primary transition-colors hover:text-primary-hover hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              Forgot password?
            </Link>
          </div>
          <div className="relative">
            <Lock
              className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground"
              aria-hidden="true"
            />
            <Input
              id="password"
              type={showPassword ? 'text' : 'password'}
              autoComplete="current-password"
              placeholder="Enter your password"
              value={password}
              onChange={(e) => {
                setPassword(e.target.value);
                if (fieldErrors.password) setFieldErrors((prev) => ({ ...prev, password: undefined }));
              }}
              aria-invalid={!!fieldErrors.password}
              aria-describedby={fieldErrors.password ? 'password-error' : undefined}
              disabled={loading}
              className="pl-9 pr-10"
              required
            />
            <button
              type="button"
              onClick={() => setShowPassword((prev) => !prev)}
              aria-label={showPassword ? 'Hide password' : 'Show password'}
              aria-pressed={showPassword}
              disabled={loading}
              className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded-md p-1 text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:pointer-events-none disabled:opacity-50"
            >
              {showPassword ? (
                <EyeOff className="h-4 w-4" aria-hidden="true" />
              ) : (
                <Eye className="h-4 w-4" aria-hidden="true" />
              )}
            </button>
          </div>
          {fieldErrors.password && (
            <p id="password-error" role="alert" className="text-xs font-medium text-destructive">
              {fieldErrors.password}
            </p>
          )}
        </div>

        <div className="pt-2">
          <Button type="submit" className="h-10 w-full text-sm font-semibold" isLoading={loading}>
            {loading ? 'Signing in…' : 'Sign in'}
          </Button>
        </div>
      </form>
    </AuthShell>
  );
}
