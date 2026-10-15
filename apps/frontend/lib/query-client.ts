import { QueryClient } from '@tanstack/react-query';

function makeQueryClient(): QueryClient {
  return new QueryClient({
    defaultOptions: {
      queries: {
        staleTime: 5 * 60 * 1000, // 5 minutes
        retry: 1, // Only retry once before failing
        refetchOnWindowFocus: false, // Don't refetch on window focus automatically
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
