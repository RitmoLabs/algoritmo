# backend/location_monitor.py - REVISED

import os
import time
from datetime import datetime, timezone
from dotenv import load_dotenv
from supabase import create_client
from main import generate_playlist_for_user_context

load_dotenv()

# Initialize Supabase client
supabase = create_client(os.getenv("SUPABASE_URL"), os.getenv("SUPABASE_KEY"))

def get_active_listeners():
    """Fetches all users who are currently marked as active."""
    res = supabase.table("active_listeners").select("user_id").eq("is_listening", True).execute()
    return res.data or []

def get_current_context(user_id):
    """
    Constructs the real-time context for a user by combining their
    latest saved location/weather with the current time/day.
    """
    # 1. Get the latest saved location and weather context
    location_res = supabase.table("user_locations").select("location_category, weather_category, timezone").eq("user_id", user_id).order("timestamp", desc=True).limit(1).single().execute()
    
    if not location_res.data:
        return None

    # 2. Get the current time and day context
    now = datetime.now(timezone.utc)
    hour = now.hour
    
    # Correctly determine time of day in UTC
    time_of_day = "morning" if 4 <= hour < 11 else "afternoon" if 11 <= hour < 18 else "night"
    day_of_week = now.weekday() # Monday is 0 and Sunday is 6

    return {
        "location_category": location_res.data.get("location_category", "Other"),
        "weather_category": location_res.data.get("weather_category", "nice"),
        "time_of_day_category": time_of_day,
        "day_of_week_category": day_of_week
    }

def get_last_playlist_context(user_id):
    """Fetches the context from the user's most recently created playlist."""
    playlist_res = supabase.table("personalized_playlists").select("location_category, weather_category, time_of_day_category, day_of_week_category").eq("user_id", user_id).order("created_at", desc=True).limit(1).single().execute()
    
    if not playlist_res.data:
        return None
        
    return {
        "location_category": playlist_res.data.get("location_category"),
        "weather_category": playlist_res.data.get("weather_category"),
        "time_of_day_category": playlist_res.data.get("time_of_day_category"),
        "day_of_week_category": playlist_res.data.get("day_of_week_category")
    }


def context_has_changed(current_context, last_playlist_context):
    """Compares two context dictionaries to see if they are different."""
    if not last_playlist_context:
        return True # If there's no previous playlist, context is always "new"
    
    # Only trigger on a change in time of day or weather for stationary users
    if current_context["time_of_day_category"] != last_playlist_context["time_of_day_category"]:
        return True
    if current_context["weather_category"] != last_playlist_context["weather_category"]:
        return True
        
    return False

def monitor_active_users():
    """Main monitoring loop - runs every 5 minutes."""
    print("🎯 Starting true context monitoring for active users...")
    
    while True:
        try:
            active_listeners = get_active_listeners()
            print(f"👂 Found {len(active_listeners)} active listeners to check.")
            
            for listener in active_listeners:
                user_id = listener["user_id"]
                
                # Get the user's real-time context
                current_context = get_current_context(user_id)
                if not current_context:
                    print(f"⏭️ Skipping user {user_id[:8]} (no location data).")
                    continue
                
                # Get the context of their last generated playlist
                last_playlist_context = get_last_playlist_context(user_id)
                
                print(f"   - User {user_id[:8]}:")
                print(f"     Current Context -> {current_context['time_of_day_category']}")
                print(f"     Last Playlist -> {last_playlist_context.get('time_of_day_category') if last_playlist_context else 'None'}")

                # If context has changed, generate a new playlist
                if context_has_changed(current_context, last_playlist_context):
                    print(f"🔄 Context change detected for stationary user {user_id[:8]}. Generating new playlist.")
                    generate_playlist_for_user_context(user_id, current_context)
                else:
                    print(f"✅ Context for {user_id[:8]} is stable. No action needed.")

        except Exception as e:
            print(f"❌ Error in monitoring loop: {e}")
        
        # Wait 5 minutes before the next check
        print("\n--- Cycle complete. Waiting 5 minutes... ---\n")
        time.sleep(300)

if __name__ == "__main__":
    monitor_active_users()