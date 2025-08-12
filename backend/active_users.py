# active_users.py - CRASH CATCHER VERSION
# Wrap EVERYTHING in try-catch to see what's killing it

print("🚀 STARTING CRASH CATCHER...")

try:
    print("📦 Step 1: Basic imports...")
    import os
    import sys
    import time
    from datetime import datetime, timezone, timedelta
    print("✅ Basic imports successful")
    
    print("📦 Step 2: Loading dotenv...")
    from dotenv import load_dotenv
    load_dotenv()
    print("✅ Dotenv loaded")
    
    print("📦 Step 3: Environment check...")
    required_vars = ["SUPABASE_URL", "SUPABASE_KEY", "SPOTIFY_CLIENT_ID", "SPOTIFY_CLIENT_SECRET"]
    for var in required_vars:
        value = os.getenv(var)
        print(f"  {var}: {'Present' if value else 'MISSING'}")
        if not value:
            raise ValueError(f"Missing required environment variable: {var}")
    print("✅ Environment variables OK")
    
    print("📦 Step 4: Supabase import...")
    from supabase import create_client
    print("✅ Supabase imported")
    
    print("📦 Step 5: Supabase client creation...")
    supabase = create_client(os.getenv("SUPABASE_URL"), os.getenv("SUPABASE_KEY"))
    print("✅ Supabase client created")
    
    print("📦 Step 6: Testing Supabase connection...")
    test_result = supabase.table("active_listeners").select("user_id").limit(1).execute()
    print(f"✅ Supabase connection works - found {len(test_result.data or [])} records")
    
    print("📦 Step 7: Track user behavior import...")
    from track_user_behavior import get_currently_playing, track_user_behavior
    print("✅ Track user behavior imported")
    
    print("🎯 ALL IMPORTS SUCCESSFUL - Starting main loop...")
    
    # If we get here, everything imported fine
    iteration = 0
    while True:
        iteration += 1
        print(f"💓 Loop iteration {iteration} - {datetime.now()}")
        
        try:
            # Your actual logic here
            res = supabase.table("active_listeners").select("user_id, is_listening").execute()
            users = res.data or []
            print(f"📊 Found {len(users)} users in active_listeners")
            
        except Exception as loop_error:
            print(f"❌ Error in main loop iteration {iteration}: {loop_error}")
            import traceback
            traceback.print_exc()
        
        print(f"💤 Sleeping 30 seconds...")
        time.sleep(30)  # Shorter for testing
        
except ImportError as e:
    print(f"❌ IMPORT ERROR: {e}")
    print(f"📋 Python path: {sys.path}")
    import traceback
    traceback.print_exc()
    
except ValueError as e:
    print(f"❌ ENVIRONMENT ERROR: {e}")
    
except Exception as e:
    print(f"❌ FATAL ERROR: {e}")
    print(f"📋 Error type: {type(e).__name__}")
    import traceback
    traceback.print_exc()
    
print("🛑 Script ended")