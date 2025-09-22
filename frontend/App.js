// App.js - With location permission explanation modal

import { LogBox, Modal, View, Text, Pressable, StyleSheet } from 'react-native'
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
  const [showLocationModal, setShowLocationModal] = useState(false)
  const [pendingUserId, setPendingUserId] = useState(null)

  const startLocationTracking = async (userId) => {
    console.log("✅ Timezone confirmed, starting services...")
    await new Promise(resolve => setTimeout(resolve, 1000))
    
    LocationService.startTracking(userId)
    NotificationService.setupNotifications(userId)
  }

  useEffect(() => {
    console.log("🚀 App mounted")
    
    const calendars = Localization.getCalendars()
    const deviceTimezone = calendars?.[0]?.timeZone || Localization.timezone || 'America/New_York'
    console.log("🌍 Device timezone:", deviceTimezone)

    const { data: { subscription } } = supabase.auth.onAuthStateChange(async (event, session) => {
      console.log(`📲 Auth event: ${event}`)
      
      const u = session?.user
      if (u) {
        console.log("✅ User authenticated:", u.id)
        
        const timezoneSaved = await ensureTimezoneIsSaved(u.id, deviceTimezone)
        
        if (timezoneSaved) {
          // Show permission explanation modal before starting location tracking
          setPendingUserId(u.id)
          setShowLocationModal(true)
        } else {
          console.error("❌ Failed to save timezone, starting services anyway...")
          await startLocationTracking(u.id)
        }
        
        setUser(u)
      } else {
        console.log("❌ User logged out")
        LocationService.stopTracking()
        setUser(null)
      }
    })

    supabase.auth.getSession()
      .then(async ({ data: { session } }) => {
        if (session?.user) {
          console.log("🎯 Existing session found")
          
          const timezoneSaved = await ensureTimezoneIsSaved(session.user.id, deviceTimezone)
          
          if (timezoneSaved) {
            await new Promise(resolve => setTimeout(resolve, 1000))
          }
          
          setUser(session.user)
          
          // For existing users, skip modal and start tracking directly
          await startLocationTracking(session.user.id)
        }
      })
      .catch(err => console.warn("⚠️ getSession() failed:", err.message))

    return () => subscription.unsubscribe()
  }, [])

  const handleAllowLocation = async () => {
    setShowLocationModal(false)
    if (pendingUserId) {
      await startLocationTracking(pendingUserId)
      setPendingUserId(null)
    }
  }

  return (
    <>
      <NavigationContainer>
        {user ? <BottomTabs /> : <AuthScreen onSignIn={setUser} />}
      </NavigationContainer>

      <Modal
        visible={showLocationModal}
        transparent={true}
        animationType="fade"
      >
        <View style={styles.modalOverlay}>
          <View style={styles.modalContent}>
            <Text style={styles.modalTitle}>Location Permission</Text>
            <Text style={styles.modalText}>
              For the best experience, RITMO needs to track your location in the background.
            </Text>
            <Text style={styles.modalText}>
              This allows us to automatically update your playlists based on where you are - at home, the gym, or on the go.
            </Text>
            <Text style={styles.modalHighlight}>
              Please select "Always Allow" when prompted for the best recommendations.
            </Text>
            <Pressable 
              style={styles.modalButton}
              onPress={handleAllowLocation}
            >
              <Text style={styles.modalButtonText}>Continue</Text>
            </Pressable>
          </View>
        </View>
      </Modal>
    </>
  )
}

const styles = StyleSheet.create({
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0, 0, 0, 0.7)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: 20,
  },
  modalContent: {
    backgroundColor: '#1a1a1a',
    borderRadius: 20,
    padding: 24,
    width: '100%',
    maxWidth: 400,
  },
  modalTitle: {
    fontSize: 24,
    fontWeight: 'bold',
    color: 'white',
    marginBottom: 16,
    textAlign: 'center',
  },
  modalText: {
    fontSize: 16,
    color: 'rgba(255, 255, 255, 0.8)',
    marginBottom: 12,
    lineHeight: 24,
  },
  modalHighlight: {
    fontSize: 16,
    color: '#1DB954',
    fontWeight: '600',
    marginTop: 8,
    marginBottom: 24,
    lineHeight: 24,
  },
  modalButton: {
    backgroundColor: '#1DB954',
    paddingVertical: 16,
    borderRadius: 25,
    alignItems: 'center',
  },
  modalButtonText: {
    color: 'white',
    fontSize: 18,
    fontWeight: '600',
  },
});