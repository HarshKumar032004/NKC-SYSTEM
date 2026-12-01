'use client';

import { useState } from 'react';
import Image from 'next/image';
import Link from 'next/link';
import { useMutation } from '@tanstack/react-query';
import {
  ArrowUpRight,
  Bell,
  Building2,
  Check,
  CheckCircle2,
  Copy,
  Eye,
  EyeOff,
  KeyRound,
  Lock,
  Monitor,
  Moon,
  ShieldCheck,
  Sun,
} from 'lucide-react';
import { toast } from 'sonner';
import { getApiErrorMessage } from '@/lib/api-error';

import { apiClient } from '@/lib/api/client';
import { useAuthStore } from '@/store/auth-store';
import { useTheme, type ThemeMode } from '@/components/theme/theme-provider';
import {
  isStrongPassword,
  PasswordStrengthChecklist,
} from '@/components/auth/password-strength';
import { Avatar, AvatarFallback } from '@/components/ui/avatar';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { PageHeader } from '@/components/ui/page-header';
import { cn } from '@/lib/utils';

interface MfaSetupResponse {
  secret: string;
  qrCodeDataUrl: string;
  backupCodes: string[];
}

const THEME_OPTIONS: Array<{ value: ThemeMode; label: string; icon: typeof Sun }> = [
  { value: 'light', label: 'Light', icon: Sun },
  { value: 'dark', label: 'Dark', icon: Moon },
  { value: 'system', label: 'System', icon: Monitor },
];

