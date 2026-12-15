'use client';

import { useEffect, useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import type { CredentialEmailDeliveryResult } from '@nkc/shared-types';

import { apiClient } from '@/lib/api/client';
import { getApiErrorMessage } from '@/lib/api-error';
import { SmartPasswordField } from '@/components/staff/smart-password-field';
import type { CreatedStaffCredentialsSummary } from '@/components/staff/credentials-confirmation-dialog';
import { isStrongPassword } from '@/components/auth/password-strength';
import { Button } from '@/components/ui/button';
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
import { NumericInput } from '@/components/ui/numeric-input';
import { Switch } from '@/components/ui/switch';
import { Textarea } from '@/components/ui/textarea';

const DEFAULT_FORM_DATA = {
  name: '',
  phone: '',
  address: '',
  createAccount: false,
  email: '',
  password: '',
  sendCredentialsEmail: true,
  specialization: '',
  baseSalary: '',
  hourlyRate: '',
};

interface AddTeacherModalProps {
  isOpen: boolean;
  onClose: () => void;
  onAccountCreated?: (summary: CreatedStaffCredentialsSummary) => void;
}

export function AddTeacherModal({
  isOpen,
  onClose,
  onAccountCreated,
}: AddTeacherModalProps) {
  const queryClient = useQueryClient();
  const [formData, setFormData] = useState(DEFAULT_FORM_DATA);
  const [formErrors, setFormErrors] = useState<{
    name?: string;
    phone?: string;
    email?: string;
    password?: string;
  }>({});

  useEffect(() => {
    setFormData(DEFAULT_FORM_DATA);
    setFormErrors({});
  }, [isOpen]);

  const createMutation = useMutation({
    mutationFn: async (data: {
      name: string;
      phone: string;
      address: string;
      createAccount: boolean;
      email: string;
      password: string;
      sendCredentialsEmail: boolean;
      specialization: string;
      baseSalary: number;
      hourlyRate: number;
    }) => {
      return apiClient.post<{
        credentialEmail?: CredentialEmailDeliveryResult;
      }>('/hr/teachers', data);
    },
    onSuccess: (response, variables) => {
      queryClient.invalidateQueries({ queryKey: ['teachers'] });
      queryClient.invalidateQueries({ queryKey: ['hr-overview'] });
      queryClient.invalidateQueries({ queryKey: ['employees'] });
      queryClient.invalidateQueries({ queryKey: ['payroll-ledger'] });

      if (variables.createAccount && response.data?.credentialEmail) {
        const ce = response.data.credentialEmail;
        if (ce.sent) {
          toast.success(`Teacher created and login credentials sent to ${ce.recipient}.`);
        } else if (ce.attempted) {
          toast.warning(
            'Teacher created, but email delivery failed. Please copy and share the credentials manually.',
          );
        } else {
          toast.success('Teacher created and synced. Share login credentials manually.');
        }

        const loginUrl =
          typeof window !== 'undefined' ? `${window.location.origin}/login` : '/login';
        const summary: CreatedStaffCredentialsSummary = {
          name: variables.name,
          email: ce.recipient,
          roleLabel: 'Faculty',
          temporaryPassword: variables.password,
          loginUrl,
          credentialEmail: ce,
        };
        setFormData(DEFAULT_FORM_DATA);
        onClose();
        onAccountCreated?.(summary);
        return;
      }

      toast.success('Teacher created and synced to Employees directory.');
      setFormData(DEFAULT_FORM_DATA);
      onClose();
    },
    onError: (error: unknown) => {
      toast.error(getApiErrorMessage(error, 'Failed to create teacher. Please check inputs.'));
    },
  });

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const errors: {
      name?: string;
      phone?: string;
      email?: string;
      password?: string;
    } = {};

    const trimmedName = formData.name.trim();
    const trimmedPhone = formData.phone.trim();
    const trimmedEmail = formData.email.trim();

    if (trimmedName.length < 2) {
      errors.name = 'Full name must be at least 2 characters.';
    }
    if (trimmedPhone && !/^[+\d\s()-]{7,20}$/.test(trimmedPhone)) {
      errors.phone = 'Enter a valid phone number (7–20 digits/symbols).';
    }
    if (formData.createAccount) {
      if (!trimmedEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmedEmail)) {
        errors.email = 'Enter a valid faculty email address.';
      }
      if (!isStrongPassword(formData.password)) {
        errors.password =
          'Password must be at least 12 characters with uppercase, lowercase, number, and special character.';
      }
    }

    if (Object.keys(errors).length > 0) {
      setFormErrors(errors);
      toast.error(Object.values(errors)[0] ?? 'Please fix the highlighted fields.');
      return;
    }

    setFormErrors({});
    createMutation.mutate({
      ...formData,
      name: trimmedName,
      phone: trimmedPhone,
      address: formData.address.trim(),
      specialization: formData.specialization.trim(),
      email: trimmedEmail,
      baseSalary: Math.max(0, Math.round((Number(formData.baseSalary) || 0) * 100)),
      hourlyRate: Math.max(0, Math.round((Number(formData.hourlyRate) || 0) * 100)),
    });
  };

  return (
    <Dialog
      open={isOpen}
      onOpenChange={(open) => {
        if (!open && !createMutation.isPending) {
          onClose();
        }
      }}
    >
      <DialogContent className="max-h-[90vh] w-[95vw] sm:max-w-3xl overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Add New Teacher</DialogTitle>
          <DialogDescription>
            Register faculty profile details, monthly/hourly compensation, and optional login access.
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={handleSubmit} autoComplete="off" className="space-y-5 pt-1">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div className="space-y-2">
              <Label htmlFor="teacher-name">
                Full Name <span className="text-destructive">*</span>
              </Label>
              <Input
                id="teacher-name"
                type="text"
                required
                aria-invalid={!!formErrors.name}
                value={formData.name}
                onChange={(e) => {
                  setFormErrors((prev) => ({ ...prev, name: undefined }));
                  setFormData({ ...formData, name: e.target.value });
                }}
                placeholder="Jane Doe"
              />
              {formErrors.name && (
                <p className="text-xs font-medium text-destructive">{formErrors.name}</p>
              )}
            </div>
            <div className="space-y-2">
              <Label htmlFor="teacher-phone">Phone</Label>
              <Input
                id="teacher-phone"
                type="tel"
                className="numeric"
                aria-invalid={!!formErrors.phone}
                value={formData.phone}
                onChange={(e) => {
                  setFormErrors((prev) => ({ ...prev, phone: undefined }));
                  setFormData({ ...formData, phone: e.target.value });
                }}
                placeholder="+91 98765 43210"
              />
              {formErrors.phone && (
                <p className="text-xs font-medium text-destructive">{formErrors.phone}</p>
              )}
            </div>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div className="space-y-2">
              <Label htmlFor="teacher-spec">Specialization</Label>
              <Input
                id="teacher-spec"
                type="text"
                value={formData.specialization}
                onChange={(e) => setFormData({ ...formData, specialization: e.target.value })}
                placeholder="e.g. Organic Chemistry, Physics"
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="teacher-address">Residential Address</Label>
              <Textarea
                id="teacher-address"
                rows={1}
                value={formData.address}
                onChange={(e) => setFormData({ ...formData, address: e.target.value })}
                placeholder="City, Street address"
              />
            </div>
          </div>

          <div className="space-y-3 rounded-xl border border-border bg-muted/35 p-4">
            <div>
              <h4 className="text-sm font-semibold text-foreground">Compensation Model</h4>
              <p className="text-xs text-muted-foreground">
                Configure either a fixed monthly salary OR an hourly session rate. Leave 0 if unused.
              </p>
            </div>
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label htmlFor="teacher-salary">Base Salary (₹/month)</Label>
                <div className="relative">
                  <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 font-mono text-sm text-muted-foreground">
                    ₹
                  </span>
                  <NumericInput
                    id="teacher-salary"
                    allowDecimal
                    maxDecimals={2}
                    placeholder="0"
                    className="bg-card pl-7"
                    value={formData.baseSalary}
                    onValueChange={(value) => setFormData({ ...formData, baseSalary: value })}
                  />
                </div>
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="teacher-hourly">Hourly Rate (₹/hr)</Label>
                <div className="relative">
                  <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 font-mono text-sm text-muted-foreground">
                    ₹
                  </span>
                  <NumericInput
                    id="teacher-hourly"
                    allowDecimal
                    maxDecimals={2}
                    placeholder="0"
                    className="bg-card pl-7"
                    value={formData.hourlyRate}
                    onValueChange={(value) => setFormData({ ...formData, hourlyRate: value })}
                  />
                </div>
              </div>
            </div>
          </div>

          <div className="space-y-4 rounded-xl border border-border bg-muted/35 p-4">
            <div className="flex items-center justify-between gap-3">
              <div className="space-y-0.5">
                <Label htmlFor="create-account" className="cursor-pointer font-semibold">
                  Create Login Account
                </Label>
                <p className="text-xs text-muted-foreground">
                  Provision a Faculty portal login with 12-character strong password rules.
                </p>
              </div>
              <Switch
                id="create-account"
                checked={formData.createAccount}
                onCheckedChange={(checked) => setFormData({ ...formData, createAccount: checked })}
              />
            </div>

            {formData.createAccount && (
              <div className="space-y-3 border-t border-border/80 pt-3">
                <div className="space-y-1.5">
                  <Label htmlFor="teacher-email">
                    Email Address <span className="text-destructive">*</span>
                  </Label>
                  <Input
                    id="teacher-email"
                    name="create-teacher-email"
                    type="email"
                    autoComplete="off"
                    required={formData.createAccount}
                    aria-invalid={!!formErrors.email}
                    className="bg-card"
                    value={formData.email}
                    onChange={(e) => {
                      setFormErrors((prev) => ({ ...prev, email: undefined }));
                      setFormData({ ...formData, email: e.target.value });
                    }}
                    placeholder="faculty@nkcinstitute.in"
                  />
                  {formErrors.email && (
                    <p className="text-xs font-medium text-destructive">{formErrors.email}</p>
                  )}
                </div>

                <SmartPasswordField
                  id="teacher-password"
                  required={formData.createAccount}
                  password={formData.password}
                  onPasswordChange={(nextPassword) => {
                    setFormErrors((prev) => ({ ...prev, password: undefined }));
                    setFormData((prev) => ({ ...prev, password: nextPassword }));
                  }}
                  email={formData.email}
                  error={formErrors.password}
                  inputClassName="bg-card"
                  sendCredentialsEmail={formData.sendCredentialsEmail}
                  onSendCredentialsEmailChange={(checked) =>
                    setFormData((prev) => ({ ...prev, sendCredentialsEmail: checked }))
                  }
                />
              </div>
            )}
          </div>

          <DialogFooter className="border-t border-border pt-4">
            <Button
              type="button"
              variant="outline"
              onClick={onClose}
              disabled={createMutation.isPending}
            >
              Cancel
            </Button>
            <Button type="submit" isLoading={createMutation.isPending}>
              {createMutation.isPending ? 'Creating…' : 'Create Teacher'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
