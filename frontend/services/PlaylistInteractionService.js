// services/PlaylistInteractionService.js
import { supabase } from '../supabase.js';

class PlaylistInteractionService {
  
  static async trackPlaylistView(userId, playlistId) {
    try {
      const now = new Date().toISOString();
      
      // Get current playlist data
      const { data: currentData, error: fetchError } = await supabase
        .from('personalized_playlists')
        .select('times_clicked, was_clicked')
        .eq('user_id', userId)
        .eq('playlist_id', playlistId)
        .single();

      if (fetchError) {
        console.error('Failed to fetch current playlist data:', fetchError);
        return false;
      }

      // Update interaction stats
      const { error: updateError } = await supabase
        .from('personalized_playlists')
        .update({
          was_clicked: true,
          last_clicked_at: now,
          times_clicked: (currentData?.times_clicked || 0) + 1
        })
        .eq('user_id', userId)
        .eq('playlist_id', playlistId);

      if (updateError) {
        console.error('Failed to track playlist view:', updateError);
        return false;
      }

      console.log(`Tracked playlist view: ${playlistId}`);
      return true;

    } catch (error) {
      console.error('Error tracking playlist view:', error);
      return false;
    }
  }

  static async trackSpotifyCreation(userId, playlistId) {
    try {
      const now = new Date().toISOString();
      
      // This is a strong positive signal - user liked the playlist enough to add to Spotify
      const { error } = await supabase
        .from('personalized_playlists')
        .update({
          was_clicked: true,
          last_clicked_at: now,
          times_clicked: (await this.getCurrentClicks(userId, playlistId)) + 1,
          // Reset ignore streak since they engaged positively
          push_ignore_streak_is_active: false
        })
        .eq('user_id', userId)
        .eq('playlist_id', playlistId);

      if (error) {
        console.error('Failed to track Spotify creation:', error);
        return false;
      }

      // Also boost the weights of songs in this playlist since user clearly likes them
      await this.boostPlaylistSongWeights(userId, playlistId);

      console.log(`Tracked Spotify playlist creation: ${playlistId}`);
      return true;

    } catch (error) {
      console.error('Error tracking Spotify creation:', error);
      return false;
    }
  }

  static async getCurrentClicks(userId, playlistId) {
    try {
      const { data, error } = await supabase
        .from('personalized_playlists')
        .select('times_clicked')
        .eq('user_id', userId)
        .eq('playlist_id', playlistId)
        .single();

      return data?.times_clicked || 0;
    } catch (error) {
      return 0;
    }
  }

