import { QueryClient } from '@tanstack/react-query';
import { extractApiErrorStatus } from '@/lib/api-error';

function shouldRetryQuery(failureCount: number, error: unknown): boolean {
  const status = extractApiErrorStatus(error);
  // Never retry deterministic 4xx client or authorization errors.
  if (status !== undefined && status >= 400 && status < 500) {
    return false;
  }
  return failureCount < 1;
}

function makeQueryClient(): QueryClient {
  return new QueryClient({
    defaultOptions: {
      queries: {
        staleTime: 60 * 1000, // 60s — avoids redundant refetches across quick route switches
        gcTime: 10 * 60 * 1000, // 10m — instant back/forward cache hits
        refetchOnWindowFocus: false,
        retry: shouldRetryQuery,
      },
    },
  });
}

let browserQueryClient: QueryClient | undefined = undefined;

/**
 * Returns an SSR-safe QueryClient singleton for the browser,
 * or a fresh instance per request on the server to prevent cross-request leakage.
 */
export function getQueryClient(): QueryClient {
  if (typeof window === 'undefined') {
    // Server: always create a fresh QueryClient
    return makeQueryClient();
  } else {
    // Browser: create a QueryClient if not yet created and reuse the same instance
    if (!browserQueryClient) {
      browserQueryClient = makeQueryClient();
    }
    return browserQueryClient;
  }
}
