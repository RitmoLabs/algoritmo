// App.js - Fixed with proper timezone detection
import { LogBox } from 'react-native'
LogBox.ignoreAllLogs()
import 'react-native-url-polyfill/auto'
import React, { useState, useEffect } from 'react'
import { NavigationContainer } from '@react-navigation/native'
import * as Localization from 'expo-localization'
import { supabase } from './supabase'
import LocationService from './services/LocationService'
import NotificationService from './services/NotificationService'

import AuthScreen from './screens/AuthScreen'
import BottomTabs from './navigation/BottomTabs'

// Get the actual device timezone on app start
const getDeviceTimezone = () => {
  // expo-localization returns the actual timezone
  const timezone = Localization.timezone
  console.log("📍 Raw timezone from Localization:", timezone)
  
  // Fallback mapping for common timezone issues
  // Sometimes expo-localization returns generic names
  const timezoneMap = {
    'America/New_York': 'America/New_York',
    'EST': 'America/New_York',
    'EDT': 'America/New_York',
    'Eastern Standard Time': 'America/New_York',
    'Eastern Daylight Time': 'America/New_York',
    'CST': 'America/Chicago',
    'CDT': 'America/Chicago',
    'Central Standard Time': 'America/Chicago',
    'Central Daylight Time': 'America/Chicago',
    'MST': 'America/Denver',
    'MDT': 'America/Denver',
    'Mountain Standard Time': 'America/Denver',
    'Mountain Daylight Time': 'America/Denver',
    'PST': 'America/Los_Angeles',
    'PDT': 'America/Los_Angeles',
    'Pacific Standard Time': 'America/Los_Angeles',
    'Pacific Daylight Time': 'America/Los_Angeles',
  }
  
  // Return mapped timezone or original if not in map
  const mappedTimezone = timezoneMap[timezone] || timezone
  
  // If still no valid timezone, try to detect from offset
  if (!mappedTimezone || mappedTimezone === 'UTC') {
    const offset = new Date().getTimezoneOffset()
    console.log("📍 Timezone offset in minutes:", offset)
    
    // Map common US offsets to timezones (during standard time)
    const offsetMap = {
      300: 'America/New_York',    // -5 hours (EST)
      240: 'America/New_York',    // -4 hours (EDT)
      360: 'America/Chicago',     // -6 hours (CST)
      300: 'America/Chicago',     // -5 hours (CDT)
      420: 'America/Denver',      // -7 hours (MST)
      360: 'America/Denver',      // -6 hours (MDT)
      480: 'America/Los_Angeles', // -8 hours (PST)
      420: 'America/Los_Angeles', // -7 hours (PDT)
    }
    
    const offsetTimezone = offsetMap[offset]
    if (offsetTimezone) {
      console.log("📍 Detected timezone from offset:", offsetTimezone)
      return offsetTimezone
    }
  }
  
  console.log("📍 Final timezone:", mappedTimezone)
  return mappedTimezone || 'America/New_York' // Default to NYC if all else fails
}

export default function App() {
  const [user, setUser] = useState(null)
  const [deviceTimezone] = useState(getDeviceTimezone()) // Get timezone once on app start

  useEffect(() => {
    console.log("🚀 App mounted")
    console.log("🌍 Device timezone detected:", deviceTimezone)

    // 1) Subscribe to login/logout
    const { data: { subscription } } = supabase.auth.onAuthStateChange(async (event, session) => {
      console.log(`📲 onAuthStateChange event: ${event}`)
      console.log("📦 session (on change):", session ? 'Present' : 'None')

      const u = session?.user
      if (u) {
        console.log("✅ User exists from event:", u.id)
        
        // CRITICAL: Use the detected device timezone, not Localization.timezone
        console.log("🕐 Setting timezone to:", deviceTimezone)
        
        // Persist their actual timezone
        const { data, error } = await supabase
          .from('users')
          .upsert(
            { 
              id: u.id, 
              timezone: deviceTimezone // Use pre-detected timezone
            },
            { onConflict: 'id' }
          )
        
        if (error) {
          console.error("❌ Failed to update timezone:", error)
        } else {
          console.log("✅ Timezone upserted successfully:", deviceTimezone)
          
          // Verify it was saved
          const { data: verifyData } = await supabase
            .from('users')
            .select('timezone')
            .eq('id', u.id)
            .single()
          
          console.log("🔍 Verification - Timezone in DB:", verifyData?.timezone)
        }

        // Start location tracking
        LocationService.startTracking(u.id)

        // Setup push notifications
        NotificationService.setupNotifications(u.id)

        setUser(u)
      } else {
        console.log("❌ No user from onAuthStateChange")
        // Stop location tracking when user logs out
        LocationService.stopTracking()
        setUser(null)
      }
    })

    // 2) On mount, check if we already have a session
    supabase.auth.getSession()
      .then(async ({ data: { session } }) => {
        console.log("🔍 Session on mount:", session ? 'Present' : 'None')
        if (session?.user) {
          console.log("🎯 Setting user from mount")
          setUser(session.user)
          
          // Also update timezone on mount for existing users
          const { error } = await supabase
            .from('users')
            .upsert(
              { 
                id: session.user.id, 
                timezone: deviceTimezone
              },
              { onConflict: 'id' }
            )
          
          if (!error) {
            console.log("✅ Timezone updated on mount:", deviceTimezone)
          }
        }
      })
      .catch(err => console.warn("⚠️ getSession() failed:", err.message))

    return () => subscription.unsubscribe()
  }, [deviceTimezone]) // Add deviceTimezone as dependency

  return (
    <NavigationContainer>
      {user ? (
        <>
          {console.log("🟢 Logged in user:", user.id)}
          <BottomTabs />
        </>
      ) : (
        <>
          {console.log("🔴 No user, showing AuthScreen")}
          <AuthScreen onSignIn={setUser} />
        </>
      )}
    </NavigationContainer>
  )
}