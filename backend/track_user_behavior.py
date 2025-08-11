# track_user_behavior.py
import requests
import os
import json
import time
import base64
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

def refresh_spotify_access_token(spotify_refresh_token):
    """Refresh the Spotify access token using the refresh token."""
    print(f"🔄 Attempting to refresh token...")
    print(f"🔑 Input token: {spotify_refresh_token[:30] if spotify_refresh_token else 'NONE'}...")
    print(f"🔑 CLIENT_ID: {SPOTIFY_CLIENT_ID[:10] if SPOTIFY_CLIENT_ID else 'MISSING'}...")
    print(f"🔑 CLIENT_SECRET: {'Present' if SPOTIFY_CLIENT_SECRET else 'MISSING'}")
    
    if not spotify_refresh_token or spotify_refresh_token.startswith('MANUAL_'):
        print("❌ Invalid refresh token format")
        return None
    
    url = "https://accounts.spotify.com/api/token"
    
    # Try the OLD METHOD FIRST (which worked for you)
    print("🔄 Attempting standard token refresh with client_secret...")
    data_standard = {
        "grant_type": "refresh_token",
        "refresh_token": spotify_refresh_token,
        "client_id": SPOTIFY_CLIENT_ID,
        "client_secret": SPOTIFY_CLIENT_SECRET  # ← ADD THIS BACK
    }
    
    print(f"📤 Standard Request data: {data_standard}")
    
    response = requests.post(url, data=data_standard)
    
    print(f"📥 Standard Response status: {response.status_code}")
    print(f"📥 Standard Response: {response.text[:200]}...")
    
    if response.status_code == 200:
        access_token = response.json().get("access_token")
        print("✅ Successfully refreshed Spotify token (standard flow).")
        print(f"🔑 New access token: {access_token[:30] if access_token else 'NONE'}...")
        return access_token
    
    # If standard method fails, try PKCE (without client_secret)
    print(f"⚠️ Standard refresh failed ({response.status_code}), trying PKCE...")
    data_pkce = {
        "grant_type": "refresh_token",
        "refresh_token": spotify_refresh_token,
        "client_id": SPOTIFY_CLIENT_ID,
    }
    
    print(f"📤 PKCE Request data: {data_pkce}")
    
    response = requests.post(url, data=data_pkce)
    
    print(f"📥 PKCE Response status: {response.status_code}")
    print(f"📥 PKCE Response: {response.text[:200]}...")
    
    if response.status_code == 200:
        access_token = response.json().get("access_token")
        print("✅ Successfully refreshed Spotify token (PKCE flow).")
        print(f"🔑 New access token: {access_token[:30] if access_token else 'NONE'}...")
        return access_token
    
    # If both fail, try Basic Auth method
    print(f"⚠️ PKCE refresh also failed ({response.status_code}), trying Basic Auth...")
    auth_header = base64.b64encode(f"{SPOTIFY_CLIENT_ID}:{SPOTIFY_CLIENT_SECRET}".encode()).decode()
    headers = {
        "Authorization": f"Basic {auth_header}",
        "Content-Type": "application/x-www-form-urlencoded"
    }
    data_basic = {
        "grant_type": "refresh_token",
        "refresh_token": spotify_refresh_token
    }
    
    response = requests.post(url, headers=headers, data=data_basic)
    
    print(f"📥 Basic Auth Response status: {response.status_code}")
    print(f"📥 Basic Auth Response: {response.text[:200]}...")
    
    if response.status_code == 200:
        access_token = response.json().get("access_token")
        print("✅ Successfully refreshed Spotify token (Basic Auth).")
        print(f"🔑 New access token: {access_token[:30] if access_token else 'NONE'}...")
        return access_token
    
    print(f"❌ All refresh methods failed: {response.status_code} - {response.text}")
    return None

def get_currently_playing(spotify_refresh_token):
    """Fetch the currently playing track from the Spotify API."""
    print(f"🎵 Getting currently playing for token: {spotify_refresh_token[:30] if spotify_refresh_token else 'NONE'}...")
    
    # Get a fresh token for THIS specific user
    access_token = refresh_spotify_access_token(spotify_refresh_token)
    
    if not access_token:
        print("❌ Could not get access token")
        return None
    
    headers = {"Authorization": f"Bearer {access_token}"}
    print(f"🔑 Using access token: {access_token[:30]}...")
    
    response = requests.get(SPOTIFY_CURRENTLY_PLAYING_URL, headers=headers)
    
    print(f"📥 Spotify API response status: {response.status_code}")

    if response.status_code == 401:
        print("🔄 Token expired during request. Refreshing again...")
        access_token = refresh_spotify_access_token(spotify_refresh_token)
        if not access_token:
            return None
        headers = {"Authorization": f"Bearer {access_token}"}
        response = requests.get(SPOTIFY_CURRENTLY_PLAYING_URL, headers=headers)
        print(f"📥 Retry response status: {response.status_code}")

    if response.status_code == 204:
        # No content - nothing playing
        print("⏸️ No active playback")
        return None
    
    try:
        if response.status_code == 200:
            data = response.json()
            print(f"📊 Playback data: is_playing={data.get('is_playing')}, item={data.get('item', {}).get('name', 'NONE')}")
            
            if data.get("is_playing") and data.get("item"):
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
                print("⏸️ Player paused or no item")
                return None
        else:
            print(f"❌ Unexpected status code: {response.status_code}")
            print(f"❌ Response body: {response.text[:200]}...")
            return None
    except Exception as e:
        print(f"❌ Error parsing JSON response: {e}")
        print(f"❌ Response body: {response.text[:200]}...")
        return None


def insert_song(user_id, song_id, song_name, artist, stored_timestamp):
    """Insert a new song into Supabase if it doesn't already exist.
    Also fetches and adds context from user_locations (replacing trigger functionality)."""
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
    
    # NEW: Get the most recent location context for this user (replacing trigger logic)
    location_context = supabase_client.table("user_locations") \
        .select("location_category, weather_category, time_of_day_category, day_of_week_category") \
        .eq("user_id", user_id) \
        .lte("timestamp", stored_timestamp) \
        .order("timestamp", {"ascending": False}) \
        .limit(1) \
        .execute()
    
    # Prepare context data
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
            **context_data  # Add context fields from user_locations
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
            
            # NEW: If played, insert into songs table (replacing trigger logic)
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
