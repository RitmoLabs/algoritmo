import { supabase } from "../../supabase";
const SPOTIFY_CLIENT_ID = "a91edb7f56994d148c595240d0fb3e8f";
const SPOTIFY_CLIENT_SECRET = "7a7202c7ae3a49ccbfa04b8df85e4420";

export default class SpotifyService {
  // ------------------------------
  // 1️⃣ REFRESH ACCESS TOKEN
  // ------------------------------
  static async getValidAccessToken(userId) {
    try {
      //console.log("🔧 Starting token refresh for user:", userId);

      const { data, error } = await supabase
        .from("active_listeners")
        .select("spotify_refresh_token")
        .eq("user_id", userId)
        .single();

      if (error || !data?.spotify_refresh_token) {
        console.error("❌ No refresh token found:", error);
        throw new Error(
          "No Spotify refresh token found. Please reconnect your Spotify account."
        );
      }

      const refreshToken = data.spotify_refresh_token;
      //console.log("🔧 Refresh token retrieved");

      const requestBody = {
        refresh_token: refreshToken,
        client_id: SPOTIFY_CLIENT_ID,
        client_secret: SPOTIFY_CLIENT_SECRET,
      };

      //console.log("🔧 Calling edge function...");

      // Get the current session to include JWT token
      const {
        data: { session },
        error: sessionError,
      } = await supabase.auth.getSession();

      if (sessionError || !session) {
        console.error("❌ No active session found:", sessionError);
        throw new Error("Authentication required");
      }

      const { data: tokenData, error: fnError } =
        await supabase.functions.invoke("smooth-function", {
          body: requestBody,
          headers: {
            Authorization: `Bearer ${session.access_token}`,
          },
        });

      // console.log("🔧 Edge function response:", {
      //   tokenData: tokenData ? "PRESENT" : "NULL",
      //   fnError: fnError ? "PRESENT" : "NULL",
      // });

      if (fnError) {
        console.error("❌ Edge function error:", fnError);
        throw new Error(`Edge function error: ${fnError.message}`);
      }

      if (!tokenData) {
        throw new Error("No response data from edge function");
      }

      return this.handleTokenResponse(tokenData, refreshToken, userId);
    } catch (err) {
      console.error("❌ Spotify Token Refresh Error:", err);
      throw err;
    }
  }

  static handleTokenResponse(tokenData, refreshToken, userId) {
    // Check if Spotify returned an error in the response
    if (tokenData.error) {
      console.error("❌ Spotify API error:", tokenData);

      if (tokenData.error === "invalid_grant") {
        console.warn("⚠️ Spotify refresh token revoked/expired");

        // Clear the invalid token
        this.handleRevokedToken(userId);

        throw new Error(
          "Your Spotify connection has expired. Please reconnect your Spotify account."
        );
      }

      throw new Error(
        tokenData.error_description || tokenData.error || "Spotify API error"
      );
    }

    if (!tokenData.access_token) {
      throw new Error("No access token in response");
    }

    //console.log("✅ Token refresh successful");

    // Save new refresh token if returned
    if (tokenData.refresh_token && tokenData.refresh_token !== refreshToken) {
      //console.log("🔄 Saving new refresh token");
      this.saveNewRefreshToken(tokenData.refresh_token, userId);
    }

    return tokenData.access_token;
  }

  static async handleRevokedToken(userId) {
    try {
      //console.log("🗑️ Clearing revoked Spotify token for user:", userId);

      // Clear the refresh token
      await supabase
        .from("active_listeners")
        .update({
          spotify_refresh_token: null,
          spotify_access_token: null,
        })
        .eq("user_id", userId);

      //console.log("✅ Revoked token cleared from database");
    } catch (error) {
      console.error("❌ Error clearing revoked token:", error);
    }
  }

  static async saveNewRefreshToken(newRefreshToken, userId) {
    await supabase
      .from("active_listeners")
      .update({
        spotify_refresh_token: newRefreshToken,
      })
      .eq("user_id", userId);
  }

  // ------------------------------
  // 5️⃣ CHECK IF USER NEEDS SPOTIFY REAUTHENTICATION (UPDATED)
  // ------------------------------
  static async needsReauthentication(userId) {
    try {
      const { data, error } = await supabase
        .from("active_listeners")
        .select("spotify_refresh_token")
        .eq("user_id", userId)
        .single();

      // If no record exists, we need authentication
      if (error && error.code === "PGRST116") {
        //console.log("🔍 No active_listeners record found for user:", userId);
        return true;
      }

      if (error || !data) {
        console.error("❌ Error checking reauthentication status:", error);
        return true;
      }

      // console.log("🔍 Auth check result:", {
      //   hasRefreshToken: !!data.spotify_refresh_token,
      //   finalResult: !data.spotify_refresh_token,
      // });

      // Needs reconnect if no refresh token
      return !data.spotify_refresh_token;
    } catch (error) {
      console.error("❌ Error checking reauthentication status:", error);
      return true;
    }
  }

  // ------------------------------
  // 6️⃣ DEBUG METHOD
  // ------------------------------
  static async debugAuthStatus(userId) {
    try {
      const { data, error } = await supabase
        .from("active_listeners")
        .select("spotify_refresh_token")
        .eq("user_id", userId)
        .single();

      // console.log("🔍 Debug auth status:", {
      //   userId,
      //   hasRecord: !!data,
      //   error: error?.message,
      //   errorCode: error?.code,
      //   hasRefreshToken: !!data?.spotify_refresh_token,
      //   refreshTokenLength: data?.spotify_refresh_token?.length,
      // });

      return data;
    } catch (error) {
      console.error("🔍 Debug auth status error:", error);
      return null;
    }
  }

