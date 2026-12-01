'use client';

import { useMemo } from 'react';
import { CheckCircle2 } from 'lucide-react';

import { cn } from '@/lib/utils';

export interface PasswordRequirement {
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

export function getPasswordRequirements(password: string): PasswordRequirement[] {
  return [
    { id: 'length', label: 'At least 12 characters', met: password.length >= 12 },
    { id: 'upper', label: 'One uppercase letter (A–Z)', met: /[A-Z]/.test(password) },
    { id: 'lower', label: 'One lowercase letter (a–z)', met: /[a-z]/.test(password) },
    { id: 'number', label: 'One number (0–9)', met: /[0-9]/.test(password) },
    { id: 'symbol', label: 'One special character (!@#$…)', met: /[^A-Za-z0-9]/.test(password) },
  ];
}

export function isStrongPassword(password: string): boolean {
  return getPasswordRequirements(password).every((req) => req.met);
}

export function PasswordStrengthChecklist({
  password,
  className,
}: {
  password: string;
  className?: string;
}) {
  const requirements = useMemo(() => getPasswordRequirements(password), [password]);
  const metCount = requirements.filter((req) => req.met).length;

  return (
    <div className={cn('space-y-2.5 rounded-lg border border-border bg-muted/40 p-3', className)}>
      <div className="flex items-center justify-between gap-2 text-xs">
        <span className="font-medium text-muted-foreground">Password strength</span>
        <span
          className={cn(
            'font-mono text-[11px] font-semibold uppercase tracking-wider',
            metCount === 5
              ? 'text-emerald-700 dark:text-emerald-300'
              : metCount >= 3
                ? 'text-amber-700 dark:text-amber-300'
                : metCount > 0
                  ? 'text-rose-700 dark:text-rose-300'
                  : 'text-muted-foreground',
          )}
        >
          {password.length > 0 ? (STRENGTH_LABELS.at(metCount) ?? 'Pending') : 'Pending'}
        </span>
      </div>

      <div className="grid grid-cols-5 gap-1.5" aria-hidden="true">
        {[1, 2, 3, 4, 5].map((step) => (
          <span
            key={step}
            className={cn(
              'h-1.5 rounded-full transition-colors duration-200',
              metCount >= step ? (STRENGTH_BAR_CLASSES.at(metCount) ?? 'bg-border') : 'bg-border',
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
                  : 'text-muted-foreground',
              )}
            >
              {req.label}
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}
