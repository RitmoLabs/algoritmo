import os
import uuid
import pytz
import openai
import requests
import random
from datetime import datetime, timedelta
import base64
from dateutil.parser import isoparse

def fetch_recent_spotify_songs(supabase_client, user_id):
    """Fetch user's recent Spotify songs and store as fallback."""
    
    # Check if we already have fallback songs
    existing = (
        supabase_client
        .from_("fallback_songs")
        .select("song_id")
        .eq("user_id", user_id)
        .limit(1)
        .execute()
    )
    if existing.data:
        print(f"✅ User {user_id} already has fallback songs.")
        return

    # Get user's refresh token from active_listeners table
    user_token_res = (
        supabase_client
        .from_("active_listeners")
        .select("spotify_refresh_token")
        .eq("user_id", user_id)
        .single()
        .execute()
    )
    
    if not user_token_res.data or not user_token_res.data.get("spotify_refresh_token"):
        print(f"❌ No refresh token found for user {user_id}")
        return

    refresh_token = user_token_res.data["spotify_refresh_token"]
    client_id = os.getenv("SPOTIFY_CLIENT_ID")
    client_secret = os.getenv("SPOTIFY_CLIENT_SECRET")

    print(f"🔑 [utils.py] Attempting to refresh token for user {user_id}")

    # --- START OF NEW, ROBUST REFRESH LOGIC ---
    token_url = "https://accounts.spotify.com/api/token"
    data = {
        "grant_type": "refresh_token",
        "refresh_token": refresh_token,
        "client_id": client_id,
        "client_secret": client_secret  # Use the more reliable client_secret flow
    }
    
    token_response = requests.post(token_url, data=data)
    
    if token_response.status_code != 200:
        print(f"❌ [utils.py] Token refresh failed: {token_response.status_code} - {token_response.text}")
        return

    token_data = token_response.json()
    access_token = token_data.get("access_token")
    new_refresh_token = token_data.get("refresh_token") # Check for a rotated token

    # If we got a new refresh token, SAVE IT IMMEDIATELY
    if new_refresh_token:
        print(f"🔄 [utils.py] New refresh token received. Updating database for user {user_id[:8]}...")
        supabase_client.table("active_listeners").update({
            "spotify_refresh_token": new_refresh_token
        }).eq("user_id", user_id).execute()
    # --- END OF NEW, ROBUST REFRESH LOGIC ---

    # Fetch recently played tracks
    url = "https://api.spotify.com/v1/me/player/recently-played?limit=50"
    headers = {"Authorization": f"Bearer {access_token}"}
    response = requests.get(url, headers=headers)
    
    if response.status_code != 200:
        print(f"❌ [utils.py] Spotify API error fetching history: {response.status_code} - {response.text}")
        return

    # The rest of your function logic for processing and inserting songs remains the same...
    tracks = response.json().get("items", [])
    rows = []

    for item in tracks:
        played_at = item.get("played_at")
        if not played_at:
            continue
        
        dt_utc = isoparse(played_at)
        
        tz_result = (
            supabase_client
            .from_("users")
            .select("timezone")
            .eq("id", user_id)
            .single()
            .execute()
        )
        user_tz_str = tz_result.data.get("timezone", "UTC") if tz_result.data else "UTC"
        user_tz = pytz.timezone(user_tz_str)
        
        dt_local = dt_utc.astimezone(user_tz)

        hour = dt_local.hour
        time_category = (
            "morning" if 4 <= hour < 11 else
            "afternoon" if 11 <= hour < 18 else
            "night"
        )

        song_data = {
            "user_id": user_id,
            "song_id": item["track"]["id"],
            "song_name": item["track"]["name"],
            "artist": ", ".join([a["name"] for a in item["track"]["artists"]]),
            "timestamp": dt_local.isoformat(),
            "time_of_day_category": time_category,
            "day_of_week_category": dt_local.weekday()
        }
        rows.append(song_data)

    if not rows:
        print("ℹ️ No recently played tracks found to use as fallback.")
        return

    existing_resp = (
        supabase_client
        .from_("fallback_songs")
        .select("song_id")
        .eq("user_id", user_id)
        .execute()
    )
    existing_ids = {r["song_id"] for r in existing_resp.data}
    new_rows = [r for r in rows if r["song_id"] not in existing_ids]

    if new_rows:
        supabase_client.from_("fallback_songs").insert(new_rows).execute()
        print(f"✅ Inserted {len(new_rows)} new fallback songs for user {user_id}")
        
        song_entries = [{
            "song_id": row["song_id"], "song_name": row["song_name"], "artist": row["artist"],
            "user_id": user_id, "m_weight": 0.0, "t_weight": 0.0, "w_weight": 0.0, "r_weight": 0.0,
            "f_weight": 0.0, "s_weight": 0.0, "u_weight": 0.0, "nice_weight": 0.0, "gloomy_weight": 0.0,
            "cold_weight": 0.0, "home_weight": 0.0, "gym_weight": 0.0, "commute_weight": 0.0,
            "morning_weight": 0.0, "afternoon_weight": 0.0, "night_weight": 0.0, "work_weight": 0.0,
            "school_weight": 0.0, "cafe_weight": 0.0, "library_weight": 0.0, "other_weight": 0.0
        } for row in new_rows]
        
        if song_entries:
            supabase_client.from_("songs").upsert(song_entries, on_conflict="song_id,user_id").execute()
            print(f"✅ Upserted {len(song_entries)} songs into songs table.")
    else:
        print("⚠️ No new unique fallback songs to insert.")

