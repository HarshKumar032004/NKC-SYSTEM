'use client';

import { Suspense, useCallback, useEffect, useRef, useState } from 'react';
import { usePathname, useSearchParams } from 'next/navigation';

const ROUTE_PROGRESS_EVENT = 'nkc:route-progress-start';

export function startRouteProgress(): void {
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent(ROUTE_PROGRESS_EVENT));
  }
}

function RouteProgressInner() {
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const routeKey = `${pathname}?${searchParams.toString()}`;

  const [visible, setVisible] = useState(false);
  const [progress, setProgress] = useState(0);

  const trickleTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const hideTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const safetyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const activeRouteRef = useRef(routeKey);

  const clearTimers = useCallback(() => {
    if (trickleTimerRef.current) {
      clearInterval(trickleTimerRef.current);
      trickleTimerRef.current = null;
    }
    if (hideTimerRef.current) {
      clearTimeout(hideTimerRef.current);
      hideTimerRef.current = null;
    }
    if (safetyTimerRef.current) {
      clearTimeout(safetyTimerRef.current);
      safetyTimerRef.current = null;
    }
  }, []);

  const finishProgress = useCallback(() => {
    if (trickleTimerRef.current) {
      clearInterval(trickleTimerRef.current);
      trickleTimerRef.current = null;
    }
    if (safetyTimerRef.current) {
      clearTimeout(safetyTimerRef.current);
      safetyTimerRef.current = null;
    }

    setProgress(100);
    hideTimerRef.current = setTimeout(() => {
      setVisible(false);
      setProgress(0);
    }, 220);
  }, []);

  const startProgress = useCallback(() => {
    clearTimers();
    setVisible(true);
    setProgress(22);

    trickleTimerRef.current = setInterval(() => {
      setProgress((prev) => {
        if (prev >= 88) return prev;
        const step = Math.max(2, (90 - prev) * 0.22);
        return Math.min(88, Math.round(prev + step));
      });
    }, 180);

    safetyTimerRef.current = setTimeout(() => {
      finishProgress();
    }, 10000);
  }, [clearTimers, finishProgress]);

  useEffect(() => {
    const handleDocumentClick = (event: MouseEvent) => {
      if (
        event.defaultPrevented ||
        event.button !== 0 ||
        event.metaKey ||
        event.ctrlKey ||
        event.shiftKey ||
        event.altKey
      ) {
        return;
      }

      const target = event.target;
      if (!(target instanceof Element)) return;

      const anchor = target.closest('a[href]');
      if (!(anchor instanceof HTMLAnchorElement)) return;
      if (anchor.getAttribute('target') === '_blank') return;
      if (anchor.hasAttribute('download')) return;

      const href = anchor.getAttribute('href');
      if (!href || href.startsWith('#') || href.startsWith('mailto:') || href.startsWith('tel:')) {
        return;
      }

      try {
        const destination = new URL(anchor.href, window.location.href);
        const current = new URL(window.location.href);
        if (destination.origin !== current.origin) return;

        const nextKey = `${destination.pathname}${destination.search}`;
        const currentKey = `${current.pathname}${current.search}`;
        if (nextKey === currentKey) return;

        startProgress();
      } catch {
        // Ignore malformed hrefs
      }
    };

    const handleProgrammaticStart = () => {
      startProgress();
    };

    const handlePopState = () => {
      startProgress();
    };

    document.addEventListener('click', handleDocumentClick, { capture: true });
    window.addEventListener(ROUTE_PROGRESS_EVENT, handleProgrammaticStart);
    window.addEventListener('popstate', handlePopState);
    return () => {
      document.removeEventListener('click', handleDocumentClick, { capture: true });
      window.removeEventListener(ROUTE_PROGRESS_EVENT, handleProgrammaticStart);
      window.removeEventListener('popstate', handlePopState);
      clearTimers();
    };
  }, [clearTimers, startProgress]);

  useEffect(() => {
    if (activeRouteRef.current !== routeKey) {
      activeRouteRef.current = routeKey;
      finishProgress();
    }
  }, [finishProgress, routeKey]);

  return (
    <div
      aria-hidden="true"
      className="pointer-events-none fixed inset-x-0 top-0 z-50 h-0.5 overflow-hidden"
    >
      <div
        className="h-full bg-primary transition-[width,opacity] duration-200 ease-out"
        style={{
          width: `${progress}%`,
          opacity: visible ? 1 : 0,
        }}
      />
    </div>
  );
}

export function RouteProgress() {
  return (
    <Suspense fallback={null}>
      <RouteProgressInner />
    </Suspense>
  );
}
