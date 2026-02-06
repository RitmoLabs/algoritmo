import { create } from 'zustand';

export const useContextStore = create((set) => ({
  currentContext: null,

  setCurrentContext: (context) => {
    console.log('🔄 [ContextStore] Updating context:', context);
    set({ currentContext: context });
  },

  clearContext: () => {
    set({ currentContext: null });
  },
}));
