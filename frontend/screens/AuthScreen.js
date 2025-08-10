// screens/AuthScreen.js - Using server-side token exchange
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
 }

const clientId = extras.SPOTIFY_CLIENT_ID
// NO CLIENT SECRET IN MOBILE APP!

WebBrowser.maybeCompleteAuthSession()

const discovery = {
 authorizationEndpoint: 'https://accounts.spotify.com/authorize',
 tokenEndpoint: 'https://accounts.spotify.com/api/token',
}

// Your Render backend URL
const API_BASE_URL = 'https://ritmo-api.onrender.com'

export default function AuthScreen({ onSignIn }) {
 const [loading, setLoading] = useState(false)
 
 const redirectUri = AuthSession.makeRedirectUri({
   scheme: 'ritmo',
   path: 'auth',
   useProxy: false
 })
 
 console.log('🔗 redirectUri =', redirectUri)
 console.log('🎵 clientId =', clientId)
 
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
       'streaming',
     ],
     redirectUri,
     usePKCE: true,
     responseType: 'code',
     extraParams: {
       show_dialog: 'true',  // Forces re-authorization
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
         // Step 1: Send code to YOUR backend for token exchange
         console.log("🔄 Sending code to backend for token exchange...")
         
         const tokenResponse = await fetch(`${API_BASE_URL}/api/spotify/exchange-token`, {
           method: 'POST',
           headers: {
             'Content-Type': 'application/json',
           },
           body: JSON.stringify({
             code: response.params.code,
             redirect_uri: redirectUri,
             code_verifier: request.codeVerifier,  // Include for PKCE
           })
         })
         
         if (!tokenResponse.ok) {
           const errorData = await tokenResponse.text()
           console.error("❌ Backend token exchange failed:", errorData)
           throw new Error('Failed to exchange token with backend')
         }
         
         const tokenData = await tokenResponse.json()
         
         console.log("✅ Backend token exchange successful!")
         console.log("🔑 Access token received:", tokenData.access_token ? 'Yes' : 'No')
         console.log("🔑 Refresh token received:", tokenData.refresh_token ? 'Yes' : 'No')
         console.log("👤 Profile:", tokenData.profile?.display_name)
         
         if (!tokenData.access_token || !tokenData.refresh_token) {
           throw new Error('Invalid tokens received from backend')
         }
         
         const profile = tokenData.profile
         const tokens = {
           access_token: tokenData.access_token,
           refresh_token: tokenData.refresh_token,
           expires_in: tokenData.expires_in
         }
         
         // Get device timezone
         const deviceTimezone = Intl.DateTimeFormat().resolvedOptions().timeZone
         console.log(`🕐 Device timezone: ${deviceTimezone}`)
         
         // Step 2: Create/update user in Supabase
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
             const { data: altSignInData, error: altSignInError } = await supabase.auth.signInWithPassword({
               email: profile.email,
               password: `spotify_${profile.id}_temp`,
             })
             
             if (altSignInError) throw altSignInError
             
             user = altSignInData?.user
             session = altSignInData?.session
           } else {
             user = signInData?.user
             session = signInData?.session
           }
           
           // Update tokens in user metadata
           if (user) {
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
                 spotify_refresh_token: tokens.refresh_token,
                 timezone: deviceTimezone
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
         }
         
         // Step 3: Store the refresh token in active_listeners
         if (user && tokens.refresh_token) {
           console.log("💾 Storing refresh token in active_listeners...")
           
           const { data: listenerData, error: listenerError } = await supabase
             .from('active_listeners')
             .upsert({
               user_id: user.id,
               spotify_refresh_token: tokens.refresh_token,
               is_listening: false,
               last_checked: new Date().toISOString()
             }, {
               onConflict: 'user_id'
             })
           
           if (listenerError) {
             console.error("❌ Failed to store refresh token:", listenerError)
             Alert.alert(
               'Setup Incomplete',
               'Account created but Spotify connection failed. Please reconnect in Settings.',
               [{ text: 'OK' }]
             )
           } else {
             console.log("✅ Refresh token stored successfully")
             
             // Verify it was stored
             const { data: verifyData } = await supabase
               .from('active_listeners')
               .select('spotify_refresh_token')
               .eq('user_id', user.id)
               .single()
             
             if (verifyData?.spotify_refresh_token) {
               console.log("🔍 Verified: Token is in database")
             }
           }
         }
         
         // Step 4: Set timezone in users table
         const { error: timezoneError } = await supabase
           .from('users')
           .upsert({
             id: user.id,
             timezone: deviceTimezone
           }, {
             onConflict: 'id'
           })
         
         if (timezoneError) {
           console.warn("⚠️ Failed to set timezone:", timezoneError)
         } else {
           console.log(`✅ User timezone set to ${deviceTimezone}`)
         }
         
         // Step 5: Onboard and sign in
         if (user) {
           const userWithToken = {
             ...user,
             user_metadata: {
               ...user.user_metadata,
               spotify_refresh_token: tokens.refresh_token,
               spotify_access_token: tokens.access_token,
               timezone: deviceTimezone
             }
           }
           
           try {
             await onboardNewUser(userWithToken)
             console.log("✅ User onboarded successfully")
           } catch (onboardError) {
             console.error("⚠️ Onboarding error (non-fatal):", onboardError)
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