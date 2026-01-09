// components/PlaylistCardHome.js
import MaterialCommunityIcons from "@expo/vector-icons/MaterialCommunityIcons";
import { Image, Pressable, StyleSheet, Text, View } from "react-native";

const PlaylistCardHome = ({
  playlist,
  handleListenOnSpotify,
  creatingPlaylist,
}) => {
  return (
    <View style={styles.playlistCard}>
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
              color={
                playlist.created_on_spotify
                  ? "#1DB954"
                  : "rgba(255, 255, 255, 0.7)"
              }
            />
          </View>
          
          <Text style={styles.playlistContext}>
            {playlist.location_category || "Any"} • {playlist.time_of_day_category || "Anytime"}
          </Text>
        </View>
      </View>
      
      <Pressable
        style={[
          styles.spotifyButton,
          playlist.created_on_spotify && styles.spotifyButtonActive,
        ]}
        onPress={(e) => {
          e.stopPropagation(); // Prevent parent onPress
          handleListenOnSpotify(playlist);
        }}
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
    </View>
  );
};

const styles = StyleSheet.create({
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

export default PlaylistCardHome;