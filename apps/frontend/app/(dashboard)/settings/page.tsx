'use client';

import { Suspense, useEffect, useState } from 'react';
import Image from 'next/image';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  AlertTriangle,
  ArrowUpRight,
  Bell,
  Building2,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Copy,
  Download,
  Eye,
  EyeOff,
  KeyRound,
  Lock,
  Monitor,
  Moon,
  RotateCcw,
  ShieldCheck,
  ShieldOff,
  Smartphone,
  Sun,
} from 'lucide-react';
import { toast } from 'sonner';

import { apiClient } from '@/lib/api/client';
import { getApiErrorMessage } from '@/lib/api-error';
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
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { PageHeader } from '@/components/ui/page-header';
import { Skeleton } from '@/components/ui/skeleton';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { InstituteSettingsTab } from '@/components/settings/institute-settings-tab';
import { AuditLogsTab } from '@/components/settings/audit-logs-tab';
import { WhatsappSettingsTab } from '@/components/settings/whatsapp-settings-tab';
import { cn } from '@/lib/utils';

interface MfaStatusResponse {
  mfaEnabled: boolean;
  backupCodesRemaining: number;
}

interface MfaSetupResponse {
  qrCodeDataUrl: string;
  manualEntryKey: string;
  otpauthUrl: string;
}

interface ConfirmMfaResponse {
  success: boolean;
  backupCodes: string[];
}

const THEME_OPTIONS: Array<{ value: ThemeMode; label: string; icon: typeof Sun }> = [
  { value: 'light', label: 'Light', icon: Sun },
  { value: 'dark', label: 'Dark', icon: Moon },
  { value: 'system', label: 'System', icon: Monitor },
];

