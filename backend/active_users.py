print("SCRIPT STARTING")

try:
    import os
    print("✅ os imported")
except Exception as e:
    print(f"❌ os failed: {e}")

try:
    import requests
    print("✅ requests imported")
except Exception as e:
    print(f"❌ requests failed: {e}")

try:
    from dotenv import load_dotenv
    print("✅ dotenv imported")
except Exception as e:
    print(f"❌ dotenv failed: {e}")

try:
    from supabase import create_client
    print("✅ supabase imported")
except Exception as e:
    print(f"❌ supabase failed: {e}")

print("ABOUT TO IMPORT track_user_behavior")

try:
    from track_user_behavior import get_currently_playing
    print("✅ get_currently_playing imported")
except Exception as e:
    print(f"❌ get_currently_playing failed: {e}")

try:
    from track_user_behavior import track_user_behavior
    print("✅ track_user_behavior imported")
except Exception as e:
    print(f"❌ track_user_behavior failed: {e}")

print("ALL IMPORTS DONE")