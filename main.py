from supabase import create_client
from utils import (
    populate_fallback_songs_if_empty,
    enrich_weather_in_fallback,
    get_current_context_snapshot,
    fetch_playlist_for_context,
    create_playlist_from_fallback
)
import os
from dotenv import load_dotenv

load_dotenv()

SUPABASE_URL = os.getenv("SUPABASE_URL")
SUPABASE_KEY = os.getenv("SUPABASE_SERVICE_ROLE_KEY")
supabase_client = create_client(SUPABASE_URL, SUPABASE_KEY)

test_user_id = os.getenv("TEST_USER_ID")

# Step 0: Ensure fallback songs are populated
print("🎯 Step 0: Checking/Populating fallback_songs table...")
populate_fallback_songs_if_empty(supabase_client, test_user_id)
print("✅ Step 0 complete: fallback_songs checked.\n")

# Show a few fallback songs for visibility
print("📄 Preview of fallback_songs for this user:")
fallback_preview = (
    supabase_client
    .from_("fallback_songs")
    .select("song_name, song_id, weather_category, time_of_day_category, day_of_week")
    .eq("user_id", test_user_id)
    .limit(5)
    .execute()
)
for song in fallback_preview.data:
    print(f" - {song['song_name']} ({song['song_id']}), weather: {song['weather_category']}, time: {song['time_of_day_category']}, day: {song['day_of_week']}")

# Step 0.5: Enrich fallback songs with weather
print("\n🌦️ Step 0.5: Enriching fallback_songs with weather data...")
enrich_weather_in_fallback(supabase_client, test_user_id)
print("✅ Step 0.5 complete: weather enrichment done.\n")

# Step 1: Get current context snapshot
print("📍 Step 1: Fetching current context snapshot...")
context = get_current_context_snapshot(supabase_client, test_user_id)

if not context:
    print("❌ Context snapshot not found. Cannot proceed to playlist generation.")
    exit()

print(f"🧠 Context snapshot: {context}\n")

# Step 2: Check if playlist already exists
print("🔎 Step 2: Checking if playlist exists for this context...")
existing = fetch_playlist_for_context(supabase_client, test_user_id, context)
if existing:
    print(f"📀 Found existing playlist: {existing['playlist_name']}")
else:
    print("📭 No existing playlist. Proceeding to generate a new one...\n")

    # Step 3: Create playlist from fallback songs
    print("🛠️ Step 3: Creating playlist from fallback songs...")
    playlist = create_playlist_from_fallback(supabase_client, test_user_id, context)

    if playlist:
        print(f"🎉 Playlist created: {playlist['playlist_name']}")
    else:
        print("❌ Failed to create playlist from fallback songs.")
        print(f"🔍 Tried context: {context}")

        fallback_debug = (
            supabase_client
            .from_("fallback_songs")
            .select("song_name, song_id")
            .eq("user_id", test_user_id)
            .eq("weather_category", context["weather_category"])
            .eq("time_of_day_category", context["time_of_day_category"])
            .eq("day_of_week_category", context["day_of_week_category"])
            .limit(5)
            .execute()
        )

        if not fallback_debug.data:
            print("🚫 No fallback songs match this context.")
        else:
            print(f"🧾 Found {len(fallback_debug.data)} fallback songs (showing up to 5):")
            for song in fallback_debug.data:
                print(f" - {song['song_name']} ({song['song_id']})")