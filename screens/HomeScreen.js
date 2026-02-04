// screens/HomeScreen.js - With playlist covers and local filtering
import Ionicons from '@expo/vector-icons/Ionicons'
import MaterialCommunityIcons from '@expo/vector-icons/MaterialCommunityIcons'
import { useIsFocused } from '@react-navigation/native'
import { LinearGradient } from 'expo-linear-gradient'
import React, { useEffect, useState } from 'react'
import {
  Alert, FlatList, Linking, Pressable, RefreshControl, StyleSheet, Text, View
} from 'react-native'
import AnimatedDots from '../components/AnimatedDots'
import PlaylistCardHome from '../components/PlaylistCardHome'
import { showToast } from '../components/ToastConfig'
import PlaylistInteractionService from '../services/PlaylistInteractionService'
import SpotifyService from '../services/SpotifyService'
import { useInitialDataStore } from '../store/initialDataStore'
import { usePlaylistsStore } from '../store/playlistsStore'
import { supabase } from '../supabase'
import { getGreeting } from '../utils/UIHelpers'

export default function HomeScreen({ navigation }) {
  const { user: initialUser, initialGreeting, initialContext: initialContextFromStore } = useInitialDataStore()
  const [user, setUser] = useState(initialUser ?? null)
  const [greeting, setGreeting] = useState(initialGreeting ?? 'Good day')
  const [playlists, setPlaylists] = useState([]) // Filtered playlists for display
  const [loading, setLoading] = useState(false)
  const [creatingPlaylist, setCreatingPlaylist] = useState({})
  const [currentContext, setCurrentContext] = useState(initialContextFromStore ?? null)
  const [refreshing, setRefreshing] = useState(false)
  const [isShowingFallback, setIsShowingFallback] = useState(false)
  const [tintColor, setTintColor] = useState("#ffffff");
  const isFocused = useIsFocused()
  const { allPlaylists, fetchAllPlaylists, triggerGeneration, isLoading: playlistsLoading, hasInitiallyLoaded, isGenerating } = usePlaylistsStore()

  useEffect(() => {
    fetchUserAndContext()
  }, [])

  useEffect(() => {
    setTimeout(() => {
      setTintColor("#1DB954");
    }, 1000)
  }, [])

  // Reset refreshing state when screen comes into focus if it was stuck
  useEffect(() => {
    if (isFocused && !playlistsLoading && refreshing) {
      setRefreshing(false)
    }
  }, [isFocused, playlistsLoading, refreshing])

  useEffect(() => {
    if (allPlaylists.length === 0) {
      setPlaylists([])
      setIsShowingFallback(true)
    } else if (currentContext && allPlaylists.length > 0) {
      filterPlaylistsByContext(currentContext)
    } else if (allPlaylists.length > 0 && !currentContext) {
      const recentPlaylists = allPlaylists.slice(0, 1)
      setPlaylists(recentPlaylists)
      setIsShowingFallback(true)
    }
  }, [currentContext, allPlaylists, playlistsLoading])

  const fetchUserAndContext = async () => {
    const isConnected = true
    if (!isConnected) {
      showToast("info", "Info", "No Internet Connection")
      return
    }

    if (playlists.length === 0) setLoading(true)

    try {
      console.log("Fetching user and context...")
      const { data: { session: session } } = await supabase.auth.getSession()
      const currentUser = session?.user;
      console.log("Current user:", currentUser)

      if (!currentUser) return

      setUser(currentUser)

      setLoading(false)

      Promise.all([
        supabase
          .from('users')
          .select('timezone')
          .eq('id', currentUser.id)
          .single(),
        supabase
          .from('user_locations')
          .select('user_id, latitude, longitude, location_category, time_of_day, time_of_day_category, day_of_week, day_of_week_category, weather_category, timestamp')
          .eq('user_id', currentUser.id)
          .order('timestamp', { ascending: false })
          .limit(1)
      ]).then(async ([{ data: userData }, { data: locationData }]) => {
        const context = locationData?.[0]
        if (!context) return

        setCurrentContext(context)

        const userTimezone = userData?.timezone || 'UTC'
        const timeOfDay = context.time_of_day_category
        const displayName = currentUser?.user_metadata?.full_name ||
          currentUser?.email?.split('@')[0] ||
          'there'
        setGreeting(`${getGreeting(timeOfDay, userTimezone)}, ${displayName}`)

      }).catch(error => {
        console.error('Background context update failed:', error)
      })

    } catch (error) {
      console.error('Error fetching user context:', error)
      setLoading(false)
    }
  }

  const onRefresh = async () => {
    console.log('Refreshing...')
    const isConnected = true
    if (!isConnected) {
      showToast("info", "Info", "No Internet Connection")
      setRefreshing(false) // Explicitly reset if early return
      return
    }

    // Set refreshing immediately
    setRefreshing(true)

    try {
      // Get current user
      const { data: { user: currentUser } } = await supabase.auth.getUser()
      if (!currentUser) {
        setRefreshing(false)
        return
      }

      // Refresh context first to get latest location data
      await fetchUserAndContext()

      // Fetch current playlists
      await fetchAllPlaylists(currentUser.id, false)

      // Check if we need to trigger generation:
      // 1. No playlists exist, OR
      // 2. No playlist matches current context (we're showing fallback)
      const { allPlaylists: currentPlaylists } = usePlaylistsStore.getState()
      let needsGeneration = currentPlaylists.length === 0

      // If we have playlists and context, check if any match the context
      if (!needsGeneration && currentContext && currentPlaylists.length > 0) {
        const hasMatchingPlaylist = currentPlaylists.some(playlist => {
          let matches = true
          if (currentContext.location_category && playlist.location_category !== currentContext.location_category) {
            matches = false
          }
          if (currentContext.weather_category && playlist.weather_category !== currentContext.weather_category) {
            matches = false
          }
          if (currentContext.time_of_day_category && playlist.time_of_day_category !== currentContext.time_of_day_category) {
            matches = false
          }
          if (currentContext.day_of_week_category !== undefined && String(playlist.day_of_week_category) !== String(currentContext.day_of_week_category)) {
            matches = false
          }
          return matches
        })
        needsGeneration = !hasMatchingPlaylist
      }

      if (needsGeneration && currentContext) {
        console.log('🔄 Refresh: Triggering generation because no playlists or no context match')
        // Include all required fields that API expects
        const locationDataForGeneration = {
          user_id: currentContext.user_id || currentUser.id,
          latitude: currentContext.latitude,
          longitude: currentContext.longitude,
          location_category: currentContext.location_category,
          time_of_day: currentContext.time_of_day,
          time_of_day_category: currentContext.time_of_day_category,
          day_of_week: currentContext.day_of_week,
          day_of_week_category: currentContext.day_of_week_category,
          weather_category: currentContext.weather_category,
          timestamp: currentContext.timestamp
        }

        await triggerGeneration(currentUser.id, locationDataForGeneration)
      } else {
        console.log('🔄 Refresh: Only fetched playlists (not generating)')
      }
    } catch (error) {
      console.error('Error refreshing:', error)
      // Explicitly reset on error
      setRefreshing(false)
    }

    // Always explicitly reset refreshing state after operations complete
    setRefreshing(false)
  }

  // Filter playlists locally based on context
  const filterPlaylistsByContext = async (context) => {
    try {
      console.log('🔍 Filtering playlists locally for context:', context)

      if (!context || allPlaylists.length === 0) {
        // Show recent playlists as fallback (covers already included from store)
        const recentPlaylists = allPlaylists?.slice(0, 1) || []
        setPlaylists(recentPlaylists)
        setIsShowingFallback(true)
        return
      }
      // Apply RESTRICTIVE filtering - all contexts must match
      let filtered = allPlaylists.filter(playlist => {
        let matches = true

        if (context.location_category && playlist.location_category !== context.location_category) {
          matches = false
        }
        if (context.weather_category && playlist.weather_category !== context.weather_category) {
          matches = false
        }
        if (context.time_of_day_category && playlist.time_of_day_category !== context.time_of_day_category) {
          matches = false
        }
        if (context.day_of_week_category !== undefined && String(playlist.day_of_week_category) !== String(context.day_of_week_category)) {
          matches = false
        }

        return matches
      })

      // Order by newest first and limit to 1 playlist
      filtered = filtered
        .sort((a, b) => new Date(b.created_at) - new Date(a.created_at))
        .slice(0, 1)

      console.log('✅ Context-filtered playlists found:', filtered.length)

      if (filtered.length === 0) {
        console.warn('NO PLAYLISTS FOUND for current context, showing recent playlist')
        // Fallback to recent playlists (covers already included from store)
        const recentPlaylists = allPlaylists?.slice(0, 1) || []
        setPlaylists(recentPlaylists)
        setIsShowingFallback(true)
      } else {
        // Covers already included from store
        setPlaylists(filtered)
        setIsShowingFallback(false)
      }
    } catch (error) {
      console.error('Error filtering playlists:', error)
      // Fallback to recent playlists (covers already included from store)
      const recentPlaylists = allPlaylists?.slice(0, 1) || []
      setPlaylists(recentPlaylists)
      setIsShowingFallback(true)
    }
  }

  const handleListenOnSpotify = async (playlist) => {
    try {
      // Enhanced Spotify reconnection check
      // const needsReconnect = await SpotifyService.needsReauthentication(user.id);
      // if (needsReconnect) {
      //   Alert.alert(
      //     "Spotify Connection Required",
      //     "Your Spotify connection has expired. Please reconnect to create playlists on Spotify.",
      //     [
      //       { text: "Cancel", style: "cancel" },
      //       {
      //         text: "Reconnect",
      //         onPress: async () => {
      //           await supabase.auth.signOut();
      //         },
      //       },
      //     ]
      //   );
      //   return;
      // }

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

        {!user || !hasInitiallyLoaded ? (
          <View style={styles.setupContainer}>
            <Text style={styles.setupTitle}>
              Setting up your vibe<AnimatedDots />
            </Text>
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
                  enabled={true}
                  refreshing={refreshing || (isFocused && playlistsLoading)}
                  onRefresh={onRefresh}
                  colors={[tintColor]}
                  tintColor={tintColor}
                  style={{ backgroundColor: 'transparent' }}
                />
              }
            />
          </>
        ) : isGenerating && allPlaylists.length === 0 ? (
          <View style={styles.noPlaylistsContainer}>
            <MaterialCommunityIcons name="playlist-plus" size={80} color="rgba(255, 255, 255, 0.3)" />
            <Text style={styles.noPlaylistsTitle}>Creating your playlist...</Text>
            <Text style={styles.noPlaylistsText}>
              We detected a context change and are generating the perfect playlist for your current situation.
            </Text>
          </View>
        ) : !playlistsLoading && allPlaylists.length === 0 && hasInitiallyLoaded ? (
          <View style={styles.noPlaylistsContainer}>
            <MaterialCommunityIcons name="playlist-music" size={80} color="rgba(255, 255, 255, 0.3)" />
            <Text style={styles.noPlaylistsTitle}>No playlists yet</Text>
            <Text style={styles.noPlaylistsText}>
              Click the button below to generate a personalized playlist based on your current location and context.
            </Text>
            <Pressable
              style={styles.refreshButton}
              onPress={onRefresh}
            >
              <MaterialCommunityIcons name="refresh" size={16} color="white" />
              <Text style={styles.refreshButtonText}>Generate Playlist</Text>
            </Pressable>
          </View>
        ) : null}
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
  initialLoadingContainer: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 20,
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