  static async boostPlaylistSongWeights(userId, playlistId) {
    try {
      // Get all songs in this playlist
      const { data: playlistSongs, error: songsError } = await supabase
        .from('playlist_songs')
        .select('song_id, context_snapshot')
        .eq('user_id', userId)
        .eq('playlist_id', playlistId);

      if (songsError || !playlistSongs?.length) {
        console.warn('No songs found for playlist:', playlistId);
        return;
      }

      // Get the playlist's context to know which weights to boost
      const { data: playlistData, error: playlistError } = await supabase
        .from('personalized_playlists')
        .select('location_category, weather_category, time_of_day_category, day_of_week_category')
        .eq('user_id', userId)
        .eq('playlist_id', playlistId)
        .single();

      if (playlistError) {
        console.error('Failed to get playlist context:', playlistError);
        return;
      }

      // Boost weights for each song based on the playlist context
      const BOOST_FACTOR = 1.1; // 10% boost
      
      for (const playlistSong of playlistSongs) {
        const updates = {};

        // Boost contextual weights based on when this playlist was created
        if (playlistData.location_category) {
          switch (playlistData.location_category) {
            case 'Home':
              updates.home_weight = supabase.rpc('boost_weight', { 
                current_weight: 'home_weight', 
                boost: BOOST_FACTOR 
              });
              break;
            case 'Gym':
              updates.gym_weight = supabase.rpc('boost_weight', { 
                current_weight: 'gym_weight', 
                boost: BOOST_FACTOR 
              });
              break;
            case 'Commute':
              updates.commute_weight = supabase.rpc('boost_weight', { 
                current_weight: 'commute_weight', 
                boost: BOOST_FACTOR 
              });
              break;
            case 'Work':
              updates.work_weight = supabase.rpc('boost_weight', { 
                current_weight: 'work_weight', 
                boost: BOOST_FACTOR 
              });
              break;
            case 'School':
              updates.school_weight = supabase.rpc('boost_weight', { 
                current_weight: 'school_weight', 
                boost: BOOST_FACTOR 
              });
              break;
            case 'Library':
              updates.library_weight = supabase.rpc('boost_weight', { 
                current_weight: 'library_weight', 
                boost: BOOST_FACTOR 
              });
              break;
            default:
              updates.other_weight = supabase.rpc('boost_weight', { 
                current_weight: 'other_weight', 
                boost: BOOST_FACTOR 
              });
          }
        }

        if (playlistData.time_of_day_category) {
          switch (playlistData.time_of_day_category) {
            case 'morning':
              updates.morning_weight = supabase.rpc('boost_weight', { 
                current_weight: 'morning_weight', 
                boost: BOOST_FACTOR 
              });
              break;
            case 'afternoon':
              updates.afternoon_weight = supabase.rpc('boost_weight', { 
                current_weight: 'afternoon_weight', 
                boost: BOOST_FACTOR 
              });
              break;
            case 'night':
              updates.night_weight = supabase.rpc('boost_weight', { 
                current_weight: 'night_weight', 
                boost: BOOST_FACTOR 
              });
              break;
          }
        }

        if (playlistData.weather_category) {
          switch (playlistData.weather_category) {
            case 'nice':
              updates.nice_weight = supabase.rpc('boost_weight', { 
                current_weight: 'nice_weight', 
                boost: BOOST_FACTOR 
              });
              break;
            case 'gloomy':
              updates.gloomy_weight = supabase.rpc('boost_weight', { 
                current_weight: 'gloomy_weight', 
                boost: BOOST_FACTOR 
              });
              break;
            case 'cold':
              updates.cold_weight = supabase.rpc('boost_weight', { 
                current_weight: 'cold_weight', 
                boost: BOOST_FACTOR 
              });
              break;
          }
        }

        // Apply the updates if any exist
        if (Object.keys(updates).length > 0) {
          // For now, let's use a simpler approach since RPC functions might not exist yet
          // We'll just multiply existing weights by the boost factor
          
          const { data: currentSong, error: songError } = await supabase
            .from('songs')
            .select('*')
            .eq('user_id', userId)
            .eq('song_id', playlistSong.song_id)
            .single();

          if (songError || !currentSong) {
            continue;
          }

          const simpleUpdates = {};
          
          if (playlistData.location_category === 'Home') {
            simpleUpdates.home_weight = Math.min((currentSong.home_weight || 1.0) * BOOST_FACTOR, 5.0);
          }
          if (playlistData.location_category === 'Gym') {
            simpleUpdates.gym_weight = Math.min((currentSong.gym_weight || 1.0) * BOOST_FACTOR, 5.0);
          }
          if (playlistData.location_category === 'Commute') {
            simpleUpdates.commute_weight = Math.min((currentSong.commute_weight || 1.0) * BOOST_FACTOR, 5.0);
          }
          if (playlistData.time_of_day_category === 'morning') {
            simpleUpdates.morning_weight = Math.min((currentSong.morning_weight || 1.0) * BOOST_FACTOR, 5.0);
          }
          if (playlistData.time_of_day_category === 'afternoon') {
            simpleUpdates.afternoon_weight = Math.min((currentSong.afternoon_weight || 1.0) * BOOST_FACTOR, 5.0);
          }
          if (playlistData.time_of_day_category === 'night') {
            simpleUpdates.night_weight = Math.min((currentSong.night_weight || 1.0) * BOOST_FACTOR, 5.0);
          }

          if (Object.keys(simpleUpdates).length > 0) {
            const { error: updateError } = await supabase
              .from('songs')
              .update(simpleUpdates)
              .eq('user_id', userId)
              .eq('song_id', playlistSong.song_id);

            if (updateError) {
              console.error('Failed to boost song weights:', updateError);
            }
          }
        }
      }

      console.log(`Boosted weights for ${playlistSongs.length} songs in playlist ${playlistId}`);

    } catch (error) {
      console.error('Error boosting playlist song weights:', error);
    }
  }

