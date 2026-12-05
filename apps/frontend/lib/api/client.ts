import axios from 'axios';
import type { AxiosError, InternalAxiosRequestConfig } from 'axios';
import { useAuthStore, type UserProfile } from '@/store/auth-store';

export const API_BASE_URL = (process.env.NEXT_PUBLIC_API_URL || '/api/v1').replace(/\/+$/, '');

export const apiClient = axios.create({
  baseURL: API_BASE_URL,
  withCredentials: true, // Necessary to send and receive HttpOnly cookies
});

type RequestConfigWithMeta = InternalAxiosRequestConfig & {
  _retry?: boolean;
  _startedAt?: number;
};

// Single-flight refresh promise shared across all concurrent 401 requests
let refreshPromise: Promise<void> | null = null;
// Epoch timestamp (ms) when the last token refresh succeeded
let lastRefreshCompletedAt = 0;

function isAuthFlowEndpoint(url?: string): boolean {
  if (!url) return false;
  const pathOnly = url.split('?')[0].toLowerCase();
  return (
    pathOnly.endsWith('/auth/refresh') ||
    pathOnly.endsWith('/auth/login') ||
    pathOnly.endsWith('/auth/logout') ||
    pathOnly.endsWith('/auth/mfa/verify') ||
    pathOnly.endsWith('/auth/forgot-password') ||
    pathOnly.endsWith('/auth/reset-password')
  );
}

async function performTokenRefresh(): Promise<void> {
  try {
    const { data } = await axios.post<{ user?: UserProfile }>(
      `${API_BASE_URL}/auth/refresh`,
      {},
      { withCredentials: true },
    );

    if (data?.user) {
      useAuthStore.getState().syncRefreshedUser(data.user);
    }

    lastRefreshCompletedAt = Date.now();
  } catch (refreshError) {
    lastRefreshCompletedAt = 0;
    useAuthStore.getState().clearAuth();

    if (typeof window !== 'undefined' && window.location.pathname !== '/login') {
      window.location.href = '/login';
    }
    throw refreshError;
  }
}

// Request Interceptor
apiClient.interceptors.request.use(
  (config: InternalAxiosRequestConfig) => {
    const trackedConfig = config as RequestConfigWithMeta;
    if (trackedConfig._startedAt === undefined) {
      trackedConfig._startedAt = Date.now();
    }
    trackedConfig.withCredentials = true;

    // Append x-branch-id header and branchId param if user is SUPER_ADMIN
    const state = useAuthStore.getState();
    const isSuperAdmin = state.user?.role === 'SUPER_ADMIN';
    const activeBranchId = state.activeBranchId;

    if (isSuperAdmin && activeBranchId) {
      if (!trackedConfig.headers) {
        trackedConfig.headers = new axios.AxiosHeaders();
      }
      trackedConfig.headers.set('x-branch-id', activeBranchId);

      // Check if it's already in params
      const hasInParams = Boolean(trackedConfig.params && trackedConfig.params.branchId);
      // Check if it's already in url
      const hasInUrl = Boolean(trackedConfig.url && trackedConfig.url.includes('branchId='));

      if (!hasInParams && !hasInUrl) {
        if (!trackedConfig.params) {
          trackedConfig.params = {};
        }
        trackedConfig.params.branchId = activeBranchId;
      }
    }
    return trackedConfig;
  },
  (error) => Promise.reject(error),
);

// Response Interceptor: Single-flight 401 Token Refresh & Retry
apiClient.interceptors.response.use(
  (response) => response,
  async (error: AxiosError) => {
    const originalRequest = error.config as RequestConfigWithMeta | undefined;

    if (
      error.response?.status === 401 &&
      originalRequest &&
      !originalRequest._retry &&
      !isAuthFlowEndpoint(originalRequest.url)
    ) {
      originalRequest._retry = true;
      const requestStartedAt = originalRequest._startedAt ?? 0;

      if (refreshPromise) {
        await refreshPromise;
      } else if (requestStartedAt > 0 && requestStartedAt < lastRefreshCompletedAt) {
        // Request was dispatched before the latest refresh completed with stale cookies;
        // retry directly using the newly refreshed cookies without triggering a duplicate refresh.
      } else {
        refreshPromise = performTokenRefresh().finally(() => {
          refreshPromise = null;
        });
        await refreshPromise;
      }

      originalRequest._startedAt = Date.now();
      return apiClient(originalRequest);
    }

    return Promise.reject(error);
  },
);
