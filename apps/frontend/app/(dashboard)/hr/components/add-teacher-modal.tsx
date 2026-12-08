'use client';

import { useEffect, useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Eye, EyeOff } from 'lucide-react';
import { toast } from 'sonner';

import { apiClient } from '@/lib/api/client';
import { getApiErrorMessage } from '@/lib/api-error';
import {
  isStrongPassword,
  PasswordStrengthChecklist,
} from '@/components/auth/password-strength';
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
  specialization: '',
  baseSalary: '',
  hourlyRate: '',
};

interface AddTeacherModalProps {
  isOpen: boolean;
  onClose: () => void;
}

export function AddTeacherModal({ isOpen, onClose }: AddTeacherModalProps) {
  const queryClient = useQueryClient();
  const [showPassword, setShowPassword] = useState(false);
  const [formData, setFormData] = useState(DEFAULT_FORM_DATA);
  const [formErrors, setFormErrors] = useState<{
    name?: string;
    phone?: string;
    email?: string;
    password?: string;
  }>({});

  useEffect(() => {
    if (!isOpen) return;
    setFormData(DEFAULT_FORM_DATA);
    setFormErrors({});
    setShowPassword(false);
  }, [isOpen]);

  const createMutation = useMutation({
    mutationFn: async (data: {
      name: string;
      phone: string;
      address: string;
      createAccount: boolean;
      email: string;
      password: string;
      specialization: string;
      baseSalary: number;
      hourlyRate: number;
    }) => {
      return apiClient.post('/hr/teachers', data);
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['teachers'] });
      queryClient.invalidateQueries({ queryKey: ['hr-overview'] });
      queryClient.invalidateQueries({ queryKey: ['employees'] });
      queryClient.invalidateQueries({ queryKey: ['payroll-ledger'] });
      toast.success('Teacher created and synced to Employees directory.');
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
      <DialogContent className="max-h-[90vh] max-w-2xl overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Add New Teacher</DialogTitle>
          <DialogDescription>
            Register faculty profile details, monthly/hourly compensation, and optional login access.
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={handleSubmit} className="space-y-5 pt-1">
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
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                  <div className="space-y-1.5">
                    <Label htmlFor="teacher-email">
                      Email Address <span className="text-destructive">*</span>
                    </Label>
                    <Input
                      id="teacher-email"
                      type="email"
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
                  <div className="space-y-1.5">
                    <Label htmlFor="teacher-password">
                      Temporary Password <span className="text-destructive">*</span>
                    </Label>
                    <div className="relative">
                      <Input
                        id="teacher-password"
                        type={showPassword ? 'text' : 'password'}
                        required={formData.createAccount}
                        aria-invalid={!!formErrors.password}
                        className="bg-card pr-10"
                        placeholder="Minimum 12 characters"
                        value={formData.password}
                        onChange={(e) => {
                          setFormErrors((prev) => ({ ...prev, password: undefined }));
                          setFormData({ ...formData, password: e.target.value });
                        }}
                      />
                      <button
                        type="button"
                        onClick={() => setShowPassword((prev) => !prev)}
                        aria-label={showPassword ? 'Hide password' : 'Show password'}
                        aria-pressed={showPassword}
                        className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded-md p-1 text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                      >
                        {showPassword ? (
                          <EyeOff className="h-4 w-4" aria-hidden="true" />
                        ) : (
                          <Eye className="h-4 w-4" aria-hidden="true" />
                        )}
                      </button>
                    </div>
                  </div>
                </div>
                <PasswordStrengthChecklist password={formData.password} />
                {formErrors.password && (
                  <p className="text-xs font-medium text-destructive">{formErrors.password}</p>
                )}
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
