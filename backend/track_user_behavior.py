# track_user_behavior.py - REVISED TO HANDLE TOKEN ROTATION
import requests
import os
import json
import time
from datetime import datetime, timezone, timedelta
from dotenv import load_dotenv
from supabase import create_client

# Load environment variables
load_dotenv()

# API Keys & Config
SPOTIFY_CURRENTLY_PLAYING_URL = "https://api.spotify.com/v1/me/player"
SPOTIFY_CLIENT_ID = os.getenv("SPOTIFY_CLIENT_ID")
SPOTIFY_CLIENT_SECRET = os.getenv("SPOTIFY_CLIENT_SECRET")
SUPABASE_URL = os.getenv("SUPABASE_URL")
SUPABASE_KEY = os.getenv("SUPABASE_KEY")

# Initialize Supabase client
supabase_client = create_client(SUPABASE_URL, SUPABASE_KEY)

# --- START OF CHANGES ---

def refresh_spotify_access_token(spotify_refresh_token):
    """
    Refreshes the Spotify access token.
    Returns a dictionary with the new access_token and potentially a new refresh_token.
    """
    print(f"🔄 Attempting to refresh token...")
    
    url = "https://accounts.spotify.com/api/token"
    data = {
        "grant_type": "refresh_token",
        "refresh_token": spotify_refresh_token,
        "client_id": SPOTIFY_CLIENT_ID,
        "client_secret": SPOTIFY_CLIENT_SECRET
    }
    
    response = requests.post(url, data=data)
    
    if response.status_code == 200:
        tokens = response.json()
        access_token = tokens.get("access_token")
        # Spotify may or may not return a new refresh token. We must check for it.
        new_refresh_token = tokens.get("refresh_token")
        print("✅ Successfully refreshed Spotify token.")
        return {
            "access_token": access_token,
            "new_refresh_token": new_refresh_token 
        }
    else:
        print(f"❌ Token refresh failed: {response.status_code} - {response.text}")
        return None

def get_currently_playing(user_id, spotify_refresh_token):
    """
    Fetch the currently playing track. Now accepts user_id to update the token if it rotates.
    """
    print(f"🎵 Getting currently playing for user {user_id[:8]}...")
    
    # Get a fresh token for THIS specific user
    token_info = refresh_spotify_access_token(spotify_refresh_token)
    
    if not token_info or not token_info.get("access_token"):
        print("❌ Could not get access token")
        return None
        
    access_token = token_info["access_token"]
    
    # If Spotify issued a new refresh token, we MUST save it to the database immediately.
    if token_info.get("new_refresh_token"):
        new_token = token_info["new_refresh_token"]
        print(f"🔄 New refresh token received. Updating database for user {user_id[:8]}...")
        supabase_client.table("active_listeners").update({
            "spotify_refresh_token": new_token
        }).eq("user_id", user_id).execute()
        # Use the newest token for the rest of this function's life
        spotify_refresh_token = new_token
    
    headers = {"Authorization": f"Bearer {access_token}"}
    response = requests.get(SPOTIFY_CURRENTLY_PLAYING_URL, headers=headers)

    # The rest of the function remains the same...
    if response.status_code == 204:
        print("⏸️ No active playback")
        return None
    
    try:
        if response.status_code == 200:
            data = response.json()
            if data.get("is_playing") and data.get("item"):
                track_info = {
                    "song_id": data["item"]["id"],
                    "song_name": data["item"]["name"],
                    "artist": ", ".join([a["name"] for a in data["item"]["artists"]]),
                    "progress_ms": data["progress_ms"],
                    "duration_ms": data["item"]["duration_ms"],
                    "timestamp": datetime.now(timezone.utc).isoformat(),
                    "is_playing": data["is_playing"]
                }
                print(f"🎵 Found playing: {track_info['song_name']} by {track_info['artist']}")
                return track_info
            else:
                print("⏸️ Player paused or no item")
                return None
        else:
            print(f"❌ Unexpected status code: {response.status_code}")
            return None
    except Exception as e:
        print(f"❌ Error parsing JSON response: {e}")
        return None

