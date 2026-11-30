import { Suspense } from 'react';
import Link from 'next/link';
import { cookies } from 'next/headers';
import {
  ArrowUpRight,
  Bell,
  Building2,
  Calendar,
  ClipboardList,
  Clock3,
  GraduationCap,
  IndianRupee,
  Users,
} from 'lucide-react';

import { serverFetch } from '@/lib/api/server';
import { getSession } from '@/lib/auth/server';
import { formatCurrencyFromPaise } from '@/lib/formatters/currency';
import { Card, CardContent, CardHeader } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { EmptyState, ErrorState, LoadingState } from '@/components/ui/state-patterns';
import { PageHeader } from '@/components/ui/page-header';
import { Skeleton } from '@/components/ui/skeleton';

function getGreeting(): string {
  const hour = new Date().getHours();
  if (hour < 12) return 'Good morning';
  if (hour < 17) return 'Good afternoon';
  return 'Good evening';
}

function formatDate(value: string | Date, options?: Intl.DateTimeFormatOptions): string {
  return new Intl.DateTimeFormat('en-IN', options ?? {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  }).format(new Date(value));
}

function formatTime(value?: string): string {
  return value?.slice(0, 5) ?? '—';
}

function audienceLabel(audience?: string): string {
  const labels: Record<string, string> = {
    ALL: 'Everyone',
    STUDENTS: 'Students',
    FACULTY: 'Faculty',
    STAFF: 'Staff',
  };
  return labels[audience ?? ''] ?? audience ?? 'Notice';
}

function DashboardLoading() {
  return (
    <div className="flex flex-col gap-8" role="status" aria-live="polite" aria-busy="true">
      <div className="space-y-2">
        <Skeleton className="h-7 w-44" />
        <Skeleton className="h-4 w-64" />
      </div>
      <LoadingState type="card" count={4} />
      <div className="grid gap-5 lg:grid-cols-12">
        {Array.from({ length: 4 }).map((_, index) => (
          <Card key={index} className={index === 0 ? 'lg:col-span-7' : index === 1 ? 'lg:col-span-5' : 'lg:col-span-6'}>
            <CardHeader className="space-y-2">
              <Skeleton className="h-5 w-36" />
              <Skeleton className="h-4 w-52" />
            </CardHeader>
            <CardContent className="space-y-3">
              {Array.from({ length: index === 0 ? 4 : 3 }).map((__, row) => (
                <Skeleton key={row} className="h-12 w-full" />
              ))}
            </CardContent>
          </Card>
        ))}
      </div>
    </div>
  );
}

function SectionHeading({
  title,
  description,
  href,
  hrefLabel = 'View all',
  headingId,
}: {
  title: string;
  description?: string;
  href?: string;
  hrefLabel?: string;
  headingId?: string;
}) {
  return (
    <div className="flex items-start justify-between gap-4">
      <div className="min-w-0">
        <h2 id={headingId} className="text-base font-semibold text-foreground">{title}</h2>
        {description && <p className="mt-1 text-xs text-content-muted">{description}</p>}
      </div>
      {href && (
        <Link
          href={href}
          className="inline-flex shrink-0 items-center gap-1 rounded-md text-xs font-medium text-primary transition-colors hover:text-primary-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus"
        >
          {hrefLabel}
          <ArrowUpRight className="h-3.5 w-3.5" aria-hidden="true" />
        </Link>
      )}
    </div>
  );
}

