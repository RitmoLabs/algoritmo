import os
import sys
import openai
import supabase
from dotenv import load_dotenv
from datetime import datetime
from utils import (
    populate_fallback_songs_if_empty,
    enrich_weather_in_fallback,
    get_current_context_snapshot,
    fetch_playlist_for_context,
    create_playlist_from_fallback
)

# Load environment variables (e.g., OpenAI key, Supabase URL/KEY)
load_dotenv()
openai.api_key = os.getenv("OPENAI_API_KEY")

# Initialize Supabase client
supabase_url = os.getenv("SUPABASE_URL")
supabase_key = os.getenv("SUPABASE_KEY")
supabase_client = supabase.create_client(supabase_url, supabase_key)


def main(user_id):
    # Step 0: Populate fallback_songs table if empty
    populate_fallback_songs_if_empty(supabase_client, user_id)

    # Step 0.5: Enrich fallback songs with weather
    enrich_weather_in_fallback(supabase_client, user_id)

    # Step 1: Get current context from user_locations
    context = get_current_context_snapshot(supabase_client, user_id)
    if not context:
        print("No context found. Exiting.")
        return

    print(f"Current context snapshot: {context}")

    # Step 2: Check if a playlist already exists for this context
    playlist = fetch_playlist_for_context(supabase_client, user_id, context)

    if playlist:
        print(f"Existing playlist found: {playlist['playlist_name']} (ID: {playlist['playlist_id']})")
        return playlist
    else:
        print("No playlist found for this context. Creating one from fallback_songs...")

        # Step 3: Create fallback playlist
        fallback_playlist = create_playlist_from_fallback(supabase_client, user_id, context)

        if fallback_playlist:
            print(f"New playlist created: {fallback_playlist['playlist_name']} (ID: {fallback_playlist['playlist_id']})")
            return fallback_playlist
        else:
            print("Failed to create fallback playlist.")
            return None


if __name__ == "__main__":
    user_id = sys.argv[1] if len(sys.argv) > 1 else os.getenv("DEFAULT_USER_ID", "test_user")
    main(user_id)