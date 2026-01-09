// screens/HomeScreen.js - With playlist covers and smart polling
import React, { useEffect, useState } from 'react'
import { View, Text, FlatList, StyleSheet, Pressable, Alert, Linking, AppState, RefreshControl } from 'react-native'
import { LinearGradient } from 'expo-linear-gradient'
import MaterialCommunityIcons from '@expo/vector-icons/MaterialCommunityIcons'
import Ionicons from '@expo/vector-icons/Ionicons'
import { useIsFocused } from '@react-navigation/native'
import { supabase } from '../supabase'
import SpotifyService from '../services/SpotifyService'
import PlaylistInteractionService from '../services/PlaylistInteractionService'
import PlaylistCardHome from '../components/PlaylistCardHome'
import { getGreeting } from '../utils/UIHelpers'
import { showToast } from '../components/ToastConfig'

export default function HomeScreen({ navigation }) {
  const [user, setUser] = useState(null)
  const [greeting, setGreeting] = useState('Good day')
  const [playlists, setPlaylists] = useState([])
  const [loading, setLoading] = useState(true)
  const [creatingPlaylist, setCreatingPlaylist] = useState({})
  const [currentContext, setCurrentContext] = useState(null)
  const [refreshing, setRefreshing] = useState(false)
  const [dots, setDots] = useState("")
  const isFocused = useIsFocused()

  // Dots animation for loading state
  useEffect(() => {
    const interval = setInterval(() => {
      setDots((prev) => (prev.length >= 3 ? "" : prev + "."));
    }, 500);
    return () => clearInterval(interval);
  }, []);

  useEffect(() => {
    fetchUserAndContext()
    
    let pollInterval = null
    const mins = 5 * 60 * 1000 // 5 minutes instead of 1 minute
    
    const startPolling = () => {
      if (pollInterval) clearInterval(pollInterval)
      pollInterval = setInterval(fetchUserAndContext, mins)
    }
    
    const stopPolling = () => {
      if (pollInterval) clearInterval(pollInterval)
    }
    
    const handleAppStateChange = (nextAppState) => {
      if (nextAppState === 'active') {
        fetchUserAndContext()
        startPolling()
      } else {
        stopPolling()
      }
    }

    // Always start polling since we want continuous updates
    startPolling()
    
    const subscription = AppState.addEventListener('change', handleAppStateChange)

    return () => {
      stopPolling()
      subscription?.remove()
    }
  }, [isFocused])

  const fetchUserAndContext = async () => {
    // Check internet connection first
    const isConnected = true
    if (!isConnected) {
      showToast("info", "Info", "No Internet Connection")
      return
    }

    if (playlists.length === 0) setLoading(true)

    try {
      // Get current user
      const { data: { user: currentUser } } = await supabase.auth.getUser()
      if (!currentUser) return

      setUser(currentUser)

      // Load cached playlists immediately (NO HANG)
      await fetchPersonalizedPlaylists(currentUser.id, null)
      setLoading(false)

      // Get context in background (NO await)
      Promise.all([
        supabase
          .from('users')
          .select('timezone')
          .eq('id', currentUser.id)
          .single(),
        supabase
          .from('user_locations')
          .select('time_of_day_category, weather_category, location_category, day_of_week_category, timestamp')
          .eq('user_id', currentUser.id)
          .order('timestamp', { ascending: false })
          .limit(1)
      ]).then(([{ data: userData }, { data: locationData }]) => {
        const context = locationData?.[0]
        if (!context) return

        setCurrentContext(context)

        const userTimezone = userData?.timezone || 'UTC'
        const timeOfDay = context.time_of_day_category
        const displayName = currentUser?.user_metadata?.full_name || 
                           currentUser?.email?.split('@')[0] || 
                           'there'
        setGreeting(`${getGreeting(timeOfDay, userTimezone)}, ${displayName}`)

        // Update playlists with fresh context
        fetchPersonalizedPlaylists(currentUser.id, context)
      }).catch(error => {
        console.error('Background context update failed:', error)
      })

    } catch (error) {
      console.error('Error fetching user context:', error)
      setLoading(false)
    }
  }

  const onRefresh = async () => {
    const isConnected = true
    if (!isConnected) {
      showToast("info", "Info", "No Internet Connection")
      return
    }
    setRefreshing(true)
    await fetchUserAndContext()
    setRefreshing(false)
  }

  const fetchPersonalizedPlaylists = async (userId, context) => {
    try {
      console.log('Fetching playlists for user:', userId)
      console.log('Current context:', context)
  
      // First get ALL playlists for this user for fallback
      const { data: allPlaylists, error: allError } = await supabase
        .from('personalized_playlists')
        .select('*')
        .eq('user_id', userId)
        .order('created_at', { ascending: false })
  
      console.log('Total playlists for user:', allPlaylists?.length || 0)
      
      if (allError) {
        console.error('Error fetching all playlists:', allError)
        return
      }
  
      if (!context) {
        console.warn('No current context available')
        // Show recent playlists as fallback when no context
        const recentPlaylists = allPlaylists?.slice(0, 1) || []
        const playlistsWithCovers = await addCoverImages(recentPlaylists)
        setPlaylists(playlistsWithCovers)
        return
      }
  
      // Apply RESTRICTIVE filtering - all contexts must match
      let query = supabase
        .from('personalized_playlists')
        .select('*')
        .eq('user_id', userId)
  
      // Apply exact context matching
      if (context.location_category) {
        query = query.eq('location_category', context.location_category)
      }
      if (context.weather_category) {
        query = query.eq('weather_category', context.weather_category)
      }
      if (context.time_of_day_category) {
        query = query.eq('time_of_day_category', context.time_of_day_category)
      }
      if (context.day_of_week_category !== undefined) {
        query = query.eq('day_of_week_category', context.day_of_week_category)
      }
  
      // Order by newest first and limit to 1 playlist
      query = query.order('created_at', { ascending: false }).limit(1)
  
      const { data, error } = await query
  
      if (error) {
        console.error('Failed to fetch context-filtered playlists:', error)
        // Fallback to recent playlists
        const recentPlaylists = allPlaylists?.slice(0, 1) || []
        const playlistsWithCovers = await addCoverImages(recentPlaylists)
        setPlaylists(playlistsWithCovers)
      } else {
        console.log('Context-filtered playlists found:', data?.length || 0)
        
        if (!data || data.length === 0) {
          console.warn('NO PLAYLISTS FOUND for current context')
          
          // For now, show recent playlists as fallback
          const recentPlaylists = allPlaylists?.slice(0, 1) || []
          const playlistsWithCovers = await addCoverImages(recentPlaylists)
          setPlaylists(playlistsWithCovers)
        } else {
          const playlistsWithCovers = await addCoverImages(data)
          setPlaylists(playlistsWithCovers)
        }
      }
  
    } catch (error) {
      console.error('Error fetching playlists:', error)
    }
  }

  const addCoverImages = async (playlists) => {
    return await Promise.all(playlists.map(async (playlist) => {
      try {
        // Generate cover from first few songs in playlist
        const { data: songs, error } = await supabase
          .from('playlist_songs')
          .select('song_id')
          .eq('playlist_id', playlist.playlist_id)
          .eq('user_id', playlist.user_id)
          .order('rank', { ascending: true })
          .limit(1)

        if (songs && songs.length > 0) {
          // Use Spotify's track image as playlist cover
          const coverUrl = `https://i.scdn.co/image/${songs[0].song_id.replace('spotify:track:', '')}`
          return {
            ...playlist,
            cover_image: coverUrl
          }
        }

        return playlist
      } catch (error) {
        console.warn('Failed to get cover for playlist:', playlist.playlist_id)
        return playlist
      }
    }))
  }

  const handleListenOnSpotify = async (playlist) => {
    try {
      // Enhanced Spotify reconnection check
      const needsReconnect = await SpotifyService.needsReauthentication(user.id);
      if (needsReconnect) {
        Alert.alert(
          "Spotify Connection Required",
          "Your Spotify connection has expired. Please reconnect to create playlists on Spotify.",
          [
            { text: "Cancel", style: "cancel" },
            {
              text: "Reconnect",
              onPress: async () => {
                await supabase.auth.signOut();
              },
            },
          ]
        );
        return;
      }

      setCreatingPlaylist(prev => ({ ...prev, [playlist.playlist_id]: true }))

      // Check if playlist is already on Spotify
      if (playlist.created_on_spotify && playlist.spotify_playlist_url) {
        await Linking.openURL(playlist.spotify_playlist_url)
        return
      }

      // Create playlist on Spotify
      const result = await SpotifyService.createPlaylistFromRitmo(user.id, playlist.playlist_id)

      if (result.success) {
        // Track the successful Spotify creation - this is a strong positive signal
        await PlaylistInteractionService.boostPlaylistSongWeights(user.id, playlist.playlist_id)
        
        // Enhanced success message with emoji
        Alert.alert("🎉 Playlist Created!", result.message, [
          { text: "Later", style: "cancel" },
          {
            text: "Open Spotify",
            onPress: () => Linking.openURL(result.spotify_url),
          },
        ]);

        // Update local state to reflect the playlist is now on Spotify
        setPlaylists(prev => prev.map(p => 
          p.playlist_id === playlist.playlist_id 
            ? { 
                ...p, 
                created_on_spotify: true, 
                spotify_playlist_url: result.spotify_url,
                spotify_playlist_id: result.spotify_id 
              }
            : p
        ))

      } else {
        Alert.alert(
          'Error Creating Playlist',
          result.error || 'Failed to create playlist on Spotify. Please check your Spotify connection.',
          [{ text: 'OK' }]
        )
      }

    } catch (error) {
      console.error('Error creating Spotify playlist:', error)
      
      // Enhanced error message categorization
      let errorMessage = "Failed to create playlist on Spotify. ";
      let showReconnectOption = false;

      if (
        error.message?.includes("reconnect your Spotify account") ||
        error.message?.includes("Spotify connection has expired") ||
        error.message?.includes("No Spotify refresh token") ||
        error.message?.includes("Refresh token revoked") ||
        error.message?.includes("invalid_grant") ||
        error.message?.includes("Please reconnect your Spotify account")
      ) {
        errorMessage = "Your Spotify connection has expired. Please reconnect your account to create playlists.";
        showReconnectOption = true;
      } else if (error.message?.includes("client credentials")) {
        errorMessage += "Server configuration error. Please contact support.";
      } else if (error.message?.includes("Playlist not found")) {
        errorMessage = "Playlist not found. Please try again.";
      } else if (
        error.message?.includes("No songs found") ||
        error.message?.includes("No valid Spotify tracks")
      ) {
        errorMessage = error.message;
      }

      if (showReconnectOption) {
        Alert.alert("Spotify Connection Required", errorMessage, [
          { text: "Cancel", style: "cancel" },
          {
            text: "Reconnect",
            onPress: async () => {
              await supabase.auth.signOut();
            },
          },
        ]);
      } else {
        Alert.alert("Something went wrong", errorMessage, [{ text: "OK" }]);
      }
    } finally {
      setCreatingPlaylist(prev => ({ ...prev, [playlist.playlist_id]: false }))
    }
  }

  const handleNavigateToSettings = () => {
    navigation.navigate("Settings")
  }

  const renderPlaylistItem = ({ item: playlist }) => (
    <PlaylistCardHome
      playlist={playlist}
      creatingPlaylist={creatingPlaylist}
      handleListenOnSpotify={handleListenOnSpotify}
    />
  )

  return (
    <LinearGradient colors={['#040306', '#131624']} style={styles.container}>
      <View style={styles.scrollView}>
        <View style={styles.header}>
          <Text numberOfLines={2} style={styles.greeting}>
            {greeting}
          </Text>
          <Pressable onPress={handleNavigateToSettings}>
            <Ionicons name="settings" size={25} color="#fff" />
          </Pressable>
        </View>

        {loading ? (
          <View style={styles.setupContainer}>
            <Text style={styles.setupTitle}>Setting up your vibe{dots}</Text>
            <Text style={styles.setupSubtitle}>
              We're learning your music taste and context to create the perfect playlists for you.
            </Text>
            <View style={styles.setupSteps}>
              <Text style={styles.setupStep}>Getting your location</Text>
              <Text style={styles.setupStep}>Analyzing your music taste</Text>
              <Text style={styles.setupStep}>Creating your first playlist</Text>
            </View>
          </View>
        ) : playlists.length > 0 ? (
          <>
            <Text style={styles.sectionTitle}>Recommended for you</Text>
            
            <FlatList
              data={playlists}
              renderItem={renderPlaylistItem}
              keyExtractor={(item) => item.playlist_id}
              style={styles.playlistList}
              contentContainerStyle={{ paddingBottom: 20 }}
              refreshControl={
                <RefreshControl
                  refreshing={refreshing}
                  onRefresh={onRefresh}
                  colors={['#1DB954']}
                  tintColor="#1DB954"
                />
              }
            />
          </>
        ) : (
          <View style={styles.noPlaylistsContainer}>
            <MaterialCommunityIcons name="playlist-plus" size={80} color="rgba(255, 255, 255, 0.3)" />
            <Text style={styles.noPlaylistsTitle}>Creating your playlist...</Text>
            <Text style={styles.noPlaylistsText}>
              We detected a context change and are generating the perfect playlist for your current situation.
            </Text>
            <Pressable 
              style={styles.refreshButton}
              onPress={() => {
                setLoading(true)
                fetchUserAndContext()
              }}
            >
              <MaterialCommunityIcons name="refresh" size={16} color="white" />
              <Text style={styles.refreshButtonText}>Refresh</Text>
            </Pressable>
          </View>
        )}
      </View>
    </LinearGradient>
  )
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  scrollView: {
    flex: 1,
    marginTop: 50,
  },
  header: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 20,
  },
  greeting: {
    fontSize: 28,
    fontWeight: 'bold',
    color: 'white',
    marginBottom: 20,
    width: '75%',
  },
  sectionTitle: {
    marginLeft: 10,
    fontSize: 20,
    fontWeight: 'bold',
    color: 'white',
    marginBottom: 15,
  },
  playlistList: {
    flex: 1,
  },
  setupContainer: {
    alignItems: 'center',
    paddingHorizontal: 20,
    paddingTop: 50,
  },
  setupTitle: {
    fontSize: 24,
    fontWeight: 'bold',
    color: 'white',
    marginBottom: 16,
    textAlign: 'center',
  },
  setupSubtitle: {
    fontSize: 16,
    color: 'rgba(255, 255, 255, 0.8)',
    textAlign: 'center',
    lineHeight: 24,
    marginBottom: 30,
  },
  setupSteps: {
    alignItems: 'flex-start',
  },
  setupStep: {
    fontSize: 16,
    color: 'rgba(255, 255, 255, 0.9)',
    marginBottom: 12,
  },
  noPlaylistsContainer: {
    alignItems: 'center',
    paddingHorizontal: 20,
    paddingTop: 50,
  },
  noPlaylistsTitle: {
    fontSize: 20,
    fontWeight: 'bold',
    color: 'white',
    marginBottom: 16,
    textAlign: 'center',
    marginTop: 20,
  },
  noPlaylistsText: {
    marginLeft: 10,
    marginRight: 10,
    fontSize: 16,
    color: 'rgba(255, 255, 255, 0.7)',
    textAlign: 'center',
    lineHeight: 24,
    marginBottom: 30,
  },
  refreshButton: {
    backgroundColor: 'rgba(29, 185, 84, 0.8)',
    paddingHorizontal: 20,
    paddingVertical: 10,
    borderRadius: 20,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  refreshButtonText: {
    color: 'white',
    fontSize: 14,
    fontWeight: '600',
  },
})