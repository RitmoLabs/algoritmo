import os
import requests
import time
from datetime import datetime, timedelta
from dotenv import load_dotenv
from supabase import create_client, Client
from typing import List, Dict

# --- SETUP ---
load_dotenv()

SUPABASE_URL = os.getenv("SUPABASE_URL")
SUPABASE_KEY = os.getenv("SUPABASE_KEY")
SPOTIFY_CLIENT_ID = os.getenv("SPOTIFY_CLIENT_ID")
SPOTIFY_CLIENT_SECRET = os.getenv("SPOTIFY_CLIENT_SECRET")

supabase: Client = create_client(SUPABASE_URL, SUPABASE_KEY)

# --- Spotify token via Client Credentials ---
def get_spotify_token() -> str:
    auth_url = "https://accounts.spotify.com/api/token"
    response = requests.post(
        auth_url,
        data={"grant_type": "client_credentials"},
        auth=(SPOTIFY_CLIENT_ID, SPOTIFY_CLIENT_SECRET)
    )
    response.raise_for_status()
    return response.json().get("access_token")

# --- Get playlists to update (only exported ones) ---
def get_exported_playlists_to_update() -> List[Dict]:
    """Get playlists that users have exported to Spotify - these are worth updating"""
    res = (
        supabase
        .table("personalized_playlists")
        .select("playlist_id, user_id, location_category, weather_category, time_of_day_category, day_of_week_category, spotify_playlist_id")
        .eq("created_on_spotify", True)
        .execute()
    )
    playlists = res.data or []
    print(f"📀 Found {len(playlists)} exported playlists to update")
    return playlists

# --- Context-weighted top songs ---
def get_top_songs_for_context(supabase_client, user_id, context, limit=30):
    """Get top-weighted songs for this specific context"""
    cols = [
        "song_id", "song_name", "artist",
        # day weights
        "m_weight", "t_weight", "w_weight", "r_weight", "f_weight", "s_weight", "u_weight",
        # weather weights
        "nice_weight", "gloomy_weight", "cold_weight",
        # time weights  
        "morning_weight", "afternoon_weight", "night_weight",
        # location weights
        "home_weight", "gym_weight", "commute_weight", "work_weight", 
        "school_weight", "cafe_weight", "library_weight", "other_weight"
    ]
    
    res = (
        supabase_client
        .table("songs")
        .select(", ".join(cols))
        .eq("user_id", user_id)
        .execute()
    )
    songs = res.data or []

    # Weight mapping
    location_map = {
        "home": "home_weight", "gym": "gym_weight", "commute": "commute_weight",
        "work": "work_weight", "school": "school_weight", "cafe": "cafe_weight",
        "library": "library_weight", "other": "other_weight"
    }
    weather_map = {"nice": "nice_weight", "gloomy": "gloomy_weight", "cold": "cold_weight"}
    time_map = {"morning": "morning_weight", "afternoon": "afternoon_weight", "night": "night_weight"}
    day_map = {1: "m_weight", 2: "t_weight", 3: "w_weight", 4: "r_weight", 5: "f_weight", 6: "s_weight", 0: "u_weight"}

    # Extract context
    loc = context["location_category"].lower()
    wthr = context["weather_category"].lower()
    tod = context["time_of_day_category"].lower()
    dow_idx = int(context["day_of_week_category"])

    # Get relevant weight keys
    weight_keys = [
        location_map.get(loc),
        weather_map.get(wthr),
        time_map.get(tod),
        day_map.get(dow_idx)
    ]
    weight_keys = [k for k in weight_keys if k]

    # Calculate context scores
    for song in songs:
        weights = [song.get(key, 0) for key in weight_keys]
        song["context_score"] = sum(weights)
        song["context_match_count"] = sum(1 for w in weights if w > 0)

    # Sort by context score (highest first)
    songs.sort(key=lambda s: (s["context_score"], s["context_match_count"]), reverse=True)
    
    return songs[:limit]

# --- Get Spotify recommendations ---
def get_spotify_recommendations(seed_tracks: List[str], token: str, limit: int = 10) -> List[Dict]:
    """Get recommendations from Spotify based on seed tracks"""
    if not seed_tracks:
        return []
    
    # Spotify API allows max 5 seed tracks
    seeds = seed_tracks[:5]
    
    headers = {"Authorization": f"Bearer {token}"}
    params = {
        "seed_tracks": ",".join(seeds),
        "limit": limit,
        "market": "US"
    }
    
    try:
        response = requests.get(
            "https://api.spotify.com/v1/recommendations",
            headers=headers,
            params=params
        )
        response.raise_for_status()
        
        recommendations = []
        for track in response.json().get("tracks", []):
            recommendations.append({
                "song_id": track["id"],
                "song_name": track["name"],
                "artist": ", ".join([artist["name"] for artist in track["artists"]])
            })
        
        return recommendations
        
    except Exception as e:
        print(f"❌ Error getting Spotify recommendations: {e}")
        return []

