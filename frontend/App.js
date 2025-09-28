// App.js - Fixed to ensure timezone is committed before location tracking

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

const ensureTimezoneIsSaved = async (userId, timezone) => {
  console.log(`🕐 Ensuring timezone ${timezone} is saved for user ${userId}`)
  
  // First, save the timezone
  const { error: updateError } = await supabase
    .from('users')
    .upsert(
      { 
        id: userId, 
        timezone: timezone
      },
      { onConflict: 'id' }
    )
  
  if (updateError) {
    console.error("❌ Failed to save timezone:", updateError)
    return false
  }
  
  // Now VERIFY it was actually saved
  const { data: verifyData, error: verifyError } = await supabase
    .from('users')
    .select('timezone')
    .eq('id', userId)
    .single()
  
  if (verifyError || !verifyData) {
    console.error("❌ Failed to verify timezone:", verifyError)
    return false
  }
  
  console.log("✅ Timezone verified in database:", verifyData.timezone)
  
  // If it's still UTC or wrong, try again
  if (!verifyData.timezone || verifyData.timezone === 'UTC') {
    console.warn("⚠️ Timezone is still UTC, trying again...")
    
    const { error: retryError } = await supabase
      .from('users')
      .update({ timezone: timezone })
      .eq('id', userId)
    
    if (!retryError) {
      // Wait a bit for database to process
      await new Promise(resolve => setTimeout(resolve, 500))
      
      // Verify again
      const { data: retryVerify } = await supabase
        .from('users')
        .select('timezone')
        .eq('id', userId)
        .single()
      
      console.log("🔄 Retry verification:", retryVerify?.timezone)
      return retryVerify?.timezone === timezone
    }
  }
  
  return verifyData.timezone === timezone
}

export default function App() {
  const [user, setUser] = useState(null)

  useEffect(() => {
    console.log("🚀 App mounted")
    
    // Get device timezone
    const calendars = Localization.getCalendars()
    const deviceTimezone = calendars?.[0]?.timeZone || Localization.timezone || 'America/New_York'
    console.log("🌍 Device timezone:", deviceTimezone)

    // Subscribe to auth state changes
    const { data: { subscription } } = supabase.auth.onAuthStateChange(async (event, session) => {
      console.log(`📲 Auth event: ${event}`)
      
      const u = session?.user
      if (u) {
        console.log("✅ User authenticated:", u.id)
        
        // CRITICAL: Ensure timezone is saved and verified BEFORE starting location
        const timezoneSaved = await ensureTimezoneIsSaved(u.id, deviceTimezone)
        
        if (timezoneSaved) {
          console.log("✅ Timezone confirmed, starting services...")
          
          // Add a small delay to ensure database has fully processed
          await new Promise(resolve => setTimeout(resolve, 1000))
          
          // NOW start location tracking
          LocationService.startTracking(u.id)
          NotificationService.setupNotifications(u.id)
        } else {
          console.error("❌ Failed to save timezone, starting services anyway...")
          LocationService.startTracking(u.id)
        }
        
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
          
          // Get fresh user data with metadata
          const { data: { user: freshUser } } = await supabase.auth.getUser()
          
          if (freshUser) {
            // Ensure timezone for existing session
            const timezoneSaved = await ensureTimezoneIsSaved(freshUser.id, deviceTimezone)
            
            if (timezoneSaved) {
              await new Promise(resolve => setTimeout(resolve, 1000))
            }
            
            setUser(freshUser)
            LocationService.startTracking(freshUser.id)
            NotificationService.setupNotifications(freshUser.id)
          }
        }
      })
      .catch(err => console.warn("⚠️ getSession() failed:", err.message))

    return () => subscription.unsubscribe()
  }, [])

  return (
    <NavigationContainer>
      {user ? <BottomTabs /> : <AuthScreen onSignIn={setUser} />}
    </NavigationContainer>
  )
}