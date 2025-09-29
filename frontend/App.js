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
  
  if (!verifyData.timezone || verifyData.timezone === 'UTC') {
    console.warn("⚠️ Timezone is still UTC, trying again...")
    
    const { error: retryError } = await supabase
      .from('users')
      .update({ timezone: timezone })
      .eq('id', userId)
    
    if (!retryError) {
      await new Promise(resolve => setTimeout(resolve, 500))
      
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
    
    const calendars = Localization.getCalendars()
    const deviceTimezone = calendars?.[0]?.timeZone || Localization.timezone || 'America/New_York'
    console.log("🌍 Device timezone:", deviceTimezone)

    // Subscribe to auth state changes
    const { data: { subscription } } = supabase.auth.onAuthStateChange(async (event, session) => {
      console.log(`📲 Auth event: ${event}`)
      
      const u = session?.user
      if (u) {
        console.log("✅ User authenticated:", u.id)
        
        const timezoneSaved = await ensureTimezoneIsSaved(u.id, deviceTimezone)
        
        if (timezoneSaved) {
          console.log("✅ Timezone confirmed, starting services...")
          await new Promise(resolve => setTimeout(resolve, 1000))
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
          console.log("🎯 Found existing session")
          const timezoneSaved = await ensureTimezoneIsSaved(session.user.id, deviceTimezone)
          
          if (timezoneSaved) {
            await new Promise(resolve => setTimeout(resolve, 1000))
          }
          
          setUser(session.user)
          LocationService.startTracking(session.user.id)
          NotificationService.setupNotifications(session.user.id)
        } else {
          console.log("❌ No existing session found")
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