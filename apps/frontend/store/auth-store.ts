import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import { apiClient } from '@/lib/api/client';
import { getQueryClient } from '@/lib/query-client';
import { clearTabSessionActive } from '@/lib/session-guard';

export interface UserProfile {
  id: string;
  email: string;
  name?: string | null;
  phone?: string | null;
  designation?: string | null;
  role: string;
  branchId: string;
  branchName?: string | null;
}

interface AuthState {
  user: UserProfile | null;
  activeBranchId: string | null;

  // Actions
  setAuth: (user: UserProfile) => void;
  syncRefreshedUser: (user: UserProfile) => void;
  setBranchId: (branchId: string) => void;
  clearAuth: () => void;
  logout: () => Promise<void>;
}

function syncActiveBranchCookie(branchId: string | null) {
  if (typeof document === 'undefined') return;
  if (branchId) {
    // Emit as an HTTP session cookie so ending the browser session clears branch state too
    document.cookie = `activeBranchId=${encodeURIComponent(branchId)}; Path=/; SameSite=Lax`;
  } else {
    document.cookie = 'activeBranchId=; Path=/; SameSite=Lax; Max-Age=0';
  }
}

export const useAuthStore = create<AuthState>()(
  persist(
    (set) => ({
      user: null,
      activeBranchId: null,

      setAuth: (user) => {
        syncActiveBranchCookie(user.branchId);
        set({ user, activeBranchId: user.branchId });
      },
      syncRefreshedUser: (user) =>
        set((state) => {
          const keepActiveBranch =
            state.user?.id === user.id &&
            user.role === 'SUPER_ADMIN' &&
            Boolean(state.activeBranchId);
          const nextBranchId = keepActiveBranch ? state.activeBranchId : user.branchId;
          syncActiveBranchCookie(nextBranchId);
          return { user, activeBranchId: nextBranchId };
        }),
      setBranchId: (branchId) => {
        syncActiveBranchCookie(branchId);
        set({ activeBranchId: branchId });
        if (typeof window !== 'undefined') {
          try {
            const qc = getQueryClient();
            qc.cancelQueries();
            qc.clear();
          } catch (e) {
            console.warn('Failed to clear query cache on branch change:', e);
          }
        }
      },
      clearAuth: () => {
        clearTabSessionActive(false);
        syncActiveBranchCookie(null);
        set({ user: null, activeBranchId: null });
        if (typeof window !== 'undefined') {
          try {
            const qc = getQueryClient();
            qc.cancelQueries();
            qc.clear();
          } catch {
            /* silent */
          }
        }
      },
      logout: async () => {
        try {
          await apiClient.post('/auth/logout');
        } catch (error) {
          console.warn('Logout API call failed:', error);
        } finally {
          clearTabSessionActive(true);
          syncActiveBranchCookie(null);
          set({ user: null, activeBranchId: null });
          if (typeof window !== 'undefined') {
            try {
              const qc = getQueryClient();
              qc.cancelQueries();
              qc.clear();
            } catch {
              /* silent */
            }
            window.location.href = '/login';
          }
        }
      },
    }),
    {
      name: 'auth-storage', // key in localStorage
      onRehydrateStorage: () => (state) => {
        syncActiveBranchCookie(state?.activeBranchId ?? null);
      },
    },
  ),
);