# --- Update playlist with ambient logic ---
def update_playlist_ambient(playlist: Dict, spotify_token: str):
    """Update a single playlist with ambient curation logic"""
    playlist_id = playlist["playlist_id"]
    user_id = playlist["user_id"]
    
    print(f"\n🎵 Updating playlist {playlist_id[:8]}... for user {user_id[:8]}...")
    
    # 1) Get current playlist songs
    current_songs_res = (
        supabase
        .table("playlist_songs")
        .select("song_id, rank, source")
        .eq("playlist_id", playlist_id)
        .eq("user_id", user_id)
        .order("rank")
        .execute()
    )
    current_songs = current_songs_res.data or []
    current_song_ids = {song["song_id"] for song in current_songs}
    
    print(f"📊 Current playlist has {len(current_songs)} songs")
    
    # 2) Get top-weighted songs for this context
    top_context_songs = get_top_songs_for_context(supabase, user_id, playlist, limit=25)
    print(f"🎯 Found {len(top_context_songs)} top context songs")
    
    # 3) Get Spotify recommendations based on current high-weight songs
    seed_tracks = [song["song_id"] for song in top_context_songs[:5]]
    spotify_recs = get_spotify_recommendations(seed_tracks, spotify_token, limit=10)
    print(f"🎼 Got {len(spotify_recs)} Spotify recommendations")
    
    # 4) Combine and prioritize new songs
    new_candidates = []
    
    # Add top context songs not already in playlist
    for song in top_context_songs:
        if song["song_id"] not in current_song_ids:
            new_candidates.append({
                "song_id": song["song_id"],
                "song_name": song["song_name"],
                "artist": song["artist"],
                "source": "context_weighted",
                "priority": song["context_score"]
            })
    
    # Add Spotify recommendations
    for song in spotify_recs:
        if song["song_id"] not in current_song_ids:
            new_candidates.append({
                "song_id": song["song_id"],
                "song_name": song["song_name"],
                "artist": song["artist"],
                "source": "spotify_recommendation",
                "priority": 1.0  # Lower priority than context-weighted
            })
    
    # Sort candidates by priority
    new_candidates.sort(key=lambda x: x["priority"], reverse=True)
    
    if not new_candidates:
        print("ℹ️ No new songs to add to this playlist")
        return
    
    # 5) Calculate how many songs to add/remove to maintain 30 songs
    TARGET_SIZE = 30
    current_count = len(current_songs)
    
    if current_count >= TARGET_SIZE:
        # Need to remove some songs first
        songs_to_remove = current_count - TARGET_SIZE + min(len(new_candidates), 5)
        
        # Remove lowest-ranked songs (highest rank numbers)
        songs_to_remove_list = sorted(current_songs, key=lambda x: x["rank"], reverse=True)[:songs_to_remove]
        
        for song in songs_to_remove_list:
            supabase.table("playlist_songs").delete().eq("playlist_id", playlist_id).eq("song_id", song["song_id"]).eq("user_id", user_id).execute()
        
        print(f"🗑️ Removed {len(songs_to_remove_list)} songs to make room")
        current_count -= len(songs_to_remove_list)
    
    # 6) Add new songs
    songs_to_add = min(len(new_candidates), TARGET_SIZE - current_count)
    
    if songs_to_add > 0:
        context_str = f"{playlist['weather_category']} {playlist['day_of_week_category']} {playlist['time_of_day_category']} {playlist['location_category']}"
        
        # Upsert new songs into songs table first
        songs_to_upsert = []
        for candidate in new_candidates[:songs_to_add]:
            songs_to_upsert.append({
                "song_id": candidate["song_id"],
                "song_name": candidate["song_name"],
                "artist": candidate["artist"],
                "user_id": user_id,
                # Initialize weights to 0
                "m_weight": 0.0, "t_weight": 0.0, "w_weight": 0.0, "r_weight": 0.0,
                "f_weight": 0.0, "s_weight": 0.0, "u_weight": 0.0,
                "nice_weight": 0.0, "gloomy_weight": 0.0, "cold_weight": 0.0,
                "home_weight": 0.0, "gym_weight": 0.0, "commute_weight": 0.0,
                "morning_weight": 0.0, "afternoon_weight": 0.0, "night_weight": 0.0,
                "work_weight": 0.0, "school_weight": 0.0, "cafe_weight": 0.0,
                "library_weight": 0.0, "other_weight": 0.0
            })
        
        if songs_to_upsert:
            supabase.table("songs").upsert(songs_to_upsert, on_conflict="song_id,user_id").execute()
        
        # Add to playlist_songs
        playlist_entries = []
        for idx, candidate in enumerate(new_candidates[:songs_to_add]):
            playlist_entries.append({
                "playlist_id": playlist_id,
                "user_id": user_id,
                "song_id": candidate["song_id"],
                "rank": current_count + idx + 1,
                "context_snapshot": context_str,
                "source": candidate["source"]
            })
        
        supabase.table("playlist_songs").upsert(playlist_entries).execute()
        print(f"➕ Added {len(playlist_entries)} new songs")
    
    # 7) Update playlist metadata
    supabase.table("personalized_playlists").update({
        "last_updated": datetime.utcnow().isoformat()
    }).eq("playlist_id", playlist_id).eq("user_id", user_id).execute()
    
    print(f"✅ Updated playlist {playlist_id[:8]}...")

# --- MAIN BATCH JOB ---
if __name__ == "__main__":
    print("🌙 Starting RITMO Ambient Playlist Updates")
    
    spotify_token = get_spotify_token()
    exported_playlists = get_exported_playlists_to_update()
    
    if not exported_playlists:
        print("ℹ️ No exported playlists to update")
        exit(0)
    
    for playlist in exported_playlists:
        try:
            update_playlist_ambient(playlist, spotify_token)
            # Small delay to avoid rate limits
            time.sleep(1)
        except Exception as e:
            print(f"❌ Error updating playlist {playlist['playlist_id']}: {e}")
            continue
    
    print(f"\n🎉 Completed updating {len(exported_playlists)} playlists")