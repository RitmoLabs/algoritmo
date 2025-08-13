# active_users.py 
import os
import time
from datetime import datetime, timedelta, timezone
from dotenv import load_dotenv
from supabase import create_client
from track_user_behavior import get_currently_playing, track_user_behavior

load_dotenv()
supabase = create_client(os.getenv("SUPABASE_URL"), os.getenv("SUPABASE_KEY"))

def reactivate_listeners():
    """Check everyone marked inactive; if they're playing now, flip them back on."""
    print("🔍 Checking for inactive users...")
    now = datetime.now(timezone.utc)
    res = (
        supabase
        .table("active_listeners")
        .select("user_id, spotify_refresh_token")
        .eq("is_listening", False)
        .execute()
    )
    print(f"📊 Found {len(res.data or [])} inactive users")
    
    for l in res.data or []:
        print(f"🎵 Testing {l['user_id'][:8]}...")
        # check Spotify once
        track_data = get_currently_playing(l["spotify_refresh_token"])
        if track_data:
            print(f"🟢 Reactivating {l['user_id']}")
            supabase.table("active_listeners").update({
                "is_listening": True,
                "last_checked": now.isoformat()
            }).eq("user_id", l["user_id"]).execute()
        else:
            print(f"⏸️ {l['user_id'][:8]} not playing")

def get_active_listeners():
    res = (
        supabase
        .table("active_listeners")
        .select("user_id, spotify_refresh_token, last_checked")
        .eq("is_listening", True)
        .execute()
    )
    print(f"👥 Found {len(res.data or [])} active listeners")
    return res.data or []

def mark_inactive_users(listeners, inactivity_minutes=10):
    if not listeners:
        return
        
    now = datetime.now(timezone.utc)
    cutoff = now - timedelta(minutes=inactivity_minutes)
    for l in listeners:
        lc = l.get("last_checked")
        if not lc:
            continue
        if isinstance(lc, str):
            lc = datetime.fromisoformat(lc.replace("Z","+00:00"))
        if lc < cutoff:
            print(f"🛑 Marking {l['user_id'][:8]} as inactive")
            supabase.table("active_listeners").update({"is_listening": False}) \
                     .eq("user_id", l["user_id"]).execute()

if __name__ == "__main__":
    print("🚀 Active users starting...")
    
    while True:
        print(f"⏰ Cycle {datetime.now().strftime('%H:%M:%S')}")
        
        # flip any new plays on
        reactivate_listeners()

        # find and retire long‐silent users
        listeners = get_active_listeners()
        mark_inactive_users(listeners)

        # track truly active users
        for l in listeners:
            print(f"▶️ Tracking {l['user_id'][:8]}")
            try:
                track_user_behavior(l["user_id"], l["spotify_refresh_token"])
            except Exception as e:
                print(f"❌ Error tracking {l['user_id'][:8]}: {e}")

        print("💤 Sleeping 5min...")
        # wait 5 min before the next cycle
        time.sleep(300)