import { supabase } from "../../supabase";
import {
  generatePlaylistName,
  getDayName,
  isContextValid,
} from "./CommonHelpers";
import { formatTimestamp } from "./DateTimeHelper";

export const createNewPlaylistWithContext = async (
  userId,
  context,
  setPlaylists
) => {
  try {
    // Validate context fully
    if (!context || !isContextValid(context)) {
      console.log("❌ Invalid context — playlist creation stopped.");
      return null;
    }

    const playlistName = generatePlaylistName(context);
    const dayName = getDayName(context.day_of_week_category);
    const contextSnapshot = `${context.weather_category} ${dayName} ${context.time_of_day_category} ${context.location_category}`;

    console.log("📝 Creating new playlist with context:", contextSnapshot);

    const now = new Date();
    const formattedTimestamp = formatTimestamp(now);

    const playlistData = {
      user_id: userId,
      playlist_name: playlistName,
      location_category: context.location_category,
      time_of_day_category: context.time_of_day_category,
      day_of_week_category: context.day_of_week_category,
      weather_category: context.weather_category,
      context_snapshot: contextSnapshot,
      created_on_spotify: false,
      spotify_playlist_id: null,
      spotify_playlist_url: null,
      created_at: formattedTimestamp,
      last_updated: formattedTimestamp,
      score: 0,
    };

    console.log("📝 Creating playlist with data:", playlistData);

    // Try to insert
    const { data, error } = await supabase
      .from("personalized_playlists")
      .insert([playlistData])
      .select();

    // Handle Supabase error
    if (error) {
      console.error("❌ Failed to create playlist:", error);

      // Check for duplicate entry
      if (error.code === "23505") {
        console.log("🔄 Duplicate detected — fetching existing playlist...");

        const existing = await checkExistingPlaylist(userId, context);

        if (existing) {
          const playlistsWithCovers = await addCoverImages([existing]);
          setPlaylists(playlistsWithCovers);
          return existing;
        }

        return null;
      }

      // Other errors → return empty
      setPlaylists([]);
      return null;
    }

    // SUCCESS
    const newPlaylist = data?.[0];
    console.log("✅ New playlist created:", newPlaylist?.playlist_id);

    const playlistsWithCovers = await addCoverImages([newPlaylist]);
    setPlaylists(playlistsWithCovers);

    return newPlaylist;
  } catch (error) {
    console.error("❌ Error creating playlist:", error);
    setPlaylists([]);
    return null;
  }
};

export const checkExistingPlaylist = async (userId, context) => {
  try {
    let query = supabase
      .from("personalized_playlists")
      .select("*")
      .eq("user_id", userId);

    if (context.location_category) {
      query = query.eq("location_category", context.location_category);
    }
    if (context.weather_category) {
      query = query.eq("weather_category", context.weather_category);
    }
    if (context.time_of_day_category) {
      query = query.eq("time_of_day_category", context.time_of_day_category);
    }
    if (context.day_of_week_category !== undefined) {
      query = query.eq("day_of_week_category", context.day_of_week_category);
    }

    const { data: playlists, error } = await query
      .order("created_at", { ascending: false })
      .limit(1);

    if (error) {
      console.error("❌ Error checking existing playlists:", error);
      return null;
    }

    return playlists && playlists.length > 0 ? playlists[0] : null;
  } catch (error) {
    console.error("❌ Error in checkExistingPlaylist:", error);
    return null;
  }
};

export const populatePlaylistWithFallbackSongs = async (
  playlistId,
  userId,
  context
) => {
  try {
    // console.log("🎵 Populating playlist with 30 fallback songs...");

    // Get 30 fallback songs matching the context
    const fallbackSongs = await getFallbackSongsForContext(
      userId,
      context.time_of_day_category,
      context.day_of_week_category
    );

    if (fallbackSongs.length === 0) {
      console.warn("⚠️ No fallback songs found, using any available songs");
      const anySongs = await getAnyFallbackSongs(userId);
      await addSongsToPlaylist(playlistId, userId, anySongs, context);
      return;
    }

    // console.log(
    //   `🎵 Found ${fallbackSongs.length} fallback songs, adding to playlist`
    // );
    await addSongsToPlaylist(playlistId, userId, fallbackSongs, context);
  } catch (error) {
    console.error("❌ Error populating playlist with fallback songs:", error);
  }
};

