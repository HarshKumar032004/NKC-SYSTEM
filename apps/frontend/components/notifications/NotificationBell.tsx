'use client';

import { useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { createAppSocket } from '@/lib/socket';
import { Bell, CheckCheck, ExternalLink, Loader2 } from 'lucide-react';
import { toast } from 'sonner';
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from '@/components/ui/popover';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Skeleton } from '@/components/ui/skeleton';
import { apiClient } from '@/lib/api/client';
import { getApiErrorMessage } from '@/lib/api-error';
import { startRouteProgress } from '@/components/ui/route-progress';
import { useAuthStore } from '@/store/auth-store';
import { cn } from '@/lib/utils';

interface NotificationMetadata {
  url?: string;
  type?: string;
  isRead?: boolean;
  readAt?: string;
  [key: string]: unknown;
}

interface NotificationItem {
  id: string;
  title: string;
  body: string;
  channel: string;
  status: string;
  isRead: boolean;
  readAt?: string | null;
  metadata?: NotificationMetadata | null;
  createdAt: string;
}

interface NotificationsResponse {
  notifications: NotificationItem[];
  unreadCount: number;
}

function formatNotificationTime(isoDate: string): string {
  const date = new Date(isoDate);
  if (Number.isNaN(date.getTime())) return '';

  const diffMs = Date.now() - date.getTime();
  const diffMinutes = Math.floor(diffMs / 60_000);
  if (diffMinutes < 1) return 'Just now';
  if (diffMinutes < 60) return `${diffMinutes}m ago`;

  const diffHours = Math.floor(diffMinutes / 60);
  if (diffHours < 24) return `${diffHours}h ago`;

  return new Intl.DateTimeFormat('en-IN', {
    day: 'numeric',
    month: 'short',
  }).format(date);
}

function getSafeActionUrl(url: unknown): { href: string; external: boolean } | null {
  if (typeof url !== 'string' || !url.trim()) return null;
  const trimmed = url.trim();
  if (trimmed.startsWith('/')) {
    return { href: trimmed, external: false };
  }
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
      return { href: parsed.toString(), external: true };
    }
  } catch {
    return null;
  }
  return null;
}

