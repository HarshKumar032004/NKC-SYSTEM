import { create } from 'zustand';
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

export const useAuthStore = create<AuthState>((set) => ({
  user: null,
  activeBranchId: null,

  setAuth: (user) => {
    document.cookie = `activeBranchId=${user.branchId}; path=/; max-age=604800; SameSite=Lax`;
    set({ user, activeBranchId: user.branchId });
  },
  setBranchId: (branchId) => {
    document.cookie = `activeBranchId=${branchId}; path=/; max-age=604800; SameSite=Lax`;
    set({ activeBranchId: branchId });
  },
  logout: async () => {
    try {
      await apiClient.post('/auth/logout');
    } catch (error) {
      console.warn('Logout API call failed:', error);
    } finally {
      document.cookie = 'activeBranchId=; path=/; max-age=0;';
      set({ user: null, activeBranchId: null });
    }
  },
}));