# --- END OF CHANGES ---
# The functions below this line do not need to change, but we need to update
# one function call inside track_user_behavior.

def insert_song(user_id, song_id, song_name, artist, stored_timestamp):
    """Insert a new song into Supabase if it doesn't already exist."""
    print(f"🔍 Checking if {song_name} exists at {stored_timestamp}...")
    
    existing_entry = supabase_client.table("spotify_listening_history") \
        .select("timestamp") \
        .eq("user_id", user_id) \
        .eq("song_id", song_id) \
        .eq("timestamp", stored_timestamp) \
        .execute()
    
    if existing_entry.data:
        print(f"⏭️ Skipping {song_name}, already exists.")
        return
    
    location_context = supabase_client.table("user_locations") \
        .select("location_category, weather_category, time_of_day_category, day_of_week_category") \
        .eq("user_id", user_id) \
        .lte("timestamp", stored_timestamp) \
        .order("timestamp", desc=True) \
        .limit(1) \
        .execute()
    
    context_data = {}
    if location_context.data:
        context_data = {
            "location_category": location_context.data[0].get("location_category"),
            "weather_category": location_context.data[0].get("weather_category"),
            "time_of_day_category": location_context.data[0].get("time_of_day_category"),
            "day_of_week_category": location_context.data[0].get("day_of_week_category")
        }
        print(f"📍 Found context: {context_data}")
    else:
        print(f"⚠️ No context found for {user_id}")
    
    print(f"🆕 Inserting {song_name} into listening history.")
    
    try:
        response = supabase_client.table("spotify_listening_history").insert({
            "user_id": user_id,
            "timestamp": stored_timestamp,
            "song_id": song_id,
            "song_name": song_name,
            "artist": artist,
            "skipped": None,
            "replayed": None,
            "duration_listened": None,
            "played": None,
            **context_data
        }).execute()
        
        if response.data:
            print(f"✅ Successfully inserted {song_name}.")
        else:
            print(f"❌ Failed to insert {song_name}")
    except Exception as e:
        print(f"❌ Exception inserting song: {e}")


def update_previous_song(user_id, song_id, song_name, stored_timestamp, progress_ms, duration_ms, total_listened, replay_detected=False):
    """Finalize and update the previous song's session."""
    listened_percentage = (progress_ms / duration_ms) * 100 if duration_ms else 0
    skipped = listened_percentage < 50
    replayed = replay_detected or (total_listened > duration_ms)
    played = not skipped or replayed
    
    if skipped and not replayed:
        played = False
    
    print(f"📊 Finalizing {song_name}: Skipped={skipped}, Played={played}, Replayed={replayed}, Listened={total_listened}ms")
    
    try:
        response = supabase_client.table("spotify_listening_history").update({
            "skipped": skipped,
            "duration_listened": total_listened,
            "played": played,
            "replayed": replayed
        }).eq("user_id", user_id).eq("song_id", song_id).eq("timestamp", stored_timestamp).execute()
        
        if response.data:
            print(f"✅ Finalized {song_name}")
            if played:
                print(f"🎵 Song was played, inserting into songs table")
                try:
                    artist_name = response.data[0].get("artist", "Unknown") if response.data else "Unknown"
                    
                    songs_response = supabase_client.table("songs").upsert({
                        "song_id": song_id,
                        "user_id": user_id,
                        "song_name": song_name,
                        "artist": artist_name,
                        "m_weight": 0.0, "t_weight": 0.0, "w_weight": 0.0, "r_weight": 0.0,
                        "f_weight": 0.0, "s_weight": 0.0, "u_weight": 0.0,
                        "nice_weight": 0.0, "gloomy_weight": 0.0, "cold_weight": 0.0,
                        "home_weight": 0.0, "gym_weight": 0.0, "commute_weight": 0.0,
                        "morning_weight": 0.0, "afternoon_weight": 0.0, "night_weight": 0.0,
                        "work_weight": 0.0, "school_weight": 0.0, "library_weight": 0.0,
                        "other_weight": 0.0
                    }, on_conflict="song_id,user_id").execute()
                    
                    if songs_response.data:
                        print(f"✅ Added {song_name} to songs table")
                except Exception as e:
                    print(f"❌ Exception adding to songs table: {e}")
        else:
            print(f"❌ Failed to finalize {song_name}")
    except Exception as e:
        print(f"❌ Exception updating song: {e}")


