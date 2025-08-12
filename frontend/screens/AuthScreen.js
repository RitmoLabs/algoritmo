// screens/AuthScreen.js - FIXED with timezone in correct location
import React, { useState, useEffect } from 'react'
import { SafeAreaView, View, Image, Text, Pressable, Alert, StyleSheet } from 'react-native'
import { LinearGradient } from 'expo-linear-gradient'
import * as WebBrowser from 'expo-web-browser'
import * as AuthSession from 'expo-auth-session'
import { supabase } from '../supabase'
import { onboardNewUser } from '../utils/onboardNewUser'
import Constants from 'expo-constants'
import { useAuthRequest } from 'expo-auth-session'

const extras = 
  Constants.expoConfig?.extra ||
  Constants.manifest?.extra || {
    SPOTIFY_CLIENT_ID: process.env.SPOTIFY_CLIENT_ID,
    SPOTIFY_CLIENT_SECRET: process.env.SPOTIFY_CLIENT_SECRET,
  }

const clientId = extras.SPOTIFY_CLIENT_ID
const clientSecret = extras.SPOTIFY_CLIENT_SECRET

WebBrowser.maybeCompleteAuthSession()

const discovery = {
  authorizationEndpoint: 'https://accounts.spotify.com/authorize',
  tokenEndpoint: 'https://accounts.spotify.com/api/token',
}

