# track_user_behavior.py - COMPLETE FILE with timezone and backend refresh fixes
import requests
import os
import json
import time
import pytz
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
API_BASE_URL = "https://ritmo-api.onrender.com"  # Your Render backend

# Initialize Supabase client
supabase_client = create_client(SUPABASE_URL, SUPABASE_KEY)

def get_user_timezone(user_id):
    """Get user's timezone from database"""
    try:
        result = supabase_client.table("users").select("timezone").eq("id", user_id).single().execute()
        return result.data.get("timezone", "UTC") if result.data else "UTC"
    except:
        return "UTC"

def refresh_spotify_access_token(spotify_refresh_token):
    """Refresh the Spotify access token using backend API endpoint.
    This ensures client_secret stays secure on the server.
    """
    try:
        print("🔄 Refreshing token via backend API...")
        
        response = requests.post(
            f"{API_BASE_URL}/api/spotify/refresh-token",
            json={"refresh_token": spotify_refresh_token},
            headers={"Content-Type": "application/json"}
        )
        
        if response.status_code == 200:
            data = response.json()
            print("✅ Token refreshed successfully via backend")
            return data.get("access_token")
        else:
            print(f"❌ Backend refresh failed: {response.status_code} - {response.text}")
            return None
            
    except Exception as e:
        print(f"❌ Error calling backend refresh endpoint: {e}")
        return None


def get_currently_playing(spotify_refresh_token):
    """Fetch the currently playing track from the Spotify API."""
    # Get a fresh token for THIS specific user
    access_token = refresh_spotify_access_token(spotify_refresh_token)
    
    if not access_token:
        return None
        
    headers = {"Authorization": f"Bearer {access_token}"}
    response = requests.get(SPOTIFY_CURRENTLY_PLAYING_URL, headers=headers)

    if response.status_code == 401:
        print("🔄 Token expired during request. Refreshing again...")
        access_token = refresh_spotify_access_token(spotify_refresh_token)
        if not access_token:
            return None
        headers = {"Authorization": f"Bearer {access_token}"}
        response = requests.get(SPOTIFY_CURRENTLY_PLAYING_URL, headers=headers)

    if response.status_code == 204:
        # No content - nothing playing
        print("⏸️ No active playback")
        return None
    
    try:
        if response.status_code == 200:
            data = response.json()
            if data.get("is_playing"):
                return {
                    "song_id": data["item"]["id"],
                    "song_name": data["item"]["name"],
                    "artist": ", ".join([a["name"] for a in data["item"]["artists"]]),
                    "progress_ms": data["progress_ms"],
                    "duration_ms": data["item"]["duration_ms"],
                    "timestamp": datetime.now(timezone.utc).isoformat(),
                    "is_playing": data["is_playing"]
                }
            else:
                print("⏸️ Player paused")
                return None
        else:
            print(f"❌ Unexpected status code: {response.status_code}")
            return None
    except Exception as e:
        print(f"❌ Error parsing JSON response: {e}")
        return None


def insert_song(user_id, song_id, song_name, artist, stored_timestamp):
    """Insert a new song into Supabase if it doesn't already exist.
    Also fetches and adds context from user_locations with proper timezone handling."""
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
    
    # Get user's timezone
    user_tz_str = get_user_timezone(user_id)
    user_tz = pytz.timezone(user_tz_str)
    
    # Convert timestamp to user's timezone for context
    utc_dt = datetime.fromisoformat(stored_timestamp.replace('Z', '+00:00'))
    local_dt = utc_dt.astimezone(user_tz)
    
    # Calculate context based on USER'S LOCAL TIME
    hour = local_dt.hour
    python_weekday = local_dt.weekday()  # 0=Monday, 6=Sunday
    day_of_week = (python_weekday + 1) % 7  # Convert to 0=Sunday, 6=Saturday

    print(f"🕐 User timezone: {user_tz_str}, Local time: {hour}:00, Day: {day_of_week} (0=Sun)")
    
    time_of_day_category = (
        "morning" if 4 <= hour < 11 else
        "afternoon" if 11 <= hour < 18 else
        "night"
    )
    
    print(f"🕐 User timezone: {user_tz_str}, Local time: {hour}:00, Day: {day_of_week}")
    
    # Get the most recent location context for this user
    location_context = supabase_client.table("user_locations") \
        .select("location_category, weather_category") \
        .eq("user_id", user_id) \
        .lte("timestamp", stored_timestamp) \
        .order("timestamp", desc=True) \
        .limit(1) \
        .execute()
    
    # Prepare context data with LOCAL time calculations
    context_data = {}
    if location_context.data:
        context_data = {
            "location_category": location_context.data[0].get("location_category"),
            "weather_category": location_context.data[0].get("weather_category"),
            "time_of_day_category": time_of_day_category,  # From user's local time
            "day_of_week_category": day_of_week  # From user's local time
        }
        print(f"📍 Found context with local time: {context_data}")
    else:
        # No location context, but still set time context
        context_data = {
            "time_of_day_category": time_of_day_category,
            "day_of_week_category": day_of_week
        }
        print(f"⚠️ No location context found, using time only: {context_data}")
    
    print(f"🆕 Inserting {song_name} into listening history.")
    
    try:
        response = supabase_client.table("spotify_listening_history").insert({
            "user_id": user_id,
            "timestamp": stored_timestamp,  # Keep UTC timestamp for sorting
            "song_id": song_id,
            "song_name": song_name,
            "artist": artist,
            "skipped": None,
            "replayed": None,
            "duration_listened": None,
            "played": None,
            **context_data  # Add context fields with LOCAL time categories
        }).execute()
        
        if response.data:
            print(f"✅ Successfully inserted {song_name}.")
        else:
            print(f"❌ Failed to insert {song_name}")
    except Exception as e:
        print(f"❌ Exception inserting song: {e}")


