// components/PlaylistsProvider.js
import { useEffect } from "react";
import { AppState } from "react-native";
import { usePlaylistsStore } from "../store/playlistsStore";
import { supabase } from "../supabase";

export default function PlaylistsProvider({ children, userId }) {
  const { fetchAllPlaylists, triggerGeneration } = usePlaylistsStore();

  // Fetch playlists once on mount
  useEffect(() => {
    if (userId) {
      console.log("🎵 [PlaylistsProvider] Initializing playlists for user:", userId);
      fetchAllPlaylists(userId);
    }
  }, [userId]);


  // 5-minute interval polling for generating and fetching playlists
  useEffect(() => {
    if (!userId) return;


    let pollInterval = null;
    const mins = 5 * 60 * 1000; // 5 minutes

    const generateAndFetch = async () => {
      console.log("⏰ [PlaylistsProvider] Generating and fetching playlists");

      try {
        // Get current context
        const { data: locationData } = await supabase
          .from('user_locations')
          .select('user_id, latitude, longitude, location_category, time_of_day, time_of_day_category, day_of_week, day_of_week_category, weather_category, timestamp')
          .eq('user_id', userId)
          .order('timestamp', { ascending: false })
          .limit(1)
          .single();

        if (locationData) {
          const locationDataForGeneration = {
            user_id: locationData.user_id || userId,
            latitude: locationData.latitude,
            longitude: locationData.longitude,
            location_category: locationData.location_category,
            time_of_day: locationData.time_of_day,
            time_of_day_category: locationData.time_of_day_category,
            day_of_week: locationData.day_of_week,
            day_of_week_category: locationData.day_of_week_category,
            weather_category: locationData.weather_category,
            timestamp: locationData.timestamp
          };

          // Trigger generation (will automatically fetch playlists)
          await triggerGeneration(
            userId,
            locationDataForGeneration
          ).catch(async (error) => {
            console.error('Error triggering generation:', error);
            // Fallback: refetch playlists even if generation fails
            await fetchAllPlaylists(userId);
          });
        } else {
          // If no location data, just refetch existing playlists
          await fetchAllPlaylists(userId);
        }
      } catch (error) {
        console.error('Error in 5-minute interval:', error);
      }
    };

    const startPolling = () => {
      if (pollInterval) clearInterval(pollInterval);
      pollInterval = setInterval(generateAndFetch, mins);
    };

    const stopPolling = () => {
      if (pollInterval) {
        clearInterval(pollInterval);
        pollInterval = null;
      }
    };

    const handleAppStateChange = (nextAppState) => {
      if (nextAppState === 'active') {
        // Generate when app becomes active
        generateAndFetch();
        startPolling();
      } else {
        stopPolling();
      }
    };

    generateAndFetch();

    // Start polling
    startPolling();

    const subscription = AppState.addEventListener('change', handleAppStateChange);

    return () => {
      stopPolling();
      subscription?.remove();
    };
  }, [userId, fetchAllPlaylists]);

  return children;
}
