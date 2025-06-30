import os
import uuid
import pytz
import openai
import requests
from datetime import datetime, timedelta
import base64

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

    refresh_token = os.getenv("SPOTIFY_REFRESH_TOKEN")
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

    # Fetch recently played tracks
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
            "day_of_week_category": dt.weekday(),  # 0 = Monday
            "weather_category": "unknown"  # default fallback
        }
        rows.append(song_data)

    if rows:
        supabase_client.from_("fallback_songs").insert(rows).execute()
        print(f"✅ Inserted {len(rows)} fallback songs.")
    else:
        print("⚠️ No new songs found.")

    return rows

def enrich_weather_in_fallback(supabase_client, user_id):
    # 1) Get the latest location row
    loc_res = (
        supabase_client
          .from_("user_locations")
          .select("city, timestamp")
          .eq("user_id", user_id)
          .order("timestamp", desc=True)
          .limit(1)
          .execute()
    )
    if not loc_res.data:
        return

    city = loc_res.data[0]["city"]
    raw_loc_ts = loc_res.data[0]["timestamp"]

    # 2) Parse & make it timezone-aware, then convert to Eastern
    loc_dt = datetime.fromisoformat(raw_loc_ts)
    if loc_dt.tzinfo is None:
        loc_dt = loc_dt.replace(tzinfo=pytz.UTC)
    eastern = pytz.timezone("US/Eastern")
    loc_dt = loc_dt.astimezone(eastern)

    # 3) Fetch all songs still marked 'unknown'
    songs_res = (
        supabase_client
          .from_("fallback_songs")
          .select("song_id, timestamp")
          .eq("user_id", user_id)
          .eq("weather_category", "unknown")
          .execute()
    )

    updates = []
    for row in songs_res.data:
        # parse & normalize each song timestamp
        raw_song_ts = row["timestamp"]
        song_dt = datetime.fromisoformat(raw_song_ts)
        if song_dt.tzinfo is None:
            song_dt = song_dt.replace(tzinfo=pytz.UTC)
        song_dt = song_dt.astimezone(eastern)

        # now both loc_dt and song_dt are tz-aware in Eastern
        days_diff = abs((song_dt - loc_dt).days)

        # pick your category
        if days_diff <= 3:
            date_str = song_dt.strftime("%Y-%m-%d")
            weatherapi_key = os.getenv("WEATHER_API_KEY")
            url = (
              f"http://api.weatherapi.com/v1/history.json"
              f"?key={weatherapi_key}&q={city}&dt={date_str}"
            )
            resp = requests.get(url)
            if resp.status_code == 200:
                cond = resp.json()["forecast"]["forecastday"][0]["day"]\
                          ["condition"]["text"].lower()
                temp_c = resp.json()["forecast"]["forecastday"][0]["day"]\
                              ["avgtemp_c"]
                if any(x in cond for x in ("rain","fog","overcast","mist")):
                    cat = "gloomy"
                elif temp_c < 10:
                    cat = "cold"
                else:
                    cat = "nice"
            else:
                cat = "nice"
        else:
            cat = "nice"

        updates.append({
            "song_id": row["song_id"],
            "user_id": user_id,
            "timestamp": raw_song_ts,
            "weather_category": cat
        })

    # 4) Push updates
    for u in updates:
        (
          supabase_client
            .from_("fallback_songs")
            .update({"weather_category": u["weather_category"]})
            .match({
                "user_id": u["user_id"],
                "song_id": u["song_id"],
                "timestamp": u["timestamp"]
            })
            .execute()
        )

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
    fallback_query = (
        supabase_client
        .from_("fallback_songs")
        .select("*")
        .eq("user_id", user_id)
        .eq("weather_category", context["weather_category"])
        .eq("time_of_day_category", context["time_of_day_category"])
        .eq("day_of_week_category", context["day_of_week_category"])
        .limit(30)
        .execute()
    )

    songs = fallback_query.data
    if not songs:
        return None

    context_string = f"{context['day_of_week']} {context['weather_category']} {context['location_category']}"
    prompt = f"Create a short, catchy playlist name for: {context_string}. Just give me the playlist name."

    completion = openai.ChatCompletion.create(
        model="gpt-4",
        messages=[{"role": "user", "content": prompt}],
        temperature=0.7
    )
    playlist_name = completion.choices[0].message["content"].strip()

    playlist_id = str(uuid.uuid4())
    now = datetime.utcnow().isoformat()

    supabase_client.from_("personalized_playlists").insert({
        "playlist_id": playlist_id,
        "playlist_name": playlist_name,
        "user_id": user_id,
        "created_at": now,
        "last_updated": now,
        "context_snapshot": context_string,
        "location_category": context["location_category"],
        "weather_category": context["weather_category"],
        "time_of_day_category": context["time_of_day_category"],
        "day_of_week_category": context["day_of_week_category"]
    }).execute()

    playlist_song_entries = [{
        "playlist_id": playlist_id,
        "user_id": user_id,
        "song_id": song["song_id"],
        "rank": idx + 1,
        "context_snapshot": context_string,
        "source": "fallback"
    } for idx, song in enumerate(songs)]

    supabase_client.from_("playlist_songs").insert(playlist_song_entries).execute()

    return {
        "playlist_id": playlist_id,
        "playlist_name": playlist_name
    }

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

