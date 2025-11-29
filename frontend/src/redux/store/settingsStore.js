import AsyncStorage from "@react-native-async-storage/async-storage";
import { create } from "zustand";
import { createJSONStorage, persist } from "zustand/middleware";

export const useSettingsStore = create(
  persist(
    (set, get) => ({
      // Simple boolean states
      isToggleWeatherEnabled: false,
      isToggleLocationEnabled: false,

      // Actions
      setToggleWeatherEnabled: (enabled) =>
        set({ isToggleWeatherEnabled: enabled }),
      setToggleLocationEnabled: (enabled) =>
        set({ isToggleLocationEnabled: enabled }),

      // Clear on logout
      clearSettings: () =>
        set({ isToggleWeatherEnabled: false, isToggleLocationEnabled: false }),
    }),
    {
      name: "app-settings-storage",
      storage: createJSONStorage(() => AsyncStorage),
    }
  )
);
