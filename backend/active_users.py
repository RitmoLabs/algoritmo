# backend/active_users.py - CORRECTED

import os
import time
from datetime import datetime, timezone
from dotenv import load_dotenv
from supabase import create_client
# The function signatures in this import are now correct
from track_user_behavior import get_currently_playing, track_user_behavior
from multiprocessing import Process

print("🚀 SCRIPT STARTING: Active User Tracking Manager")

load_dotenv()
supabase = create_client(os.getenv("SUPABASE_URL"), os.getenv("SUPABASE_SERVICE_ROLE_KEY"))

running_processes = {}

def reactivate_listeners():
    """Finds inactive users who have started playing music and marks them as active."""
    print("🔍 Checking for users to reactivate...")
    try:
        res = supabase.table("active_listeners").select("user_id, spotify_refresh_token").eq("is_listening", False).execute()
        
        for listener in res.data or []:
            user_id = listener['user_id']
            if user_id not in running_processes:
                print(f"   - Testing inactive user {user_id[:8]}...")
                
                # --- THIS IS THE ONE-LINE FIX ---
                # We now pass BOTH the user_id and the token, as the function requires.
                track_data = get_currently_playing(user_id, listener["spotify_refresh_token"])
                
                if track_data:
                    print(f"🟢 Reactivating {user_id} and preparing to track.")
                    supabase.table("active_listeners").update({
                        "is_listening": True,
                        "last_checked": datetime.now(timezone.utc).isoformat()
                    }).eq("user_id", user_id).execute()
    except Exception as e:
        print(f"❌ Error during reactivation check: {e}")


def manage_tracking_processes():
    """Manages the main loop to start and stop tracking for users."""
    global running_processes
    
    while True:
        print("\n--- Cycle Start: Managing tracking processes ---")
        
        # Clean up finished processes
        finished_procs = {uid for uid, p in running_processes.items() if not p.is_alive()}
        for uid in finished_procs:
            print(f"🧹 Cleaning up finished process for user {uid[:8]}")
            del running_processes[uid]
            
        # Reactivate any users who started listening since the last cycle
        reactivate_listeners()
        
        # Get all users who should be actively tracked
        try:
            print("🎧 Fetching all active listeners from database...")
            active_res = supabase.table("active_listeners").select("user_id, spotify_refresh_token").eq("is_listening", True).execute()
            active_users = active_res.data or []
            print(f"Found {len(active_users)} users marked as active.")

            # Start tracking for any active user not already being tracked
            for user in active_users:
                user_id = user['user_id']
                if user_id not in running_processes:
                    print(f"▶️ Starting tracking process for new active user: {user_id[:8]}")
                    process = Process(target=track_user_behavior, args=(user_id, user['spotify_refresh_token']))
                    process.start()
                    running_processes[user_id] = process
                else:
                    print(f"   - Tracking for {user_id[:8]} is already running.")

            print(f"📊 Current tracking process count: {len(running_processes)}")
            
        except Exception as e:
            print(f"❌ Error in main management loop: {e}")
        
        # Wait before the next management cycle
        print("--- Cycle complete. Waiting 60 seconds... ---")
        time.sleep(60)

if __name__ == "__main__":
    manage_tracking_processes()