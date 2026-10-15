import axios from 'axios';
import type { AxiosError, InternalAxiosRequestConfig } from 'axios';
import { useAuthStore } from '@/store/auth-store';

export const apiClient = axios.create({
  baseURL: process.env.NEXT_PUBLIC_API_URL || '/api/v1',
  withCredentials: true, // Necessary to send and receive HttpOnly cookies
});

// Flag to track if a refresh request is currently active
let isRefreshing = false;
// Queue to hold pending requests while token is refreshing
let failedQueue: Array<{
  resolve: (value?: unknown) => void;
  reject: (reason?: unknown) => void;
}> = [];

const processQueue = (error: unknown, token: string | null = null) => {
  failedQueue.forEach((prom) => {
    if (error) {
      prom.reject(error);
    } else {
      prom.resolve(token);
    }
  });
  failedQueue = [];
};

// Request Interceptor
apiClient.interceptors.request.use(
  (config: InternalAxiosRequestConfig) => {
    // Append x-branch-id header and branchId param if user is SUPER_ADMIN
    const state = useAuthStore.getState();
    const isSuperAdmin = state.user?.role === 'SUPER_ADMIN';
    const activeBranchId = state.activeBranchId;
    
    if (isSuperAdmin && activeBranchId) {
      if (!config.headers) {
        config.headers = new axios.AxiosHeaders();
      }
      config.headers.set('x-branch-id', activeBranchId);

      // Check if it's already in params
      const hasInParams = config.params && config.params.branchId;
      // Check if it's already in url
      const hasInUrl = config.url && config.url.includes('branchId=');
      
      if (!hasInParams && !hasInUrl) {
        if (!config.params) {
          config.params = {};
        }
        config.params.branchId = activeBranchId;
      }
    }
    return config;
  },
  (error) => Promise.reject(error)
);

// Response Interceptor: Handle 401 and Token Rotation
apiClient.interceptors.response.use(
  (response) => response,
  async (error: AxiosError) => {
    const originalRequest = error.config as InternalAxiosRequestConfig & { _retry?: boolean };

    // If 401, not a retry, and not trying to hit the refresh or login endpoint itself
    if (
      error.response?.status === 401 &&
      originalRequest &&
      !originalRequest._retry &&
      originalRequest.url !== '/auth/refresh' &&
      originalRequest.url !== '/auth/login'
    ) {

      if (isRefreshing) {
        // If already refreshing, queue this request
        return new Promise((resolve, reject) => {
          failedQueue.push({ resolve, reject });
        })
          .then(() => {
            originalRequest._retry = true;
            return apiClient(originalRequest);
          })
          .catch((err) => Promise.reject(err));
      }

      originalRequest._retry = true;
      isRefreshing = true;

      try {
        const { data } = await axios.post<{ user: any }>('/api/v1/auth/refresh', {}, {
          withCredentials: true,
        });

        // Update the Zustand store with the user profile
        if (data.user) {
          useAuthStore.getState().setAuth(data.user);
        }

        // Process queued requests
        processQueue(null, null);

        // Retry the original request
        return apiClient(originalRequest);

      } catch (refreshError) {
        // If refresh fails, process queue with error and clear auth state
        processQueue(refreshError, null);
        useAuthStore.getState().logout();

        // Redirect to login (handled smoothly in client-side router or via window)
        if (typeof window !== 'undefined') {
          window.location.href = '/login';
        }
        return Promise.reject(refreshError);
      } finally {
        isRefreshing = false;
      }
    }

    return Promise.reject(error);
  }
);
