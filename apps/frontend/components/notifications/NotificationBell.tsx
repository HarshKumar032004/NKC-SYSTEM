'use client';

import { useState } from 'react';
import { Bell } from 'lucide-react';
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from '@/components/ui/popover';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';

export function NotificationBell() {
  const [notifications, setNotifications] = useState<any[]>([]);
  const [unreadCount, setUnreadCount] = useState(0);

  // Realtime notifications remain disabled until the gateway supports the
  // existing HttpOnly-cookie session transport. This component intentionally
  // does not read or copy access tokens into client JavaScript.

  const markAllAsRead = () => {
    setUnreadCount(0);
    // In a real app, hit an API endpoint to mark these as read in the database
  };

  return (
    <Popover>
      <PopoverTrigger asChild>
        <Button variant="ghost" size="icon" className="relative" aria-label="Notifications">
          <Bell className="h-4 w-4" aria-hidden="true" />
          {unreadCount > 0 && (
            <Badge
              variant="destructive"
              className="absolute -right-1 -top-1 min-w-4 justify-center px-1 py-0 text-[10px]"
              aria-label={`${unreadCount} unread notifications`}
            >
              {unreadCount}
            </Badge>
          )}
        </Button>
      </PopoverTrigger>
      <PopoverContent className="w-80 p-0" align="end">
        <div className="flex items-center justify-between border-b border-border px-4 py-3">
          <h2 className="text-sm font-semibold text-foreground">Notifications</h2>
          {unreadCount > 0 && (
            <button 
              onClick={markAllAsRead}
              className="text-xs text-primary hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus"
            >
              Mark all as read
            </button>
          )}
        </div>
        <div className="max-h-80 overflow-y-auto overscroll-contain">
          {notifications.length === 0 ? (
            <div role="status" className="p-8 text-center text-sm text-content-muted">
              No new notifications
            </div>
          ) : (
            notifications.map((n, idx) => (
              <div key={idx} className="cursor-pointer border-b border-border p-3 hover:bg-surface-muted">
                <div className="mb-1 flex items-start justify-between gap-3">
                  <span className="text-sm font-medium text-foreground">{n.title}</span>
                  <span className="text-[10px] text-content-subtle">Just now</span>
                </div>
                <p className="line-clamp-2 text-xs text-content-muted">{n.body}</p>
              </div>
            ))
          )}
        </div>
      </PopoverContent>
    </Popover>
  );
}
