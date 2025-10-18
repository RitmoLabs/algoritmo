// App.js - With two-stage permission flow

import { LogBox, View, Image, ActivityIndicator } from 'react-native'
LogBox.ignoreAllLogs()
import 'react-native-url-polyfill/auto'
import React, { useState, useEffect } from 'react'
import { NavigationContainer } from '@react-navigation/native'
import { LinearGradient } from 'expo-linear-gradient'
import * as Localization from 'expo-localization'
import AsyncStorage from '@react-native-async-storage/async-storage'
import { supabase } from './supabase'
import LocationService from './services/LocationService'
import NotificationService from './services/NotificationService'
import PermissionEducationModal from './components/PermissionEducationModal'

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
  const [showPermissionModal, setShowPermissionModal] = useState(false)
  const [permissionStep, setPermissionStep] = useState(1)
  const [isCheckingSession, setIsCheckingSession] = useState(true)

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
          console.log("✅ Timezone confirmed, checking permissions...")
          await new Promise(resolve => setTimeout(resolve, 1000))
          
          // Check if we need to show permission flow
          await handlePermissionFlow(u.id)
        } else {
          console.error("❌ Failed to save timezone, showing permissions anyway...")
          await handlePermissionFlow(u.id)
        }
        
        setUser(u)
        setIsCheckingSession(false)
      } else {
        console.log("❌ User logged out")
        LocationService.stopTracking()
        setUser(null)
        setIsCheckingSession(false)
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
          await handlePermissionFlow(session.user.id)
        } else {
          console.log("❌ No existing session found")
        }
      })
      .catch(err => console.warn("⚠️ getSession() failed:", err.message))
      .finally(() => setIsCheckingSession(false))

    return () => subscription.unsubscribe()
  }, [])

  const handlePermissionFlow = async (userId) => {
    try {
      // Check if user has already completed permission flow
      const hasCompletedPermissions = await AsyncStorage.getItem('hasCompletedPermissions')
      
      if (hasCompletedPermissions === 'true') {
        console.log("✅ Permissions already granted, starting tracking")
        await LocationService.startBackgroundTracking(userId)
        NotificationService.setupNotifications(userId)
        return
      }

      // Show first permission modal
      setPermissionStep(1)
      setShowPermissionModal(true)
    } catch (error) {
      console.error("❌ Error checking permissions:", error)
    }
  }

  const handlePermissionModalContinue = async () => {
    try {
      if (permissionStep === 1) {
        // First step - request foreground permission
        setShowPermissionModal(false)
        
        const permissions = await LocationService.requestPermissions()
        
        if (permissions.foreground) {
          console.log("✅ Foreground permission granted")
          // Show second modal immediately
          setPermissionStep(2)
          setShowPermissionModal(true)
        } else {
          console.warn("⚠️ Foreground permission denied")
          // Still proceed but tracking won't work
          await AsyncStorage.setItem('hasCompletedPermissions', 'true')
        }
      } else {
        // Second step - request background permission
        setShowPermissionModal(false)
        
        const backgroundGranted = await LocationService.requestBackgroundPermission()
        
        if (backgroundGranted) {
          console.log("✅ Background permission granted, starting tracking")
          await LocationService.startBackgroundTracking(user.id)
          NotificationService.setupNotifications(user.id)
        } else {
          console.warn("⚠️ Background permission denied - limited tracking")
          // Still save completion status
        }
        
        await AsyncStorage.setItem('hasCompletedPermissions', 'true')
      }
    } catch (error) {
      console.error("❌ Error handling permissions:", error)
    }
  }

  if (isCheckingSession) {
    return (
      <LinearGradient colors={['#040306', '#131624']} style={{ flex: 1, justifyContent: 'center', alignItems: 'center' }}>
        <Image 
          source={require('./assets/images/logo.png')} 
          style={{ width: 150, height: 150, marginBottom: 20 }} 
          resizeMode="contain"
        />
        <ActivityIndicator size="large" color="#1DB954" />
      </LinearGradient>
    )
  }

  return (
    <>
      <NavigationContainer>
        {user ? <BottomTabs /> : <AuthScreen onSignIn={setUser} />}
      </NavigationContainer>
      
      <PermissionEducationModal
        visible={showPermissionModal}
        onContinue={handlePermissionModalContinue}
        step={permissionStep}
      />
    </>
  )
}