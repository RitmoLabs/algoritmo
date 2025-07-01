from supabase import create_client
from utils import (
    enrich_weather_in_fallback,
    get_current_context_snapshot,
    fetch_playlist_for_context,
    create_playlist_from_fallback,
    fetch_recent_spotify_songs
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
fetch_recent_spotify_songs(supabase_client, test_user_id)
print("✅ Step 0 complete: fallback_songs checked.\n")

# Show a few fallback songs for visibility
print("📄 Preview of fallback_songs for this user:")
fallback_preview = (
    supabase_client
    .from_("fallback_songs")
    .select("song_name, song_id, weather_category, time_of_day_category, day_of_week_category")
    .eq("user_id", test_user_id)
    .limit(5)
    .execute()
)
for song in fallback_preview.data:
    print(f" - {song['song_name']} ({song['song_id']}), weather: {song['weather_category']}, time: {song['time_of_day_category']}, day: {song['day_of_week_category']}")

# Step 1: Get current context snapshot
print("📍 Step 1: Fetching current context snapshot...")
context = get_current_context_snapshot(supabase_client, test_user_id)
if not context:
    print("❌ Context snapshot not found. Cannot proceed to playlist generation.")
    exit()
print(f"🧠 Context snapshot: {context}\n")

# Step 2: See if a playlist already exists
print("🔎 Step 2: Checking for existing playlist…")
existing = fetch_playlist_for_context(supabase_client, test_user_id, context)
if existing:
    print(f"📀 Using existing playlist: {existing['playlist_name']}")
    exit(0)

# Step 3: Create a new playlist (context‐aware or random fallback)
print("🛠️ Step 3: Creating playlist…")
new_pl = create_playlist_from_fallback(supabase_client, test_user_id, context)
if new_pl:
    print(f"🎉 New playlist: {new_pl['playlist_name']}")
else:
    print("❌ Failed to generate any playlist.")