  static async trackPlaylistIgnored(userId, playlistId) {
    try {
      // User saw the playlist but didn't interact - negative signal
      const { data: currentData, error: fetchError } = await supabase
        .from('personalized_playlists')
        .select('push_ignore_streak_is_active')
        .eq('user_id', userId)
        .eq('playlist_id', playlistId)
        .single();

      if (fetchError) {
        console.error('Failed to fetch playlist for ignore tracking:', fetchError);
        return false;
      }

      const { error: updateError } = await supabase
        .from('personalized_playlists')
        .update({
          push_ignore_streak_is_active: true,
          last_pushed_at: new Date().toISOString(),
          times_pushed: (await this.getCurrentPushes(userId, playlistId)) + 1
        })
        .eq('user_id', userId)
        .eq('playlist_id', playlistId);

      if (updateError) {
        console.error('Failed to track playlist ignore:', updateError);
        return false;
      }

      // Slightly reduce weights for songs in ignored playlists
      await this.reducePlaylistSongWeights(userId, playlistId);

      return true;

    } catch (error) {
      console.error('Error tracking playlist ignore:', error);
      return false;
    }
  }

  static async getCurrentPushes(userId, playlistId) {
    try {
      const { data, error } = await supabase
        .from('personalized_playlists')
        .select('times_pushed')
        .eq('user_id', userId)
        .eq('playlist_id', playlistId)
        .single();

      return data?.times_pushed || 0;
    } catch (error) {
      return 0;
    }
  }

  static async reducePlaylistSongWeights(userId, playlistId) {
    try {
      // Get songs in this playlist and slightly reduce their contextual weights
      const { data: playlistSongs, error: songsError } = await supabase
        .from('playlist_songs')
        .select('song_id')
        .eq('user_id', userId)
        .eq('playlist_id', playlistId);

      if (songsError || !playlistSongs?.length) {
        return;
      }

      const REDUCTION_FACTOR = 0.95; // 5% reduction

      for (const playlistSong of playlistSongs) {
        const { data: currentSong, error: songError } = await supabase
          .from('songs')
          .select('*')
          .eq('user_id', userId)
          .eq('song_id', playlistSong.song_id)
          .single();

        if (songError || !currentSong) {
          continue;
        }

        // Reduce all contextual weights slightly
        const updates = {
          home_weight: Math.max((currentSong.home_weight || 1.0) * REDUCTION_FACTOR, 0.1),
          gym_weight: Math.max((currentSong.gym_weight || 1.0) * REDUCTION_FACTOR, 0.1),
          commute_weight: Math.max((currentSong.commute_weight || 1.0) * REDUCTION_FACTOR, 0.1),
          morning_weight: Math.max((currentSong.morning_weight || 1.0) * REDUCTION_FACTOR, 0.1),
          afternoon_weight: Math.max((currentSong.afternoon_weight || 1.0) * REDUCTION_FACTOR, 0.1),
          night_weight: Math.max((currentSong.night_weight || 1.0) * REDUCTION_FACTOR, 0.1)
        };

        const { error: updateError } = await supabase
          .from('songs')
          .update(updates)
          .eq('user_id', userId)
          .eq('song_id', playlistSong.song_id);

        if (updateError) {
          console.error('Failed to reduce song weights:', updateError);
        }
      }

      console.log(`Reduced weights for ${playlistSongs.length} songs in ignored playlist ${playlistId}`);

    } catch (error) {
      console.error('Error reducing playlist song weights:', error);
    }
  }

  static async getPlaylistEngagementScore(userId, playlistId) {
    try {
      const { data, error } = await supabase
        .from('personalized_playlists')
        .select('times_clicked, times_pushed, created_on_spotify, was_clicked')
        .eq('user_id', userId)
        .eq('playlist_id', playlistId)
        .single();

      if (error || !data) {
        return 0;
      }

      let score = 0;
      
      // Positive signals
      if (data.was_clicked) score += 1;
      if (data.created_on_spotify) score += 3; // Strong positive signal
      score += (data.times_clicked || 0) * 0.5;
      
      // Negative signals
      score -= (data.times_pushed || 0) * 0.1; // Pushed but not engaged
      
      return Math.max(score, 0);

    } catch (error) {
      console.error('Error calculating engagement score:', error);
      return 0;
    }
  }
}

export default PlaylistInteractionService;