'use client';

import type { ReactNode } from 'react';
import Link from 'next/link';
import { Activity, Building2, ShieldCheck } from 'lucide-react';
import { ThemeToggle } from '@/components/theme/theme-toggle';
import { cn } from '@/lib/utils';

interface AuthShellProps {
  title: string;
  description?: ReactNode;
  icon?: ReactNode;
  iconTone?: 'primary' | 'success' | 'destructive';
  eyebrow?: string;
  children: ReactNode;
  footer?: ReactNode;
}

const TRUST_PILLS = [
  {
    label: 'Multi-Branch RLS Isolation',
    icon: Building2,
  },
  {
    label: 'Real-Time Attendance & Fees',
    icon: Activity,
  },
  {
    label: 'Role-Based Access Control',
    icon: ShieldCheck,
  },
] as const;

const iconToneClasses = new Map<NonNullable<AuthShellProps['iconTone']>, string>([
  ['primary', 'border-primary/25 bg-primary-subtle text-primary'],
  ['success', 'border-emerald-500/25 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300'],
  ['destructive', 'border-rose-500/25 bg-rose-500/10 text-rose-700 dark:text-rose-300'],
]);

export function AuthShell({
  title,
  description,
  icon,
  iconTone = 'primary',
  eyebrow,
  children,
  footer,
}: AuthShellProps) {
  return (
    <div className="grid min-h-svh w-full bg-background lg:grid-cols-[1.05fr_1fr]">
      {/* ── LEFT BRAND PANEL (Deep Charcoal + Subtle Emerald Glow) ── */}
      <aside
        aria-label="NKC IMS platform overview"
        className="relative hidden flex-col justify-between overflow-hidden border-r border-white/10 bg-[#111315] p-10 text-[#E7E5E4] lg:flex xl:p-14"
      >
        {/* Subtle Radial Emerald Glows */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -left-24 -top-24 h-96 w-96 rounded-full bg-teal-500/10 blur-3xl"
        />
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -bottom-32 right-0 h-80 w-80 rounded-full bg-teal-400/10 blur-3xl"
        />

        {/* Crisp Geometric Grid Overlay */}
        <svg
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 h-full w-full opacity-[0.06]"
        >
          <defs>
            <pattern id="auth-grid" width="40" height="40" patternUnits="userSpaceOnUse">
              <path
                d="M 40 0 L 0 0 0 40"
                fill="none"
                stroke="#E7E5E4"
                strokeWidth="1"
              />
            </pattern>
          </defs>
          <rect width="100%" height="100%" fill="url(#auth-grid)" />
        </svg>

        {/* Top Brand Wordmark */}
        <div className="relative z-10 flex items-center justify-between">
          <Link
            href="/login"
            className="inline-flex items-center gap-3 rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-400"
          >
            <div className="flex h-10 w-10 items-center justify-center rounded-xl border border-teal-400/30 bg-teal-500/15 text-teal-400 shadow-xs">
              <span className="font-mono text-sm font-bold tracking-tighter">NK</span>
            </div>
            <div className="flex flex-col">
              <span className="text-base font-semibold leading-tight tracking-tight text-[#FAFAF9]">
                NKC IMS
              </span>
              <span className="text-[11px] font-medium uppercase tracking-[0.14em] text-stone-400">
                Institute Suite
              </span>
            </div>
          </Link>
        </div>

        {/* Center Editorial Value Proposition */}
        <div className="relative z-10 my-auto max-w-lg py-12">
          <p className="mb-4 inline-flex items-center gap-2 rounded-md border border-teal-400/20 bg-teal-500/10 px-2.5 py-1 font-mono text-[11px] font-medium uppercase tracking-[0.1em] text-teal-300">
            <span className="h-1.5 w-1.5 rounded-full bg-teal-400" aria-hidden="true" />
            Academic &amp; Operations Core
          </p>
          <h2 className="text-3xl font-semibold leading-[1.15] tracking-tight text-[#FAFAF9] xl:text-4xl">
            Academic operations, unified across every campus.
          </h2>
          <p className="mt-4 max-w-md text-sm leading-relaxed text-stone-400 xl:text-base">
            Coordinate admissions pipelines, live attendance registers, fee ledgers,
            assessments, and faculty payroll inside one branch-isolated workspace.
          </p>

          {/* 3 Trust / Capability Pills */}
          <ul className="mt-8 flex flex-wrap gap-2.5" aria-label="Platform security and operational capabilities">
            {TRUST_PILLS.map(({ label, icon: PillIcon }) => (
              <li
                key={label}
                className="inline-flex items-center gap-2 rounded-lg border border-white/10 bg-[#181B1E]/90 px-3 py-2 text-xs font-medium text-stone-200"
              >
                <PillIcon className="h-3.5 w-3.5 shrink-0 text-teal-400" aria-hidden="true" />
                <span>{label}</span>
              </li>
            ))}
          </ul>
        </div>

        {/* Bottom Editorial Footer */}
        <div className="relative z-10 flex items-center justify-between border-t border-white/10 pt-6 text-xs text-stone-500">
          <span>NKC Institute Management System</span>
          <span className="font-mono text-[11px] text-stone-400">K-12 · JEE · NEET</span>
        </div>
      </aside>

      {/* ── RIGHT FORM CANVAS ── */}
      <main className="relative flex min-h-svh flex-col justify-between bg-background px-4 py-6 sm:px-8 lg:px-12">
        {/* Top Bar (Mobile Brand + Theme Toggle) */}
        <div className="flex items-center justify-between">
          <Link
            href="/login"
            className="inline-flex items-center gap-2.5 rounded-lg lg:invisible"
            aria-label="NKC IMS Home"
          >
            <div className="flex h-8 w-8 items-center justify-center rounded-lg border border-primary/25 bg-primary-subtle text-primary">
              <span className="font-mono text-xs font-bold tracking-tighter">NK</span>
            </div>
            <span className="text-sm font-semibold tracking-tight text-foreground">
              NKC IMS
            </span>
          </Link>

          <ThemeToggle />
        </div>

        {/* Center Elevated Card */}
        <div className="mx-auto my-auto w-full max-w-md py-8">
          <div className="page-enter rounded-2xl border border-border/80 bg-card p-7 shadow-sm sm:p-9">
            <div className="mb-6 space-y-2.5 text-center">
              {icon && (
                <div className="mb-3 flex justify-center">
                  <div
                    className={cn(
                      'flex h-12 w-12 items-center justify-center rounded-xl border shadow-xs',
                      iconToneClasses.get(iconTone)
                    )}
                  >
                    {icon}
                  </div>
                </div>
              )}
              {eyebrow && (
                <p className="font-mono text-[11px] font-medium uppercase tracking-[0.12em] text-muted-foreground">
                  {eyebrow}
                </p>
              )}
              <h1 className="text-2xl font-semibold tracking-tight text-foreground">
                {title}
              </h1>
              {description && (
                <p className="text-sm leading-relaxed text-muted-foreground">
                  {description}
                </p>
              )}
            </div>

            {children}

            {footer && (
              <div className="mt-6 border-t border-border/80 pt-5">
                {footer}
              </div>
            )}
          </div>
        </div>

        {/* Bottom Security Caption */}
        <p className="text-center text-xs text-muted-foreground">
          Protected with HttpOnly session rotation &amp; branch-scoped authorization.
        </p>
      </main>
    </div>
  );
}