export default function AuthScreen({ onSignIn }) {
  const [loading, setLoading] = useState(false)
  
  const redirectUri = AuthSession.makeRedirectUri({
    scheme: 'ritmo',
    path: 'auth',
    useProxy: false
  })
  
  console.log('🔗 redirectUri =', redirectUri)
  console.log('🎵 clientId =', clientId)
  
  // CRITICAL: Use show_dialog and access_type to force refresh token
  const [request, response, promptAsync] = useAuthRequest(
    {
      clientId,
      scopes: [
        'user-read-email',
        'user-read-recently-played',
        'user-read-currently-playing',
        'playlist-read-private',
        'playlist-modify-private',
        'playlist-modify-public',
        'user-read-playback-state',
        'user-library-read',
        'streaming',  // Added for better playback access
      ],
      redirectUri,
      usePKCE: true,
      responseType: 'code',
      // Force showing the authorization dialog
      extraParams: {
        show_dialog: 'true',  // Forces re-authorization
        access_type: 'offline',  // Ensures refresh token is returned
      }
    },
    discovery
  )
  
  useEffect(() => {
    const handleAuthResponse = async () => {
      if (response?.type === 'success' && response.params?.code) {
        console.log("✅ Got auth code:", response.params.code)
        setLoading(true)
        
        try {
          // Step 1: Exchange code for Spotify tokens using PKCE
          console.log("🔄 Exchanging code for tokens...")
          console.log("📝 Code verifier:", request.codeVerifier ? 'Present' : 'Missing')
          
          const tokenRequestBody = new URLSearchParams({
            grant_type: 'authorization_code',
            code: response.params.code,
            redirect_uri: redirectUri,
            client_id: clientId,
            code_verifier: request.codeVerifier,
          }).toString()
          
          const tokenResponse = await fetch('https://accounts.spotify.com/api/token', {
            method: 'POST',
            headers: {
              'Content-Type': 'application/x-www-form-urlencoded',
            },
            body: tokenRequestBody
          })
          
          const tokenText = await tokenResponse.text()
          console.log("📥 Token response status:", tokenResponse.status)
          
          let tokens
          try {
            tokens = JSON.parse(tokenText)
          } catch (e) {
            console.error("❌ Failed to parse token response:", tokenText)
            throw new Error('Invalid token response from Spotify')
          }
          
          console.log("🔑 Spotify tokens received:", {
            access_token: tokens.access_token ? `Present (${tokens.access_token.substring(0, 10)}...)` : 'Missing',
            refresh_token: tokens.refresh_token ? `Present (${tokens.refresh_token.substring(0, 10)}...)` : 'Missing',
            expires_in: tokens.expires_in,
            scope: tokens.scope
          })

          console.log("🧪 TESTING TOKEN IMMEDIATELY...")

          // Test the refresh token right now, before storing
          const testRefresh = async (refreshToken, clientId) => {
            console.log("🔬 Testing refresh token immediately...")
            
            const testResponse = await fetch('https://accounts.spotify.com/api/token', {
              method: 'POST',
              headers: {
                'Content-Type': 'application/x-www-form-urlencoded',
              },
              body: new URLSearchParams({
                grant_type: 'refresh_token',
                refresh_token: refreshToken,
                client_id: clientId
              }).toString()
            })
            
            const testResult = await testResponse.text()
            console.log("🧪 Immediate refresh test:")
            console.log("🧪 Status:", testResponse.status)
            console.log("🧪 Response:", testResult)
            
            return testResponse.status === 200
          }

          // In your token exchange section, after getting tokens:
          if (tokens.refresh_token) {
            console.log("🔑 Got refresh token, testing immediately...")
            
            const worksNow = await testRefresh(tokens.refresh_token, clientId)
            
            if (worksNow) {
              console.log("✅ Refresh token works immediately!")
            } else {
              console.log("❌ Refresh token ALREADY broken!")
              // This would tell us if the token is broken from the start
            }
          }
                  
          if (!tokens.access_token) {
            throw new Error('No access token received from Spotify')
          }
          
          // CRITICAL: If no refresh token, warn but continue
          if (!tokens.refresh_token) {
            console.warn("⚠️ WARNING: No refresh token received! This might be because:")
            console.warn("  1. User didn't approve all scopes")
            console.warn("  2. User has already authorized the app before")
            console.warn("  3. PKCE flow issue")
            
            // Try to get it with client credentials as fallback
            if (clientSecret) {
              console.log("🔄 Attempting to get refresh token with client credentials...")
              const clientTokenResponse = await fetch('https://accounts.spotify.com/api/token', {
                method: 'POST',
                headers: {
                  'Content-Type': 'application/x-www-form-urlencoded',
                  'Authorization': 'Basic ' + btoa(`${clientId}:${clientSecret}`)
                },
                body: new URLSearchParams({
                  grant_type: 'authorization_code',
                  code: response.params.code,
                  redirect_uri: redirectUri,
                }).toString()
              })
              
              if (clientTokenResponse.ok) {
                const clientTokens = await clientTokenResponse.json()
                if (clientTokens.refresh_token) {
                  tokens.refresh_token = clientTokens.refresh_token
                  console.log("✅ Got refresh token from client credentials flow!")
                }
              }
            }
          }
          
          // Step 2: Get Spotify user profile
          const profileResponse = await fetch('https://api.spotify.com/v1/me', {
            headers: {
              'Authorization': `Bearer ${tokens.access_token}`
            }
          })
          
          const profile = await profileResponse.json()
          console.log("👤 Spotify profile:", {
            id: profile.id,
            email: profile.email,
            display_name: profile.display_name
          })

          // *** MINIMAL CHANGE: Add timezone detection right after profile ***
          const deviceTimezone = Intl.DateTimeFormat().resolvedOptions().timeZone
          console.log(`🕐 Device timezone detected: ${deviceTimezone}`)
          
          // Step 3: Create/update user in Supabase
          let user = null
          let session = null
          
          // Check if user exists
          const { data: existingUsers } = await supabase
            .from('users')
            .select('id')
            .eq('id', profile.id)
          
          const userExists = existingUsers && existingUsers.length > 0
          
          if (userExists) {
            // User exists, sign them in
            console.log("👤 Existing user found, signing in...")
            const { data: signInData, error: signInError } = await supabase.auth.signInWithPassword({
              email: profile.email,
              password: `spotify_${profile.id}_${profile.email}`,
            })
            
            if (signInError) {
              console.warn("⚠️ Sign in failed, trying alternate password...")
              // Try with just ID
              const { data: altSignInData, error: altSignInError } = await supabase.auth.signInWithPassword({
                email: profile.email,
                password: `spotify_${profile.id}_temp`,
              })
              
              if (altSignInError) {
                throw altSignInError
              }
              
              user = altSignInData?.user
              session = altSignInData?.session
            } else {
              user = signInData?.user
              session = signInData?.session
            }
            
            // Update tokens in user metadata
            if (user && tokens.refresh_token) {
              const { error: updateError } = await supabase.auth.updateUser({
                data: {
                  spotify_access_token: tokens.access_token,
                  spotify_refresh_token: tokens.refresh_token,
                  spotify_id: profile.id,
                  full_name: profile.display_name,
                }
              })
              
              if (updateError) console.warn("⚠️ Failed to update user metadata:", updateError)
            }
            
          } else {
            // New user, create account
            console.log("👤 Creating new user...")
            const { data: signUpData, error: signUpError } = await supabase.auth.signUp({
              email: profile.email,
              password: `spotify_${profile.id}_${profile.email}`,
              options: {
                data: {
                  full_name: profile.display_name,
                  spotify_id: profile.id,
                  avatar_url: profile.images?.[0]?.url,
                  spotify_access_token: tokens.access_token,
                  spotify_refresh_token: tokens.refresh_token || 'PENDING_REFRESH_TOKEN',
                  timezone: deviceTimezone  // *** ADD TIMEZONE HERE ***
                }
              }
            })
            
            if (signUpError) throw signUpError
            
            // Auto-confirm and sign in
            const { data: signInData, error: signInError } = await supabase.auth.signInWithPassword({
              email: profile.email,
              password: `spotify_${profile.id}_${profile.email}`,
            })
            
            if (signInError) throw signInError
            
            user = signInData?.user
            session = signInData?.session

            // *** CREATE USERS TABLE RECORD WITH TIMEZONE (NOW user IS DEFINED) ***
            const { error: userTableError } = await supabase
              .from('users')
              .upsert({
                id: user.id,
                timezone: deviceTimezone
              }, {
                onConflict: 'id'
              })

            if (userTableError) {
              console.warn("⚠️ Failed to set user timezone:", userTableError)
            } else {
              console.log(`✅ New user timezone set to ${deviceTimezone}`)
            }
          }
          
          // Step 4: CRITICAL - Store the refresh token in active_listeners
          if (user) {
            // Use the refresh token if we have it, otherwise store a placeholder
            const refreshTokenToStore = tokens.refresh_token || `MANUAL_${profile.id}_${Date.now()}`
            
            console.log("💾 Storing refresh token in active_listeners...")
            console.log("🔑 Token to store:", refreshTokenToStore.substring(0, 20) + '...')
            
            const { data: listenerData, error: listenerError } = await supabase
              .from('active_listeners')
              .upsert({
                user_id: user.id,
                spotify_refresh_token: refreshTokenToStore,
                is_listening: false,
                last_checked: new Date().toISOString()
              }, {
                onConflict: 'user_id'
              })
            
            if (listenerError) {
              console.error("❌ Failed to store refresh token:", listenerError)
              Alert.alert(
                'Setup Incomplete',
                'Account created but Spotify connection failed. You may need to reconnect in Settings.',
                [{ text: 'OK' }]
              )
            } else {
              console.log("✅ Refresh token stored successfully:", listenerData)
              
              // Verify it was stored
              const { data: verifyData } = await supabase
                .from('active_listeners')
                .select('spotify_refresh_token')
                .eq('user_id', user.id)
                .single()
              
              console.log("🔍 Verification - Token in DB:", verifyData?.spotify_refresh_token?.substring(0, 20) + '...')
            }
            
            // If we didn't get a refresh token, alert the user
            if (!tokens.refresh_token) {
              Alert.alert(
                'Spotify Connection Issue',
                'Spotify did not provide a refresh token. You may need to disconnect and reconnect your Spotify account in Settings.',
                [{ text: 'OK' }]
              )
            }
          }
          
          // Step 5: Onboard and sign in
          if (user) {
            // Pass the actual tokens to onboarding
            const userWithToken = {
              ...user,
              user_metadata: {
                ...user.user_metadata,
                spotify_refresh_token: tokens.refresh_token || refreshTokenToStore,
                spotify_access_token: tokens.access_token,
                timezone: deviceTimezone  // *** PASS TIMEZONE TO ONBOARDING ***
              }
            }
            
            try {
              await onboardNewUser(userWithToken)
              console.log("✅ User onboarded successfully")
            } catch (onboardError) {
              console.error("⚠️ Onboarding error (non-fatal):", onboardError)
            }

            // *** ADD USERS TABLE UPSERT AT THE VERY END ***
            const { error: finalUserTableError } = await supabase
              .from('users')
              .upsert({
                id: user.id,
                timezone: deviceTimezone
              }, {
                onConflict: 'id'
              })

            if (finalUserTableError) {
              console.warn("⚠️ Failed to set user timezone:", finalUserTableError)
            } else {
              console.log(`✅ User timezone set to ${deviceTimezone}`)
            }
            
            onSignIn(user)
          } else {
            throw new Error("Failed to create or sign in user")
          }
          
        } catch (err) {
          console.error('❌ Auth process failed:', err)
          Alert.alert('Authentication Error', err.message || 'Failed to authenticate with Spotify')
        } finally {
          setLoading(false)
        }
      } else if (response?.type === 'error') {
        console.error("❌ Auth error:", response.error)
        Alert.alert('Authentication Error', response.error?.description || 'Authentication failed')
      }
    }
    
    handleAuthResponse()
  }, [response])
  
  const onSpotifyPress = async () => {
    if (!request) {
      Alert.alert('Auth not ready', 'Please wait a moment and try again')
      return
    }
    setLoading(true)
    console.log("🚀 Starting OAuth flow...")
    console.log("📋 Request details:", {
      clientId: request.clientId,
      redirectUri: request.redirectUri,
      scopes: request.scopes,
      codeChallenge: request.codeChallenge ? 'Present' : 'Missing',
    })
    
    const result = await promptAsync()
    console.log("🎯 OAuth prompt result:", result)
    setLoading(false)
  }
  
  return (
    <LinearGradient colors={['#040306', '#131624']} style={styles.container}>
      <SafeAreaView style={{ height: 80 }} />
      <View style={styles.content}>
        <Image
          source={require('../assets/images/logo.png')}
          style={styles.logo}
          resizeMode="contain"
        />
        <Text style={styles.tagline}>
          Your songs exactly when you want to hear them.
        </Text>
        <Pressable
          style={[styles.button, (!request || loading) && { opacity: 0.5 }]}
          onPress={onSpotifyPress}
          disabled={loading || !request}
        >
          <Text style={styles.buttonText}>
            {loading ? 'Connecting...' : 'Continue with Spotify'}
          </Text>
        </Pressable>
      </View>
    </LinearGradient>
  )
}

const styles = StyleSheet.create({
  container:  { flex: 1 },
  content:    { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 16 },
  logo:       { width: 150, height: 150 },
  tagline:    { color: '#fff', fontSize: 30, fontWeight: 'bold', textAlign: 'center', marginTop: 40 },
  button:     { backgroundColor: '#1DB954', padding: 10, marginTop: 40, width: 300, borderRadius: 25, alignItems: 'center' },
  buttonText: { color: '#fff', fontSize: 18, fontWeight: '600' }
})
