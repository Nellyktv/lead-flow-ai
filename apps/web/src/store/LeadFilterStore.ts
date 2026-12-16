import type { LeadStatus } from 'shared/panel';
import { createStore, useStore } from 'zustand';

interface LeadFilterState {
  status?: LeadStatus;
  setStatus: (status?: LeadStatus) => void;
}

export const createLeadFilterStore = () =>
  createStore<LeadFilterState>((set) => ({
    setStatus: (status) => set({ status }),
  }));

export type LeadFilterStore = ReturnType<typeof createLeadFilterStore>;

export const useLeadFilterStore = (store: LeadFilterStore) => useStore(store);
