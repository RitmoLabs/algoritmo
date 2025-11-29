import MaterialCommunityIcons from "@expo/vector-icons/MaterialCommunityIcons";
import { Pressable, StyleSheet, Text, View } from "react-native";
const PlaylistCard = ({
  playlist,
  index,
  handleListenOnSpotify,
  handleDeletePlaylist,
  creatingPlaylist,
}) => {
  return (
    <View style={styles.playlistCard}>
      <View style={styles.playlistHeader}>
        <View style={styles.playlistInfo}>
          <View style={styles.playlistTitleRow}>
            <Text style={styles.playlistName}>{playlist.playlist_name}</Text>
            <MaterialCommunityIcons
              name={playlist.created_on_spotify ? "spotify" : "playlist-music"}
              size={20}
              color={
                playlist.created_on_spotify
                  ? "#1DB954"
                  : "rgba(255, 255, 255, 0.7)"
              }
            />
          </View>
          <Text style={styles.playlistContext}>
            {playlist.location_category || "Any location"} •{" "}
            {playlist.weather_category || "Any weather"} •{" "}
            {playlist.time_of_day_category || "Anytime"}
          </Text>
          <Text style={styles.playlistStats}>
            Score: {playlist.score?.toFixed(1)} •{" "}
            {new Date(playlist.created_at).toLocaleDateString()}
          </Text>
          {playlist.spotify_creation_error && (
            <Text style={styles.errorText}>
              Error: {playlist.spotify_creation_error}
            </Text>
          )}
        </View>
      </View>

      <View style={styles.playlistActions}>
        <Pressable
          style={[
            styles.spotifyButton,
            playlist.created_on_spotify && styles.spotifyButtonActive,
          ]}
          onPress={() => handleListenOnSpotify(playlist)}
          disabled={creatingPlaylist[playlist.playlist_id]}
        >
          {creatingPlaylist[playlist.playlist_id] ? (
            <Text style={styles.spotifyButtonText}>Creating...</Text>
          ) : (
            <>
              <MaterialCommunityIcons name="spotify" size={16} color="white" />
              <Text style={styles.spotifyButtonText}>
                {playlist.created_on_spotify
                  ? "Open on Spotify"
                  : "Listen on Spotify"}
              </Text>
            </>
          )}
        </Pressable>

        <Pressable
          style={styles.deleteButton}
          onPress={() => handleDeletePlaylist(playlist)}
        >
          <MaterialCommunityIcons
            name="delete-outline"
            size={16}
            color="#ff4757"
          />
        </Pressable>
      </View>
    </View>
  );
};
const styles = StyleSheet.create({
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
});
export default PlaylistCard;
