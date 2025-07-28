    import requests
    import os
    import json
    import time
    from datetime import datetime, timezone
    from dotenv import load_dotenv
    from supabase import create_client

    # Load environment variables
    load_dotenv()

    # API Keys & Config
    SPOTIFY_CURRENTLY_PLAYING_URL = "https://api.spotify.com/v1/me/player"
    SPOTIFY_CLIENT_ID = os.getenv("SPOTIFY_CLIENT_ID")
    SPOTIFY_CLIENT_SECRET = os.getenv("SPOTIFY_CLIENT_SECRET")
    SPOTIFY_REFRESH_TOKEN = spotify_refresh_token
    SUPABASE_URL = os.getenv("SUPABASE_URL")
    SUPABASE_KEY = os.getenv("SUPABASE_KEY")

    # Initialize Supabase client
    supabase_client = create_client(SUPABASE_URL, SUPABASE_KEY)

    # Global Access Token
    SPOTIFY_ACCESS_TOKEN = None

    def refresh_spotify_access_token():
        """Refresh the Spotify access token using the refresh token."""
        global SPOTIFY_ACCESS_TOKEN
        url = "https://accounts.spotify.com/api/token"
        data = {
            "grant_type": "refresh_token",
            "refresh_token": SPOTIFY_REFRESH_TOKEN,
            "client_id": SPOTIFY_CLIENT_ID,
            "client_secret": SPOTIFY_CLIENT_SECRET
        }
        
        response = requests.post(url, data=data)
        if response.status_code == 200:
            SPOTIFY_ACCESS_TOKEN = response.json().get("access_token")
            print("✅ Successfully refreshed Spotify token.")
        else:
            print(f"❌ Failed to refresh token: {response.text}")

    # Get the initial access token
    refresh_spotify_access_token()

    def get_currently_playing():
        """Fetch the currently playing track from the Spotify API."""
        global SPOTIFY_ACCESS_TOKEN
        
        headers = {"Authorization": f"Bearer {SPOTIFY_ACCESS_TOKEN}"}
        response = requests.get(SPOTIFY_CURRENTLY_PLAYING_URL, headers=headers)

        # Refresh token if expired
        if response.status_code == 401:
            print("🔄 Token expired. Refreshing...")
            refresh_spotify_access_token()
            headers = {"Authorization": f"Bearer {SPOTIFY_ACCESS_TOKEN}"}
            response = requests.get(SPOTIFY_CURRENTLY_PLAYING_URL, headers=headers)

        try:
            data = response.json()
            if response.status_code == 200 and data.get("is_playing"):
                return {
                    "song_id": data["item"]["id"],
                    "song_name": data["item"]["name"],
                    "artist": data["item"]["artists"][0]["name"],
                    "progress_ms": data["progress_ms"],
                    "duration_ms": data["item"]["duration_ms"],
                    "timestamp": datetime.now(timezone.utc).isoformat(),
                    "is_playing": data["is_playing"]
                }
        except Exception as e:
            print(f"❌ Error parsing JSON response: {e}")
        
        return None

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
            print(f"⏭️ Skipping {song_name}, already exists at {stored_timestamp}.")
            return  

        print(f"🆕 Inserting {song_name} into listening history at {stored_timestamp}.")
        
        response = supabase_client.table("spotify_listening_history").insert({
            "user_id": user_id,
            "timestamp": stored_timestamp,
            "song_id": song_id,
            "song_name": song_name,
            "artist": artist,
            "skipped": None,
            "replayed": None,
            "duration_listened": None,
            "played": None
            }
        ).execute()
        
        if response.data:
            print(f"✅ Successfully inserted {song_name}.")

        # ✅ Update last_checked now that insert was successful
            supabase_client.table("active_listeners").update({
                "last_checked": datetime.utcnow().isoformat()
            }).eq("user_id", user_id).execute()
            print(f"🕒 Updated last_checked for {user_id}")
        else:
            print(f"❌ Failed to insert {song_name}: {response}")

    def update_previous_song(user_id, song_id, song_name, stored_timestamp, progress_ms, duration_ms, total_listened, replay_detected=False):
        """Finalize and update the previous song's session before switching to a new one."""
        listened_percentage = (progress_ms / duration_ms) * 100 if duration_ms else 0
        skipped = listened_percentage < 50
        # If a replay is detected, mark it as replayed
        if replay_detected:
            replayed = True
        else:
            replayed = total_listened > duration_ms
        played = not skipped or replayed

        if skipped:
            replayed = False
            played = False

        print(f"🔎 DEBUG: Updating user_id={user_id}, song_name={song_name}, stored_timestamp={stored_timestamp}")
        print(f"   🎵 Skipped: {skipped}, Played: {played}, Replayed: {replayed}, Total Listened: {total_listened}")

        response = supabase_client.table("spotify_listening_history").update({
            "skipped": skipped,
            "duration_listened": total_listened,
            "played": played,
            "replayed": replayed
        }).eq("user_id", user_id).eq("song_id", song_id).eq("timestamp", stored_timestamp).execute()

        if response.data:
            print(f"✅ Finalized listening behavior for {song_name} (Skipped: {skipped}, Played: {played}, Replayed: {replayed})")
        else:
            print(f"❌ Failed to finalize listening behavior: {response}")

    def track_user_behavior(user_id, spotify_refresh_token):
        """Main loop for polling and logging behavior while music is playing."""
        global SPOTIFY_ACCESS_TOKEN
        SPOTIFY_ACCESS_TOKEN = None  # Reset for new session
        refresh_spotify_access_token(spotify_refresh_token)
        
    print("🎵 Starting real-time Spotify tracking...")
    previous_song_id = None
    previous_song_name = None
    previous_timestamp = None
    previous_progress_ms = 0
    previous_duration_ms = 0
    total_listened = 0

    while True:
        status = (
            supabase_client
              .from_("active_listeners")
              .select("is_listening")
              .eq("user_id", user_id)
              .single()
              .execute()
        )
        if not status.data or not status.data.get("is_listening"):
            print(f"🛑 User {user_id} no longer active—stopping tracking.")
            break

        track_data = get_currently_playing()
        
        if track_data:
            supabase_client.table("active_listeners").update({
                "last_checked": datetime.utcnow().isoformat()
            }).eq("user_id", user_id).execute()

            song_id = track_data["song_id"]
            song_name = track_data["song_name"]
            artist = track_data["artist"]
            progress_ms = track_data["progress_ms"]
            duration_ms = track_data["duration_ms"]
            
            # Check if the same song is replayed
            if previous_song_id and previous_song_id == song_id and progress_ms < previous_progress_ms:
                print("🔄 Detected replay of the same song. Updating previous session...")
                update_previous_song(user_id, previous_song_id, previous_song_name, previous_timestamp, previous_progress_ms, previous_duration_ms, total_listened, replay_detected=True)
                # Reset total listened and assign a new timestamp for the new session
                total_listened = 0
                stored_timestamp = track_data["timestamp"]
            elif previous_song_id and previous_song_id != song_id:
                print("🔄 Updating previous song before switching...")
                update_previous_song(user_id, previous_song_id, previous_song_name, previous_timestamp, previous_progress_ms, previous_duration_ms, total_listened)
                stored_timestamp = track_data["timestamp"]
                total_listened = 0  
            else:
                # For the first time or continuing the same session without a reset
                stored_timestamp = previous_timestamp if previous_timestamp else track_data["timestamp"]
            
            total_listened += 30000  
            
            insert_song(user_id, song_id, song_name, artist, stored_timestamp)
            
            previous_song_id = song_id
            previous_song_name = song_name
            previous_timestamp = stored_timestamp
            previous_progress_ms = progress_ms
            previous_duration_ms = duration_ms
        else:
            print("🚫 No song currently playing.")
        
        time.sleep(30)