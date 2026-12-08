'use client';

import { useEffect, useState, type FormEvent } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Building2, Clock, Loader2, Receipt, Save, ShieldAlert } from 'lucide-react';
import { toast } from 'sonner';
import { WORKING_DAYS_OPTIONS } from '@nkc/shared-types';

import { apiClient } from '@/lib/api/client';
import { getApiErrorMessage } from '@/lib/api-error';
import { useAuthStore } from '@/store/auth-store';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { EmptyState } from '@/components/ui/empty-state';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { NumericInput } from '@/components/ui/numeric-input';
import { Skeleton } from '@/components/ui/skeleton';

interface InstituteSettingsRecord {
  id: string;
  branchId: string;
  displayName: string;
  tagline: string | null;
  supportEmail: string | null;
  supportPhone: string | null;
  website: string | null;
  address: string | null;
  city: string | null;
  state: string | null;
  pincode: string | null;
  workingDays: string[];
  openingTime: string;
  closingTime: string;
  attendanceCutoffTime: string;
  defaultGracePeriodDays: number;
  receiptPrefix: string;
  enrollmentPrefix: string;
  currencyCode: string;
  lowStockDefaultThreshold: number;
}

const DAY_SHORT_LABELS = new Map<string, string>([
  ['MONDAY', 'Mon'],
  ['TUESDAY', 'Tue'],
  ['WEDNESDAY', 'Wed'],
  ['THURSDAY', 'Thu'],
  ['FRIDAY', 'Fri'],
  ['SATURDAY', 'Sat'],
  ['SUNDAY', 'Sun'],
]);

