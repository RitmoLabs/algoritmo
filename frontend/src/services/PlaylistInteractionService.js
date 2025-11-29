// services/PlaylistInteractionService.js
import { supabase } from "../../supabase.js";

class PlaylistInteractionService {
  static async boostPlaylistSongWeights(userId, playlistId) {
    try {
      // Get all songs in this playlist
      const { data: playlistSongs, error: songsError } = await supabase
        .from("playlist_songs")
        .select("song_id, context_snapshot")
        .eq("user_id", userId)
        .eq("playlist_id", playlistId);

      if (songsError || !playlistSongs?.length) {
        console.warn("No songs found for playlist:", playlistId);
        return;
      }

      // Get the playlist's context to know which weights to boost
      const { data: playlistData, error: playlistError } = await supabase
        .from("personalized_playlists")
        .select(
          "location_category, weather_category, time_of_day_category, day_of_week_category"
        )
        .eq("user_id", userId)
        .eq("playlist_id", playlistId)
        .single();

      if (playlistError) {
        console.error("Failed to get playlist context:", playlistError);
        return;
      }

      // Boost weights for each song based on the playlist context
      const BOOST_FACTOR = 1.1; // 10% boost

      for (const playlistSong of playlistSongs) {
        // Get current song data
        const { data: currentSong, error: songError } = await supabase
          .from("songs")
          .select("*")
          .eq("user_id", userId)
          .eq("song_id", playlistSong.song_id)
          .single();

        if (songError || !currentSong) {
          continue;
        }

        const updates = {};

        // Boost location-specific weights
        if (playlistData.location_category) {
          switch (playlistData.location_category.toLowerCase()) {
            case "home":
              updates.home_weight = Math.min(
                (currentSong.home_weight || 1.0) * BOOST_FACTOR,
                5.0
              );
              break;
            case "gym":
              updates.gym_weight = Math.min(
                (currentSong.gym_weight || 1.0) * BOOST_FACTOR,
                5.0
              );
              break;
            case "commute":
              updates.commute_weight = Math.min(
                (currentSong.commute_weight || 1.0) * BOOST_FACTOR,
                5.0
              );
              break;
            case "work":
              updates.work_weight = Math.min(
                (currentSong.work_weight || 1.0) * BOOST_FACTOR,
                5.0
              );
              break;
            case "school":
              updates.school_weight = Math.min(
                (currentSong.school_weight || 1.0) * BOOST_FACTOR,
                5.0
              );
              break;
            case "library":
              updates.library_weight = Math.min(
                (currentSong.library_weight || 1.0) * BOOST_FACTOR,
                5.0
              );
              break;
            case "cafe":
              updates.cafe_weight = Math.min(
                (currentSong.cafe_weight || 1.0) * BOOST_FACTOR,
                5.0
              );
              break;
            default:
              updates.other_weight = Math.min(
                (currentSong.other_weight || 1.0) * BOOST_FACTOR,
                5.0
              );
          }
        }

        // Boost time-specific weights
        if (playlistData.time_of_day_category) {
          switch (playlistData.time_of_day_category.toLowerCase()) {
            case "morning":
              updates.morning_weight = Math.min(
                (currentSong.morning_weight || 1.0) * BOOST_FACTOR,
                5.0
              );
              break;
            case "afternoon":
              updates.afternoon_weight = Math.min(
                (currentSong.afternoon_weight || 1.0) * BOOST_FACTOR,
                5.0
              );
              break;
            case "night":
              updates.night_weight = Math.min(
                (currentSong.night_weight || 1.0) * BOOST_FACTOR,
                5.0
              );
              break;
          }
        }

        // Boost weather-specific weights
        if (playlistData.weather_category) {
          switch (playlistData.weather_category.toLowerCase()) {
            case "nice":
              updates.nice_weight = Math.min(
                (currentSong.nice_weight || 1.0) * BOOST_FACTOR,
                5.0
              );
              break;
            case "gloomy":
              updates.gloomy_weight = Math.min(
                (currentSong.gloomy_weight || 1.0) * BOOST_FACTOR,
                5.0
              );
              break;
            case "cold":
              updates.cold_weight = Math.min(
                (currentSong.cold_weight || 1.0) * BOOST_FACTOR,
                5.0
              );
              break;
          }
        }

        // Apply the updates if any exist
        if (Object.keys(updates).length > 0) {
          const { error: updateError } = await supabase
            .from("songs")
            .update(updates)
            .eq("user_id", userId)
            .eq("song_id", playlistSong.song_id);

          if (updateError) {
            console.error("Failed to boost song weights:", updateError);
          }
        }
      }

      console.log(
        `Boosted weights for ${playlistSongs.length} songs in playlist ${playlistId}`
      );
    } catch (error) {
      console.error("Error boosting playlist song weights:", error);
    }
  }
}

export default PlaylistInteractionService;