const getFallbackSongsForContext = async (userId, timeOfDay, dayOfWeek) => {
  try {
    // console.log(
    //   `🔍 Getting fallback songs for context: ${timeOfDay}, ${dayOfWeek}`
    // );

    let query = supabase
      .from("fallback_songs")
      .select("*")
      .eq("user_id", userId);

    // Filter by time of day if specified
    if (timeOfDay) {
      query = query.eq("time_of_day_category", timeOfDay);
    }

    // Filter by day of week if specified
    if (dayOfWeek !== undefined) {
      query = query.eq("day_of_week_category", dayOfWeek);
    }

    // Order by most recent and limit to 30 songs (RITMO standard)
    const { data: fallbackSongs, error } = await query
      .order("timestamp", { ascending: false })
      .limit(30);

    if (error) {
      console.error("❌ Error fetching fallback songs:", error);
      return [];
    }

    return fallbackSongs || [];
  } catch (error) {
    console.error("❌ Error in getFallbackSongsForContext:", error);
    return [];
  }
};

const getAnyFallbackSongs = async (userId) => {
  try {
    const { data: fallbackSongs, error } = await supabase
      .from("fallback_songs")
      .select("*")
      .eq("user_id", userId)
      .order("timestamp", { ascending: false })
      .limit(30);

    if (error) {
      console.error("❌ Error fetching any fallback songs:", error);
      return [];
    }

    return fallbackSongs || [];
  } catch (error) {
    console.error("❌ Error in getAnyFallbackSongs:", error);
    return [];
  }
};

const addSongsToPlaylist = async (
  playlistId,
  userId,
  fallbackSongs,
  context
) => {
  try {
    // First, check if playlist already has songs to avoid duplicates
    const { data: existingPlaylistSongs, error: existingError } = await supabase
      .from("playlist_songs")
      .select("song_id")
      .eq("playlist_id", playlistId);

    if (existingError) {
      console.error(
        "❌ Error checking existing playlist songs:",
        existingError
      );
      return;
    }

    const existingSongIds = existingPlaylistSongs
      ? existingPlaylistSongs.map((song) => song.song_id)
      : [];

    // Filter out songs that are already in the playlist
    const newSongs = fallbackSongs.filter(
      (song) => !existingSongIds.includes(`spotify:track:${song.song_id}`)
    );

    if (newSongs.length === 0) {
      console.log("✅ All songs already exist in playlist");
      return;
    }

    // console.log(`🎵 Adding ${newSongs.length} new songs to playlist`);

    // Get current max rank in playlist
    const { data: maxRankData, error: rankError } = await supabase
      .from("playlist_songs")
      .select("rank")
      .eq("playlist_id", playlistId)
      .order("rank", { ascending: false })
      .limit(1);

    if (rankError) {
      console.error("❌ Error getting max rank:", rankError);
      return;
    }

    const maxRank =
      maxRankData && maxRankData.length > 0 ? maxRankData[0].rank : 0;

    // Prepare songs for insertion
    const songsToInsert = newSongs.map((fallbackSong, index) => ({
      song_id: fallbackSong.song_id,
      song_name: fallbackSong.song_name || `Fallback Song ${index + 1}`,
      artist: fallbackSong.artist || "Various Artists",
      spotify_id: fallbackSong.song_id,
      user_id: userId,
      m_weight: 0.5,
      t_weight: 0.5,
      w_weight: 0.5,
      r_weight: 0.5,
      f_weight: 0.5,
      s_weight: 0.5,
      u_weight: 0.5,
      nice_weight: 0.5,
      gloomy_weight: 0.5,
      cold_weight: 0.5,
      home_weight: 0.5,
      gym_weight: 0.5,
      commute_weight: 0.5,
      work_weight: 0.5,
      school_weight: 0.5,
      cafe_weight: 0.5,
      library_weight: 0.5,
      other_weight: 0.5,
      morning_weight: 0.5,
      afternoon_weight: 0.5,
      night_weight: 0.5,
    }));

    // Ensure songs exist in database
    await ensureSongsExist(songsToInsert, userId);
    await new Promise((resolve) => setTimeout(resolve, 1000));
    // Prepare playlist songs with proper ranking
    const playlistSongs = newSongs.map((song, index) => ({
      playlist_id: playlistId,
      song_id: song.song_id,
      user_id: userId,
      rank: maxRank + index + 1,
      context_snapshot: {
        weather: context.weather_category,
        day: getDayName(context.day_of_week_category),
        time: context.time_of_day_category,
        location: context.location_category,
      },
    }));

    // Always use individual inserts with checking to avoid batch issues
    await insertPlaylistSongsWithCheck(playlistSongs, playlistId);
  } catch (error) {
    console.error("❌ Error in addSongsToPlaylist:", error);
  }
};