  static async getUserSpotifyProfile(accessToken) {
    const res = await fetch("https://api.spotify.com/v1/me", {
      headers: { Authorization: `Bearer ${accessToken}` },
    });

    if (!res.ok) throw new Error("Failed to fetch Spotify profile");
    return await res.json();
  }

  static async createSpotifyPlaylist(
    userId,
    playlistName,
    description,
    tracks
  ) {
    const accessToken = await this.getValidAccessToken(userId);
    const profile = await this.getUserSpotifyProfile(accessToken);

    const res = await fetch(
      `https://api.spotify.com/v1/users/${profile.id}/playlists`,
      {
        method: "POST",
        headers: {
          Authorization: `Bearer ${accessToken}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          name: playlistName,
          description: description || "Generated by RITMO",
          public: false,
        }),
      }
    );

    const playlist = await res.json();
    if (!res.ok)
      throw new Error(playlist.error?.message || "Failed to create playlist");

    if (tracks?.length > 0) {
      const uris = tracks.map((t) =>
        t.startsWith("spotify:track:") ? t : `spotify:track:${t}`
      );

      //console.log(`🎵 Adding ${uris.length} tracks to Spotify playlist...`);

      const addTracksRes = await fetch(
        `https://api.spotify.com/v1/playlists/${playlist.id}/tracks`,
        {
          method: "POST",
          headers: {
            Authorization: `Bearer ${accessToken}`,
            "Content-Type": "application/json",
          },
          body: JSON.stringify({ uris }),
        }
      );

      if (!addTracksRes.ok) {
        const errorData = await addTracksRes.json();
        console.error("❌ Failed to add tracks to Spotify:", errorData);
        throw new Error("Failed to add tracks to Spotify playlist");
      }

      //console.log("✅ Tracks added successfully to Spotify playlist");
    }

    return {
      id: playlist.id,
      url: playlist.external_urls.spotify,
      name: playlist.name,
      trackCount: tracks?.length || 0,
    };
  }

  static async createPlaylistFromRitmo(userId, playlistId) {
    // First check if user needs to reconnect Spotify
    const needsReconnect = await this.needsReauthentication(userId);
    if (needsReconnect) {
      throw new Error(
        "Please reconnect your Spotify account to create playlists."
      );
    }

    const { data: playlist, error } = await supabase
      .from("personalized_playlists")
      .select("*")
      .eq("user_id", userId)
      .eq("playlist_id", playlistId)
      .single();

    if (error || !playlist) throw new Error("Playlist not found");

    if (playlist.created_on_spotify) {
      return {
        success: true,
        spotify_url: playlist.spotify_playlist_url,
        message: "Already exists on Spotify",
      };
    }

    // FIXED: Check if playlist has songs first
    const { data: tracksData, error: tracksError } = await supabase
      .from("playlist_songs")
      .select("song_id")
      .eq("playlist_id", playlistId);

    if (tracksError) {
      console.error("❌ Error checking playlist songs:", tracksError);
      throw new Error("Failed to check playlist songs");
    }

    if (!tracksData || tracksData.length === 0) {
      throw new Error(
        "No songs found in this playlist. Please add songs first."
      );
    }

    //console.log(`🎵 Found ${tracksData.length} songs in playlist`);

    // Get song details including any Spotify IDs
    const songIds = tracksData.map((item) => item.song_id);
    const { data: songsData, error: songsError } = await supabase
      .from("songs")
      .select("song_id, song_name, artist, spotify_id")
      .in("song_id", songIds);

    if (songsError) {
      console.error("❌ Error fetching song details:", songsError);
      throw new Error("Failed to fetch song details");
    }

    // Filter songs that have Spotify IDs
    const tracksWithSpotifyIds = songsData
      .filter((song) => song.spotify_id && song.spotify_id.trim() !== "")
      .map((song) => song.spotify_id);

    // console.log(
    //   `🎵 Found ${tracksWithSpotifyIds.length} songs with Spotify IDs`
    // );

    if (tracksWithSpotifyIds.length === 0) {
      throw new Error(
        "No valid Spotify tracks found in this playlist. The songs don't have Spotify IDs associated with them."
      );
    }

    // Create Spotify playlist with the tracks that have Spotify IDs
    const spotifyPlaylist = await this.createSpotifyPlaylist(
      userId,
      playlist.playlist_name,
      `Generated by RITMO • ${playlist.location_category} • ${playlist.time_of_day_category}`,
      tracksWithSpotifyIds
    );

    // Update the playlist record
    await supabase
      .from("personalized_playlists")
      .update({
        spotify_playlist_id: spotifyPlaylist.id,
        spotify_playlist_url: spotifyPlaylist.url,
        created_on_spotify: true,
        spotify_creation_error: null,
      })
      .eq("playlist_id", playlistId)
      .eq("user_id", userId);

    return {
      success: true,
      spotify_url: spotifyPlaylist.url,
      spotify_id: spotifyPlaylist.id,
      message: `Created playlist with ${spotifyPlaylist.trackCount} tracks`,
      tracks: tracksWithSpotifyIds,
    };
  }
}
