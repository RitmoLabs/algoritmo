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

def generate_playlist_for_user_context(user_id, context): # Now accepts context
    """Generate playlist for a specific user - the main logic as a function"""
    try:
        print(f"🎯 Generating playlist for user: {user_id}")
        
        # Step 0: Ensure fallback songs are populated
        print(f"📀 Checking/Populating fallback songs for {user_id}")
        fetch_recent_spotify_songs(supabase_client, user_id)
        
        # VERIFY that fallback songs were actually populated before continuing.
        fallback_check = supabase_client.table("fallback_songs").select("song_id", count="exact").eq("user_id", user_id).execute()
        
        if not fallback_check.data or fallback_check.count == 0:
            print("❌ Fallback songs could not be populated. Aborting playlist generation for now.")
            return None
        
        # Step 1: Use the context passed from the API handler
        if not context:
            print("❌ Context snapshot not provided.")
            return None
        
        print(f"🧠 Using context: {context}")
        
        # Step 2: Check for existing playlist
        print("🔎 Checking for existing playlist...")
        existing = fetch_playlist_for_context(supabase_client, user_id, context)
        if existing:
            print(f"📀 Using existing playlist: {existing['playlist_name']}")
            return existing
        
        # Step 3: Create new playlist from the now-guaranteed fallback songs
        print("🛠️ Creating new playlist...")
        new_playlist = create_playlist_from_fallback(supabase_client, user_id, context)
        if new_playlist:
            print(f"🎉 New playlist: {new_playlist['playlist_name']}")
            return new_playlist
        else:
            print("❌ Failed to generate playlist.")
            return None
            
    except Exception as e:
        print(f"❌ Error generating playlist for {user_id}: {e}")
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