async function DashboardData({ activeBranchId }: { activeBranchId: string }) {
  let data: any;

  try {
    data = await serverFetch(`/reports/kpis?branchId=${activeBranchId}`, {
      next: { tags: ['dashboard-kpis', activeBranchId], revalidate: 60 },
    });
  } catch {
    return (
      <ErrorState
        title="Dashboard unavailable"
        description="There was an error fetching the current branch dashboard."
      />
    );
  }

  const realtime = data?.realtime;
  const todayLabel = new Date().toLocaleDateString('en-IN', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  });

  return (
    <div className="flex flex-col gap-8">
      <PageHeader
        title={getGreeting()}
        description={`Operational snapshot for ${todayLabel}`}
      />

      <section aria-labelledby="dashboard-kpis-heading" className="flex flex-col gap-3">
        <div className="flex items-center justify-between gap-3">
          <h2 id="dashboard-kpis-heading" className="text-sm font-semibold text-foreground">
            Institute overview
          </h2>
          <span className="text-xs text-content-muted">Current branch</span>
        </div>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
          {[
            {
              title: 'Total students',
              value: realtime?.totalStudents ?? 0,
              description: 'Currently enrolled',
              icon: Users,
              accent: 'bg-primary-subtle text-primary-hover',
            },
            {
              title: 'Active leads',
              value: realtime?.activeLeads ?? 0,
              description: 'New and contacted',
              icon: GraduationCap,
              accent: 'bg-info-subtle text-info',
            },
            {
              title: 'Revenue this month',
              value: formatCurrencyFromPaise(realtime?.revenueThisMonth),
              description: 'Paid fee invoices',
              icon: IndianRupee,
              accent: 'bg-success-subtle text-success',
            },
            {
              title: 'Classes today',
              value: realtime?.todayClasses?.length ?? 0,
              description: 'Scheduled sessions',
              icon: Calendar,
              accent: 'bg-warning-subtle text-warning',
            },
          ].map(({ title, value, description, icon: Icon, accent }) => (
            <Card key={title} className="shadow-xs">
              <CardContent className="p-4">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <p className="text-sm font-medium text-content-muted">{title}</p>
                    <p className="numeric mt-3 truncate text-2xl font-semibold tracking-tight text-foreground">{value}</p>
                    <p className="mt-1 text-xs text-content-muted">{description}</p>
                  </div>
                  <div className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-md ${accent}`}>
                    <Icon className="h-4 w-4" aria-hidden="true" />
                  </div>
                </div>
              </CardContent>
            </Card>
          ))}
        </div>
      </section>

      <section aria-labelledby="dashboard-operations-heading" className="flex flex-col gap-3">
        <div>
          <h2 id="dashboard-operations-heading" className="text-sm font-semibold text-foreground">
            Today and upcoming
          </h2>
          <p className="mt-1 text-xs text-content-muted">The next items that may need attention.</p>
        </div>

        <div className="grid gap-5 lg:grid-cols-12">
          <Card className="min-w-0 overflow-hidden lg:col-span-7">
            <CardHeader>
              <SectionHeading
                title={"Today's schedule"}
                description="Timetable sessions scheduled for today"
                href="/timetable"
              />
            </CardHeader>
            <CardContent className="pt-0">
              {realtime?.todayClasses?.length ? (
                <div className="divide-y divide-border">
                  {realtime.todayClasses.map((session: any) => {
                    const teacherName =
                      session.teacher?.name ??
                      ([session.teacher?.firstName, session.teacher?.lastName]
                        .filter(Boolean)
                        .join(' ') || 'Instructor TBD');
                    return (
                    <div key={session.id} className="grid grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-3 py-3 first:pt-0 last:pb-0">
                      <div className="flex min-w-[4.5rem] flex-col items-center rounded-md border border-primary/20 bg-primary-subtle px-2 py-1.5 text-center">
                        <Clock3 className="mb-0.5 h-3.5 w-3.5 text-primary" aria-hidden="true" />
                        <span className="numeric text-xs font-semibold text-primary-hover">
                          {formatTime(session.startTime)}
                        </span>
                        {session.endTime && (
                          <span className="numeric text-[10px] text-content-muted">to {formatTime(session.endTime)}</span>
                        )}
                      </div>
                      <div className="min-w-0">
                        <p className="truncate text-sm font-medium text-foreground">{session.batch?.name ?? 'Unnamed batch'}</p>
                        <p className="mt-0.5 truncate text-xs text-content-muted">
                          {teacherName}
                        </p>
                      </div>
                      <Badge variant="outline" className="max-w-[8rem] truncate text-[11px]">
                        {session.room?.name ?? 'No room'}
                      </Badge>
                    </div>
                    );
                  })}
                </div>
              ) : (
                <EmptyState
                  icon={Calendar}
                  title="No classes today"
                  description="There are no timetable sessions scheduled for this branch today."
                  className="border-0 bg-transparent py-8"
                />
              )}
            </CardContent>
          </Card>

          <Card className="min-w-0 overflow-hidden border-destructive/20 lg:col-span-5">
            <CardHeader>
              <SectionHeading
                title="Outstanding fees"
                description="Pending invoices ordered by amount"
                href="/fees"
              />
            </CardHeader>
            <CardContent className="pt-0">
              {realtime?.pendingFees?.length ? (
                <div className="divide-y divide-border">
                  {realtime.pendingFees.map((fee: any) => (
                    <div key={fee.id} className="flex items-center justify-between gap-3 py-3 first:pt-0 last:pb-0">
                      <div className="min-w-0">
                        <p className="truncate text-sm font-medium text-foreground">
                          {fee.student?.firstName} {fee.student?.lastName}
                        </p>
                        <p className="mt-0.5 text-xs text-content-muted">
                          Due {formatDate(fee.dueDate)}
                        </p>
                      </div>
                      <span className="numeric shrink-0 text-sm font-semibold text-destructive">
                        {formatCurrencyFromPaise(fee.amount)}
                      </span>
                    </div>
                  ))}
                </div>
              ) : (
                <EmptyState
                  icon={IndianRupee}
                  title="No outstanding fees"
                  description="No pending fee invoices were returned for this branch."
                  className="border-0 bg-transparent py-8"
                />
              )}
            </CardContent>
          </Card>
        </div>
      </section>

      <section aria-labelledby="dashboard-follow-up-heading" className="flex flex-col gap-3">
        <div>
          <h2 id="dashboard-follow-up-heading" className="text-sm font-semibold text-foreground">
            Follow-up queue
          </h2>
          <p className="mt-1 text-xs text-content-muted">Recent records and scheduled academic activity.</p>
        </div>

        <div className="grid gap-5 lg:grid-cols-12">
          <Card className="min-w-0 overflow-hidden lg:col-span-5">
            <CardHeader>
              <SectionHeading
                title="Recent admissions"
                description="Most recently admitted students"
                href="/students"
              />
            </CardHeader>
            <CardContent className="pt-0">
              {realtime?.recentAdmissions?.length ? (
                <div className="divide-y divide-border">
                  {realtime.recentAdmissions.map((student: any) => (
                    <div key={student.id} className="flex items-center justify-between gap-3 py-3 first:pt-0 last:pb-0">
                      <div className="min-w-0">
                        <Link
                          href={`/students/${student.id}`}
                          className="block truncate text-sm font-medium text-foreground transition-colors hover:text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus"
                        >
                          {student.firstName} {student.lastName}
                        </Link>
                      </div>
                      <div className="flex shrink-0 flex-col items-end gap-1">
                        <Badge variant="secondary" className="max-w-[7rem] truncate text-[10px]">
                          {student.enrollments?.[0]?.batch?.name ?? 'No batch'}
                        </Badge>
                        {student.admissionDate && (
                          <time className="text-[10px] text-content-subtle" dateTime={student.admissionDate}>
                            {formatDate(student.admissionDate)}
                          </time>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              ) : (
                <EmptyState
                  icon={GraduationCap}
                  title="No recent admissions"
                  description="Newly admitted students will appear here."
                  className="border-0 bg-transparent py-8"
                />
              )}
            </CardContent>
          </Card>

          <Card className="min-w-0 overflow-hidden lg:col-span-7">
            <CardHeader>
              <SectionHeading
                title="Upcoming exams"
                description="Next scheduled exams"
                href="/exams"
              />
            </CardHeader>
            <CardContent className="pt-0">
              {realtime?.upcomingExams?.length ? (
                <div className="divide-y divide-border">
                  {realtime.upcomingExams.map((exam: any) => (
                    <div key={exam.id} className="flex items-center justify-between gap-3 py-3 first:pt-0 last:pb-0">
                      <div className="min-w-0">
                        <p className="truncate text-sm font-medium text-foreground">{exam.name}</p>
                        <time className="mt-0.5 block text-xs text-content-muted" dateTime={exam.examDate}>
                          {formatDate(exam.examDate)}
                        </time>
                      </div>
                      <Badge variant="info" className="max-w-[9rem] shrink-0 truncate text-[10px]">
                        {exam.batch?.name ?? 'No batch'}
                      </Badge>
                    </div>
                  ))}
                </div>
              ) : (
                <EmptyState
                  icon={ClipboardList}
                  title="No upcoming exams"
                  description="Scheduled exams will appear here when available."
                  className="border-0 bg-transparent py-8"
                />
              )}
            </CardContent>
          </Card>
        </div>
      </section>

      <section aria-labelledby="dashboard-notices-heading">
        <Card>
          <CardHeader>
            <SectionHeading
              headingId="dashboard-notices-heading"
              title="Notice board"
              description="Recent notices for this branch"
            />
          </CardHeader>
          <CardContent className="pt-0">
            {realtime?.recentNotices?.length ? (
              <div className="grid gap-3 md:grid-cols-3">
                {realtime.recentNotices.map((notice: any) => (
                  <article key={notice.id} className="border-l-2 border-info pl-3">
                    <div className="flex items-start justify-between gap-3">
                      <h3 className="min-w-0 text-sm font-medium text-foreground">{notice.title}</h3>
                      <Badge variant="secondary" className="shrink-0 text-[10px]">
                        {audienceLabel(notice.audience)}
                      </Badge>
                    </div>
                    <p className="mt-1 line-clamp-3 text-xs leading-relaxed text-content-muted">{notice.body}</p>
                    {notice.publishedAt && (
                      <time className="mt-2 block text-[10px] text-content-subtle" dateTime={notice.publishedAt}>
                        Published {formatDate(notice.publishedAt)}
                      </time>
                    )}
                  </article>
                ))}
              </div>
            ) : (
              <EmptyState
                icon={Bell}
                title="No active notices"
                description="Branch notices will appear here when published."
                className="border-0 bg-transparent py-8"
              />
            )}
          </CardContent>
        </Card>
      </section>
    </div>
  );
}

export default async function DashboardPage() {
  const cookieStore = await cookies();
  const session = await getSession();
  const activeBranchId = cookieStore.get('activeBranchId')?.value || session?.branchId;

  if (!activeBranchId) {
    return (
      <EmptyState
        icon={Building2}
        title="Select a branch"
        description="Choose an active branch from the application shell to view its dashboard."
      />
    );
  }

  return (
    <Suspense fallback={<DashboardLoading />}>
      <DashboardData activeBranchId={activeBranchId} />
    </Suspense>
  );
}
