import { create } from 'zustand'

export const useInitialDataStore = create((set) => ({
  user: null,
  initialGreeting: null,
  initialContext: null,
  initialUserSettings: null,
  initialIsPremium: false,

  setInitialData: ({ user, greeting, context, userSettings, isPremium }) =>
    set({
      user,
      initialGreeting: greeting ?? null,
      initialContext: context ?? null,
      initialUserSettings: userSettings ?? null,
      initialIsPremium: isPremium ?? false,
    }),

  clearInitialData: () =>
    set({
      user: null,
      initialGreeting: null,
      initialContext: null,
      initialUserSettings: null,
      initialIsPremium: false,
    }),
}))
