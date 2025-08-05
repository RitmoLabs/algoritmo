# location_monitor.py
import os
import time
import redis
import json
from datetime import datetime, timezone, timedelta
from dotenv import load_dotenv
from supabase import create_client

# Import your existing main.py logic
from main import generate_playlist_for_user_context

def generate_playlist_for_user(user_id, context):
    """Generate playlist for user's context"""
    return generate_playlist_for_user_context(user_id)

load_dotenv()

# Initialize clients
supabase = create_client(os.getenv("SUPABASE_URL"), os.getenv("SUPABASE_KEY"))
redis_client = redis.from_url(os.getenv("REDIS_URL")) if os.getenv("REDIS_URL") else None

def get_users_with_recent_location_changes(minutes=5):
    """Get users who had location updates in the last N minutes"""
    cutoff = (datetime.now(timezone.utc) - timedelta(minutes=minutes)).isoformat()
    
    result = supabase.table("user_locations").select(
        "user_id, timestamp, location_category, weather_category, time_of_day_category, day_of_week_category"
    ).gte("timestamp", cutoff).execute()
    
    # Group by user_id and get latest for each user
    users_latest = {}
    for row in result.data or []:
        user_id = row["user_id"]
        if user_id not in users_latest or row["timestamp"] > users_latest[user_id]["timestamp"]:
            users_latest[user_id] = row
    
    return list(users_latest.values())

def check_context_change(user_id, new_context):
    """Check if this context is different from user's last processed context"""
    cache_key = f"last_context:{user_id}"
    
    if redis_client:
        last_context = redis_client.get(cache_key)
        if last_context:
            last_context = json.loads(last_context)
            
            # Compare context elements
            if (last_context.get("location_category") == new_context.get("location_category") and
                last_context.get("weather_category") == new_context.get("weather_category") and
                last_context.get("time_of_day_category") == new_context.get("time_of_day_category") and
                last_context.get("day_of_week_category") == new_context.get("day_of_week_category")):
                return False  # No change
        
        # Cache new context
        redis_client.setex(cache_key, 3600, json.dumps(new_context))  # 1 hour expiry
    
    return True  # Context changed or no cache

def generate_playlist_for_user(user_id, context):
    """Generate playlist for user's context using your main.py logic"""
    try:
        print(f"🎵 Checking playlist for user {user_id}")
        
        # Step 0: Ensure fallback songs exist
        print(f"📀 Checking fallback songs for {user_id}")
        fetch_recent_spotify_songs(supabase, user_id)
        
        # Step 1: Check if playlist already exists for this context
        context_dict = {
            "location_category": context["location_category"],
            "weather_category": context["weather_category"], 
            "time_of_day_category": context["time_of_day_category"],
            "day_of_week_category": context["day_of_week_category"]
        }
        
        existing = fetch_playlist_for_context(supabase, user_id, context_dict)
        if existing:
            print(f"📀 Playlist already exists for context: {existing['playlist_name']}")
            return existing
        
        # Step 2: Create new playlist
        print(f"🛠️ Creating new playlist for context: {context_dict}")
        new_playlist = create_playlist_from_fallback(supabase, user_id, context_dict)
        
        if new_playlist:
            print(f"🎉 Created playlist: {new_playlist['playlist_name']}")
            
            # TODO: Send push notification
            send_playlist_notification(user_id, new_playlist['playlist_name'])
            
            return new_playlist
        else:
            print(f"❌ Failed to create playlist for {user_id}")
            return None
            
    except Exception as e:
        print(f"❌ Error generating playlist for {user_id}: {e}")
        return None

def send_playlist_notification(user_id, playlist_name):
    """Send push notification for new playlist"""
    # TODO: Implement Firebase push notification
    print(f"🔔 NOTIFICATION: New playlist '{playlist_name}' ready for {user_id}")
    
    # For now, just log. Later integrate with Firebase
    # notification_data = {
    #     "title": "🎵 New playlist ready!",
    #     "body": f"'{playlist_name}' is perfect for your current vibe",
    #     "data": {"type": "new_playlist", "playlist_name": playlist_name}
    # }

def monitor_location_changes():
    """Main monitoring loop - runs every minute"""
    print("🎯 Starting location change monitoring...")
    
    while True:
        try:
            # Get users with recent location changes (last 5 minutes)
            recent_changes = get_users_with_recent_location_changes(minutes=5)
            
            print(f"📍 Found {len(recent_changes)} recent location updates")
            
            for change in recent_changes:
                user_id = change["user_id"]
                context = {
                    "location_category": change["location_category"],
                    "weather_category": change["weather_category"],
                    "time_of_day_category": change["time_of_day_category"], 
                    "day_of_week_category": change["day_of_week_category"]
                }
                
                # Check if context actually changed
                if check_context_change(user_id, context):
                    print(f"🔄 Context change detected for {user_id}: {context}")
                    generate_playlist_for_user(user_id, context)
                else:
                    print(f"⏭️ No context change for {user_id}")
            
        except Exception as e:
            print(f"❌ Error in monitoring loop: {e}")
        
        # Wait 1 minute before next check
        time.sleep(60)

if __name__ == "__main__":
    monitor_location_changes()