def get_current_context_snapshot(supabase_client, user_id):
    """Get user's current context from latest location"""
    response = (
        supabase_client
        .from_("user_locations")
        .select("*")
        .eq("user_id", user_id)
        .order("timestamp", desc=True)
        .limit(1)
        .execute()
    )

    if not response.data:
        print(f"❌ No location data for user {user_id}")
        return None

    latest = response.data[0]

    return {
        "location_category": latest.get("location_category", "unknown"),
        "weather_category": latest.get("weather_category", "unknown"),
        "time_of_day_category": latest.get("time_of_day_category", "unknown"),
        "day_of_week_category": latest.get("day_of_week_category", "unknown")
    }

def fetch_playlist_for_context(supabase_client, user_id, context):
    """Check if playlist exists for this context"""
    query = (
        supabase_client
        .from_("personalized_playlists")
        .select("*")
        .eq("user_id", user_id)
        .eq("location_category", context["location_category"])
        .eq("weather_category", context["weather_category"])  # Fixed: was weather_category_category
        .eq("time_of_day_category", context["time_of_day_category"])
        .eq("day_of_week_category", context["day_of_week_category"])
        .order("created_at", desc=True)
        .limit(1)
        .execute()
    )
    return query.data[0] if query.data else None

def create_playlist_from_fallback(supabase_client, user_id, context):
    """Create a new playlist from fallback songs"""
    
    # 1) Grab all fallback songs for this user
    all_res = (
        supabase_client
        .from_("fallback_songs")
        .select("*")
        .eq("user_id", user_id)
        .execute()
    )
    all_songs = all_res.data or []
    print(f"🔍 Found {len(all_songs)} total fallback songs for user {user_id}")

    if not all_songs:
        print(f"❌ No fallback songs available for user {user_id}")
        return None

    # Deduplicate by song_id
    seen = set()
    unique_songs = []
    for s in all_songs:
        if s["song_id"] not in seen:
            seen.add(s["song_id"])
            unique_songs.append(s)
    print(f"🔍 After deduplication: {len(unique_songs)} unique songs")

    # 2) Filter for time_of_day OR day_of_week match
    matched = [
        s for s in unique_songs
        if (
            s["time_of_day_category"] == context["time_of_day_category"]
            or s["day_of_week_category"] == context["day_of_week_category"]
        )
    ]
    print(f"🔍 Context matches: {len(matched)} songs")

    # 3) Take up to 30 songs
    songs = matched[:30]

    # 4) If no match, fall back to random
    if not songs:
        print("⚠️ No context match—falling back to random selection.")
        random.shuffle(unique_songs)
        songs = unique_songs[:30]
    
    print(f"🔍 Final song selection: {len(songs)} songs")

    # 5) Build context string for naming
    context_string = (
        f"{context['weather_category']} "
        f"{context['day_of_week_category']} "
        f"{context['time_of_day_category']} "
        f"{context['location_category']}"
    )
