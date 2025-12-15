// components/TestSpotifyIntegration.js
// Add this as a temporary test component to verify your setup works

import React, { useState } from 'react'
import { View, Text, Pressable, Alert, StyleSheet } from 'react-native'
import { supabase } from '../supabase'
import SpotifyService from '../services/SpotifyService'

export default function TestSpotifyIntegration({ userId }) {
  const [testing, setTesting] = useState(false)

  const testSpotifyConnection = async () => {
    setTesting(true)
    try {
      console.log('Testing Spotify connection...')
      
      // Test 1: Check if refresh token exists
      const { data: listenerData, error: listenerError } = await supabase
        .from('active_listeners')
        .select('spotify_refresh_token')
        .eq('user_id', userId)
        .single()

      if (listenerError || !listenerData?.spotify_refresh_token) {
        Alert.alert('Test Failed', 'No Spotify refresh token found. Please reconnect your Spotify account.')
        return
      }

      console.log('✅ Refresh token found')

      // Test 2: Get access token
      try {
        const accessToken = await SpotifyService.getValidAccessToken(userId)
        console.log('✅ Access token obtained:', accessToken.substring(0, 20) + '...')
      } catch (tokenError) {
        Alert.alert('Test Failed', `Failed to get access token: ${tokenError.message}`)
        return
      }

      // Test 3: Get user profile
      try {
        const accessToken = await SpotifyService.getValidAccessToken(userId)
        const profile = await SpotifyService.getUserSpotifyProfile(accessToken)
        console.log('✅ Spotify profile:', profile.display_name)
      } catch (profileError) {
        Alert.alert('Test Failed', `Failed to get Spotify profile: ${profileError.message}`)
        return
      }

      Alert.alert('Test Successful!', 'Your Spotify connection is working properly. You can create playlists!')

    } catch (error) {
      console.error('Test error:', error)
      Alert.alert('Test Failed', error.message)
    } finally {
      setTesting(false)
    }
  }

  const createTestPlaylist = async () => {
    try {
      // Create a simple test playlist with a few popular tracks
      const testTracks = [
        '4iV5W9uYEdYUVa79Axb7Rh', // Never Gonna Give You Up - Rick Astley
        '0VjIjW4GlUZAMYd2vXMi3b', // Blinding Lights - The Weeknd
        '11dFghVXANMlKmJXsNCbNl'  // Shape of You - Ed Sheeran
      ]

      const result = await SpotifyService.createSpotifyPlaylist(
        userId,
        'RITMO Test Playlist',
        'This is a test playlist created by RITMO to verify the integration works.',
        testTracks
      )

      Alert.alert(
        'Test Playlist Created!',
        `Successfully created "${result.name}" with ${result.trackCount} tracks. Check your Spotify app!`
      )

    } catch (error) {
      console.error('Create test playlist error:', error)
      Alert.alert('Test Failed', `Failed to create test playlist: ${error.message}`)
    }
  }

  return (
    <View style={styles.container}>
      <Text style={styles.title}>Spotify Integration Test</Text>
      <Text style={styles.subtitle}>Use these buttons to test your Spotify connection</Text>
      
      <Pressable 
        style={[styles.button, testing && styles.buttonDisabled]}
        onPress={testSpotifyConnection}
        disabled={testing}
      >
        <Text style={styles.buttonText}>
          {testing ? 'Testing Connection...' : 'Test Spotify Connection'}
        </Text>
      </Pressable>

      <Pressable 
        style={styles.button}
        onPress={createTestPlaylist}
      >
        <Text style={styles.buttonText}>Create Test Playlist</Text>
      </Pressable>
    </View>
  )
}

const styles = StyleSheet.create({
  container: {
    padding: 20,
    backgroundColor: 'rgba(255, 255, 255, 0.1)',
    borderRadius: 10,
    margin: 20,
  },
  title: {
    color: 'white',
    fontSize: 18,
    fontWeight: 'bold',
    marginBottom: 5,
  },
  subtitle: {
    color: 'rgba(255, 255, 255, 0.7)',
    fontSize: 14,
    marginBottom: 20,
  },
  button: {
    backgroundColor: '#1DB954',
    padding: 12,
    borderRadius: 8,
    alignItems: 'center',
    marginBottom: 10,
  },
  buttonDisabled: {
    opacity: 0.5,
  },
  buttonText: {
    color: 'white',
    fontSize: 16,
    fontWeight: '600',
  },
})