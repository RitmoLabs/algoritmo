print("SCRIPT STARTING")

import os
import time
from datetime import datetime, timedelta, timezone
from dotenv import load_dotenv
from supabase import create_client
from track_user_behavior import get_currently_playing, track_user_behavior

print("IMPORTS DONE")

load_dotenv()
supabase = create_client(os.getenv("SUPABASE_URL"), os.getenv("SUPABASE_KEY"))

print("SUPABASE CLIENT CREATED")

def reactivate_listeners():
    print("🔍 Checking for inactive users...")
    now = datetime.now(timezone.utc)
    res = supabase.table("active_listeners").select("user_id, spotify_refresh_token").eq("is_listening", False).execute()
    print(f"🔍 Found {len(res.data or [])} inactive users")
    
    for l in res.data or []:
        print(f"🎵 Testing {l['user_id'][:8]}...")
        track_data = get_currently_playing(l["spotify_refresh_token"])
        if track_data:
            print(f"🟢 Reactivating {l['user_id']}")
            supabase.table("active_listeners").update({
                "is_listening": True,
                "last_checked": now.isoformat()
            }).eq("user_id", l["user_id"]).execute()

print("FUNCTIONS DEFINED")

if __name__ == "__main__":
    print("🚀 MAIN STARTING...")
    
    # Run one test cycle
    reactivate_listeners()
    
    print("🎯 ONE CYCLE COMPLETE - STOPPING HERE FOR NOW")