# Inside the create_playlist_from_fallback function...

    print(f"🔍 Final song selection: {len(songs)} songs")

    # 5) Build context string for naming
    context_string = (
        f"{context['weather_category']} "
        f"{context['day_of_week_category']} "
        f"{context['time_of_day_category']} "
        f"{context['location_category']}"
    )

    # --- START: TEMPORARY DEBUG CODE ---
    api_key = os.getenv("OPENAI_API_KEY")
    if api_key:
        print(f"✅ Found OpenAI API Key starting with: '{api_key[:5]}...' and ending with '...{api_key[-4:]}'")
    else:
        print("❌ CRITICAL: OpenAI API Key was NOT found in the environment.")
    # --- END: TEMPORARY DEBUG CODE ---

    # 6) Generate playlist name via OpenAI
    try:
        prompt = (
            f"Create a short, catchy playlist name based on this context: {context_string}. "
# ... the rest of the function continues as normal

    # 6) Generate playlist name via OpenAI
    try:
        prompt = (
            f"Create a short, catchy playlist name for: {context_string}. "
            "Note that 0=Sunday, 1=Monday, 2=Tuesday, 3=Wednesday, 4=Thursday, "
            "5=Friday, 6=Saturday. If you see Other, don't mention Other in playlist name. Just give me the playlist name, nothing else."
        )
        
        client = openai.OpenAI(api_key=os.getenv("OPENAI_API_KEY"))
        completion = client.chat.completions.create(
            model="gpt-4",
            messages=[{"role": "user", "content": prompt}],
            temperature=0.7
        )
        playlist_name = completion.choices[0].message.content.strip()
        print(f"🎵 Generated playlist name: {playlist_name}")
        
    except Exception as e:
        print(f"❌ OpenAI API failed: {e}")
        playlist_name = f"Playlist for {context['location_category']}"

    # 7) Insert into personalized_playlists
    playlist_id = str(uuid.uuid4())
    now = datetime.utcnow().isoformat()
    
    try:
        playlist_resp = supabase_client.from_("personalized_playlists").insert({
            "playlist_id": playlist_id,
            "playlist_name": playlist_name,
            "user_id": user_id,
            "created_at": now,
            "last_updated": now,
            "context_snapshot": context_string,
            "location_category": context["location_category"],
            "weather_category": context["weather_category"],  # Fixed column name
            "time_of_day_category": context["time_of_day_category"],
            "day_of_week_category": context["day_of_week_category"],
            "score": 0.0,  # Initialize score
            "was_clicked": False,
            "times_pushed": 0,
            "times_clicked": 0,
            "push_ignore_streak_is_active": False
        }).execute()
        
        if hasattr(playlist_resp, 'error') and playlist_resp.error:
            print(f"❌ Playlist creation error: {playlist_resp.error}")
            return None
        else:
            print(f"✅ Created playlist: {playlist_name}")
            
    except Exception as e:
        print(f"❌ Exception creating playlist: {e}")
        return None

    # 8) Ensure each track exists in songs table (WITH user_id as composite key)
    to_upsert = []
    for s in songs:
        to_upsert.append({
            "song_id": s["song_id"],
            "song_name": s.get("song_name", ""),
            "artist": s.get("artist", ""),
            "user_id": user_id,  # CRITICAL: Include user_id for composite key
            # Initialize all weight fields to 0
            "m_weight": 0.0, "t_weight": 0.0, "w_weight": 0.0, "r_weight": 0.0,
            "f_weight": 0.0, "s_weight": 0.0, "u_weight": 0.0,
            "nice_weight": 0.0, "gloomy_weight": 0.0, "cold_weight": 0.0,
            "home_weight": 0.0, "gym_weight": 0.0, "commute_weight": 0.0,
            "morning_weight": 0.0, "afternoon_weight": 0.0, "night_weight": 0.0,
            "work_weight": 0.0, "school_weight": 0.0, "cafe_weight": 0.0, "library_weight": 0.0,
            "other_weight": 0.0
        })
    
    print(f"🔍 About to upsert {len(to_upsert)} songs into songs table")
    
    try:
        songs_resp = supabase_client.from_("songs").upsert(
            to_upsert, 
            on_conflict="song_id,user_id"  # Composite key conflict resolution
        ).execute()
        
        if hasattr(songs_resp, 'error') and songs_resp.error:
            print(f"❌ Songs upsert error: {songs_resp.error}")
        else:
            print(f"✅ Songs upserted successfully: {len(songs_resp.data or [])} records")
            
    except Exception as e:
        print(f"❌ Exception during songs upsert: {e}")

    # 9) Insert the playlist_songs entries
    playlist_song_entries = []
    for idx, s in enumerate(songs):
        playlist_song_entries.append({
            "playlist_id": playlist_id,
            "user_id": user_id,
            "song_id": s["song_id"],
            "rank": idx + 1,
            "context_snapshot": context_string,
            "source": "fallback",
            "times_skipped": 0,
            "times_replayed": 0
        })

    print(f"🔍 About to insert {len(playlist_song_entries)} rows into playlist_songs")
    
    try:
        resp = supabase_client.from_("playlist_songs").insert(
            playlist_song_entries
        ).execute()
        
        if hasattr(resp, 'error') and resp.error:
            print(f"❌ Playlist songs insert error: {resp.error}")
        else:
            print(f"✅ Playlist songs inserted successfully: {len(resp.data or [])} records")
            
    except Exception as e:
        print(f"❌ Exception during playlist songs insert: {e}")
    
    # Verification queries (with user_id filter)
    try:
        songs_count = supabase_client.from_("songs") \
            .select("song_id", count="exact") \
            .eq("user_id", user_id) \
            .execute()
        print(f"🔍 Total songs in songs table for user {user_id}: {songs_count.count}")
        
        playlist_songs_count = supabase_client.from_("playlist_songs") \
            .select("song_id", count="exact") \
            .eq("playlist_id", playlist_id) \
            .execute()
        print(f"🔍 Total songs in playlist_songs for this playlist: {playlist_songs_count.count}")
        
    except Exception as e:
        print(f"❌ Verification queries failed: {e}")

    return {
        "playlist_id": playlist_id,
        "playlist_name": playlist_name
    }