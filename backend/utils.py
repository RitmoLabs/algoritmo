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
    existing = (
        supabase_client
        .from_("fallback_songs")
        .select("song_id")
        .eq("user_id", user_id)
        .limit(1)
        .execute()
    )
    if existing.data:
        return []

    # Get user's refresh token from active_listeners table
    user_token = (
        supabase_client
        .from_("active_listeners")
        .select("spotify_refresh_token")
        .eq("user_id", user_id)
        .single()
        .execute()
    )
    
    if not user_token.data or not user_token.data.get("spotify_refresh_token"):
        print(f"❌ No refresh token found for user {user_id}")
        return []
    
    refresh_token = user_token.data["spotify_refresh_token"]
    client_id = os.getenv("SPOTIFY_CLIENT_ID")
    client_secret = os.getenv("SPOTIFY_CLIENT_SECRET")

    # Refresh access token
    token_url = "https://accounts.spotify.com/api/token"
    auth_header = base64.b64encode(f"{client_id}:{client_secret}".encode()).decode()
    headers = {
        "Authorization": f"Basic {auth_header}",
        "Content-Type": "application/x-www-form-urlencoded"
    }
    data = {
        "grant_type": "refresh_token",
        "refresh_token": refresh_token
    }

    token_response = requests.post(token_url, headers=headers, data=data)
    if token_response.status_code != 200:
        print(f"❌ Token refresh failed: {token_response.status_code} - {token_response.text}")
        return []

    access_token = token_response.json().get("access_token")

    # Fetch recently played tracks, the last 50 songs a user has listened to becomes our safety net/default playlist potential
    url = "https://api.spotify.com/v1/me/player/recently-played?limit=50"
    headers = {"Authorization": f"Bearer {access_token}"}
    response = requests.get(url, headers=headers)
    if response.status_code != 200:
        print(f"❌ Spotify API error: {response.status_code} - {response.text}")
        return []

    tracks = response.json()["items"]
    rows = []

    for item in tracks:
        played_at = item["played_at"]
        dt_utc = datetime.fromisoformat(played_at.replace("Z", "+00:00"))
        dt = dt_utc.astimezone(pytz.timezone("US/Eastern"))

        hour = dt.hour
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
            "timestamp": dt.isoformat(),
            "time_of_day_category": time_category,
            "day_of_week_category": dt.weekday()
        }
        rows.append(song_data)

# 1) Testing dedupe logic
    existing_resp = (
        supabase_client
          .from_("fallback_songs")
          .select("song_id")
          .eq("user_id", user_id)
          .execute()
          )
    existing_ids = {r["song_id"] for r in existing_resp.data}

# 2) Keep only songs not already in fallback_songs
    new_rows = [r for r in rows if r["song_id"] not in existing_ids]

# 3) Insert only the truly new songs
    if new_rows:
        supabase_client.from_("fallback_songs").insert(new_rows).execute()
        print(f"✅ Inserted {len(new_rows)} new fallback songs.")
    else:
        print("⚠️ No new unique songs to insert.")

    return new_rows

def get_current_context_snapshot(supabase_client, user_id):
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
        return None

    latest = response.data[0]

    return {
        "location_category": latest.get("location_category", "unknown"),
        "weather_category": latest.get("weather_category", "unknown"),
        "time_of_day_category": latest.get("time_of_day_category", "unknown"),
        "day_of_week_category": latest.get("day_of_week_category", "unknown")
    }

def fetch_playlist_for_context(supabase_client, user_id, context):
    query = (
        supabase_client
        .from_("personalized_playlists")
        .select("*")
        .eq("user_id", user_id)
        .eq("location_category", context["location_category"])
        .eq("weather_category", context["weather_category"])
        .eq("time_of_day_category", context["time_of_day_category"])
        .eq("day_of_week_category", context["day_of_week_category"])
        .order("created_at", desc=True)
        .limit(1)
        .execute()
    )
    return query.data[0] if query.data else None

def create_playlist_from_fallback(supabase_client, user_id, context):
    # 1) Grab *all* fallback songs for this user
    all_res = (
        supabase_client
        .from_("fallback_songs")
        .select("*")
        .eq("user_id", user_id)
        .execute()
    )
    all_songs = all_res.data or []

    # 1a) Deduplicate by song_id
    seen = set()
    unique_songs = []
    for s in all_songs:
        if s["song_id"] not in seen:
            seen.add(s["song_id"])
            unique_songs.append(s)

    # 2) Filter for time_of_day OR day_of_week match
    matched = [
        s for s in unique_songs
        if (
            s["time_of_day_category"] == context["time_of_day_category"]
            or s["day_of_week_category"] == context["day_of_week_category"]
        )
    ]

    # 3) Take up to 30
    songs = matched[:30]

    # 4) If no match, fall back to random
    if not songs:
        print("⚠️ No context match—falling back to random selection.")
        random.shuffle(unique_songs)
        songs = unique_songs[:30]

    # 5) Build context string for naming
    context_string = (
        f"{context['weather_category']} "
        f"{context['day_of_week_category']} "
        f"{context['time_of_day_category']} "
        f"{context['location_category']}"
    )

    # 6) Generate playlist name via OpenAI
    prompt = (
        f"Create a short, catchy playlist name for: {context_string}. "
        "Note that 1=Monday, 2=Tuesday, 3=Wednesday, 4=Thursday, "
        "5=Friday, 6=Saturday, and 0=Sunday. Just give me the playlist name."
    )
    completion = openai.ChatCompletion.create(
        model="gpt-4",
        messages=[{"role": "user", "content": prompt}],
        temperature=0.7
    )
    playlist_name = completion.choices[0].message["content"].strip()

    # 7) Insert into personalized_playlists
    playlist_id = str(uuid.uuid4())
    now = datetime.utcnow().isoformat()
    supabase_client.from_("personalized_playlists").insert({
        "playlist_id":         playlist_id,
        "playlist_name":       playlist_name,
        "user_id":             user_id,
        "created_at":          now,
        "last_updated":        now,
        "context_snapshot":    context_string,
        "location_category":   context["location_category"],
        "weather_category":    context["weather_category"],
        "time_of_day_category":context["time_of_day_category"],
        "day_of_week_category":context["day_of_week_category"],
    }).execute()

    # 7a) Ensure each track exists in songs (minimal upsert)
    to_upsert = [
        {
            "song_id":   s["song_id"],
            "song_name": s.get("song_name", ""),
            "artist":    s.get("artist", ""),
            "user_id":    user_id,
            # leave weight fields NULL; nightly job will fill them
        }
        for s in songs
    ]
    supabase_client.from_("songs") \
        .upsert(to_upsert, on_conflict=["song_id", "user_id"]) \
        .execute()

    # 8) Insert the song entries
    playlist_song_entries = [
        {
            "playlist_id":      playlist_id,
            "user_id":          user_id,
            "song_id":          s["song_id"],
            "rank":             idx + 1,
            "context_snapshot": context_string,
            "source":           "fallback"
        }
        for idx, s in enumerate(songs)
    ]

    # DEBUG log
    print(f"🔍 Inserting {len(playlist_song_entries)} rows into playlist_songs:")
    for entry in playlist_song_entries:
        print("   •", entry)

    resp = supabase_client.from_("playlist_songs") \
        .insert(playlist_song_entries) \
        .execute()

    return {
        "playlist_id":   playlist_id,
        "playlist_name": playlist_name
    }