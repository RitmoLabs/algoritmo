import { create } from "zustand";
import { useContextStore } from "../store/contextStore";
import { supabase } from "../supabase";

export const usePlaylistsStore = create((set, get) => ({
  allPlaylists: [],
  isLoading: false,
  isGenerating: false,
  hasInitiallyLoaded: false,
  lastFetched: null,

  // Trigger playlist generation and fetch playlists
  triggerGeneration: async (userId, locationData) => {
    if (!userId) return;

    set({ isGenerating: true });

    try {
      console.log('🎵 [PlaylistsStore] Triggering playlist generation...', JSON.stringify({
        user_id: userId,
        location_data: locationData
      }));

      // Update context store BEFORE making the API call
      // This ensures the context is updated before playlists are fetched and filtered
      if (locationData) {
        useContextStore.getState().setCurrentContext(locationData);
        console.log('🔄 [PlaylistsStore] Context updated before generation');
      }

      const response = await fetch('https://ritmo-api.onrender.com/api/location-update', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          user_id: userId,
          location_data: locationData
        })
      });

      if (!response.ok) {
        throw new Error(`Generation API returned ${response.status}`);
      }

      const result = await response.json();
      console.log('✅ [PlaylistsStore] Generation triggered:', result);

      // Fetch and update playlists after generation
      await get().fetchAllPlaylists(userId);

      return result;
    } catch (error) {
      console.error('❌ [PlaylistsStore] Failed to trigger playlist generation:', error);
      throw error;
    } finally {
      set({ isGenerating: false, hasInitiallyLoaded: true });
    }
  },

  // Fetch all playlists
  fetchAllPlaylists: async (userId, shouldSetLoading = true) => {
    if (!userId) return;

    if (shouldSetLoading) {
      set({ isLoading: true });
    }

    try {
      console.log("📥 [PlaylistsStore] Fetching all playlists for user:", userId);

      const { data, error } = await supabase
        .from("personalized_playlists")
        .select(`
          *,
          playlist_songs(
            song_id,
            rank
          )
        `)
        .eq("user_id", userId)
        .order("rank", { foreignTable: "playlist_songs", ascending: true })

      if (error) {
        console.error("❌ [PlaylistsStore] Error fetching playlists:", error);
        if (shouldSetLoading) {
          set({ isLoading: false });
        }
        return;
      }

      console.log("✅ [PlaylistsStore] Total playlists fetched:", data?.length || 0);

      if (data?.length) {
        // Process playlists: extract first song and create cover_image
        const processedPlaylists = data.map((playlist) => {
          // Extract first song (lowest rank) from nested playlist_songs array
          const songs = playlist.playlist_songs || [];
          const firstSong = songs.length > 0 ? songs[0] : null;
          let cover_image = null;

          if (firstSong?.song_id) {
            // Use Spotify's track image as playlist cover
            const trackId = firstSong.song_id.replace('spotify:track:', '');
            cover_image = `https://i.scdn.co/image/${trackId}`;
          }

          // Remove playlist_songs from the playlist object and add cover_image
          const { playlist_songs, ...playlistData } = playlist;
          return {
            ...playlistData,
            cover_image
          };
        });

        // Deduplicate by context_snapshot
        const uniquePlaylistsMap = {};
        processedPlaylists.forEach((playlist) => {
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
        set({
          allPlaylists: uniquePlaylists,
          isLoading: false,
          hasInitiallyLoaded: true,
          lastFetched: new Date().toISOString(),
        });
      } else {
        set({
          allPlaylists: [],
          isLoading: false,
          lastFetched: new Date().toISOString(),
        });
      }
    } catch (error) {
      console.error("❌ [PlaylistsStore] Error fetching playlists:", error);
      set({ isLoading: false, hasInitiallyLoaded: true });
    }
  },

  // Clear playlists (e.g., on logout)
  clearPlaylists: () => {
    set({
      allPlaylists: [],
      isLoading: false,
      isGenerating: false,
      hasInitiallyLoaded: false,
      lastFetched: null,
    });
  },
}));
