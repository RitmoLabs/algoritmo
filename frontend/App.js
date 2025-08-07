// App.js - Fixed with better timezone detection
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
  try {
    // First try to get from Localization.getCalendars()
    const calendars = Localization.getCalendars()
    if (calendars && calendars.length > 0 && calendars[0].timeZone) {
      console.log("📍 Timezone from calendar:", calendars[0].timeZone)
      return calendars[0].timeZone
    }
  } catch (e) {
    console.log("📍 Calendar timezone failed:", e)
  }

  // Try to get from Localization.timezone
  const locTimezone = Localization.timezone
  console.log("📍 Raw timezone from Localization:", locTimezone)
  
  if (locTimezone && locTimezone !== 'undefined') {
    return locTimezone
  }

  // Fallback: detect from offset
  const offset = new Date().getTimezoneOffset()
  console.log("📍 Timezone offset in minutes:", offset)
  
  // Check if we're in DST (rough approximation for US)
  const now = new Date()
  const jan = new Date(now.getFullYear(), 0, 1)
  const jul = new Date(now.getFullYear(), 6, 1)
  const isDST = Math.max(jan.getTimezoneOffset(), jul.getTimezoneOffset()) !== now.getTimezoneOffset()
  
  // Map common US offsets to timezones
  let detectedTimezone = 'America/New_York' // default
  
  if (isDST) {
    // During DST
    switch(offset) {
      case 240: detectedTimezone = 'America/New_York'; break     // EDT = UTC-4
      case 300: detectedTimezone = 'America/Chicago'; break      // CDT = UTC-5
      case 360: detectedTimezone = 'America/Denver'; break       // MDT = UTC-6
      case 420: detectedTimezone = 'America/Los_Angeles'; break  // PDT = UTC-7
    }
  } else {
    // Standard time
    switch(offset) {
      case 300: detectedTimezone = 'America/New_York'; break     // EST = UTC-5
      case 360: detectedTimezone = 'America/Chicago'; break      // CST = UTC-6
      case 420: detectedTimezone = 'America/Denver'; break       // MST = UTC-7
      case 480: detectedTimezone = 'America/Los_Angeles'; break  // PST = UTC-8
    }
  }
  
  console.log(`📍 Detected timezone from offset (${offset} minutes, DST: ${isDST}):`, detectedTimezone)
  return detectedTimezone
}

export default function App() {
  const [user, setUser] = useState(null)
  const [deviceTimezone] = useState(getDeviceTimezone())

  useEffect(() => {
    console.log("🚀 App mounted")
    console.log("🌍 Device timezone detected:", deviceTimezone)

    // Subscribe to auth state changes
    const { data: { subscription } } = supabase.auth.onAuthStateChange(async (event, session) => {
      console.log(`📲 Auth event: ${event}`)
      
      const u = session?.user
      if (u) {
        console.log("✅ User authenticated:", u.id)
        
        // Update timezone in database
        console.log("🕐 Updating timezone to:", deviceTimezone)
        
        const { data, error } = await supabase
          .from('users')
          .upsert(
            { 
              id: u.id, 
              timezone: deviceTimezone
            },
            { onConflict: 'id' }
          )
        
        if (error) {
          console.error("❌ Failed to update timezone:", error)
        } else {
          console.log("✅ Timezone saved successfully")
          
          // Verify it was saved
          const { data: verifyData } = await supabase
            .from('users')
            .select('timezone')
            .eq('id', u.id)
            .single()
          
          console.log("🔍 Verified timezone in DB:", verifyData?.timezone)
        }

        // Start services
        LocationService.startTracking(u.id)
        NotificationService.setupNotifications(u.id)
        
        setUser(u)
      } else {
        console.log("❌ User logged out")
        LocationService.stopTracking()
        setUser(null)
      }
    })

    // Check for existing session
    supabase.auth.getSession()
      .then(async ({ data: { session } }) => {
        if (session?.user) {
          console.log("🎯 Existing session found")
          setUser(session.user)
          
          // Update timezone for existing session
          await supabase
            .from('users')
            .upsert(
              { 
                id: session.user.id, 
                timezone: deviceTimezone
              },
              { onConflict: 'id' }
            )
          
          console.log("✅ Timezone updated for existing session")
          
          // Start services for existing session
          LocationService.startTracking(session.user.id)
          NotificationService.setupNotifications(session.user.id)
        }
      })
      .catch(err => console.warn("⚠️ getSession() failed:", err.message))

    return () => subscription.unsubscribe()
  }, [deviceTimezone])

  return (
    <NavigationContainer>
      {user ? (
        <>
          <BottomTabs />
        </>
      ) : (
        <>
          <AuthScreen onSignIn={setUser} />
        </>
      )}
    </NavigationContainer>
  )
}