def track_user_behavior(user_id, spotify_refresh_token):
    """Main loop for polling and logging behavior while music is playing."""
    
    print(f"🎵 Starting tracking for user {user_id}")
    
    previous_song_id = None
    previous_song_name = None
    previous_timestamp = None
    previous_progress_ms = 0
    previous_duration_ms = 0
    total_listened = 0
    
    consecutive_failures = 0
    max_failures = 3

    while consecutive_failures < max_failures:
        try:
            row = supabase_client.table("active_listeners") \
                .select("last_checked, is_listening, spotify_refresh_token") \
                .eq("user_id", user_id) \
                .single() \
                .execute()
            
            if not row.data or not row.data.get("is_listening"):
                print(f"🛑 User {user_id} marked as inactive in DB, stopping tracking.")
                break

            # Always use the latest token from the database for each loop iteration
            latest_refresh_token = row.data['spotify_refresh_token']
            
            # Get currently playing track
            # --- ONE MORE CHANGE: Pass user_id to this function call ---
            track_data = get_currently_playing(user_id, latest_refresh_token)
            
            if track_data:
                consecutive_failures = 0
                supabase_client.table("active_listeners").update({
                    "last_checked": datetime.now(timezone.utc).isoformat()
                }).eq("user_id", user_id).execute()
                
                sid = track_data["song_id"]
                name = track_data["song_name"]
                artist = track_data["artist"]
                prog = track_data["progress_ms"]
                dur = track_data["duration_ms"]
                ts = track_data["timestamp"]
                
                if previous_song_id == sid and prog < previous_progress_ms:
                    print(f"🔄 Detected replay of {name}")
                    update_previous_song(user_id, sid, name, previous_timestamp, 
                                       previous_progress_ms, previous_duration_ms, 
                                       total_listened, replay_detected=True)
                    total_listened = 0
                    previous_timestamp = ts
                    
                elif previous_song_id and previous_song_id != sid:
                    print(f"🔄 Song changed from {previous_song_name} to {name}")
                    update_previous_song(user_id, previous_song_id, previous_song_name, 
                                       previous_timestamp, previous_progress_ms, 
                                       previous_duration_ms, total_listened)
                    total_listened = 0
                    previous_timestamp = ts
                    
                elif not previous_song_id:
                    previous_timestamp = ts
                
                total_listened += 30000
                insert_song(user_id, sid, name, artist, previous_timestamp)
                
                previous_song_id = sid
                previous_song_name = name
                previous_progress_ms = prog
                previous_duration_ms = dur
                
                print(f"🎵 Tracking: {name} by {artist} ({prog/1000:.0f}s/{dur/1000:.0f}s)")
                
            else:
                print(f"🚫 No song currently playing for {user_id}")
                consecutive_failures += 1
                supabase_client.table("active_listeners").update({
                    "last_checked": datetime.now(timezone.utc).isoformat()
                }).eq("user_id", user_id).execute()
            
        except Exception as e:
            print(f"❌ Error in tracking loop: {e}")
            consecutive_failures += 1
        
        print(f"💤 Waiting 30 seconds before next check...")
        time.sleep(30)
    
    if previous_song_id:
        print(f"🏁 Final update for {previous_song_name}")
        update_previous_song(user_id, previous_song_id, previous_song_name, 
                           previous_timestamp, previous_progress_ms, 
                           previous_duration_ms, total_listened)
    
    # When tracking stops (e.g., 3 failures), mark the user as inactive.
    print(f"🛑 Stopped tracking for user {user_id}. Marking as inactive.")
    supabase_client.table("active_listeners").update({"is_listening": False}).eq("user_id", user_id).execute()