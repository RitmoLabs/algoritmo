// screens/PlaylistsScreen.js - Complete playlist management with search
import MaterialCommunityIcons from "@expo/vector-icons/MaterialCommunityIcons";
import { useFocusEffect } from "@react-navigation/native";
import { LinearGradient } from "expo-linear-gradient";
import { useCallback, useEffect, useState } from "react";
import {
  Alert,
  FlatList,
  Linking,
  Pressable,
  RefreshControl,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import { supabase } from "../../supabase";
import PlaylistCard from "../components/PlaylistCard";
import { hasInternet } from "../constants/CommonHelpers";
import {
  checkPlaylistHasSongs,
  populatePlaylistWithFallbackSongs,
} from "../constants/SpotifyHelper";
import { showToast } from "../constants/ToastConfig";
import LocationService from "../services/LocationService";
import PlaylistInteractionService from "../services/PlaylistInteractionService";
import SpotifyService from "../services/SpotifyService";

export default function PlaylistsScreen() {
  const [user, setUser] = useState(null);
  const [playlists, setPlaylists] = useState([]);
  const [filteredPlaylists, setFilteredPlaylists] = useState([]);
  const [searchQuery, setSearchQuery] = useState("");
  const [refreshing, setRefreshing] = useState(false);
  const [creatingPlaylist, setCreatingPlaylist] = useState({});
  const [selectedFilter, setSelectedFilter] = useState("all"); // all, spotify, unsynced

  useFocusEffect(
    useCallback(() => {
      fetchUserAndPlaylists();
    }, [])
  );
  useEffect(() => {
    filterPlaylists();
  }, [searchQuery, playlists, selectedFilter]);
  const fetchUserAndPlaylists = async () => {
    const isConnected = await hasInternet();
    if (!isConnected) {
      showToast("info", "Info", "No Internet Connection");

      return;
    }

    try {
      setRefreshing(true);
      const {
        data: { user: currentUser },
      } = await supabase.auth.getUser();
      if (!currentUser) return;

      setUser(currentUser);

      // Fetch all playlists for this user
      const { data, error } = await supabase
        .from("personalized_playlists")
        .select("*")
        .eq("user_id", currentUser.id)
        .order("created_at", { ascending: false });

      if (error) {
        console.error("Failed to fetch playlists:", error);
        Alert.alert("Error", "Failed to load playlists");
        return;
      }

      if (data?.length) {
        // Deduplicate by context_snapshot
        const uniquePlaylistsMap = {};
        data.forEach((playlist) => {
          const key = playlist.context_snapshot;
          if (!uniquePlaylistsMap[key]) {
            uniquePlaylistsMap[key] = playlist;
          } else {
            // Keep the latest playlist if duplicates exist
            if (
              new Date(playlist.created_at) >
              new Date(uniquePlaylistsMap[key].created_at)
            ) {
              uniquePlaylistsMap[key] = playlist;
            }
          }
        });

        const uniquePlaylists = Object.values(uniquePlaylistsMap);
        setPlaylists(uniquePlaylists);
      } else {
        setPlaylists([]);
      }
    } catch (error) {
      console.error("Error fetching playlists:", error);
    } finally {
      setRefreshing(false);
    }
  };

  const filterPlaylists = () => {
    let filtered = playlists;

    // Apply search filter
    if (searchQuery.trim()) {
      const query = searchQuery.toLowerCase().trim();
      filtered = filtered.filter(
        (playlist) =>
          playlist.playlist_name.toLowerCase().includes(query) ||
          playlist.location_category?.toLowerCase().includes(query) ||
          playlist.weather_category?.toLowerCase().includes(query) ||
          playlist.time_of_day_category?.toLowerCase().includes(query)
      );
    }

    // Apply status filter
    if (selectedFilter === "spotify") {
      filtered = filtered.filter((playlist) => playlist.created_on_spotify);
    } else if (selectedFilter === "unsynced") {
      filtered = filtered.filter((playlist) => !playlist.created_on_spotify);
    }

    setFilteredPlaylists(filtered);
  };

  const handleListenOnSpotify = async (playlist) => {
    try {
      // First check if user needs to reconnect Spotify
      const needsReconnect = await SpotifyService.needsReauthentication(
        user.id
      );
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

      setCreatingPlaylist((prev) => ({
        ...prev,
        [playlist.playlist_id]: true,
      }));

      // Check if playlist is already on Spotify AND has songs in database
      if (playlist.created_on_spotify && playlist.spotify_playlist_url) {
        // Quick check if we should just open the existing playlist
        const hasSongs = await checkPlaylistHasSongs(playlist.playlist_id);
        if (hasSongs) {
          await Linking.openURL(playlist.spotify_playlist_url);
          return;
        }
      }

      // Before creating on Spotify, ensure playlist has songs
      const hasSongs = await checkPlaylistHasSongs(playlist.playlist_id);
      if (!hasSongs) {
        console.log(
          "🆕 Playlist has no songs, populating with fallback songs before Spotify creation"
        );
        // 3. First get location
        const location = await LocationService.getCurrentLocation();

        if (!location) {
          console.log(
            "❌ No location available — skipping playlist generation"
          );
          return;
        }

        // 4. Process location → newContextData
        const newContextData = await LocationService.processLocationUpdate(
          location,
          user.id
        );

        if (!newContextData) {
          console.log("❌ Failed to build context data");
          return;
        }
        await populatePlaylistWithFallbackSongs(
          playlist.playlist_id,
          user.id,
          newContextData
        );

        // Wait a moment for songs to be populated
        await new Promise((resolve) => setTimeout(resolve, 1000));

        // Double-check songs were added
        const hasSongsAfterPopulate = await checkPlaylistHasSongs(
          playlist.playlist_id
        );
        if (!hasSongsAfterPopulate) {
          Alert.alert(
            "No Songs Available",
            "Unable to find songs for this playlist. Please try again later or check your connection.",
            [{ text: "OK" }]
          );
          return;
        }
      }

      const result = await SpotifyService.createPlaylistFromRitmo(
        user.id,
        playlist.playlist_id
      );

      console.log("Spotify creation result:", result);

      if (result.success) {
        // console.log(
        //   "✅ Spotify playlist created successfully:",
        //   result.spotify_url
        // );

        if (PlaylistInteractionService?.boostPlaylistSongWeights) {
          await PlaylistInteractionService.boostPlaylistSongWeights(
            user.id,
            playlist.playlist_id
          );
        }

        // Update local state to reflect the playlist is now on Spotify
        setPlaylists((prev) =>
          prev.map((p) =>
            p.playlist_id === playlist.playlist_id
              ? {
                  ...p,
                  created_on_spotify: true,
                  spotify_playlist_url: result.spotify_url,
                  spotify_playlist_id: result.spotify_id,
                }
              : p
          )
        );

        // Show success message with option to open
        Alert.alert("🎉 Playlist Created!", result.message, [
          { text: "Later", style: "cancel" },
          {
            text: "Open Spotify",
            onPress: () => Linking.openURL(result.spotify_url),
          },
        ]);
      } else {
        Alert.alert(
          "Error Creating Playlist",
          result.error ||
            "Failed to create playlist on Spotify. Please check your Spotify connection.",
          [{ text: "OK" }]
        );
      }
    } catch (error) {
      console.error("❌ Error creating Spotify playlist:", error);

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
        errorMessage =
          "Your Spotify connection has expired. Please reconnect your account to create playlists.";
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
      setCreatingPlaylist((prev) => ({
        ...prev,
        [playlist.playlist_id]: false,
      }));
    }
  };

  const handleDeletePlaylist = async (playlist) => {
    const isConnected = await hasInternet();
    if (!isConnected) {
      showToast("info", "Info", "No Internet Connection");

      return;
    }

    Alert.alert(
      "Delete Playlist",
      `Are you sure you want to delete "${
        playlist.playlist_name
      }"? This will only remove it from RITMO${
        playlist.created_on_spotify ? " (it will remain on Spotify)" : ""
      }.`,
      [
        { text: "Cancel", style: "cancel" },
        {
          text: "Delete",
          style: "destructive",
          onPress: async () => {
            try {
              // Delete from database
              const { error } = await supabase
                .from("personalized_playlists")
                .delete()
                .eq("playlist_id", playlist.playlist_id)
                .eq("user_id", user.id);

              if (error) {
                throw error;
              }

              setRefreshing(true);
              setPlaylists((prev) =>
                prev.filter((p) => p.playlist_id !== playlist.playlist_id)
              );
              setRefreshing(false);
            } catch (error) {
              console.error("Error deleting playlist:", error);
              Alert.alert("Error", "Failed to delete playlist");
            }
          },
        },
      ]
    );
  };

  const onRefresh = () => {
    setRefreshing(true);
    fetchUserAndPlaylists();
  };

  const renderPlaylistItem = ({ item: playlist }) => {
    return (
      <>
        <PlaylistCard
          playlist={playlist}
          creatingPlaylist={creatingPlaylist}
          handleListenOnSpotify={handleListenOnSpotify}
          handleDeletePlaylist={handleDeletePlaylist}
        />
      </>
    );
  };
  const renderEmptyState = () => (
    <View style={styles.emptyContainer}>
      <MaterialCommunityIcons
        name="playlist-music-outline"
        size={80}
        color="rgba(255, 255, 255, 0.3)"
      />
      <Text style={styles.emptyTitle}>
        {searchQuery ? "No playlists found" : "No playlists yet"}
      </Text>
      <Text style={styles.emptyText}>
        {searchQuery
          ? "Try adjusting your search terms or filters"
          : "Start listening to Spotify and we'll create personalized playlists for you based on your context and listening habits."}
      </Text>
    </View>
  );

  const getFilterCount = (filter) => {
    switch (filter) {
      case "all":
        return playlists.length;
      case "spotify":
        return playlists.filter((p) => p.created_on_spotify).length;
      case "unsynced":
        return playlists.filter((p) => !p.created_on_spotify).length;
      default:
        return 0;
    }
  };

  return (
    <LinearGradient colors={["#040306", "#131624"]} style={styles.container}>
      <View style={styles.header}>
        <Text style={styles.title}>Your Playlists</Text>
        <Text style={styles.subtitle}>
          {playlists.length} total •{" "}
          {playlists.filter((p) => p.created_on_spotify).length} on Spotify
        </Text>
      </View>

      <View style={styles.searchContainer}>
        <View style={styles.searchBar}>
          <MaterialCommunityIcons
            name="magnify"
            size={20}
            color="rgba(255, 255, 255, 0.6)"
          />
          <TextInput
            style={styles.searchInput}
            placeholder="Search playlists, contexts..."
            placeholderTextColor="rgba(255, 255, 255, 0.6)"
            value={searchQuery}
            onChangeText={setSearchQuery}
          />
          {searchQuery.length > 0 && (
            <Pressable onPress={() => setSearchQuery("")}>
              <MaterialCommunityIcons
                name="close"
                size={20}
                color="rgba(255, 255, 255, 0.6)"
              />
            </Pressable>
          )}
        </View>

        <View style={styles.filterContainer}>
          {[
            { key: "all", label: "All", icon: "playlist-music" },
            { key: "spotify", label: "On Spotify", icon: "spotify" },
            { key: "unsynced", label: "RITMO Only", icon: "cloud-outline" },
          ].map((filter) => (
            <Pressable
              key={filter.key}
              style={[
                styles.filterButton,
                selectedFilter === filter.key && styles.filterButtonActive,
              ]}
              onPress={() => setSelectedFilter(filter.key)}
            >
              <MaterialCommunityIcons
                name={filter.icon}
                size={16}
                color={
                  selectedFilter === filter.key
                    ? "white"
                    : "rgba(255, 255, 255, 0.7)"
                }
              />
              <Text
                style={[
                  styles.filterButtonText,
                  selectedFilter === filter.key &&
                    styles.filterButtonTextActive,
                ]}
              >
                {filter.label} ({getFilterCount(filter.key)})
              </Text>
            </Pressable>
          ))}
        </View>
      </View>

      <FlatList
        data={filteredPlaylists}
        renderItem={renderPlaylistItem}
        keyExtractor={(item) => item.playlist_id}
        style={styles.playlistList}
        contentContainerStyle={{ paddingBottom: 20 }}
        ListEmptyComponent={renderEmptyState}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={onRefresh}
            colors={["#1DB954"]}
            tintColor="#1DB954"
          />
        }
      />
    </LinearGradient>
  );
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
  title: {
    fontSize: 32,
    fontWeight: "bold",
    color: "white",
    marginBottom: 5,
  },
  subtitle: {
    fontSize: 14,
    color: "rgba(255, 255, 255, 0.7)",
  },
  searchContainer: {
    paddingHorizontal: 20,
    marginBottom: 20,
  },
  searchBar: {
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: "rgba(255, 255, 255, 0.1)",
    borderRadius: 10,
    paddingHorizontal: 15,
    paddingVertical: 12,
    marginBottom: 15,
  },
  searchInput: {
    flex: 1,
    color: "white",
    fontSize: 16,
    marginLeft: 10,
  },
  filterContainer: {
    flexDirection: "row",
    gap: 10,
  },
  filterButton: {
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: "rgba(255, 255, 255, 0.1)",
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 20,
    gap: 6,
  },
  filterButtonActive: {
    backgroundColor: "#1DB954",
  },
  filterButtonText: {
    color: "rgba(255, 255, 255, 0.7)",
    fontSize: 12,
    fontWeight: "500",
  },
  filterButtonTextActive: {
    color: "white",
  },
  playlistList: {
    flex: 1,
  },
  playlistCard: {
    backgroundColor: "rgba(255, 255, 255, 0.1)",
    marginHorizontal: 20,
    marginBottom: 15,
    padding: 15,
    borderRadius: 12,
  },
  playlistHeader: {
    marginBottom: 15,
  },
  playlistTitleRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    marginBottom: 8,
  },
  playlistInfo: {
    flex: 1,
  },
  playlistName: {
    color: "white",
    fontSize: 18,
    fontWeight: "600",
    flex: 1,
  },
  playlistContext: {
    color: "rgba(255, 255, 255, 0.7)",
    fontSize: 14,
    marginBottom: 5,
  },
  playlistStats: {
    color: "rgba(255, 255, 255, 0.5)",
    fontSize: 12,
  },
  errorText: {
    color: "#ff4757",
    fontSize: 12,
    marginTop: 5,
  },
  playlistActions: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
  },
  spotifyButton: {
    backgroundColor: "rgba(29, 185, 84, 0.8)",
    paddingHorizontal: 20,
    paddingVertical: 10,
    borderRadius: 25,
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    flex: 1,
    justifyContent: "center",
    marginRight: 10,
  },
  spotifyButtonActive: {
    backgroundColor: "#1DB954",
  },
  spotifyButtonText: {
    color: "white",
    fontSize: 14,
    fontWeight: "600",
  },
  deleteButton: {
    backgroundColor: "rgba(255, 71, 87, 0.2)",
    padding: 10,
    borderRadius: 20,
  },
  emptyContainer: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 40,
    paddingTop: 60,
  },
  emptyTitle: {
    fontSize: 24,
    fontWeight: "bold",
    color: "white",
    marginBottom: 10,
    marginTop: 20,
  },
  emptyText: {
    fontSize: 16,
    color: "rgba(255, 255, 255, 0.7)",
    textAlign: "center",
    lineHeight: 24,
  },
});