export const addCoverImages = async (playlists) => {
  return await Promise.all(
    playlists.map(async (playlist) => {
      try {
        // Generate cover from first few songs in playlist
        const { data: songs, error } = await supabase
          .from("playlist_songs")
          .select("song_id")
          .eq("playlist_id", playlist.playlist_id)
          .eq("user_id", playlist.user_id)
          .order("rank", { ascending: true })
          .limit(1);

        if (songs && songs.length > 0) {
          // Use Spotify's track image as playlist cover
          const coverUrl = `https://i.scdn.co/image/${songs[0].song_id.replace(
            "spotify:track:",
            ""
          )}`;
          return {
            ...playlist,
            cover_image: coverUrl,
          };
        }

        return playlist;
      } catch (error) {
        console.warn("Failed to get cover for playlist:", playlist.playlist_id);
        return playlist;
      }
    })
  );
};

export const checkPlaylistHasSongs = async (playlistId) => {
  try {
    const { data, error } = await supabase
      .from("playlist_songs")
      .select("song_id")
      .eq("playlist_id", playlistId)
      .limit(1);

    if (error) {
      console.error("Error checking playlist songs:", error);
      return false;
    }

    return data && data.length > 0;
  } catch (error) {
    console.error("Error in checkPlaylistHasSongs:", error);
    return false;
  }
};

const ensureSongsExist = async (songs, userId) => {
  try {
    if (!songs || songs.length === 0) return;

    // console.log(`🔍 Ensuring ${songs.length} songs exist in database...`);

    // Remove duplicates first
    const uniqueSongs = [];
    const seenSongs = new Set();

    for (const song of songs) {
      if (!seenSongs.has(song.song_id)) {
        seenSongs.add(song.song_id);
        uniqueSongs.push(song);
      }
    }

    // console.log(`🔄 Processing ${uniqueSongs.length} unique songs`);

    // Check which songs already exist
    const songIds = uniqueSongs.map((song) => song.song_id);
    const { data: existingSongs, error } = await supabase
      .from("songs")
      .select("song_id")
      .in("song_id", songIds);

    if (error) {
      console.error("❌ Error checking existing songs:", error);
      // Try to insert all as fallback with individual inserts
      await insertSongsIndividually(uniqueSongs, false);
      return;
    }

    const existingSongIds = existingSongs
      ? existingSongs.map((s) => s.song_id)
      : [];
    const songsToInsert = uniqueSongs.filter(
      (song) => !existingSongIds.includes(song.song_id)
    );

    // console.log(
    //   `📊 ${existingSongIds.length} existing, ${songsToInsert.length} to insert`
    // );

    if (songsToInsert.length > 0) {
      await batchInsertSongs(songsToInsert);
    } else {
      // console.log("✅ All songs already exist in database");
    }
  } catch (error) {
    console.error("❌ Error in ensureSongsExist:", error);
  }
};

