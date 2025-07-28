# active_users.py
import os
import time
from datetime import datetime, timedelta, timezone
from dotenv import load_dotenv
from supabase import create_client
from track_user_behavior import get_currently_playing, track_user_behavior  # expose get_currently_playing

load_dotenv()
supabase = create_client(os.getenv("SUPABASE_URL"), os.getenv("SUPABASE_KEY"))

def reactivate_listeners():
    """Check everyone marked inactive; if they’re playing now, flip them back on."""
    now = datetime.now(timezone.utc)
    cutoff = now - timedelta(minutes=10)  # only consider those who’ve been off longer than inactivity window
    res = (
        supabase
        .table("active_listeners")
        .select("user_id, spotify_refresh_token")
        .eq("is_listening", False)
        .execute()
    )
    for l in res.data or []:
        # call Spotify’s API just once to see if they’ve started again
        track_data = get_currently_playing(l["spotify_refresh_token"])
        if track_data:
            print(f"🟢 Reactivating {l['user_id']}")
            supabase.table("active_listeners").update({
                "is_listening": True,
                "last_checked": now.isoformat()
            }).eq("user_id", l["user_id"]).execute()

def get_active_listeners():
    res = (
        supabase
        .table("active_listeners")
        .select("user_id, spotify_refresh_token, last_checked")
        .eq("is_listening", True)
        .execute()
    )
    return res.data or []

def mark_inactive_users(listeners, inactivity_minutes=10):
    now = datetime.now(timezone.utc)
    cutoff = now - timedelta(minutes=inactivity_minutes)
    for l in listeners:
        lc = l.get("last_checked")
        if not lc: continue
        if isinstance(lc, str):
            lc = datetime.fromisoformat(lc.replace("Z","+00:00"))
        if lc < cutoff:
            print(f"🛑 Marking {l['user_id']} as inactive.")
            supabase.table("active_listeners").update({"is_listening": False})\
                     .eq("user_id", l["user_id"]).execute()

if __name__ == "__main__":
    while True:
        # 0) catch any new plays and flip them back on
        reactivate_listeners()

        # 1) mark long-silent users inactive
        listeners = get_active_listeners()
        mark_inactive_users(listeners)

        # 2) track behavior for truly‐active users
        for l in listeners:
            print(f"▶️ Tracking behavior for {l['user_id']}")
            try:
                track_user_behavior(l["user_id"], l["spotify_refresh_token"])
            except Exception as e:
                print(f"❌ Error tracking {l['user_id']}: {e}")

        # wait 5 min before the next cycle
        time.sleep(300)