// screens/PlaylistsScreen.js - Complete playlist management with search
import MaterialCommunityIcons from '@expo/vector-icons/MaterialCommunityIcons'
import { useIsFocused } from '@react-navigation/native'
import { LinearGradient } from 'expo-linear-gradient'
import React, { useEffect, useState } from 'react'
import {
  ActivityIndicator,
  Alert,
  FlatList,
  Linking,
  Pressable,
  RefreshControl,
  StyleSheet,
  Text,
  TextInput,
  View
} from 'react-native'
import { showToast } from '../components/ToastConfig'
import PlaylistInteractionService from '../services/PlaylistInteractionService'
import SpotifyService from '../services/SpotifyService'
import { usePlaylistsStore } from '../store/playlistsStore'
import { supabase } from '../supabase'
import { hasInternet } from '../utils/NetworkHelper'

export default function PlaylistsScreen() {
  const [user, setUser] = useState(null)
  const [filteredPlaylists, setFilteredPlaylists] = useState([])
  const [searchQuery, setSearchQuery] = useState('')
  const [loading, setLoading] = useState(true)
  const [refreshing, setRefreshing] = useState(false)
  const [creatingPlaylist, setCreatingPlaylist] = useState({})
  const [selectedFilter, setSelectedFilter] = useState('all') // all, spotify, unsynced
  const [tintColor, setTintColor] = useState("#ffffff");

  const isFocused = useIsFocused()
  const { allPlaylists, fetchAllPlaylists, isLoading: playlistsLoading } = usePlaylistsStore()

  useEffect(() => {
    supabase.auth.getUser().then(({ data: { user: currentUser } }) => {
      if (currentUser) {
        setUser(currentUser)
        setLoading(false)
      }
    })
  }, [])

  useEffect(() => {
    filterPlaylists()
  }, [searchQuery, allPlaylists, selectedFilter])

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

  const filterPlaylists = () => {
    let filtered = allPlaylists

    // Apply search filter
    if (searchQuery.trim()) {
      const query = searchQuery.toLowerCase().trim()
      filtered = filtered.filter(playlist =>
        playlist.playlist_name.toLowerCase().includes(query) ||
        playlist.location_category?.toLowerCase().includes(query) ||
        playlist.weather_category?.toLowerCase().includes(query) ||
        playlist.time_of_day_category?.toLowerCase().includes(query)
      )
    }

    // Apply status filter
    if (selectedFilter === 'spotify') {
      filtered = filtered.filter(playlist => playlist.created_on_spotify)
    } else if (selectedFilter === 'unsynced') {
      filtered = filtered.filter(playlist => !playlist.created_on_spotify)
    }

    setFilteredPlaylists(filtered)
  }

  const handleListenOnSpotify = async (playlist) => {
    try {
      // Enhanced Spotify reconnection check
      // const needsReconnect = await SpotifyService.needsReauthentication(user.id)
      // if (needsReconnect) {
      //   Alert.alert(
      //     "Spotify Connection Required",
      //     "Your Spotify connection has expired. Please reconnect to create playlists on Spotify.",
      //     [
      //       { text: "Cancel", style: "cancel" },
      //       {
      //         text: "Reconnect",
      //         onPress: async () => {
      //           await supabase.auth.signOut()
      //         },
      //       },
      //     ]
      //   )
      //   return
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
        ])

        // Refetch playlists to get updated state
        await fetchAllPlaylists(user.id)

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
      let errorMessage = "Failed to create playlist on Spotify. "
      let showReconnectOption = false

      if (
        error.message?.includes("reconnect your Spotify account") ||
        error.message?.includes("Spotify connection has expired") ||
        error.message?.includes("No Spotify refresh token") ||
        error.message?.includes("Refresh token revoked") ||
        error.message?.includes("invalid_grant") ||
        error.message?.includes("Please reconnect your Spotify account")
      ) {
        errorMessage = "Your Spotify connection has expired. Please reconnect your account to create playlists."
        showReconnectOption = true
      } else if (error.message?.includes("client credentials")) {
        errorMessage += "Server configuration error. Please contact support."
      } else if (error.message?.includes("Playlist not found")) {
        errorMessage = "Playlist not found. Please try again."
      } else if (
        error.message?.includes("No songs found") ||
        error.message?.includes("No valid Spotify tracks")
      ) {
        errorMessage = error.message
      }

      if (showReconnectOption) {
        Alert.alert("Spotify Connection Required", errorMessage, [
          { text: "Cancel", style: "cancel" },
          {
            text: "Reconnect",
            onPress: async () => {
              await supabase.auth.signOut()
            },
          },
        ])
      } else {
        console.log('errorMessage', error);
        Alert.alert("Something went wrong", errorMessage, [{ text: "OK" }])
      }
    } finally {
      setCreatingPlaylist(prev => ({ ...prev, [playlist.playlist_id]: false }))
    }
  }

  const handleDeletePlaylist = (playlist) => {
    Alert.alert(
      'Delete Playlist',
      `Are you sure you want to delete "${playlist.playlist_name}"? This will only remove it from RITMO${playlist.created_on_spotify ? ' (it will remain on Spotify)' : ''}.`,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Delete',
          style: 'destructive',
          onPress: async () => {
            try {
              // Delete from database
              const { error } = await supabase
                .from('personalized_playlists')
                .delete()
                .eq('playlist_id', playlist.playlist_id)
                .eq('user_id', user.id)

              if (error) {
                throw error
              }

              // Refetch playlists to get updated state
              await fetchAllPlaylists(user.id)

            } catch (error) {
              console.error('Error deleting playlist:', error)
              Alert.alert('Error', 'Failed to delete playlist')
            }
          }
        }
      ]
    )
  }

  const onRefresh = async () => {
    const isConnected = await hasInternet()
    if (!isConnected) {
      showToast("info", "Info", "No Internet Connection")
      setRefreshing(false)
      return
    }

    // Set refreshing with delay for an attempt to fix refresh icon issue
    setRefreshing(true)

    try {
      // Get current user and refetch from store (will update both screens)
      const { data: { user: currentUser } } = await supabase.auth.getUser()
      if (currentUser) {
        await fetchAllPlaylists(currentUser.id, false)
      }
    } catch (error) {
      console.error('Error refreshing:', error)
      setRefreshing(false)
    }

    setRefreshing(false)
  }

  const renderPlaylistItem = ({ item: playlist }) => (
    <View style={styles.playlistCard}>
      <View style={styles.playlistHeader}>
        <View style={styles.playlistInfo}>
          <View style={styles.playlistTitleRow}>
            <Text style={styles.playlistName}>{playlist.playlist_name}</Text>
            <MaterialCommunityIcons
              name={playlist.created_on_spotify ? "spotify" : "playlist-music"}
              size={20}
              color={playlist.created_on_spotify ? "#1DB954" : "rgba(255, 255, 255, 0.7)"}
            />
          </View>
          <Text style={styles.playlistContext}>
            {playlist.location_category || 'Any location'} • {playlist.weather_category || 'Any weather'} • {playlist.time_of_day_category || 'Anytime'}
          </Text>
          <Text style={styles.playlistStats}>
            Score: {playlist.score?.toFixed(1)} • {new Date(playlist.created_at).toLocaleDateString()}
          </Text>
          {playlist.spotify_creation_error && (
            <Text style={styles.errorText}>Error: {playlist.spotify_creation_error}</Text>
          )}
        </View>
      </View>

      <View style={styles.playlistActions}>
        <Pressable
          style={[
            styles.spotifyButton,
            playlist.created_on_spotify && styles.spotifyButtonActive
          ]}
          onPress={() => handleListenOnSpotify(playlist)}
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

        <Pressable
          style={styles.deleteButton}
          onPress={() => handleDeletePlaylist(playlist)}
        >
          <MaterialCommunityIcons name="delete-outline" size={16} color="#ff4757" />
        </Pressable>
      </View>
    </View>
  )

  const renderEmptyState = () => (
    <View style={styles.emptyContainer}>
      <MaterialCommunityIcons name="playlist-music-outline" size={80} color="rgba(255, 255, 255, 0.3)" />
      <Text style={styles.emptyTitle}>
        {searchQuery ? 'No playlists found' : 'No playlists yet'}
      </Text>
      <Text style={styles.emptyText}>
        {searchQuery
          ? 'Try adjusting your search terms or filters'
          : 'Start listening to Spotify and we\'ll create personalized playlists for you based on your context and listening habits.'
        }
      </Text>
    </View>
  )

  const getFilterCount = (filter) => {
    switch (filter) {
      case 'all':
        return allPlaylists.length
      case 'spotify':
        return allPlaylists.filter(p => p.created_on_spotify).length
      case 'unsynced':
        return allPlaylists.filter(p => !p.created_on_spotify).length
      default:
        return 0
    }
  }

  return (
    <LinearGradient colors={['#040306', '#131624']} style={styles.container}>
      <View style={styles.header}>
        <Text style={styles.title}>Your Playlists</Text>
        <Text style={styles.subtitle}>
          {allPlaylists.length} total • {allPlaylists.filter(p => p.created_on_spotify).length} on Spotify
        </Text>
      </View>

      {playlistsLoading && allPlaylists.length === 0 && (
        <View style={styles.loadingContainer}>
          <ActivityIndicator size="small" color="#1DB954" />
        </View>
      )}

      <View style={styles.searchContainer}>
        <View style={styles.searchBar}>
          <MaterialCommunityIcons name="magnify" size={20} color="rgba(255, 255, 255, 0.6)" />
          <TextInput
            style={styles.searchInput}
            placeholder="Search playlists, contexts..."
            placeholderTextColor="rgba(255, 255, 255, 0.6)"
            value={searchQuery}
            onChangeText={setSearchQuery}
          />
          {searchQuery.length > 0 && (
            <Pressable onPress={() => setSearchQuery('')}>
              <MaterialCommunityIcons name="close" size={20} color="rgba(255, 255, 255, 0.6)" />
            </Pressable>
          )}
        </View>

        <View style={styles.filterContainer}>
          {[
            { key: 'all', label: 'All', icon: 'playlist-music' },
            { key: 'spotify', label: 'On Spotify', icon: 'spotify' },
            { key: 'unsynced', label: 'RITMO Only', icon: 'cloud-outline' }
          ].map(filter => (
            <Pressable
              key={filter.key}
              style={[
                styles.filterButton,
                selectedFilter === filter.key && styles.filterButtonActive
              ]}
              onPress={() => setSelectedFilter(filter.key)}
            >
              <MaterialCommunityIcons
                name={filter.icon}
                size={16}
                color={selectedFilter === filter.key ? 'white' : 'rgba(255, 255, 255, 0.7)'}
              />
              <Text style={[
                styles.filterButtonText,
                selectedFilter === filter.key && styles.filterButtonTextActive
              ]}>
                {filter.label} ({getFilterCount(filter.key)})
              </Text>
            </Pressable>
          ))}
        </View>
      </View>

      <FlatList
        data={filteredPlaylists}
        renderItem={renderPlaylistItem}
        keyExtractor={item => item.playlist_id}
        style={styles.playlistList}
        contentContainerStyle={{ paddingBottom: 20 }}
        ListEmptyComponent={renderEmptyState}
        refreshControl={
          <RefreshControl
            enabled={true}
            refreshing={refreshing || (isFocused && playlistsLoading)}
            onRefresh={onRefresh}
            bounces={!refreshing}
            colors={[tintColor]}
            tintColor={tintColor}
            style={{ backgroundColor: 'transparent' }}
          />
        }
      />
    </LinearGradient>
  )
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  header: {
    paddingHorizontal: 20,
    paddingTop: 60,
    paddingBottom: 20,
  },
  loadingContainer: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 20,
  },
  title: {
    fontSize: 32,
    fontWeight: 'bold',
    color: 'white',
    marginBottom: 5,
  },
  subtitle: {
    fontSize: 14,
    color: 'rgba(255, 255, 255, 0.7)',
  },
  searchContainer: {
    paddingHorizontal: 20,
    marginBottom: 20,
  },
  searchBar: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: 'rgba(255, 255, 255, 0.1)',
    borderRadius: 10,
    paddingHorizontal: 15,
    paddingVertical: 12,
    marginBottom: 15,
  },
  searchInput: {
    flex: 1,
    color: 'white',
    fontSize: 16,
    marginLeft: 10,
  },
  filterContainer: {
    flexDirection: 'row',
    gap: 10,
  },
  filterButton: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: 'rgba(255, 255, 255, 0.1)',
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 20,
    gap: 6,
  },
  filterButtonActive: {
    backgroundColor: '#1DB954',
  },
  filterButtonText: {
    color: 'rgba(255, 255, 255, 0.7)',
    fontSize: 12,
    fontWeight: '500',
  },
  filterButtonTextActive: {
    color: 'white',
  },
  playlistList: {
    flex: 1,
  },
  playlistCard: {
    backgroundColor: 'rgba(255, 255, 255, 0.1)',
    marginHorizontal: 20,
    marginBottom: 15,
    padding: 15,
    borderRadius: 12,
  },
  playlistHeader: {
    marginBottom: 15,
  },
  playlistTitleRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 8,
  },
  playlistInfo: {
    flex: 1,
  },
  playlistName: {
    color: 'white',
    fontSize: 18,
    fontWeight: '600',
    flex: 1,
  },
  playlistContext: {
    color: 'rgba(255, 255, 255, 0.7)',
    fontSize: 14,
    marginBottom: 5,
  },
  playlistStats: {
    color: 'rgba(255, 255, 255, 0.5)',
    fontSize: 12,
  },
  errorText: {
    color: '#ff4757',
    fontSize: 12,
    marginTop: 5,
  },
  playlistActions: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  spotifyButton: {
    backgroundColor: 'rgba(29, 185, 84, 0.8)',
    paddingHorizontal: 20,
    paddingVertical: 10,
    borderRadius: 25,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    flex: 1,
    justifyContent: 'center',
    marginRight: 10,
  },
  spotifyButtonActive: {
    backgroundColor: '#1DB954',
  },
  spotifyButtonText: {
    color: 'white',
    fontSize: 14,
    fontWeight: '600',
  },
  deleteButton: {
    backgroundColor: 'rgba(255, 71, 87, 0.2)',
    padding: 10,
    borderRadius: 20,
  },
  emptyContainer: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 40,
    paddingTop: 60,
  },
  emptyTitle: {
    fontSize: 24,
    fontWeight: 'bold',
    color: 'white',
    marginBottom: 10,
    marginTop: 20,
  },
  emptyText: {
    fontSize: 16,
    color: 'rgba(255, 255, 255, 0.7)',
    textAlign: 'center',
    lineHeight: 24,
  },
})