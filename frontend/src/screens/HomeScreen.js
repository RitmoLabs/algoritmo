// screens/HomeScreen.js - With playlist covers and smart polling
import Ionicons from "@expo/vector-icons/Ionicons";
import MaterialCommunityIcons from "@expo/vector-icons/MaterialCommunityIcons";
import { useIsFocused } from "@react-navigation/native";
import { LinearGradient } from "expo-linear-gradient";
import { useEffect, useState } from "react";
import {
  Alert,
  AppState,
  FlatList,
  Linking,
  Pressable,
  RefreshControl,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { supabase } from "../../supabase";
import PlaylistCardHome from "../components/PlaylistCardHome";
import {
  getGreeting,
  hasInternet,
  isContextValid,
} from "../constants/CommonHelpers";
import {
  addCoverImages,
  checkPlaylistHasSongs,
  createNewPlaylistWithContext,
  populatePlaylistWithFallbackSongs,
} from "../constants/SpotifyHelper";
import { showToast } from "../constants/ToastConfig";
import LocationService from "../services/LocationService";
import PlaylistInteractionService from "../services/PlaylistInteractionService";
import SpotifyService from "../services/SpotifyService";

export default function HomeScreen({ navigation }) {
  const [user, setUser] = useState(null);
  const [greeting, setGreeting] = useState("Good day");
  const [playlists, setPlaylists] = useState([]);
  const [loading, setLoading] = useState(true);
  const [creatingPlaylist, setCreatingPlaylist] = useState({});
  const [refreshing, setRefreshing] = useState(false);
  const [currentContext, setCurrentContext] = useState(false);
  const isFocused = useIsFocused();
  const [dots, setDots] = useState("");
  const handleNavigateToSettings = () => {
    navigation.navigate("Settings");
  };

  useEffect(() => {
    const interval = setInterval(() => {
      setDots((prev) => (prev.length >= 3 ? "" : prev + "."));
    }, 500); // change speed here (500ms)

    return () => clearInterval(interval); // cleanup
  }, []);
  useEffect(() => {
    fetchUserAndContext();

    let pollInterval = null;
    const mins = 5 * 60 * 1000;
    const startPolling = () => {
      if (pollInterval) clearInterval(pollInterval);
      pollInterval = setInterval(fetchUserAndContext, mins);
    };

    const stopPolling = () => {
      if (pollInterval) clearInterval(pollInterval);
    };

    const handleAppStateChange = (nextAppState) => {
      if (nextAppState === "active") {
        fetchUserAndContext();
        startPolling();
      } else {
        stopPolling();
      }
    };

    // Always start polling since we want continuous updates
    startPolling();

    const subscription = AppState.addEventListener(
      "change",
      handleAppStateChange
    );

    return () => {
      stopPolling();
      subscription?.remove();
    };
  }, [isFocused]);
  const onRefresh = async () => {
    const isConnected = await hasInternet();
    if (!isConnected) {
      showToast("info", "Info", "No Internet Connection");

      return;
    }
    setRefreshing(true);
    setLoading(true);
    await fetchUserAndContext();
    setRefreshing(false);
    setLoading(false);
  };

  const fetchUserAndContext = async () => {
    const isConnected = await hasInternet();
    if (!isConnected) {
      showToast("info", "Info", "No Internet Connection");
      return;
    }

    setLoading(true);

    try {
      // 1. Get current user
      const {
        data: { user: currentUser },
      } = await supabase.auth.getUser();

      if (!currentUser) return;

      setUser(currentUser);

      // 2. Get user's timezone
      const { data: userData } = await supabase
        .from("users")
        .select("timezone")
        .eq("id", currentUser.id)
        .single();

      // 3. First get location
      const location = await LocationService.getCurrentLocation();

      if (!location) {
        console.log("❌ No location available — skipping playlist generation");
        return;
      }

      // 4. Process location → newContextData
      const newContextData = await LocationService.processLocationUpdate(
        location,
        currentUser.id
      );

      if (!newContextData) {
        console.log("❌ Failed to build context data");
        return;
      }

      setCurrentContext(newContextData);

      // 5. Greeting
      const userTimezone = userData?.timezone;
      const timeOfDay = newContextData?.time_of_day_category;
      setGreeting(getGreeting(timeOfDay, userTimezone));

      // Small delay
      await new Promise((resolve) => setTimeout(resolve, 1500));

      // 6. Fetch playlists only when context is ready
      await fetchPersonalizedPlaylists(currentUser.id, newContextData);
    } catch (error) {
      console.error("Error fetching user context:", error);
    } finally {
      setLoading(false);
    }
  };

  const fetchPersonalizedPlaylists = async (userId, context) => {
    try {
      if (!isContextValid(context)) {
        console.log("❌ Context invalid — stopping playlist fetch.");
        return;
      }

      // Fetch ALL playlists sorted by latest first (we only use the first)
      const { data: allPlaylists, error: allError } = await supabase
        .from("personalized_playlists")
        .select("*")
        .eq("user_id", userId)
        .order("created_at", { ascending: false });

      if (allError) {
        console.error("❌ Failed fetching playlists:", allError);
        return;
      }

      // If the user has no playlists → create new one
      if (!allPlaylists || allPlaylists.length === 0) {
        console.log("🆕 No playlists exist — creating first playlist.");
        await createNewPlaylistWithContext(userId, context, setPlaylists);
        return;
      }

      // Get the most recent playlist
      const latest = allPlaylists[0];

      // Compare context with the latest playlist to avoid duplicates
      const isSameContext =
        String(latest.location_category) ===
          String(context.location_category) &&
        String(latest.weather_category) === String(context.weather_category) &&
        String(latest.time_of_day_category) ===
          String(context.time_of_day_category) &&
        String(latest.day_of_week_category) ===
          String(context.day_of_week_category);

      if (isSameContext) {
        console.log("✅ Found matching recent playlist — returning it");
        const playlistsWithCovers = await addCoverImages([latest]);
        setPlaylists(playlistsWithCovers);
        return;
      }

      // Context changed → create a new playlist
      console.log("✨ Context changed — creating new playlist.");
      await createNewPlaylistWithContext(userId, context, setPlaylists);
    } catch (error) {
      console.error("❌ Playlist fetch error:", error);
    }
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

        await populatePlaylistWithFallbackSongs(
          playlist.playlist_id,
          user.id,
          currentContext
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

  const displayName =
    user?.user_metadata?.full_name || user?.email?.split("@")[0] || "there";
  const renderPlaylistItem = ({ item: playlist }) => {
    return (
      <>
        <PlaylistCardHome
          playlist={playlist}
          creatingPlaylist={creatingPlaylist}
          handleListenOnSpotify={handleListenOnSpotify}
        />
      </>
    );
  };

  return (
    <LinearGradient colors={["#040306", "#131624"]} style={styles.container}>
      <View style={styles.scrollView}>
        <View
          style={{
            flexDirection: "row",
            alignItems: "center",
            justifyContent: "space-between",
            paddingHorizontal: 20,
          }}
        >
          <Text numberOfLines={2} style={styles.greeting}>
            {greeting}, {displayName}
          </Text>
          <Pressable onPress={handleNavigateToSettings}>
            <Ionicons name={"settings"} size={25} color={"#fff"} />
          </Pressable>
        </View>

        {loading && (
          <>
            <View style={styles.setupContainer}>
              <Text style={styles.setupTitle}>Setting up your vibe {dots}</Text>
              <Text style={styles.setupSubtitle}>
                We're learning your music taste and context to create the
                perfect playlists for you.
              </Text>
              <View style={styles.setupSteps}>
                <Text style={styles.setupStep}>Getting your location</Text>
                <Text style={styles.setupStep}>Analyzing your music taste</Text>
                <Text style={styles.setupStep}>
                  Creating your first playlist
                </Text>
              </View>
            </View>
          </>
        )}

        {!loading && (!playlists || playlists.length === 0) && (
          <View style={styles.noPlaylistsContainer}>
            <MaterialCommunityIcons
              name="playlist-plus"
              size={80}
              color="rgba(255, 255, 255, 0.3)"
            />
            <Text style={styles.noPlaylistsTitle}>
              Creating your playlist...
            </Text>
            <Text style={styles.noPlaylistsText}>
              We detected a context change and are generating the perfect
              playlist for your current situation.
            </Text>
            <Pressable
              style={styles.refreshButton}
              onPress={() => {
                setLoading(true);
                fetchUserAndContext();
              }}
            >
              <MaterialCommunityIcons name="refresh" size={16} color="white" />
              <Text style={styles.refreshButtonText}>Refresh</Text>
            </Pressable>
          </View>
        )}

        {!loading && Array.isArray(playlists) && playlists.length > 0 && (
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
                  colors={["#1DB954"]}
                  tintColor="#1DB954"
                />
              }
            />
          </>
        )}
      </View>
    </LinearGradient>
  );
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
    fontSize: 28,
    fontWeight: "bold",
    color: "white",
    marginBottom: 20,
    right: 5,
    width: "75%",
  },
  sectionTitle: {
    marginLeft: 10,
    fontSize: 20,
    fontWeight: "bold",
    color: "white",
    marginBottom: 15,
  },
  setupContainer: {
    alignItems: "center",
    paddingHorizontal: 20,
    paddingTop: 50,
  },
  setupTitle: {
    fontSize: 24,
    fontWeight: "bold",
    color: "white",
    marginBottom: 16,
    textAlign: "center",
  },
  setupSubtitle: {
    fontSize: 16,
    color: "rgba(255, 255, 255, 0.8)",
    textAlign: "center",
    lineHeight: 24,
    marginBottom: 30,
  },
  setupSteps: {
    alignItems: "flex-start",
  },
  setupStep: {
    fontSize: 16,
    color: "rgba(255, 255, 255, 0.9)",
    marginBottom: 12,
  },
  noPlaylistsContainer: {
    alignItems: "center",
    paddingHorizontal: 20,
    paddingTop: 50,
  },
  noPlaylistsTitle: {
    fontSize: 20,
    fontWeight: "bold",
    color: "white",
    marginBottom: 16,
    textAlign: "center",
    marginTop: 20,
  },
  noPlaylistsText: {
    marginLeft: 10,
    marginRight: 10,
    fontSize: 16,
    color: "rgba(255, 255, 255, 0.7)",
    textAlign: "center",
    lineHeight: 24,
    marginBottom: 30,
  },
  refreshButton: {
    backgroundColor: "rgba(29, 185, 84, 0.8)",
    paddingHorizontal: 20,
    paddingVertical: 10,
    borderRadius: 20,
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  refreshButtonText: {
    color: "white",
    fontSize: 14,
    fontWeight: "600",
  },
  playlistCard: {
    backgroundColor: "rgba(255, 255, 255, 0.1)",
    marginHorizontal: 10,
    marginBottom: 15,
    padding: 15,
    borderRadius: 12,
  },
  playlistContent: {
    flexDirection: "row",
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
    backgroundColor: "rgba(255, 255, 255, 0.1)",
    alignItems: "center",
    justifyContent: "center",
    marginRight: 15,
  },
  playlistInfo: {
    flex: 1,
    justifyContent: "center",
  },
  playlistHeader: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    marginBottom: 8,
  },
  playlistName: {
    color: "white",
    fontSize: 18,
    fontWeight: "600",
    flex: 1,
    marginRight: 10,
  },
  playlistContext: {
    color: "rgba(255, 255, 255, 0.7)",
    fontSize: 14,
    marginBottom: 4,
  },
  playlistStats: {
    color: "rgba(255, 255, 255, 0.5)",
    fontSize: 12,
  },
  spotifyButton: {
    backgroundColor: "rgba(29, 185, 84, 0.8)",
    paddingHorizontal: 20,
    paddingVertical: 12,
    borderRadius: 25,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
  },
  spotifyButtonActive: {
    backgroundColor: "#1DB954",
  },
  spotifyButtonText: {
    color: "white",
    fontSize: 16,
    fontWeight: "600",
  },
});
