'use client';

import { useMemo } from 'react';
import { Building2, Check, Globe, Lock, ShieldCheck } from 'lucide-react';
import {
  getRoleSidebarAccess,
  PORTAL_STAFF_ROLES,
  ROLES,
} from '@/lib/rbac';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';

export function RoleSidebarAccessPreview({
  roleName,
  branchName,
}: {
  roleName?: string | null;
  branchName?: string | null;
}) {
  const access = useMemo(
    () => (roleName ? getRoleSidebarAccess(roleName) : null),
    [roleName],
  );

  if (!access) {
    return (
      <div className="rounded-xl border border-dashed border-border bg-muted/25 p-3.5 text-xs text-muted-foreground">
        Select a role above to preview the exact sidebar sections and branch visibility granted to this account.
      </div>
    );
  }

  const branchLabel = access.isGlobalAdmin
    ? access.branchScopeNote
    : branchName
      ? `Restricted to ${branchName} only — cannot view or switch to other branches.`
      : access.branchScopeNote;

  return (
    <div
      className="space-y-3 rounded-xl border border-border bg-muted/35 p-3.5 text-xs"
      aria-live="polite"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="inline-flex items-center gap-1.5 font-semibold text-foreground">
          <ShieldCheck className="h-3.5 w-3.5 text-primary" aria-hidden="true" />
          Sidebar Access Preview
        </span>
        <Badge variant={access.isGlobalAdmin ? 'primary' : 'secondary'} className="text-[11px]">
          {access.displayName}
        </Badge>
      </div>

      <div className="space-y-1.5">
        <p className="font-medium text-foreground">Can access these sidebar sections:</p>
        <div className="flex flex-wrap gap-1.5">
          {access.allowedSections.map((section) => (
            <span
              key={section.id}
              className="inline-flex items-center gap-1 rounded-md border border-primary/25 bg-primary/10 px-2 py-0.5 text-[11px] font-medium text-primary"
            >
              <Check className="h-3 w-3 shrink-0" aria-hidden="true" />
              {section.name}
            </span>
          ))}
        </div>
      </div>

      <div className="flex items-start gap-1.5 rounded-lg border border-border/70 bg-background/70 px-2.5 py-2 text-[11px] text-muted-foreground">
        {access.isGlobalAdmin ? (
          <Globe className="mt-0.5 h-3.5 w-3.5 shrink-0 text-primary" aria-hidden="true" />
        ) : (
          <Building2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-primary" aria-hidden="true" />
        )}
        <span>{branchLabel}</span>
      </div>

      {access.restrictedSections.length > 0 ? (
        <p className="flex items-center gap-1.5 text-[11px] text-muted-foreground">
          <Lock className="h-3 w-3 shrink-0" aria-hidden="true" />
          <span>
            All other sidebar sections ({access.restrictedSections.length}) are hidden and blocked for
            this role.
          </span>
        </p>
      ) : (
        <p className="text-[11px] font-medium text-primary">
          Full unrestricted access across every sidebar section and institute branch.
        </p>
      )}
    </div>
  );
}

export function RolePermissionsOverviewPanel() {
  const summaries = useMemo(
    () => PORTAL_STAFF_ROLES.map((role) => getRoleSidebarAccess(role)),
    [],
  );

  return (
    <Card className="border-primary/20 bg-card shadow-xs">
      <CardHeader className="pb-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <CardTitle className="flex items-center gap-2 text-base">
              <ShieldCheck className="h-4 w-4 text-primary" aria-hidden="true" />
              Role Permissions Overview
            </CardTitle>
            <CardDescription className="mt-0.5">
              Compare exact sidebar sections and branch visibility granted to each portal staff role.
            </CardDescription>
          </div>
          <Badge variant="outline" className="text-[11px]">
            {summaries.length} Portal Roles
          </Badge>
        </div>
      </CardHeader>
      <CardContent className="grid gap-3 md:grid-cols-2">
        {summaries.map((item) => {
          const isGlobal = item.role === ROLES.SUPER_ADMIN;
          return (
            <div
              key={item.role}
              className="flex flex-col justify-between gap-3 rounded-xl border border-border bg-muted/25 p-3.5"
            >
              <div className="space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-semibold text-foreground">{item.displayName}</span>
                  <Badge variant={isGlobal ? 'primary' : 'secondary'} className="text-[10px]">
                    {isGlobal ? 'All Branches' : 'Assigned Branch Only'}
                  </Badge>
                </div>

                <div className="flex flex-wrap gap-1.5">
                  {item.allowedSections.map((sec) => (
                    <span
                      key={sec.id}
                      className="inline-flex items-center rounded-md border border-primary/20 bg-primary/10 px-2 py-0.5 text-[11px] font-medium text-primary"
                    >
                      {sec.name}
                    </span>
                  ))}
                </div>
              </div>

              <div className="flex items-center justify-between border-t border-border/60 pt-2 text-[11px] text-muted-foreground">
                <span className="numeric font-medium text-foreground">
                  {item.allowedSections.length} sidebar sections enabled
                </span>
                <span>
                  {item.restrictedSections.length === 0
                    ? 'Full global access'
                    : `${item.restrictedSections.length} hidden`}
                </span>
              </div>
            </div>
          );
        })}
      </CardContent>
    </Card>
  );
}