def update_previous_song(user_id, song_id, song_name, stored_timestamp, progress_ms, duration_ms, total_listened, replay_detected=False):
    """Finalize and update the previous song's session before switching to a new one.
    Also inserts into songs table if played (replacing trigger functionality)."""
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
            
            # If played, insert into songs table (replacing trigger logic)
            if played:
                print(f"🎵 Song was played, inserting into songs table")
                try:
                    # Get the artist from the response data
                    artist_name = response.data[0].get("artist", "Unknown") if response.data else "Unknown"
                    
                    songs_response = supabase_client.table("songs").upsert({
                        "song_id": song_id,
                        "user_id": user_id,
                        "song_name": song_name,
                        "artist": artist_name,
                        # Initialize all weight fields to 0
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
    print(f"🔑 Token preview: {spotify_refresh_token[:20]}...")
    
    # Get user's timezone once at the start
    user_timezone = get_user_timezone(user_id)
    print(f"🕐 User timezone: {user_timezone}")
    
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
            # Check if user is still active
            row = supabase_client.table("active_listeners") \
                .select("last_checked, is_listening") \
                .eq("user_id", user_id) \
                .single() \
                .execute()
            
            if not row.data or not row.data.get("is_listening"):
                print(f"🛑 User {user_id} marked as inactive, stopping tracking")
                break
            
            # Check for inactivity timeout (10 minutes)
            lc = row.data.get("last_checked")
            if lc:
                if isinstance(lc, str):
                    lc = datetime.fromisoformat(lc.replace("Z", "+00:00"))
                if datetime.now(timezone.utc) - lc > timedelta(minutes=10):
                    print(f"⏱️ User {user_id} inactive for >10min, marking as inactive")
                    supabase_client.table("active_listeners").update({
                        "is_listening": False
                    }).eq("user_id", user_id).execute()
                    break
            
            # Get currently playing track
            track_data = get_currently_playing(spotify_refresh_token)
            
            if track_data:
                consecutive_failures = 0  # Reset failure counter on success
                
                # Update last_checked timestamp
                supabase_client.table("active_listeners").update({
                    "last_checked": datetime.now(timezone.utc).isoformat()
                }).eq("user_id", user_id).execute()
                
                sid = track_data["song_id"]
                name = track_data["song_name"]
                artist = track_data["artist"]
                prog = track_data["progress_ms"]
                dur = track_data["duration_ms"]
                ts = track_data["timestamp"]
                
                # Check for replay (same song, progress went backward)
                if previous_song_id == sid and prog < previous_progress_ms:
                    print(f"🔄 Detected replay of {name}")
                    update_previous_song(user_id, sid, name, previous_timestamp, 
                                       previous_progress_ms, previous_duration_ms, 
                                       total_listened, replay_detected=True)
                    total_listened = 0
                    previous_timestamp = ts
                    
                # Check for song change
                elif previous_song_id and previous_song_id != sid:
                    print(f"🔄 Song changed from {previous_song_name} to {name}")
                    update_previous_song(user_id, previous_song_id, previous_song_name, 
                                       previous_timestamp, previous_progress_ms, 
                                       previous_duration_ms, total_listened)
                    total_listened = 0
                    previous_timestamp = ts
                    
                # First song or continuing same song
                elif not previous_song_id:
                    previous_timestamp = ts
                
                # Accumulate listening time (30 seconds per check)
                total_listened += 30000
                
                # Insert or update the song
                insert_song(user_id, sid, name, artist, previous_timestamp)
                
                # Update previous state
                previous_song_id = sid
                previous_song_name = name
                previous_progress_ms = prog
                previous_duration_ms = dur
                
                print(f"🎵 Tracking: {name} by {artist} ({prog/1000:.0f}s/{dur/1000:.0f}s)")
                
            else:
                print(f"🚫 No song currently playing for {user_id}")
                consecutive_failures += 1
                
                # Still update last_checked even when nothing is playing
                supabase_client.table("active_listeners").update({
                    "last_checked": datetime.now(timezone.utc).isoformat()
                }).eq("user_id", user_id).execute()
            
        except Exception as e:
            print(f"❌ Error in tracking loop: {e}")
            consecutive_failures += 1
        
        # Wait 30 seconds before next check
        time.sleep(30)
    
    # Final update if we have a previous song
    if previous_song_id:
        print(f"🏁 Final update for {previous_song_name}")
        update_previous_song(user_id, previous_song_id, previous_song_name, 
                           previous_timestamp, previous_progress_ms, 
                           previous_duration_ms, total_listened)
    
    print(f"🛑 Stopped tracking for user {user_id}")