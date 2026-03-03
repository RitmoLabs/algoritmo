from supabase import create_client
from utils import (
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

def generate_playlist_for_user_context(user_id, context):
    """Generate playlist for a specific user - DETAILED LOGGING VERSION"""
    print("\n--- 🏁 STARTING PLAYLIST GENERATION 🏁 ---")
    try:
        # Step 1: Attempt to populate fallback songs
        print(f"Step 1: Calling fetch_recent_spotify_songs for user {user_id}...")
        fetch_recent_spotify_songs(supabase_client, user_id)
        print("Step 1: Finished fetch_recent_spotify_songs call.")

        # Step 2: Verify that fallback songs were actually populated.
        print("Step 2: Verifying that fallback songs now exist in the database...")
        fallback_check = supabase_client.table("fallback_songs").select("song_id", count="exact").eq("user_id", user_id).execute()
        
        if not fallback_check.data or fallback_check.count == 0:
            print("🚫 EXIT POINT A: No fallback songs found in database. Aborting.")
            print("--- 🛑 PLAYLIST GENERATION FAILED 🛑 ---\n")
            return None
        print(f"✅ Step 2 OK: Found {fallback_check.count} fallback songs.")
        
        # Step 3: Use the provided context
        print(f"Step 3: Using context: {context}")
        if not context:
            print("🚫 EXIT POINT B: Context object is missing. Aborting.")
            print("--- 🛑 PLAYLIST GENERATION FAILED 🛑 ---\n")
            return None
        
        # Step 4: Check for an existing playlist with this exact context
        print("Step 4: Checking for an existing playlist to avoid duplicates...")
        existing = fetch_playlist_for_context(supabase_client, user_id, context)
        if existing:
            print(f"📀 EXIT POINT C: Found existing playlist '{existing['playlist_name']}'. No action needed.")
            print("--- ✅ PLAYLIST GENERATION COMPLETE (Used Existing) ✅ ---\n")
            return existing
        print("✅ Step 4 OK: No duplicate playlist found.")
        
        # Step 5: If all checks pass, call the function to create the new playlist
        print("Step 5: Calling create_playlist_from_fallback...")
        new_playlist = create_playlist_from_fallback(supabase_client, user_id, context)
        
        if new_playlist:
            print(f"🎉 SUCCESS: New playlist '{new_playlist['playlist_name']}' was created.")
            print("--- ✅ PLAYLIST GENERATION COMPLETE (Created New) ✅ ---\n")
            return new_playlist
        else:
            print("🚫 EXIT POINT D: create_playlist_from_fallback returned nothing. Aborting.")
            print("--- 🛑 PLAYLIST GENERATION FAILED 🛑 ---\n")
            return None
            
    except Exception as e:
        print(f"❌ CRITICAL ERROR in generate_playlist_for_user_context: {e}")
        print("--- 🛑 PLAYLIST GENERATION FAILED 🛑 ---\n")
        return None

# Remove the automatic execution - only run when called as script
if __name__ == "__main__":
    # This only runs when you manually execute: python main.py
    test_user_id = os.getenv("TEST_USER_ID")
    if test_user_id:
        result = generate_playlist_for_user_context(test_user_id)
        print(f"Result: {result}")
    else:
        print("No TEST_USER_ID provided")