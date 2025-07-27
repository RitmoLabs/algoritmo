// navigation/BottomTabs.js
import React from 'react'
import { createBottomTabNavigator } from '@react-navigation/bottom-tabs'
import { createNativeStackNavigator }  from '@react-navigation/native-stack'
import Entypo                           from '@expo/vector-icons/Entypo'
import MaterialCommunityIcons           from '@expo/vector-icons/MaterialCommunityIcons'

import HomeScreen       from '../screens/HomeScreen'
import PlaylistsScreen  from '../screens/PlaylistsScreen'
import SettingsScreen   from '../screens/SettingsScreen'

const Tab   = createBottomTabNavigator()
const Stack = createNativeStackNavigator()

function HomeStack() {
  return (
    <Stack.Navigator
      screenOptions={({ navigation }) => ({
        headerRight: () => (
          <Entypo
            name="cog" size={24}
            style={{ marginRight:16 }}
            onPress={() => navigation.navigate('Settings')}
          />
        )
      })}
    >
      <Stack.Screen name="Home"     component={HomeScreen}      />
      <Stack.Screen name="Settings" component={SettingsScreen}  />
    </Stack.Navigator>
  )
}

function PlaylistsStack() {
  return (
    <Stack.Navigator>
      <Stack.Screen name="Playlists" component={PlaylistsScreen} />
      {/* if you ever need to push into Settings from here, you can also add it */}
    </Stack.Navigator>
  )
}

export default function BottomTabs() {
  return (
    <Tab.Navigator screenOptions={{ headerShown: false }}>
      <Tab.Screen
        name="HomeTab"
        component={HomeStack}
        options={{
          tabBarIcon: ({ focused }) =>
            focused
              ? <Entypo name="home" size={24}/>
              : <Entypo name="home-outline" size={24}/>
        }}
      />
      <Tab.Screen
        name="PlaylistsTab"
        component={PlaylistsStack}
        options={{
          tabBarIcon: ({ focused }) =>
            focused
              ? <MaterialCommunityIcons name="playlist-music" size={24}/>
              : <MaterialCommunityIcons name="playlist-music-outline" size={24}/>
        }}
      />
    </Tab.Navigator>
  )
}