export function NotificationBell() {
  const router = useRouter();
  const queryClient = useQueryClient();
  const user = useAuthStore((s) => s.user);
  const activeBranchId = useAuthStore((s) => s.activeBranchId);

  const queryKey = ['notifications', activeBranchId, user?.id] as const;

  const { data, isLoading, isError } = useQuery<NotificationsResponse>({
    queryKey,
    queryFn: async () => (await apiClient.get<NotificationsResponse>('/notifications')).data,
    enabled: !!user && !!activeBranchId,
    staleTime: 60_000,
    refetchOnWindowFocus: false,
  });

  useEffect(() => {
    if (!user || !activeBranchId) return;

    const socket = createAppSocket('/notifications');
    if (!socket) return;

    const handleNotificationReceived = () => {
      queryClient.invalidateQueries({ queryKey: ['notifications', activeBranchId, user.id] });
    };

    socket.on('notification.received', handleNotificationReceived);

    return () => {
      socket.off('notification.received', handleNotificationReceived);
      socket.disconnect();
    };
  }, [activeBranchId, queryClient, user]);

  const markAsReadMutation = useMutation({
    mutationFn: async (notificationId: string) =>
      (await apiClient.patch(`/notifications/${notificationId}/read`)).data,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey });
    },
    onError: (error: unknown) => {
      toast.error(getApiErrorMessage(error, 'Failed to mark notification as read.'));
    },
  });

  const markAllMutation = useMutation({
    mutationFn: async () => (await apiClient.patch('/notifications/read-all')).data,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey });
    },
    onError: (error: unknown) => {
      toast.error(getApiErrorMessage(error, 'Failed to mark all notifications as read.'));
    },
  });

  const notifications = data?.notifications ?? [];
  const unreadCount = data?.unreadCount ?? 0;

  const handleNotificationClick = (item: NotificationItem) => {
    if (!item.isRead) {
      markAsReadMutation.mutate(item.id);
    }

    const actionTarget = getSafeActionUrl(item.metadata?.url);
    if (actionTarget) {
      if (actionTarget.external) {
        window.open(actionTarget.href, '_blank', 'noopener,noreferrer');
      } else {
        startRouteProgress();
        router.push(actionTarget.href);
      }
    }
  };

  return (
    <Popover>
      <PopoverTrigger asChild>
        <Button
          variant="ghost"
          size="icon"
          className="relative h-9 w-9 rounded-lg border border-transparent text-muted-foreground hover:border-border hover:bg-muted/70 hover:text-foreground"
          aria-label="Notifications"
        >
          <Bell className="h-4 w-4" aria-hidden="true" />
          {unreadCount > 0 && (
            <span
              className="numeric absolute -right-0.5 -top-0.5 inline-flex h-[1.125rem] min-w-[1.125rem] items-center justify-center rounded-full bg-destructive px-1 text-[10px] font-semibold leading-none text-destructive-foreground shadow-xs ring-2 ring-background"
              aria-label={`${unreadCount} unread notifications`}
            >
              {unreadCount > 99 ? '99+' : unreadCount}
            </span>
          )}
        </Button>
      </PopoverTrigger>
      <PopoverContent className="w-80 overflow-hidden p-0 sm:w-96" align="end" sideOffset={8}>
        <div className="flex items-center justify-between border-b border-border bg-muted/40 px-4 py-3">
          <div className="flex items-center gap-2">
            <h2 className="text-sm font-semibold text-foreground">Notifications</h2>
            {unreadCount > 0 && (
              <Badge variant="primary" className="numeric px-1.5 py-0 text-[10px]">
                {unreadCount} new
              </Badge>
            )}
          </div>
          {unreadCount > 0 && (
            <button
              type="button"
              disabled={markAllMutation.isPending}
              onClick={() => markAllMutation.mutate()}
              className="inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-xs font-medium text-primary transition-colors hover:bg-primary-subtle hover:text-primary-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50"
            >
              {markAllMutation.isPending ? (
                <Loader2 className="h-3 w-3 animate-spin" aria-hidden="true" />
              ) : (
                <CheckCheck className="h-3 w-3" aria-hidden="true" />
              )}
              Mark all as read
            </button>
          )}
        </div>
        <div className="max-h-80 overflow-y-auto overscroll-contain divide-y divide-border/80">
          {!activeBranchId ? (
            <div role="status" className="p-6 text-center text-sm text-muted-foreground">
              Select a branch to view notifications
            </div>
          ) : isLoading ? (
            <div role="status" aria-label="Loading notifications" className="space-y-3 p-4">
              {[0, 1, 2].map((item) => (
                <div key={item} className="space-y-1.5">
                  <Skeleton className="h-3.5 w-3/4" />
                  <Skeleton className="h-3 w-full" />
                  <Skeleton className="h-2.5 w-16" />
                </div>
              ))}
            </div>
          ) : isError ? (
            <div role="alert" className="p-6 text-center text-sm text-destructive">
              Unable to load notifications
            </div>
          ) : notifications.length === 0 ? (
            <div role="status" className="p-8 text-center text-sm text-muted-foreground">
              No notifications yet
            </div>
          ) : (
            notifications.map((n) => {
              const safeUrl = getSafeActionUrl(n.metadata?.url);
              return (
                <button
                  key={n.id}
                  type="button"
                  onClick={() => handleNotificationClick(n)}
                  className={cn(
                    'w-full px-4 py-3 text-left transition-colors hover:bg-muted/60 focus-visible:bg-muted/60 focus-visible:outline-none',
                    !n.isRead && 'bg-primary-subtle/50 dark:bg-primary/10',
                  )}
                >
                  <div className="mb-1 flex items-start justify-between gap-2">
                    <span className="flex items-center gap-2 text-sm font-medium text-foreground">
                      {!n.isRead && (
                        <span
                          className="inline-block h-2 w-2 shrink-0 rounded-full bg-primary ring-2 ring-primary/20"
                          aria-label="Unread"
                        />
                      )}
                      <span className={cn(!n.isRead && 'font-semibold')}>{n.title}</span>
                    </span>
                    <span className="numeric shrink-0 text-[11px] text-muted-foreground">
                      {formatNotificationTime(n.createdAt)}
                    </span>
                  </div>
                  <p className="line-clamp-2 text-xs leading-relaxed text-muted-foreground">{n.body}</p>
                  {safeUrl && (
                    <span className="mt-1.5 inline-flex items-center gap-1 text-[11px] font-medium text-primary">
                      Open <ExternalLink className="h-3 w-3" aria-hidden="true" />
                    </span>
                  )}
                </button>
              );
            })
          )}
        </div>
      </PopoverContent>
    </Popover>
  );
}