export function InstituteSettingsTab({ canEdit }: { canEdit: boolean }) {
  const activeBranchId = useAuthStore((s) => s.activeBranchId);
  const queryClient = useQueryClient();

  const {
    data: settings,
    isLoading,
    isError,
    refetch,
  } = useQuery<InstituteSettingsRecord>({
    queryKey: ['institute-settings', activeBranchId],
    queryFn: async () =>
      (await apiClient.get<InstituteSettingsRecord>('/settings/institute')).data,
    enabled: Boolean(activeBranchId),
    staleTime: 5 * 60 * 1000,
  });

  const [displayName, setDisplayName] = useState('');
  const [tagline, setTagline] = useState('');
  const [supportEmail, setSupportEmail] = useState('');
  const [supportPhone, setSupportPhone] = useState('');
  const [website, setWebsite] = useState('');
  const [address, setAddress] = useState('');
  const [city, setCity] = useState('');
  const [stateVal, setStateVal] = useState('');
  const [pincode, setPincode] = useState('');
  const [workingDays, setWorkingDays] = useState<string[]>([
    'MONDAY',
    'TUESDAY',
    'WEDNESDAY',
    'THURSDAY',
    'FRIDAY',
    'SATURDAY',
  ]);
  const [openingTime, setOpeningTime] = useState('08:00');
  const [closingTime, setClosingTime] = useState('19:00');
  const [attendanceCutoffTime, setAttendanceCutoffTime] = useState('10:30');
  const [defaultGracePeriodDays, setDefaultGracePeriodDays] = useState('7');
  const [receiptPrefix, setReceiptPrefix] = useState('NKC-REC');
  const [enrollmentPrefix, setEnrollmentPrefix] = useState('NKC');
  const [currencyCode, setCurrencyCode] = useState('INR');
  const [lowStockDefaultThreshold, setLowStockDefaultThreshold] = useState('10');

  useEffect(() => {
    if (!settings) return;
    setDisplayName(settings.displayName ?? '');
    setTagline(settings.tagline ?? '');
    setSupportEmail(settings.supportEmail ?? '');
    setSupportPhone(settings.supportPhone ?? '');
    setWebsite(settings.website ?? '');
    setAddress(settings.address ?? '');
    setCity(settings.city ?? '');
    setStateVal(settings.state ?? '');
    setPincode(settings.pincode ?? '');
    setWorkingDays(settings.workingDays?.length ? settings.workingDays : ['MONDAY', 'TUESDAY', 'WEDNESDAY', 'THURSDAY', 'FRIDAY', 'SATURDAY']);
    setOpeningTime(settings.openingTime ?? '08:00');
    setClosingTime(settings.closingTime ?? '19:00');
    setAttendanceCutoffTime(settings.attendanceCutoffTime ?? '10:30');
    setDefaultGracePeriodDays(String(settings.defaultGracePeriodDays ?? 7));
    setReceiptPrefix(settings.receiptPrefix ?? 'NKC-REC');
    setEnrollmentPrefix(settings.enrollmentPrefix ?? 'NKC');
    setCurrencyCode(settings.currencyCode ?? 'INR');
    setLowStockDefaultThreshold(String(settings.lowStockDefaultThreshold ?? 10));
  }, [settings]);

  const saveMutation = useMutation({
    mutationFn: async () => {
      const payload = {
        displayName: displayName.trim(),
        tagline: tagline.trim() || null,
        supportEmail: supportEmail.trim() || null,
        supportPhone: supportPhone.trim() || null,
        website: website.trim() || null,
        address: address.trim() || null,
        city: city.trim() || null,
        state: stateVal.trim() || null,
        pincode: pincode.trim() || null,
        workingDays,
        openingTime,
        closingTime,
        attendanceCutoffTime,
        defaultGracePeriodDays: Number.parseInt(defaultGracePeriodDays || '0', 10),
        receiptPrefix: receiptPrefix.trim() || 'NKC-REC',
        enrollmentPrefix: enrollmentPrefix.trim() || 'NKC',
        currencyCode: currencyCode.trim().toUpperCase() || 'INR',
        lowStockDefaultThreshold: Number.parseInt(lowStockDefaultThreshold || '10', 10),
      };
      return (await apiClient.patch<InstituteSettingsRecord>('/settings/institute', payload)).data;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['institute-settings'] });
      toast.success('Institute profile and operational defaults saved. PDF headers updated.');
    },
    onError: (err: unknown) => {
      toast.error(getApiErrorMessage(err, 'Failed to save institute settings.'));
    },
  });

  const toggleDay = (day: string) => {
    if (!canEdit) return;
    setWorkingDays((prev) =>
      prev.includes(day) ? prev.filter((d) => d !== day) : [...prev, day],
    );
  };

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (!canEdit) return;
    if (!displayName.trim()) {
      toast.error('Institute display name is required.');
      return;
    }
    if (openingTime >= closingTime) {
      toast.error('Opening time must be earlier than closing time.');
      return;
    }
    saveMutation.mutate();
  };

  if (isLoading) {
    return (
      <div className="space-y-4">
        <Skeleton className="h-52 w-full rounded-xl" />
        <Skeleton className="h-52 w-full rounded-xl" />
      </div>
    );
  }

  if (isError || !settings) {
    return (
      <EmptyState
        type="error"
        title="Unable to load institute settings"
        description="Retry loading branch configuration."
        retry={refetch}
      />
    );
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-6">
      {!canEdit ? (
        <div className="flex items-center gap-2.5 rounded-xl border border-border bg-muted/40 p-3.5 text-xs text-muted-foreground">
          <ShieldAlert className="h-4 w-4 shrink-0 text-primary" />
          <span>
            Read-only preview. Only Super Admins and Branch Admins can update institute configuration.
          </span>
        </div>
      ) : null}

      {/* Institute Branding & PDF Header Defaults */}
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-base">
            <Building2 className="h-4 w-4 text-primary" />
            Institute Branding &amp; Contact Information
          </CardTitle>
          <CardDescription>
            Displayed automatically on generated Fee Receipts, Student ID Cards, and Exam Report Cards.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="grid gap-4 md:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="inst-display-name">Institute Display Name *</Label>
              <Input
                id="inst-display-name"
                value={displayName}
                onChange={(e) => setDisplayName(e.target.value)}
                disabled={!canEdit}
                required
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="inst-tagline">Tagline / Subtitle</Label>
              <Input
                id="inst-tagline"
                value={tagline}
                onChange={(e) => setTagline(e.target.value)}
                disabled={!canEdit}
                placeholder="e.g. Excellence in Competitive Coaching"
              />
            </div>
          </div>

          <div className="grid gap-4 md:grid-cols-3">
            <div className="space-y-1.5">
              <Label htmlFor="inst-email">Support Email</Label>
              <Input
                id="inst-email"
                type="email"
                value={supportEmail}
                onChange={(e) => setSupportEmail(e.target.value)}
                disabled={!canEdit}
                placeholder="admissions@institute.in"
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="inst-phone">Support Helpline Phone</Label>
              <Input
                id="inst-phone"
                value={supportPhone}
                onChange={(e) => setSupportPhone(e.target.value)}
                disabled={!canEdit}
                placeholder="+91 98110 00000"
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="inst-website">Website URL</Label>
              <Input
                id="inst-website"
                value={website}
                onChange={(e) => setWebsite(e.target.value)}
                disabled={!canEdit}
                placeholder="https://nkcinstitute.in"
              />
            </div>
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="inst-address">Campus Street Address</Label>
            <Input
              id="inst-address"
              value={address}
              onChange={(e) => setAddress(e.target.value)}
              disabled={!canEdit}
              placeholder="Plot / Sector / Landmark"
            />
          </div>

          <div className="grid gap-4 md:grid-cols-3">
            <div className="space-y-1.5">
              <Label htmlFor="inst-city">City</Label>
              <Input
                id="inst-city"
                value={city}
                onChange={(e) => setCity(e.target.value)}
                disabled={!canEdit}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="inst-state">State</Label>
              <Input
                id="inst-state"
                value={stateVal}
                onChange={(e) => setStateVal(e.target.value)}
                disabled={!canEdit}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="inst-pincode">PIN Code</Label>
              <Input
                id="inst-pincode"
                value={pincode}
                onChange={(e) => setPincode(e.target.value)}
                disabled={!canEdit}
                maxLength={20}
              />
            </div>
          </div>
        </CardContent>
      </Card>

      {/* Daily Operations & Working Hours */}
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-base">
            <Clock className="h-4 w-4 text-primary" />
            Campus Working Schedule
          </CardTitle>
          <CardDescription>
            Standard branch operating days, bell timings, and morning attendance cutoff window.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-5">
          <div className="space-y-2">
            <Label>Active Working Days</Label>
            <div className="flex flex-wrap gap-2">
              {WORKING_DAYS_OPTIONS.map((day) => {
                const selected = workingDays.includes(day);
                return (
                  <Button
                    key={day}
                    type="button"
                    size="sm"
                    variant={selected ? 'default' : 'outline'}
                    onClick={() => toggleDay(day)}
                    disabled={!canEdit}
                    className="h-8 px-3 text-xs"
                  >
                    {DAY_SHORT_LABELS.get(day) ?? day}
                  </Button>
                );
              })}
            </div>
          </div>

          <div className="grid gap-4 md:grid-cols-3">
            <div className="space-y-1.5">
              <Label htmlFor="inst-open-time">Opening Time (24h)</Label>
              <Input
                id="inst-open-time"
                type="time"
                value={openingTime}
                onChange={(e) => setOpeningTime(e.target.value)}
                disabled={!canEdit}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="inst-close-time">Closing Time (24h)</Label>
              <Input
                id="inst-close-time"
                type="time"
                value={closingTime}
                onChange={(e) => setClosingTime(e.target.value)}
                disabled={!canEdit}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="inst-cutoff-time">Attendance Cutoff Time</Label>
              <Input
                id="inst-cutoff-time"
                type="time"
                value={attendanceCutoffTime}
                onChange={(e) => setAttendanceCutoffTime(e.target.value)}
                disabled={!canEdit}
              />
            </div>
          </div>
        </CardContent>
      </Card>

      {/* Finance, Prefixes & Inventory Defaults */}
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-base">
            <Receipt className="h-4 w-4 text-primary" />
            Finance, Numbering &amp; Inventory Defaults
          </CardTitle>
        </CardHeader>
        <CardContent className="grid gap-4 md:grid-cols-5">
          <div className="space-y-1.5">
            <Label htmlFor="inst-rec-prefix">Receipt Prefix</Label>
            <Input
              id="inst-rec-prefix"
              value={receiptPrefix}
              onChange={(e) => setReceiptPrefix(e.target.value)}
              disabled={!canEdit}
              maxLength={20}
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="inst-enr-prefix">Enrollment Prefix</Label>
            <Input
              id="inst-enr-prefix"
              value={enrollmentPrefix}
              onChange={(e) => setEnrollmentPrefix(e.target.value)}
              disabled={!canEdit}
              maxLength={20}
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="inst-currency">Currency</Label>
            <Input
              id="inst-currency"
              value={currencyCode}
              onChange={(e) => setCurrencyCode(e.target.value.toUpperCase())}
              disabled={!canEdit}
              maxLength={10}
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="inst-grace-days">Fee Grace Days</Label>
            <NumericInput
              id="inst-grace-days"
              value={defaultGracePeriodDays}
              onValueChange={setDefaultGracePeriodDays}
              disabled={!canEdit}
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="inst-low-stock">Default Low-Stock Min</Label>
            <NumericInput
              id="inst-low-stock"
              value={lowStockDefaultThreshold}
              onValueChange={setLowStockDefaultThreshold}
              disabled={!canEdit}
            />
          </div>
        </CardContent>
      </Card>

      {canEdit ? (
        <div className="flex items-center justify-between gap-4">
          <Badge variant="outline" className="text-xs text-muted-foreground">
            Scoped strictly to active branch
          </Badge>
          <Button type="submit" disabled={saveMutation.isPending}>
            {saveMutation.isPending ? (
              <Loader2 className="mr-1.5 h-4 w-4 animate-spin" />
            ) : (
              <Save className="mr-1.5 h-4 w-4" />
            )}
            Save Institute Settings
          </Button>
        </div>
      ) : null}
    </form>
  );
}