export const batchInsertSongs = async (songs) => {
  try {
    const batchSize = 25;
    let successCount = 0;

    for (let i = 0; i < songs.length; i += batchSize) {
      const batch = songs.slice(i, i + batchSize);

      // Use upsert instead of insert to handle duplicates gracefully
      const { error } = await supabase
        .from("songs")
        .upsert(batch, { onConflict: "song_id", ignoreDuplicates: false });

      if (error) {
        console.error(
          `❌ Batch ${Math.floor(i / batchSize) + 1} failed:`,
          error.message
        );
        // Try individual insertion for failed batch with upsert
        await insertSongsIndividually(batch, true);
      } else {
        successCount += batch.length;
        console.log(
          `✅ Batch ${Math.floor(i / batchSize) + 1} inserted (${
            batch.length
          } songs)`
        );
      }

      // Small delay between batches
      await new Promise((resolve) => setTimeout(resolve, 100));
    }

    console.log(`✅ Successfully inserted ${successCount} songs`);
  } catch (error) {
    console.error("❌ Batch insert failed:", error);
  }
};

export const insertSongsIndividually = async (songs, useUpsert = false) => {
  let successCount = 0;
  for (const song of songs) {
    try {
      let result;
      if (useUpsert) {
        result = await supabase
          .from("songs")
          .upsert([song], { onConflict: "song_id" });
      } else {
        result = await supabase.from("songs").insert([song]);
      }

      if (result.error) {
        console.error(
          `❌ Individual insert failed for ${song.song_id}:`,
          result.error.message
        );
      } else {
        successCount++;
      }
    } catch (error) {
      console.error(`❌ Individual insert error for ${song.song_id}:`, error);
    }
  }
  console.log(
    `✅ Individual insertion: ${successCount}/${songs.length} succeeded`
  );
  return successCount;
};
export const insertPlaylistSongsWithCheck = async (
  playlistSongs,
  playlistId
) => {
  let successCount = 0;

  // Remove duplicates from the batch first
  const uniqueSongs = [];
  const seenSongs = new Set();

  for (const song of playlistSongs) {
    const songKey = `${song.playlist_id}-${song.song_id}`;
    if (!seenSongs.has(songKey)) {
      seenSongs.add(songKey);
      uniqueSongs.push(song);
    }
  }

  for (const song of uniqueSongs) {
    try {
      // Check if this song already exists in the playlist
      const { data: existing, error: checkError } = await supabase
        .from("playlist_songs")
        .select("song_id")
        .eq("playlist_id", playlistId)
        .eq("song_id", song.song_id)
        .limit(1);

      if (checkError) {
        console.error(
          `❌ Error checking song ${song.song_id}:`,
          checkError.message
        );
        continue;
      }

      if (existing && existing.length > 0) {
        // console.log(`⏩ Song ${song.song_id} already in playlist, skipping`);
        continue;
      }

      // Insert the song using regular insert (not upsert)
      const { error: insertError } = await supabase
        .from("playlist_songs")
        .insert([song]);

      if (insertError) {
        console.log(
          `❌ Failed to add song ${song.song_id} to playlist:`,
          insertError.message
        );

        // If it's a duplicate error, just skip it
        if (insertError.code === "23505") {
          console.log(`⏩ Song ${song.song_id} was duplicate, skipping`);
        }
      } else {
        successCount++;
        // console.log(`✅ Added song: ${song.song_id}`);
      }
    } catch (error) {
      console.error(`❌ Error adding song ${song.song_id}:`, error);
    }
  }

  // console.log(
  //   `✅ Successfully added ${successCount}/${uniqueSongs.length} songs to playlist`
  // );
  return successCount;
};