export default function SettingsPage() {
  const user = useAuthStore((s) => s.user);
  const activeBranchId = useAuthStore((s) => s.activeBranchId);
  const { theme, resolvedTheme, setTheme, mounted } = useTheme();

  // MFA Setup State
  const [mfaSetupData, setMfaSetupData] = useState<MfaSetupResponse | null>(null);
  const [mfaToken, setMfaToken] = useState('');
  const [mfaConfirmed, setMfaConfirmed] = useState(false);
  const [copiedSecret, setCopiedSecret] = useState(false);
  const [copiedBackup, setCopiedBackup] = useState(false);

  // Change Password State
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showCurrent, setShowCurrent] = useState(false);
  const [showNew, setShowNew] = useState(false);
  const [showConfirm, setShowConfirm] = useState(false);

  const setupMfaMutation = useMutation({
    mutationFn: async () => (await apiClient.post<MfaSetupResponse>('/auth/mfa/setup')).data,
    onSuccess: (data) => {
      setMfaSetupData(data);
      setMfaConfirmed(false);
      setMfaToken('');
      toast.info('Scan the QR code in your authenticator app and confirm with a 6-digit code.');
    },
    onError: (err: unknown) => {
      toast.error(getApiErrorMessage(err, 'Unable to start two-factor authentication setup.'));
    },
  });

  const confirmMfaMutation = useMutation({
    mutationFn: async (token: string) =>
      (await apiClient.post<{ success: boolean }>('/auth/mfa/confirm-setup', { token })).data,
    onSuccess: () => {
      setMfaConfirmed(true);
      toast.success('Two-factor authentication verified and enabled.');
    },
    onError: (err: unknown) => {
      toast.error(getApiErrorMessage(err, 'Invalid 6-digit verification code.'));
    },
  });

  const changePasswordMutation = useMutation({
    mutationFn: async (payload: { currentPassword: string; newPassword: string }) =>
      (await apiClient.post<{ success: boolean; message?: string }>('/auth/change-password', payload))
        .data,
    onSuccess: (data) => {
      toast.success(data.message || 'Password updated.');
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
    },
    onError: (err: unknown) => {
      toast.error(
        getApiErrorMessage(err, 'Unable to change password. Check your current password and try again.')
      );
    },
  });

  const handleConfirmMfa = (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = mfaToken.replace(/\D/g, '').slice(0, 6);
    if (cleaned.length !== 6) {
      toast.error('Enter the 6-digit code from your authenticator app');
      return;
    }
    confirmMfaMutation.mutate(cleaned);
  };

  const handleChangePassword = (e: React.FormEvent) => {
    e.preventDefault();
    if (!currentPassword) {
      toast.error('Please enter your current password');
      return;
    }
    if (!isStrongPassword(newPassword)) {
      toast.error(
        'New password must be at least 12 characters with uppercase, lowercase, number, and symbol.',
      );
      return;
    }
    if (newPassword !== confirmPassword) {
      toast.error('New password and confirmation do not match');
      return;
    }
    changePasswordMutation.mutate({ currentPassword, newPassword });
  };

  const handleCopyText = async (value: string, target: 'secret' | 'backup') => {
    try {
      await navigator.clipboard.writeText(value);
      if (target === 'secret') {
        setCopiedSecret(true);
        setTimeout(() => setCopiedSecret(false), 2000);
      } else {
        setCopiedBackup(true);
        setTimeout(() => setCopiedBackup(false), 2000);
      }
      toast.success(target === 'secret' ? 'Setup key copied' : 'Backup codes copied');
    } catch {
      toast.error('Clipboard access denied');
    }
  };

  const email = user?.email ?? 'staff@nkcinstitute.in';
  const initials = email.charAt(0).toUpperCase();
  const isSuperAdmin = user?.role === 'SUPER_ADMIN';
  const canManageTemplates = user?.role === 'SUPER_ADMIN' || user?.role === 'BRANCH_ADMIN';

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title="Account & Security Settings"
        description={
          isSuperAdmin
            ? 'Manage personal authentication security, Super Admin two-factor enrollment, workspace appearance, and notification preferences.'
            : 'Manage your password, workspace appearance, and notification preferences.'
        }
      >
        {canManageTemplates && (
          <Button variant="outline" size="sm" asChild>
            <Link href="/settings/notifications">
              <Bell className="h-3.5 w-3.5" aria-hidden="true" />
              Notification Templates
              <ArrowUpRight className="h-3.5 w-3.5" aria-hidden="true" />
            </Link>
          </Button>
        )}
      </PageHeader>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        {/* Left Column: Identity, Theme & Workspace Shortcut */}
        <div className="space-y-6 lg:col-span-5">
          <Card>
            <CardHeader>
              <CardTitle className="text-base">Profile &amp; Workspace</CardTitle>
              <CardDescription>Signed-in staff identity and active branch scope.</CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="flex items-center gap-4">
                <Avatar className="h-14 w-14 rounded-2xl border border-primary/25">
                  <AvatarFallback className="rounded-2xl bg-primary-subtle font-mono text-lg font-bold text-primary">
                    {initials}
                  </AvatarFallback>
                </Avatar>
                <div className="min-w-0 space-y-1">
                  <p className="truncate font-semibold text-foreground">{email}</p>
                  <div className="flex flex-wrap items-center gap-1.5">
                    <Badge variant="primary">{user?.role || 'STAFF'}</Badge>
                    <Badge variant="success" showDot>
                      Session Active
                    </Badge>
                  </div>
                </div>
              </div>

              <div className="space-y-2 rounded-xl border border-border bg-muted/35 p-3.5 text-xs">
                <div className="flex items-center justify-between gap-2">
                  <span className="flex items-center gap-1.5 text-muted-foreground">
                    <Building2 className="h-3.5 w-3.5" aria-hidden="true" />
                    Active Branch ID
                  </span>
                  <span className="numeric font-mono text-foreground">
                    {activeBranchId ? `${activeBranchId.slice(0, 8)}…` : 'Not set'}
                  </span>
                </div>
                <div className="flex items-center justify-between gap-2">
                  <span className="text-muted-foreground">Account ID</span>
                  <span className="numeric font-mono text-foreground">
                    {user?.id ? `${user.id.slice(0, 8)}…` : '—'}
                  </span>
                </div>
              </div>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle className="text-base">Workspace Appearance</CardTitle>
              <CardDescription>
                Choose Warm Alabaster light mode, Warm Obsidian dark mode, or sync with OS.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-3">
              <div className="grid grid-cols-3 gap-2">
                {THEME_OPTIONS.map((opt) => {
                  const Icon = opt.icon;
                  const isActive = mounted && theme === opt.value;
                  return (
                    <button
                      key={opt.value}
                      type="button"
                      aria-pressed={isActive}
                      onClick={() => setTheme(opt.value)}
                      className={cn(
                        'flex flex-col items-center gap-1.5 rounded-xl border p-3 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                        isActive
                          ? 'border-primary bg-primary-subtle text-primary shadow-xs'
                          : 'border-border bg-card text-muted-foreground hover:border-border-strong hover:text-foreground',
                      )}
                    >
                      <Icon className="h-4 w-4" aria-hidden="true" />
                      <span>{opt.label}</span>
                    </button>
                  );
                })}
              </div>
              <p className="text-xs text-muted-foreground">
                Active palette:{' '}
                <span className="font-medium capitalize text-foreground">
                  {mounted ? resolvedTheme : 'light'}
                </span>
              </p>
            </CardContent>
          </Card>

          {canManageTemplates && (
            <Card className="border-primary/25 bg-primary-subtle/20">
              <CardHeader className="pb-3">
                <CardTitle className="flex items-center gap-2 text-base text-primary">
                  <Bell className="h-4 w-4" aria-hidden="true" />
                  Notification Templates Studio
                </CardTitle>
                <CardDescription>
                  Customize WhatsApp, Email, and In-App notification templates for this branch.
                </CardDescription>
              </CardHeader>
              <CardContent>
                <Button variant="outline" size="sm" asChild className="w-full">
                  <Link href="/settings/notifications">
                    Configure Branch Templates
                    <ArrowUpRight className="h-3.5 w-3.5" aria-hidden="true" />
                  </Link>
                </Button>
              </CardContent>
            </Card>
          )}
        </div>

        {/* Right Column: Security & Password */}
        <div className="space-y-6 lg:col-span-7">
          {isSuperAdmin && (
            <>
              {/* Super Admin Two-Factor Authentication Card */}
              <Card>
            <CardHeader>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <CardTitle className="flex items-center gap-2 text-base">
                  <ShieldCheck className="h-4 w-4 text-primary" aria-hidden="true" />
                  Two-Factor Authentication (2FA)
                </CardTitle>
                <Badge variant={mfaConfirmed ? 'success' : 'secondary'} showDot>
                  {mfaConfirmed ? 'Enabled' : mfaSetupData ? 'Pending Verification' : 'TOTP Ready'}
                </Badge>
              </div>
              <CardDescription>
                Protect your account using Google Authenticator, 1Password, or any RFC 6238 TOTP app.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-5">
              {mfaConfirmed ? (
                <div className="rounded-xl border border-emerald-500/25 bg-emerald-500/10 p-4 text-sm text-emerald-800 dark:text-emerald-300">
                  <div className="flex items-center gap-2 font-semibold">
                    <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden="true" />
                    Two-factor authentication is active
                  </div>
                  <p className="mt-1 text-xs opacity-90">
                    Future sign-ins will require a 6-digit TOTP code or one of your 10 single-use backup codes.
                  </p>
                </div>
              ) : mfaSetupData ? (
                <div className="space-y-5">
                  <div className="grid grid-cols-1 gap-5 sm:grid-cols-[auto_1fr]">
                    <div
                      className="mx-auto flex h-48 w-48 items-center justify-center rounded-xl border border-border p-2 shadow-xs sm:mx-0"
                      style={{ backgroundColor: '#FFFFFF' }}
                    >
                      <Image
                        src={mfaSetupData.qrCodeDataUrl}
                        alt="Authenticator setup QR code"
                        width={176}
                        height={176}
                        unoptimized
                        className="h-44 w-44"
                      />
                    </div>

                    <div className="space-y-3">
                      <div>
                        <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                          Manual Setup Key
                        </p>
                        <div className="mt-1.5 flex items-center gap-2">
                          <code className="numeric flex-1 truncate rounded-md border border-border bg-muted px-2.5 py-1.5 text-xs font-semibold text-foreground">
                            {mfaSetupData.secret}
                          </code>
                          <Button
                            type="button"
                            variant="outline"
                            size="icon-sm"
                            aria-label="Copy setup secret"
                            onClick={() => handleCopyText(mfaSetupData.secret, 'secret')}
                          >
                            {copiedSecret ? (
                              <Check className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" />
                            ) : (
                              <Copy className="h-3.5 w-3.5" />
                            )}
                          </Button>
                        </div>
                      </div>

                      <form onSubmit={handleConfirmMfa} className="space-y-2.5 pt-1">
                        <Label htmlFor="mfa-verify-token">Enter 6-Digit Authenticator Code</Label>
                        <div className="flex flex-wrap gap-2">
                          <Input
                            id="mfa-verify-token"
                            inputMode="numeric"
                            maxLength={6}
                            placeholder="123456"
                            className="numeric w-36 text-center text-base font-semibold tracking-widest"
                            value={mfaToken}
                            onChange={(e) => setMfaToken(e.target.value.replace(/\D/g, '').slice(0, 6))}
                            disabled={confirmMfaMutation.isPending}
                          />
                          <Button type="submit" isLoading={confirmMfaMutation.isPending}>
                            {confirmMfaMutation.isPending ? 'Verifying…' : 'Verify & Enable 2FA'}
                          </Button>
                        </div>
                      </form>
                    </div>
                  </div>

                  {mfaSetupData.backupCodes?.length > 0 && (
                    <div className="rounded-xl border border-border bg-muted/40 p-4">
                      <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2">
                        <div>
                          <h4 className="text-xs font-semibold uppercase tracking-wider text-foreground">
                            One-Time Recovery Backup Codes
                          </h4>
                          <p className="text-xs text-muted-foreground">
                            Store these securely offline. Each code can only be used once.
                          </p>
                        </div>
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          onClick={() =>
                            handleCopyText(mfaSetupData.backupCodes.join('\n'), 'backup')
                          }
                        >
                          {copiedBackup ? (
                            <Check className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" />
                          ) : (
                            <Copy className="h-3.5 w-3.5" />
                          )}
                          Copy All
                        </Button>
                      </div>
                      <div className="grid grid-cols-2 gap-2 sm:grid-cols-5">
                        {mfaSetupData.backupCodes.map((code) => (
                          <div
                            key={code}
                            className="numeric rounded-md border border-border bg-card px-2 py-1 text-center text-xs font-semibold text-foreground"
                          >
                            {code}
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              ) : (
                <div className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-border bg-muted/35 p-4">
                  <div className="space-y-1">
                    <p className="text-sm font-semibold text-foreground">
                      Configure or Rotate Authenticator App
                    </p>
                    <p className="text-xs text-muted-foreground">
                      Generates a fresh TOTP QR code and 10 encrypted recovery backup codes.
                    </p>
                  </div>
                  <Button
                    type="button"
                    onClick={() => setupMfaMutation.mutate()}
                    isLoading={setupMfaMutation.isPending}
                  >
                    <ShieldCheck className="h-4 w-4" aria-hidden="true" />
                    {setupMfaMutation.isPending ? 'Preparing 2FA…' : 'Setup / Rotate 2FA'}
                  </Button>
                </div>
              )}
            </CardContent>
          </Card>
            </>
          )}

          {/* Change Password Card */}
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2 text-base">
                <KeyRound className="h-4 w-4 text-primary" aria-hidden="true" />
                Change Password
              </CardTitle>
              <CardDescription>
                Updating your password immediately revokes older refresh sessions across devices.
              </CardDescription>
            </CardHeader>
            <CardContent>
              <form onSubmit={handleChangePassword} className="space-y-4">
                <div className="space-y-1.5">
                  <Label htmlFor="current-password">Current Password</Label>
                  <div className="relative">
                    <Lock
                      className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground"
                      aria-hidden="true"
                    />
                    <Input
                      id="current-password"
                      type={showCurrent ? 'text' : 'password'}
                      required
                      autoComplete="current-password"
                      className="pl-9 pr-10"
                      value={currentPassword}
                      onChange={(e) => setCurrentPassword(e.target.value)}
                      disabled={changePasswordMutation.isPending}
                    />
                    <button
                      type="button"
                      onClick={() => setShowCurrent((prev) => !prev)}
                      aria-label={showCurrent ? 'Hide current password' : 'Show current password'}
                      aria-pressed={showCurrent}
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded-md p-1 text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
                    >
                      {showCurrent ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                    </button>
                  </div>
                </div>

                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                  <div className="space-y-1.5">
                    <Label htmlFor="new-password">New Password</Label>
                    <div className="relative">
                      <Lock
                        className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground"
                        aria-hidden="true"
                      />
                      <Input
                        id="new-password"
                        type={showNew ? 'text' : 'password'}
                        required
                        autoComplete="new-password"
                        placeholder="Minimum 12 characters"
                        className="pl-9 pr-10"
                        value={newPassword}
                        onChange={(e) => setNewPassword(e.target.value)}
                        disabled={changePasswordMutation.isPending}
                      />
                      <button
                        type="button"
                        onClick={() => setShowNew((prev) => !prev)}
                        aria-label={showNew ? 'Hide new password' : 'Show new password'}
                        aria-pressed={showNew}
                        className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded-md p-1 text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
                      >
                        {showNew ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                      </button>
                    </div>
                  </div>

                  <div className="space-y-1.5">
                    <Label htmlFor="confirm-password">Confirm New Password</Label>
                    <div className="relative">
                      <Lock
                        className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground"
                        aria-hidden="true"
                      />
                      <Input
                        id="confirm-password"
                        type={showConfirm ? 'text' : 'password'}
                        required
                        autoComplete="new-password"
                        placeholder="Re-enter new password"
                        aria-invalid={confirmPassword.length > 0 && newPassword !== confirmPassword}
                        className="pl-9 pr-10"
                        value={confirmPassword}
                        onChange={(e) => setConfirmPassword(e.target.value)}
                        disabled={changePasswordMutation.isPending}
                      />
                      <button
                        type="button"
                        onClick={() => setShowConfirm((prev) => !prev)}
                        aria-label={showConfirm ? 'Hide confirmation password' : 'Show confirmation password'}
                        aria-pressed={showConfirm}
                        className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded-md p-1 text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
                      >
                        {showConfirm ? (
                          <EyeOff className="h-4 w-4" />
                        ) : (
                          <Eye className="h-4 w-4" />
                        )}
                      </button>
                    </div>
                  </div>
                </div>

                <PasswordStrengthChecklist password={newPassword} />

                <div className="flex justify-end border-t border-border pt-3">
                  <Button type="submit" isLoading={changePasswordMutation.isPending}>
                    {changePasswordMutation.isPending ? 'Updating Password…' : 'Update Password'}
                  </Button>
                </div>
              </form>
            </CardContent>
          </Card>
        </div>
      </div>
    </div>
  );
}
