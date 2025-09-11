// screens/HomeScreen.js - With playlist covers and no dev debugging
import React, { useEffect, useState } from 'react'
import { View, Text, ScrollView, StyleSheet, Pressable, Alert, Linking, Image } from 'react-native'
import { LinearGradient } from 'expo-linear-gradient'
import MaterialCommunityIcons from '@expo/vector-icons/MaterialCommunityIcons'
import { supabase } from '../supabase'
import SpotifyService from '../services/SpotifyService'
import PlaylistInteractionService from '../services/PlaylistInteractionService'

export default function HomeScreen() {
  const [user, setUser] = useState(null)
  const [greeting, setGreeting] = useState('Good day')
  const [playlists, setPlaylists] = useState([])
  const [loading, setLoading] = useState(true)
  const [creatingPlaylist, setCreatingPlaylist] = useState({})
  const [currentContext, setCurrentContext] = useState(null)

  useEffect(() => {
    // Test real-time connection
    const testChannel = supabase
      .channel('test')
      .subscribe((status) => {
        console.log('Real-time connection status:', status)
      })

    fetchUserAndContext()
    
    // Set up real-time listener for new playlists
    const subscription = supabase
      .channel('playlist_updates')
      .on('postgres_changes', 
        { 
          event: 'INSERT', 
          schema: 'public', 
          table: 'personalized_playlists' 
        }, 
        (payload) => {
          console.log('🔔 Real-time: New playlist created:', payload.new)
          // Refresh playlists when new one is created
          fetchUserAndContext()
        }
      )
      .subscribe((status) => {
        console.log('📋 Playlist subscription status:', status)
      })

    return () => {
      testChannel.unsubscribe()
      subscription.unsubscribe()
    }
  }, [])

  const fetchUserAndContext = async () => {
    try {
      // Get current user
      const { data: { user: currentUser } } = await supabase.auth.getUser()
      if (!currentUser) return

      setUser(currentUser)

      // Get user's timezone from users table
      const { data: userData, error: userError } = await supabase
        .from('users')
        .select('timezone')
        .eq('id', currentUser.id)
        .single()

      const userTimezone = userData?.timezone || 'UTC'

      // Get user's latest context from user_locations
      const { data: locationData, error: locationError } = await supabase
        .from('user_locations')
        .select('time_of_day_category, weather_category, location_category, timestamp')
        .eq('user_id', currentUser.id)
        .order('timestamp', { ascending: false })
        .limit(1)

      if (locationError) {
        console.warn('Failed to fetch location context:', locationError.message)
      }

      const context = locationData?.[0]
      setCurrentContext(context)

      // Set greeting based on time of day IN USER'S TIMEZONE
      const timeOfDay = context?.time_of_day_category
      setGreeting(getGreeting(timeOfDay, userTimezone))

      // Fetch personalized playlists with restrictive filtering
      await fetchPersonalizedPlaylists(currentUser.id, context)

    } catch (error) {
      console.error('Error fetching user context:', error)
    } finally {
      setLoading(false)
    }
  }

  const getGreeting = (timeOfDay, userTimezone) => {
    if (!timeOfDay) {
      // Get current hour in user's timezone
      const now = new Date()
      const userTime = new Date(now.toLocaleString("en-US", {timeZone: userTimezone || 'UTC'}))
      const hour = userTime.getHours()
      
      if (hour < 12) return 'Good morning'
      if (hour < 17) return 'Good afternoon'
      return 'Good evening'
    }

    // Use your time_of_day_category logic
    switch (timeOfDay) {
      case 'morning':
        return 'Good morning'
      case 'afternoon':
        return 'Good afternoon'
      case 'evening':
      case 'night':
        return 'Good evening'
      default:
        return 'Good day'
    }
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
        const recentPlaylists = allPlaylists?.slice(0, 3) || []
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
  
      // Order by newest first and limit to 5
      query = query.order('created_at', { ascending: false }).limit(5)
  
      const { data, error } = await query
  
      if (error) {
        console.error('Failed to fetch context-filtered playlists:', error)
        // Fallback to recent playlists
        const recentPlaylists = allPlaylists?.slice(0, 3) || []
        const playlistsWithCovers = await addCoverImages(recentPlaylists)
        setPlaylists(playlistsWithCovers)
      } else {
        console.log('Context-filtered playlists found:', data?.length || 0)
        
        if (!data || data.length === 0) {
          console.warn('NO PLAYLISTS FOUND for current context - triggering creation')
          
          // Trigger playlist creation by calling your backend
          await triggerPlaylistCreation(userId)
          
          // For now, show recent playlists as fallback
          const recentPlaylists = allPlaylists?.slice(0, 3) || []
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

  const triggerPlaylistCreation = async (userId) => {
    try {
      console.log('Manually triggering playlist creation for missing context...')
      const response = await fetch('https://ritmo-api.onrender.com/api/location-update', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ user_id: userId })
      })
      const result = await response.json()
      console.log('Manual trigger response:', result)
      
      // Wait a moment then refresh
      setTimeout(() => {
        fetchUserAndContext()
      }, 2000)
      
    } catch (error) {
      console.error('Failed to trigger playlist creation:', error)
    }
  }

  const handleRefresh = () => {
    console.log('🔄 Manual refresh triggered')
    setLoading(true)
    fetchUserAndContext()
  }

  const handleListenOnSpotify = async (playlist) => {
    try {
      setCreatingPlaylist(prev => ({ ...prev, [playlist.playlist_id]: true }))

      // Track that user is engaging with this playlist
      await PlaylistInteractionService.trackPlaylistView(user.id, playlist.playlist_id)

      // Check if playlist is already on Spotify
      if (playlist.created_on_spotify && playlist.spotify_playlist_url) {
        await Linking.openURL(playlist.spotify_playlist_url)
        return
      }

      // Create playlist on Spotify
      const result = await SpotifyService.createPlaylistFromRitmo(user.id, playlist.playlist_id)

      if (result.success) {
        // Track the successful Spotify creation - this is a strong positive signal
        await PlaylistInteractionService.trackSpotifyCreation(user.id, playlist.playlist_id)
        
        Alert.alert(
          'Playlist Created!',
          result.message,
          [
            { text: 'Cancel', style: 'cancel' },
            { 
              text: 'Open Spotify', 
              onPress: () => Linking.openURL(result.spotify_url)
            }
          ]
        )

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
      Alert.alert(
        'Connection Error',
        'Failed to connect to Spotify. Please make sure you\'re connected to the internet and try again.',
        [{ text: 'OK' }]
      )
    } finally {
      setCreatingPlaylist(prev => ({ ...prev, [playlist.playlist_id]: false }))
    }
  }

  const handlePlaylistClick = async (playlist) => {
    try {
      // Track playlist interaction for learning system
      await PlaylistInteractionService.trackPlaylistView(user.id, playlist.playlist_id)

    } catch (error) {
      console.error('Error handling playlist click:', error)
    }
  }

  const displayName = user?.user_metadata?.full_name || 'there'

  return (
    <LinearGradient colors={['#040306', '#131624']} style={styles.container}>
      <ScrollView style={styles.scrollView}>
        <Text style={styles.greeting}>
          {greeting}, {displayName}
        </Text>

        <Pressable 
          style={styles.refreshButton}
          onPress={handleRefresh}
        >
          <MaterialCommunityIcons name="refresh" size={16} color="white" />
          <Text style={styles.refreshButtonText}>Refresh Playlists</Text>
        </Pressable>

        {loading ? (
          <View style={styles.setupContainer}>
            <Text style={styles.setupTitle}>Setting up your vibe...</Text>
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
            
            {playlists.map((playlist) => (
              <Pressable 
                key={playlist.playlist_id} 
                style={styles.playlistCard}
                onPress={() => handlePlaylistClick(playlist)}
              >
                <View style={styles.playlistContent}>
                  {playlist.cover_image ? (
                    <Image 
                      source={{ uri: playlist.cover_image }} 
                      style={styles.playlistCover}
                      defaultSource={require('../assets/images/logo.png')}
                    />
                  ) : (
                    <View style={styles.playlistCoverPlaceholder}>
                      <MaterialCommunityIcons 
                        name="music-note" 
                        size={40} 
                        color="rgba(255, 255, 255, 0.3)" 
                      />
                    </View>
                  )}
                  
                  <View style={styles.playlistInfo}>
                    <View style={styles.playlistHeader}>
                      <Text style={styles.playlistName}>{playlist.playlist_name}</Text>
                      <MaterialCommunityIcons 
                        name={playlist.created_on_spotify ? "spotify" : "playlist-music"} 
                        size={20} 
                        color={playlist.created_on_spotify ? "#1DB954" : "rgba(255, 255, 255, 0.7)"} 
                      />
                    </View>
                    
                    <Text style={styles.playlistContext}>
                      {playlist.location_category || 'Any'} • {playlist.time_of_day_category || 'Anytime'}
                    </Text>
                    
                    <Text style={styles.playlistStats}>
                      Score: {playlist.score?.toFixed(1)} • {playlist.times_clicked || 0} plays
                    </Text>
                  </View>
                </View>
                
                <Pressable 
                  style={[
                    styles.spotifyButton,
                    playlist.created_on_spotify && styles.spotifyButtonActive
                  ]}
                  onPress={(e) => {
                    e.stopPropagation() // Prevent parent onPress
                    handleListenOnSpotify(playlist)
                  }}
                  disabled={creatingPlaylist[playlist.playlist_id]}
                >
                  {creatingPlaylist[playlist.playlist_id] ? (
                    <Text style={styles.spotifyButtonText}>Creating...</Text>
                  ) : (
                    <>
                      <MaterialCommunityIcons 
                        name="spotify" 
                        size={16} 
                        color="white" 
                      />
                      <Text style={styles.spotifyButtonText}>
                        {playlist.created_on_spotify ? 'Open on Spotify' : 'Listen on Spotify'}
                      </Text>
                    </>
                  )}
                </Pressable>
              </Pressable>
            ))}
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
      </ScrollView>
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
  greeting: {
    marginLeft: 10,
    fontSize: 28,
    fontWeight: 'bold',
    color: 'white',
    marginBottom: 20,
  },
  sectionTitle: {
    marginLeft: 10,
    fontSize: 20,
    fontWeight: 'bold',
    color: 'white',
    marginBottom: 15,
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
    marginHorizontal: 10,
    marginBottom: 20,
  },
  refreshButtonText: {
    color: 'white',
    fontSize: 14,
    fontWeight: '600',
  },
  playlistCard: {
    backgroundColor: 'rgba(255, 255, 255, 0.1)',
    marginHorizontal: 10,
    marginBottom: 15,
    padding: 15,
    borderRadius: 12,
  },
  playlistContent: {
    flexDirection: 'row',
    marginBottom: 15,
  },
  playlistCover: {
    width: 80,
    height: 80,
    borderRadius: 8,
    marginRight: 15,
  },
  playlistCoverPlaceholder: {
    width: 80,
    height: 80,
    borderRadius: 8,
    backgroundColor: 'rgba(255, 255, 255, 0.1)',
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 15,
  },
  playlistInfo: {
    flex: 1,
    justifyContent: 'center',
  },
  playlistHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 8,
  },
  playlistName: {
    color: 'white',
    fontSize: 18,
    fontWeight: '600',
    flex: 1,
    marginRight: 10,
  },
  playlistContext: {
    color: 'rgba(255, 255, 255, 0.7)',
    fontSize: 14,
    marginBottom: 4,
  },
  playlistStats: {
    color: 'rgba(255, 255, 255, 0.5)',
    fontSize: 12,
  },
  spotifyButton: {
    backgroundColor: 'rgba(29, 185, 84, 0.8)',
    paddingHorizontal: 20,
    paddingVertical: 12,
    borderRadius: 25,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  spotifyButtonActive: {
    backgroundColor: '#1DB954',
  },
  spotifyButtonText: {
    color: 'white',
    fontSize: 16,
    fontWeight: '600',
  },
})