function SettingsPageContent() {
  const searchParams = useSearchParams();
  const requestedTab = searchParams.get('tab');
  const user = useAuthStore((s) => s.user);
  const activeBranchId = useAuthStore((s) => s.activeBranchId);
  const queryClient = useQueryClient();
  const { theme, resolvedTheme, setTheme, mounted } = useTheme();
  const isSuperAdmin = user?.role === 'SUPER_ADMIN';
  const isBranchAdmin = user?.role === 'BRANCH_ADMIN';
  const canEditInstitute = isSuperAdmin || isBranchAdmin;
  const canViewAuditLogs = isSuperAdmin || isBranchAdmin;
  const [activeTab, setActiveTab] = useState(() => {
    if (requestedTab === 'whatsapp' && canEditInstitute) return 'whatsapp';
    if (requestedTab === 'audit' && canViewAuditLogs) return 'audit';
    if (requestedTab === 'admin' && canEditInstitute) return 'admin';
    if (requestedTab === 'account') return 'account';
    return canEditInstitute ? 'institute' : 'account';
  });

  useEffect(() => {
    if (!requestedTab) return;
    if (requestedTab === 'whatsapp' && canEditInstitute) setActiveTab('whatsapp');
    else if (requestedTab === 'audit' && canViewAuditLogs) setActiveTab('audit');
    else if (requestedTab === 'admin' && canEditInstitute) setActiveTab('admin');
    else if (requestedTab === 'institute') setActiveTab('institute');
    else if (requestedTab === 'account') setActiveTab('account');
  }, [requestedTab, canEditInstitute, canViewAuditLogs]);

  // SuperAdmin MFA State
  const [mfaSetupData, setMfaSetupData] = useState<MfaSetupResponse | null>(null);
  const [showManualKey, setShowManualKey] = useState(false);
  const [mfaToken, setMfaToken] = useState('');
  const [mfaTokenError, setMfaTokenError] = useState('');
  const [issuedBackupCodes, setIssuedBackupCodes] = useState<string[]>([]);
  const [copiedSecret, setCopiedSecret] = useState(false);
  const [copiedBackup, setCopiedBackup] = useState(false);

  // Disable MFA Dialog State
  const [isDisableOpen, setIsDisableOpen] = useState(false);
  const [disablePassword, setDisablePassword] = useState('');
  const [showDisablePassword, setShowDisablePassword] = useState(false);
  const [disableToken, setDisableToken] = useState('');
  const [disableErrors, setDisableErrors] = useState<{ password?: string; token?: string }>({});

  // Change Password State
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showCurrent, setShowCurrent] = useState(false);
  const [showNew, setShowNew] = useState(false);
  const [showConfirm, setShowConfirm] = useState(false);
  const [passwordErrors, setPasswordErrors] = useState<{
    current?: string;
    next?: string;
    confirm?: string;
  }>({});

  const {
    data: mfaStatus,
    isLoading: mfaStatusLoading,
    refetch: refetchMfaStatus,
  } = useQuery<MfaStatusResponse>({
    queryKey: ['auth-mfa-status', user?.id],
    queryFn: async () => (await apiClient.get<MfaStatusResponse>('/auth/mfa/status')).data,
    enabled: isSuperAdmin && activeTab === 'account',
  });

  const setupMfaMutation = useMutation({
    mutationFn: async () => (await apiClient.post<MfaSetupResponse>('/auth/mfa/setup')).data,
    onSuccess: (data) => {
      setMfaSetupData(data);
      setIssuedBackupCodes([]);
      setShowManualKey(false);
      setMfaToken('');
      setMfaTokenError('');
      toast.info('Scan the QR code in Google Authenticator and enter the 6-digit code below.');
    },
    onError: (err: unknown) => {
      toast.error(getApiErrorMessage(err, 'Unable to start two-factor authentication setup.'));
    },
  });

  const confirmMfaMutation = useMutation({
    mutationFn: async (token: string) =>
      (await apiClient.post<ConfirmMfaResponse>('/auth/mfa/confirm-setup', { token })).data,
    onSuccess: (data) => {
      setMfaSetupData(null);
      setMfaToken('');
      setMfaTokenError('');
      setIssuedBackupCodes(data.backupCodes ?? []);
      queryClient.invalidateQueries({ queryKey: ['auth-mfa-status'] });
      toast.success('Google Authenticator 2FA is now enabled.');
    },
    onError: (err: unknown) => {
      const msg = getApiErrorMessage(err, 'Invalid 6-digit verification code.');
      setMfaTokenError(msg);
      toast.error(msg);
    },
  });

  const disableMfaMutation = useMutation({
    mutationFn: async (payload: { password: string; token: string }) =>
      (await apiClient.post<{ success: boolean }>('/auth/mfa/disable', payload)).data,
    onSuccess: () => {
      setIsDisableOpen(false);
      setDisablePassword('');
      setDisableToken('');
      setShowDisablePassword(false);
      setDisableErrors({});
      setIssuedBackupCodes([]);
      setMfaSetupData(null);
      queryClient.invalidateQueries({ queryKey: ['auth-mfa-status'] });
      toast.success('Two-factor authentication disabled.');
    },
    onError: (err: unknown) => {
      toast.error(getApiErrorMessage(err, 'Unable to disable 2FA. Check your password and code.'));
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
      setPasswordErrors({});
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
      const msg = 'Enter the 6-digit code from Google Authenticator.';
      setMfaTokenError(msg);
      toast.error(msg);
      return;
    }
    setMfaTokenError('');
    confirmMfaMutation.mutate(cleaned);
  };

  const handleDisableMfa = (e: React.FormEvent) => {
    e.preventDefault();
    const errors: { password?: string; token?: string } = {};
    const cleanedToken = disableToken.replace(/\s+/g, '').toUpperCase();

    if (!disablePassword) {
      errors.password = 'Current password is required.';
    }
    if (cleanedToken.length !== 6 && cleanedToken.length !== 8) {
      errors.token = 'Enter a 6-digit authenticator code or 8-character backup code.';
    }

    if (Object.keys(errors).length > 0) {
      setDisableErrors(errors);
      toast.error(Object.values(errors)[0] ?? 'Check verification fields.');
      return;
    }

    setDisableErrors({});
    disableMfaMutation.mutate({
      password: disablePassword,
      token: cleanedToken,
    });
  };

  const handleDownloadBackupCodes = (codes: string[]) => {
    const content = [
      'NKC IMS - SUPER ADMIN TWO-FACTOR RECOVERY CODES',
      `Account: ${user?.email ?? 'Super Admin'}`,
      `Generated: ${new Date().toISOString()}`,
      '',
      'Store these codes safely offline. Each code can be used once:',
      '',
      ...codes.map((code, index) => `${String(index + 1).padStart(2, '0')}. ${code}`),
    ].join('\n');

    const blob = new Blob([content], { type: 'text/plain;charset=utf-8' });
    const url = window.URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = 'nkc-superadmin-backup-codes.txt';
    document.body.appendChild(link);
    link.click();
    link.remove();
    window.URL.revokeObjectURL(url);
    toast.success('Backup codes downloaded.');
  };

  const handleChangePassword = (e: React.FormEvent) => {
    e.preventDefault();
    const errors: { current?: string; next?: string; confirm?: string } = {};
    if (!currentPassword) {
      errors.current = 'Please enter your current password.';
    }
    if (!isStrongPassword(newPassword)) {
      errors.next =
        'New password must be at least 12 characters with uppercase, lowercase, number, and symbol.';
    }
    if (newPassword !== confirmPassword) {
      errors.confirm = 'New password and confirmation do not match.';
    }
    if (Object.keys(errors).length > 0) {
      setPasswordErrors(errors);
      toast.error(Object.values(errors)[0] ?? 'Please check your password fields.');
      return;
    }
    setPasswordErrors({});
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
  const canManageTemplates = user?.role === 'SUPER_ADMIN' || user?.role === 'BRANCH_ADMIN';

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title="Institute &amp; System Settings"
        description={
          canEditInstitute
            ? 'Configure branch identity & PDF branding, operational hours, security, and multi-branch audit logs.'
            : 'Manage your password, workspace appearance, and institute reference info.'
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

      <Tabs value={activeTab} onValueChange={setActiveTab} className="space-y-6">
        <TabsList className="flex h-auto flex-wrap justify-start gap-1">
          <TabsTrigger value="institute">Institute Profile &amp; Operations</TabsTrigger>
          <TabsTrigger value="account">Account &amp; Security</TabsTrigger>
          {canViewAuditLogs ? (
            <TabsTrigger value="audit">Activity Audit Logs</TabsTrigger>
          ) : null}
          {canManageTemplates ? (
            <TabsTrigger value="whatsapp">WhatsApp API</TabsTrigger>
          ) : null}
          {canManageTemplates ? (
            <TabsTrigger value="admin">Admin Tools</TabsTrigger>
          ) : null}
        </TabsList>

        <TabsContent value="institute">
          <InstituteSettingsTab canEdit={canEditInstitute} />
        </TabsContent>

        <TabsContent value="account">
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
              {/* Super Admin Google Authenticator Two-Factor Authentication Card */}
              <Card>
                <CardHeader>
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <CardTitle className="flex items-center gap-2 text-base">
                      <ShieldCheck className="h-4 w-4 text-primary" aria-hidden="true" />
                      Google Authenticator (2FA)
                    </CardTitle>
                    {mfaStatusLoading ? (
                      <Skeleton className="h-5 w-20 rounded-full" />
                    ) : (
                      <Badge
                        variant={
                          issuedBackupCodes.length > 0 || mfaStatus?.mfaEnabled
                            ? 'success'
                            : mfaSetupData
                              ? 'warning'
                              : 'secondary'
                        }
                        showDot
                      >
                        {issuedBackupCodes.length > 0 || mfaStatus?.mfaEnabled
                          ? 'Enabled'
                          : mfaSetupData
                            ? 'Pending Verification'
                            : 'Not Configured'}
                      </Badge>
                    )}
                  </div>
                  <CardDescription>
                    Super Admin accounts can enforce 6-digit TOTP codes via Google Authenticator or
                    any RFC 6238 authenticator app.
                  </CardDescription>
                </CardHeader>
                <CardContent className="space-y-5">
                  {mfaStatusLoading ? (
                    <div className="space-y-3">
                      <Skeleton className="h-16 w-full rounded-xl" />
                      <Skeleton className="h-9 w-48 rounded-lg" />
                    </div>
                  ) : issuedBackupCodes.length > 0 ? (
                    <div className="space-y-4">
                      <div className="rounded-xl border border-emerald-500/25 bg-emerald-500/10 p-4 text-sm text-emerald-800 dark:text-emerald-300">
                        <div className="flex items-center gap-2 font-semibold">
                          <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden="true" />
                          Step 3 of 3: Save your 10 recovery backup codes
                        </div>
                        <p className="mt-1 text-xs opacity-90">
                          Google Authenticator is now active. Store these single-use recovery codes
                          offline — they will not be shown again in full.
                        </p>
                      </div>

                      <div className="rounded-xl border border-border bg-muted/40 p-4">
                        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                          <div>
                            <h4 className="text-xs font-semibold uppercase tracking-wider text-foreground">
                              One-Time Recovery Codes
                            </h4>
                            <p className="text-xs text-muted-foreground">
                              Each 8-character code can only be used once during MFA login.
                            </p>
                          </div>
                          <div className="flex flex-wrap items-center gap-2">
                            <Button
                              type="button"
                              variant="outline"
                              size="sm"
                              onClick={() =>
                                handleCopyText(issuedBackupCodes.join('\n'), 'backup')
                              }
                            >
                              {copiedBackup ? (
                                <Check className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" />
                              ) : (
                                <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                              )}
                              Copy All
                            </Button>
                            <Button
                              type="button"
                              variant="outline"
                              size="sm"
                              onClick={() => handleDownloadBackupCodes(issuedBackupCodes)}
                            >
                              <Download className="h-3.5 w-3.5" aria-hidden="true" />
                              Download .txt
                            </Button>
                          </div>
                        </div>

                        <div className="grid grid-cols-2 gap-2">
                          {issuedBackupCodes.map((code, index) => (
                            <div
                              key={code}
                              className="numeric flex items-center justify-between rounded-md border border-border bg-card px-3 py-1.5 text-xs font-semibold text-foreground"
                            >
                              <span className="text-[10px] text-muted-foreground">
                                {String(index + 1).padStart(2, '0')}
                              </span>
                              <span>{code}</span>
                            </div>
                          ))}
                        </div>
                      </div>

                      <div className="flex justify-end">
                        <Button
                          type="button"
                          onClick={() => {
                            setIssuedBackupCodes([]);
                            void refetchMfaStatus();
                          }}
                        >
                          <Check className="h-4 w-4" aria-hidden="true" />
                          Done — I saved my codes
                        </Button>
                      </div>
                    </div>
                  ) : mfaSetupData ? (
                    <div className="space-y-5">
                      <div className="flex items-center justify-between gap-2 rounded-lg border border-primary/20 bg-primary-subtle/30 px-3.5 py-2.5 text-xs text-foreground">
                        <span className="flex items-center gap-2 font-medium">
                          <Smartphone className="h-4 w-4 text-primary" aria-hidden="true" />
                          Step 1 of 3: Scan this QR code in Google Authenticator
                        </span>
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          className="h-7 px-2 text-xs"
                          onClick={() => {
                            setMfaSetupData(null);
                            setMfaToken('');
                            setMfaTokenError('');
                          }}
                        >
                          Cancel
                        </Button>
                      </div>

                      <div className="grid grid-cols-1 gap-5 sm:grid-cols-[auto_1fr]">
                        <div
                          className="mx-auto flex h-48 w-48 items-center justify-center rounded-xl border border-border p-2.5 shadow-xs sm:mx-0"
                          style={{ backgroundColor: '#FFFFFF' }}
                        >
                          <Image
                            src={mfaSetupData.qrCodeDataUrl}
                            alt="Google Authenticator setup QR code"
                            width={172}
                            height={172}
                            unoptimized
                            className="h-[172px] w-[172px]"
                          />
                        </div>

                        <div className="space-y-4">
                          <div className="space-y-2">
                            <button
                              type="button"
                              onClick={() => setShowManualKey((prev) => !prev)}
                              aria-expanded={showManualKey}
                              className="inline-flex items-center gap-1.5 text-xs font-medium text-primary hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                            >
                              {showManualKey ? (
                                <ChevronUp className="h-3.5 w-3.5" aria-hidden="true" />
                              ) : (
                                <ChevronDown className="h-3.5 w-3.5" aria-hidden="true" />
                              )}
                              Can&apos;t scan QR? Enter setup key manually
                            </button>

                            {showManualKey && (
                              <div className="space-y-1.5 rounded-lg border border-border bg-muted/40 p-2.5">
                                <p className="text-[11px] font-medium uppercase tracking-wider text-muted-foreground">
                                  Manual Entry Secret
                                </p>
                                <div className="flex items-center gap-2">
                                  <code className="numeric flex-1 truncate rounded-md border border-border bg-card px-2.5 py-1.5 text-xs font-semibold text-foreground">
                                    {mfaSetupData.manualEntryKey}
                                  </code>
                                  <Button
                                    type="button"
                                    variant="outline"
                                    size="icon-sm"
                                    aria-label="Copy setup secret"
                                    onClick={() =>
                                      handleCopyText(mfaSetupData.manualEntryKey, 'secret')
                                    }
                                  >
                                    {copiedSecret ? (
                                      <Check className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" />
                                    ) : (
                                      <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                                    )}
                                  </Button>
                                </div>
                              </div>
                            )}
                          </div>

                          <form onSubmit={handleConfirmMfa} className="space-y-2.5 border-t border-border pt-3">
                            <Label htmlFor="mfa-verify-token">
                              Step 2 of 3: Enter 6-Digit Code <span className="text-destructive">*</span>
                            </Label>
                            <div className="flex flex-wrap gap-2">
                              <Input
                                id="mfa-verify-token"
                                inputMode="numeric"
                                maxLength={6}
                                placeholder="000000"
                                aria-invalid={!!mfaTokenError}
                                className="numeric w-36 text-center text-base font-semibold tracking-widest"
                                value={mfaToken}
                                onChange={(e) => {
                                  setMfaToken(e.target.value.replace(/\D/g, '').slice(0, 6));
                                  if (mfaTokenError) setMfaTokenError('');
                                }}
                                disabled={confirmMfaMutation.isPending}
                              />
                              <Button type="submit" isLoading={confirmMfaMutation.isPending}>
                                {confirmMfaMutation.isPending
                                  ? 'Verifying…'
                                  : 'Verify & Activate'}
                              </Button>
                            </div>
                            {mfaTokenError && (
                              <p className="text-xs font-medium text-destructive">
                                {mfaTokenError}
                              </p>
                            )}
                          </form>
                        </div>
                      </div>
                    </div>
                  ) : mfaStatus?.mfaEnabled ? (
                    <div className="space-y-4">
                      <div className="rounded-xl border border-emerald-500/25 bg-emerald-500/10 p-4 text-sm text-emerald-800 dark:text-emerald-300">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="flex items-center gap-2 font-semibold">
                            <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden="true" />
                            Two-factor authentication is protecting your Super Admin account
                          </div>
                          <Badge
                            variant={
                              mfaStatus.backupCodesRemaining <= 2 ? 'warning' : 'secondary'
                            }
                            className="numeric"
                          >
                            {mfaStatus.backupCodesRemaining} of 10 backup codes remaining
                          </Badge>
                        </div>
                        <p className="mt-1.5 text-xs opacity-90">
                          Sign-ins require a 6-digit code from Google Authenticator or a valid
                          recovery backup code.
                        </p>
                      </div>

                      {mfaStatus.backupCodesRemaining <= 2 && (
                        <div className="flex items-start gap-2.5 rounded-xl border border-amber-500/30 bg-amber-500/10 p-3 text-xs text-amber-800 dark:text-amber-300">
                          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                          <span>
                            Low recovery codes remaining. Rotate your authenticator setup to
                            generate a fresh set of 10 backup codes.
                          </span>
                        </div>
                      )}

                      <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          onClick={() => setupMfaMutation.mutate()}
                          isLoading={setupMfaMutation.isPending}
                        >
                          {!setupMfaMutation.isPending && (
                            <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                          )}
                          Rotate Authenticator
                        </Button>

                        <Button
                          type="button"
                          variant="destructive"
                          size="sm"
                          onClick={() => {
                            setDisablePassword('');
                            setDisableToken('');
                            setDisableErrors({});
                            setIsDisableOpen(true);
                          }}
                        >
                          <ShieldOff className="h-3.5 w-3.5" aria-hidden="true" />
                          Disable 2FA
                        </Button>
                      </div>
                    </div>
                  ) : (
                    <div className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-border bg-muted/35 p-4">
                      <div className="space-y-1">
                        <p className="text-sm font-semibold text-foreground">
                          Protect Super Admin Sign-In with Google Authenticator
                        </p>
                        <p className="text-xs text-muted-foreground">
                          Scan a QR code once to require a 6-digit authenticator code and receive 10
                          emergency recovery codes.
                        </p>
                      </div>
                      <Button
                        type="button"
                        onClick={() => setupMfaMutation.mutate()}
                        isLoading={setupMfaMutation.isPending}
                      >
                        <ShieldCheck className="h-4 w-4" aria-hidden="true" />
                        {setupMfaMutation.isPending
                          ? 'Preparing QR…'
                          : 'Enable Google Authenticator (2FA)'}
                      </Button>
                    </div>
                  )}
                </CardContent>
              </Card>

              {/* Disable 2FA Confirmation Dialog */}
              <Dialog
                open={isDisableOpen}
                onOpenChange={(open) => {
                  if (!disableMfaMutation.isPending) {
                    setIsDisableOpen(open);
                    if (!open) {
                      setDisablePassword('');
                      setDisableToken('');
                      setShowDisablePassword(false);
                      setDisableErrors({});
                    }
                  }
                }}
              >
                <DialogContent className="w-[95vw] sm:max-w-2xl">
                  <DialogHeader>
                    <DialogTitle>Disable Two-Factor Authentication</DialogTitle>
                    <DialogDescription>
                      Confirm your Super Admin password and enter a current Google Authenticator or
                      backup code to turn off 2FA.
                    </DialogDescription>
                  </DialogHeader>

                  <form onSubmit={handleDisableMfa} className="space-y-4 pt-1">
                    <div className="space-y-1.5">
                      <Label htmlFor="disable-mfa-password">
                        Current Password <span className="text-destructive">*</span>
                      </Label>
                      <div className="relative">
                        <Input
                          id="disable-mfa-password"
                          type={showDisablePassword ? 'text' : 'password'}
                          autoComplete="current-password"
                          aria-invalid={!!disableErrors.password}
                          className="pr-10"
                          value={disablePassword}
                          onChange={(e) => {
                            setDisablePassword(e.target.value);
                            if (disableErrors.password) {
                              setDisableErrors((prev) => ({ ...prev, password: undefined }));
                            }
                          }}
                          disabled={disableMfaMutation.isPending}
                        />
                        <button
                          type="button"
                          onClick={() => setShowDisablePassword((prev) => !prev)}
                          aria-label={
                            showDisablePassword ? 'Hide password' : 'Show password'
                          }
                          aria-pressed={showDisablePassword}
                          className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded-md p-1 text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
                        >
                          {showDisablePassword ? (
                            <EyeOff className="h-4 w-4" aria-hidden="true" />
                          ) : (
                            <Eye className="h-4 w-4" aria-hidden="true" />
                          )}
                        </button>
                      </div>
                      {disableErrors.password && (
                        <p className="text-xs font-medium text-destructive">
                          {disableErrors.password}
                        </p>
                      )}
                    </div>

                    <div className="space-y-1.5">
                      <Label htmlFor="disable-mfa-token">
                        6-Digit Code or 8-Character Backup Code{' '}
                        <span className="text-destructive">*</span>
                      </Label>
                      <Input
                        id="disable-mfa-token"
                        autoComplete="off"
                        spellCheck={false}
                        maxLength={8}
                        placeholder="123456 or A1B2C3D4"
                        aria-invalid={!!disableErrors.token}
                        className="numeric uppercase tracking-widest"
                        value={disableToken}
                        onChange={(e) => {
                          setDisableToken(
                            e.target.value.replace(/[^a-zA-Z0-9]/g, '').toUpperCase().slice(0, 8),
                          );
                          if (disableErrors.token) {
                            setDisableErrors((prev) => ({ ...prev, token: undefined }));
                          }
                        }}
                        disabled={disableMfaMutation.isPending}
                      />
                      {disableErrors.token && (
                        <p className="text-xs font-medium text-destructive">
                          {disableErrors.token}
                        </p>
                      )}
                    </div>

                    <DialogFooter className="border-t border-border pt-4">
                      <Button
                        type="button"
                        variant="outline"
                        disabled={disableMfaMutation.isPending}
                        onClick={() => setIsDisableOpen(false)}
                      >
                        Cancel
                      </Button>
                      <Button
                        type="submit"
                        variant="destructive"
                        isLoading={disableMfaMutation.isPending}
                      >
                        {disableMfaMutation.isPending ? 'Disabling…' : 'Confirm Disable'}
                      </Button>
                    </DialogFooter>
                  </form>
                </DialogContent>
              </Dialog>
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
                  <Label htmlFor="current-password">
                    Current Password <span className="text-destructive">*</span>
                  </Label>
                  <div className="relative">
                    <Lock
                      className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground"
                      aria-hidden="true"
                    />
                    <Input
                      id="current-password"
                      type={showCurrent ? 'text' : 'password'}
                      required
                      aria-invalid={!!passwordErrors.current}
                      autoComplete="current-password"
                      className="pl-9 pr-10"
                      value={currentPassword}
                      onChange={(e) => {
                        setCurrentPassword(e.target.value);
                        if (passwordErrors.current) {
                          setPasswordErrors((prev) => ({ ...prev, current: undefined }));
                        }
                      }}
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
                  {passwordErrors.current && (
                    <p className="text-xs font-medium text-destructive">{passwordErrors.current}</p>
                  )}
                </div>

                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                  <div className="space-y-1.5">
                    <Label htmlFor="new-password">
                      New Password <span className="text-destructive">*</span>
                    </Label>
                    <div className="relative">
                      <Lock
                        className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground"
                        aria-hidden="true"
                      />
                      <Input
                        id="new-password"
                        type={showNew ? 'text' : 'password'}
                        required
                        aria-invalid={!!passwordErrors.next}
                        autoComplete="new-password"
                        placeholder="Minimum 12 characters"
                        className="pl-9 pr-10"
                        value={newPassword}
                        onChange={(e) => {
                          setNewPassword(e.target.value);
                          if (passwordErrors.next) {
                            setPasswordErrors((prev) => ({ ...prev, next: undefined }));
                          }
                        }}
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
                    {passwordErrors.next && (
                      <p className="text-xs font-medium text-destructive">{passwordErrors.next}</p>
                    )}
                  </div>

                  <div className="space-y-1.5">
                    <Label htmlFor="confirm-password">
                      Confirm New Password <span className="text-destructive">*</span>
                    </Label>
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
                        aria-invalid={
                          !!passwordErrors.confirm ||
                          (confirmPassword.length > 0 && newPassword !== confirmPassword)
                        }
                        className="pl-9 pr-10"
                        value={confirmPassword}
                        onChange={(e) => {
                          setConfirmPassword(e.target.value);
                          if (passwordErrors.confirm) {
                            setPasswordErrors((prev) => ({ ...prev, confirm: undefined }));
                          }
                        }}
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
                    {passwordErrors.confirm && (
                      <p className="text-xs font-medium text-destructive">
                        {passwordErrors.confirm}
                      </p>
                    )}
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
        </TabsContent>

        {canViewAuditLogs ? (
          <TabsContent value="audit">
            <AuditLogsTab isSuperAdmin={isSuperAdmin} />
          </TabsContent>
        ) : null}

        {canManageTemplates ? (
          <TabsContent value="whatsapp">
            <WhatsappSettingsTab />
          </TabsContent>
        ) : null}

        {canManageTemplates ? (
          <TabsContent value="admin">
            <div className="grid gap-4 md:grid-cols-3">
              <Card>
                <CardHeader>
                  <CardTitle className="text-base">Notification Templates</CardTitle>
                  <CardDescription>
                    Customize automated WhatsApp, Email, and Fee Reminder templates.
                  </CardDescription>
                </CardHeader>
                <CardContent>
                  <Button variant="outline" size="sm" asChild className="w-full">
                    <Link href="/settings/notifications">
                      Open Notification Studio
                      <ArrowUpRight className="ml-1.5 h-3.5 w-3.5" />
                    </Link>
                  </Button>
                </CardContent>
              </Card>

              <Card>
                <CardHeader>
                  <CardTitle className="text-base">Employees &amp; Payroll</CardTitle>
                  <CardDescription>
                    Manage teaching faculty, support staff R2 documents, and salary runs.
                  </CardDescription>
                </CardHeader>
                <CardContent className="flex gap-2">
                  <Button variant="outline" size="sm" asChild className="flex-1">
                    <Link href="/employees">Employees</Link>
                  </Button>
                  <Button variant="outline" size="sm" asChild className="flex-1">
                    <Link href="/hr/payroll">Payroll</Link>
                  </Button>
                </CardContent>
              </Card>

              {isSuperAdmin ? (
                <Card>
                  <CardHeader>
                    <CardTitle className="text-base">Branch Administration</CardTitle>
                    <CardDescription>
                      Create and configure multi-branch campuses and staff access roles.
                    </CardDescription>
                  </CardHeader>
                  <CardContent className="flex gap-2">
                    <Button variant="outline" size="sm" asChild className="flex-1">
                      <Link href="/branches">Branches</Link>
                    </Button>
                    <Button variant="outline" size="sm" asChild className="flex-1">
                      <Link href="/staff">Staff &amp; RBAC</Link>
                    </Button>
                  </CardContent>
                </Card>
              ) : null}
            </div>
          </TabsContent>
        ) : null}
      </Tabs>
    </div>
  );
}

export default function SettingsPage() {
  return (
    <Suspense
      fallback={
        <div className="space-y-4">
          <Skeleton className="h-16 w-full rounded-xl" />
          <Skeleton className="h-80 w-full rounded-xl" />
        </div>
      }
    >
      <SettingsPageContent />
    </Suspense>
  );
}
