import { createNativeStackNavigator } from "@react-navigation/native-stack";
import React from "react";
import PlaylistsProvider from "../components/PlaylistsProvider";
import SettingsScreen from "../screens/SettingsScreen";
import BottomTabs from "./BottomTabs";

const Stack = createNativeStackNavigator();

export default function MainStack({ userId }) {

  return (
    <PlaylistsProvider userId={userId}>
      <Stack.Navigator>
        <Stack.Screen
          name="MainTabs"
          component={BottomTabs}
          options={{ headerShown: false }}
        />
        <Stack.Screen
          options={{ headerShown: false }}
          name="Settings"
          component={SettingsScreen}
        />
      </Stack.Navigator>
    </PlaylistsProvider>
  );
}
