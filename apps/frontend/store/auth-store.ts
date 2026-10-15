import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import { apiClient } from '@/lib/api/client';

export interface UserProfile {
  id: string;
  email: string;
  role: string;
  branchId: string;
}

interface AuthState {
  user: UserProfile | null;
  activeBranchId: string | null;
  
  // Actions
  setAuth: (user: UserProfile) => void;
  setBranchId: (branchId: string) => void;
  logout: () => Promise<void>;
}

export const useAuthStore = create<AuthState>()(
  persist(
    (set) => ({
      user: null,
      activeBranchId: null,

      setAuth: (user) => {
        set({ user, activeBranchId: user.branchId });
      },
      setBranchId: (branchId) => {
        set({ activeBranchId: branchId });
      },
      logout: async () => {
        try {
          await apiClient.post('/auth/logout');
        } catch (error) {
          console.warn('Logout API call failed:', error);
        } finally {
          set({ user: null, activeBranchId: null });
          if (typeof window !== 'undefined') {
            window.location.href = '/login';
          }
        }
      },
    }),
    {
      name: 'auth-storage', // key in localStorage
    }
  )
);
