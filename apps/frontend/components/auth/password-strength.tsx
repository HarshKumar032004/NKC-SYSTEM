'use client';

import { useMemo } from 'react';
import { CheckCircle2 } from 'lucide-react';
import {
  evaluatePasswordStrength,
  type PasswordRuleResult,
} from '@nkc/shared-types';

import { cn } from '@/lib/utils';

export type PasswordRequirement = PasswordRuleResult;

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
  return evaluatePasswordStrength(password).rules;
}

export function isStrongPassword(password: string): boolean {
  return evaluatePasswordStrength(password).isValid;
}

export function PasswordStrengthChecklist({
  password,
  className,
}: {
  password: string;
  className?: string;
}) {
  const evaluation = useMemo(() => evaluatePasswordStrength(password), [password]);
  const metCount = evaluation.isValid
    ? 5
    : Math.min(4, evaluation.score);

  return (
    <div className={cn('space-y-2.5 rounded-lg border border-border bg-muted/40 p-3', className)}>
      <div className="flex items-center justify-between gap-2 text-xs">
        <span className="font-medium text-muted-foreground">Password strength</span>
        <span
          className={cn(
            'font-mono text-[11px] font-semibold uppercase tracking-wider',
            evaluation.isValid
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

      <ul className="grid grid-cols-1 gap-1.5 sm:grid-cols-2" aria-label="Password strength requirements">
        {evaluation.rules.map((req) => (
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
