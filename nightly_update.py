import os
import requests
import time
import base64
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

supabase: Client = create_client(SUPABASE_URL, os.getenv("SUPABASE_SERVICE_ROLE_KEY"))

# --- Get user access token from refresh token ---
def get_user_access_token(user_id: str, refresh_token: str) -> tuple:
    """Get user's access token using their refresh token. Returns (access_token, new_refresh_token)"""
    
    if not refresh_token or refresh_token.startswith('MANUAL_') or refresh_token == 'PENDING_REFRESH_TOKEN':
        print(f"Invalid refresh token for user {user_id[:8]}")
        return None, None
    
    # Create auth header
    auth_str = f"{SPOTIFY_CLIENT_ID}:{SPOTIFY_CLIENT_SECRET}"
    auth_bytes = auth_str.encode("ascii")
    auth_b64 = base64.b64encode(auth_bytes).decode("ascii")
    
    headers = {
        "Authorization": f"Basic {auth_b64}",
        "Content-Type": "application/x-www-form-urlencoded"
    }
    
    data = {
        "grant_type": "refresh_token",
        "refresh_token": refresh_token
    }
    
    try:
        response = requests.post("https://accounts.spotify.com/api/token", headers=headers, data=data)
        
        if response.status_code != 200:
            print(f"Token refresh failed for user {user_id[:8]}: {response.status_code}")
            return None, None
        
        token_data = response.json()
        access_token = token_data.get('access_token')
        
        # If new refresh token provided, update database AND return it
        new_refresh_token = token_data.get('refresh_token')
        if new_refresh_token:
            supabase.table('active_listeners').update({
                'spotify_refresh_token': new_refresh_token
            }).eq('user_id', user_id).execute()
            print(f"Updated refresh token for user {user_id[:8]}")
            return access_token, new_refresh_token
        
        return access_token, None
        
    except Exception as e:
        print(f"Error refreshing token for user {user_id[:8]}: {e}")
        return None, None

# --- Get playlists to update with user refresh tokens ---
def get_exported_playlists_to_update() -> List[Dict]:
    """Get playlists that users have exported to Spotify with their refresh tokens"""
    res = (
        supabase
        .table("personalized_playlists")
        .select("playlist_id, user_id, location_category, weather_category, time_of_day_category, day_of_week_category, spotify_playlist_id")
        .eq("created_on_spotify", True)
        .neq("spotify_playlist_id", None)
        .execute()
    )
    playlists = res.data or []
    
    # Get refresh tokens for these users
    user_ids = list(set([p['user_id'] for p in playlists]))
    refresh_tokens = {}
    
    for user_id in user_ids:
        token_res = supabase.table('active_listeners').select('spotify_refresh_token').eq('user_id', user_id).single().execute()
        if token_res.data:
            refresh_tokens[user_id] = token_res.data['spotify_refresh_token']
    
    # Add refresh tokens to playlist data
    for playlist in playlists:
        playlist['refresh_token'] = refresh_tokens.get(playlist['user_id'])
    
    print(f"Found {len(playlists)} exported playlists to update")
    return playlists

# --- Context-weighted top songs ---
def get_top_songs_for_context(supabase_client, user_id, context, limit=30):
    """Get top-weighted songs for this specific context"""
    cols = [
        "song_id", "song_name", "artist",
        "m_weight", "t_weight", "w_weight", "r_weight", "f_weight", "s_weight", "u_weight",
        "nice_weight", "gloomy_weight", "cold_weight",
        "morning_weight", "afternoon_weight", "night_weight",
        "home_weight", "gym_weight", "commute_weight", "work_weight", 
        "school_weight", "cafe_weight", "library_weight", "other_weight"
    ]
    
    res = supabase_client.table("songs").select(", ".join(cols)).eq("user_id", user_id).execute()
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

