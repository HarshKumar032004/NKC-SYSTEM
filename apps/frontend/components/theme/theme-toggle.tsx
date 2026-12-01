'use client';

import * as React from 'react';
import { Moon, Sun } from 'lucide-react';
import { useTheme } from '@/components/theme/theme-provider';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';

export function ThemeToggle({ className }: { className?: string }) {
  const { resolvedTheme, toggleTheme, mounted } = useTheme();
  const isDark = mounted && resolvedTheme === 'dark';

  return (
    <Button
      type="button"
      variant="ghost"
      size="icon"
      onClick={toggleTheme}
      disabled={!mounted}
      aria-label={mounted ? (isDark ? 'Switch to light mode' : 'Switch to dark mode') : 'Toggle color theme'}
      title={mounted ? (isDark ? 'Switch to light mode' : 'Switch to dark mode') : 'Toggle theme'}
      className={cn(
        'relative h-9 w-9 rounded-lg border border-transparent text-muted-foreground hover:border-border hover:bg-muted/70 hover:text-foreground',
        className,
      )}
    >
      <Sun
        aria-hidden="true"
        className={cn(
          'h-4 w-4 transition-[transform,opacity] duration-200',
          mounted ? (isDark ? 'scale-0 -rotate-90 opacity-0' : 'scale-100 rotate-0 opacity-100') : 'opacity-60',
        )}
      />
      <Moon
        aria-hidden="true"
        className={cn(
          'absolute h-4 w-4 transition-[transform,opacity] duration-200',
          isDark ? 'scale-100 rotate-0 opacity-100' : 'scale-0 rotate-90 opacity-0',
        )}
      />
      <span className="sr-only">Toggle color theme</span>
    </Button>
  );
}