# --- Update both database AND Spotify playlist ---
def update_playlist_ambient(playlist: Dict, user_refresh_tokens: Dict):
    """Update playlist in database AND sync changes to Spotify"""
    playlist_id = playlist["playlist_id"]
    user_id = playlist["user_id"]
    spotify_playlist_id = playlist["spotify_playlist_id"]
    refresh_token = user_refresh_tokens.get(user_id)
    
    print(f"\nUpdating playlist {playlist_id[:8]} for user {user_id[:8]}...")
    
    if not refresh_token:
        print(f"No refresh token for user {user_id[:8]}, skipping Spotify sync")
        return
    
    # Get user's access token (and potentially updated refresh token)
    access_token, new_refresh_token = get_user_access_token(user_id, refresh_token)
    if not access_token:
        print(f"Could not get access token for user {user_id[:8]}")
        return
    
    # Update the refresh token for this user if it rotated
    if new_refresh_token:
        user_refresh_tokens[user_id] = new_refresh_token
    
    # 1) Get current playlist songs from database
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
    
    print(f"Current playlist has {len(current_songs)} songs")
    
    # 2) Get top-weighted songs for this context
    top_context_songs = get_top_songs_for_context(supabase, user_id, playlist, limit=25)
    print(f"Found {len(top_context_songs)} top context songs")
    
    # 3) Find new candidates to add
    new_candidates = []
    for song in top_context_songs:
        if song["song_id"] not in current_song_ids:
            new_candidates.append({
                "song_id": song["song_id"],
                "song_name": song["song_name"],
                "artist": song["artist"],
                "source": "context_weighted",
                "priority": song["context_score"]
            })
    
    # Sort candidates by priority
    new_candidates.sort(key=lambda x: x["priority"], reverse=True)
    
    if not new_candidates:
        print("No new songs to add to this playlist")
        return
    
    # 4) Calculate how many songs to add/remove to maintain 30 songs
    TARGET_SIZE = 30
    current_count = len(current_songs)
    
    # Prepare final track list for Spotify
    final_tracks = []
    
    if current_count >= TARGET_SIZE:
        # Keep top-ranked songs, replace bottom ones
        songs_to_keep = min(TARGET_SIZE - len(new_candidates[:5]), current_count)
        kept_songs = sorted(current_songs, key=lambda x: x["rank"])[:songs_to_keep]
        final_tracks.extend([f"spotify:track:{song['song_id']}" for song in kept_songs])
        
        # Remove old songs from database
        songs_to_remove = current_count - songs_to_keep
        if songs_to_remove > 0:
            songs_to_remove_list = sorted(current_songs, key=lambda x: x["rank"], reverse=True)[:songs_to_remove]
            for song in songs_to_remove_list:
                supabase.table("playlist_songs").delete().eq("playlist_id", playlist_id).eq("song_id", song["song_id"]).eq("user_id", user_id).execute()
            print(f"Removed {len(songs_to_remove_list)} old songs from database")
    else:
        # Keep all current songs
        final_tracks.extend([f"spotify:track:{song['song_id']}" for song in current_songs])
    
    # 5) Add new songs
    songs_to_add = min(len(new_candidates), TARGET_SIZE - len(final_tracks))
    
    if songs_to_add > 0:
        context_str = f"{playlist['weather_category']} {playlist['day_of_week_category']} {playlist['time_of_day_category']} {playlist['location_category']}"
        
        # Add new tracks to Spotify list
        new_track_uris = []
        for candidate in new_candidates[:songs_to_add]:
            track_uri = f"spotify:track:{candidate['song_id']}"
            final_tracks.append(track_uri)
            new_track_uris.append(track_uri)
        
        # Upsert new songs into songs table
        songs_to_upsert = []
        for candidate in new_candidates[:songs_to_add]:
            songs_to_upsert.append({
                "song_id": candidate["song_id"],
                "song_name": candidate["song_name"],
                "artist": candidate["artist"],
                "user_id": user_id,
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
        
        # Add to playlist_songs in database
        playlist_entries = []
        current_max_rank = max([s["rank"] for s in current_songs]) if current_songs else 0
        
        for idx, candidate in enumerate(new_candidates[:songs_to_add]):
            playlist_entries.append({
                "playlist_id": playlist_id,
                "user_id": user_id,
                "song_id": candidate["song_id"],
                "rank": current_max_rank + idx + 1,
                "context_snapshot": context_str,
                "source": candidate["source"]
            })
        
        supabase.table("playlist_songs").upsert(playlist_entries).execute()
        print(f"Added {len(playlist_entries)} new songs to database")
    
    # 6) CRITICAL: Update the actual Spotify playlist
    try:
        headers = {"Authorization": f"Bearer {access_token}", "Content-Type": "application/json"}
        
        # Replace all tracks in the Spotify playlist
        replace_url = f"https://api.spotify.com/v1/playlists/{spotify_playlist_id}/tracks"
        replace_data = {"uris": final_tracks}
        
        replace_response = requests.put(replace_url, headers=headers, json=replace_data)
        
        if replace_response.status_code == 200 or replace_response.status_code == 201:
            print(f"Successfully updated Spotify playlist with {len(final_tracks)} tracks")
        else:
            print(f"Failed to update Spotify playlist: {replace_response.status_code} - {replace_response.text}")
            return
            
    except Exception as e:
        print(f"Error updating Spotify playlist: {e}")
        return
    
    # 7) Update playlist metadata in database
    supabase.table("personalized_playlists").update({
        "last_updated": datetime.utcnow().isoformat()
    }).eq("playlist_id", playlist_id).eq("user_id", user_id).execute()
    
    print(f"Successfully updated playlist {playlist_id[:8]} both in database and Spotify")

# --- MAIN BATCH JOB ---
if __name__ == "__main__":
    print("Starting RITMO Ambient Playlist Updates (Database + Spotify)")
    
    exported_playlists = get_exported_playlists_to_update()
    
    if not exported_playlists:
        print("No exported playlists to update")
        exit(0)
    
    # Track refresh tokens per user to handle rotation across multiple playlists
    user_refresh_tokens = {}
    for playlist in exported_playlists:
        user_id = playlist['user_id']
        if user_id not in user_refresh_tokens:
            user_refresh_tokens[user_id] = playlist['refresh_token']
    
    updated_count = 0
    
    for playlist in exported_playlists:
        try:
            update_playlist_ambient(playlist, user_refresh_tokens)
            updated_count += 1
            # Small delay to avoid rate limits
            time.sleep(2)
        except Exception as e:
            print(f"Error updating playlist {playlist['playlist_id']}: {e}")
            continue
    
    print(f"\nCompleted updating {updated_count} playlists in both database and Spotify")