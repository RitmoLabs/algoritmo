#!/usr/bin/env python3
"""
Nightly orchestrator script for RITMO ambient playlist system.
Runs weights analysis first, then playlist updates.
"""

import sys
import subprocess
import os
from datetime import datetime

def run_script(script_name):
    """Run a Python script and capture output"""
    print(f"\n{'='*60}")
    print(f"🚀 Starting {script_name}")
    print(f"{'='*60}")
    
    try:
        result = subprocess.run([
            sys.executable, script_name
        ], capture_output=True, text=True, cwd=os.path.dirname(__file__))
        
        if result.stdout:
            print("📝 STDOUT:")
            print(result.stdout)
        
        if result.stderr:
            print("⚠️ STDERR:")
            print(result.stderr)
        
        if result.returncode == 0:
            print(f"✅ {script_name} completed successfully")
            return True
        else:
            print(f"❌ {script_name} failed with return code {result.returncode}")
            return False
            
    except Exception as e:
        print(f"💥 Exception running {script_name}: {e}")
        return False

def main():
    start_time = datetime.now()
    print(f"🌙 RITMO Nightly Process Started at {start_time}")
    
    # Step 1: Update song weights based on listening behavior
    print("\n🧮 Step 1: Analyzing listening patterns and updating song weights...")
    weights_success = run_script("weights_embeddings.py")
    
    if not weights_success:
        print("❌ Weights analysis failed. Aborting nightly process.")
        sys.exit(1)
    
    # Step 2: Update playlists based on new weights
    print("\n🎵 Step 2: Updating ambient playlists...")
    playlist_success = run_script("nightly_update.py")
    
    if not playlist_success:
        print("❌ Playlist updates failed.")
        sys.exit(1)
    
    end_time = datetime.now()
    duration = end_time - start_time
    
    print(f"\n{'='*60}")
    print(f"🎉 RITMO Nightly Process Completed Successfully!")
    print(f"⏱️ Total Duration: {duration}")
    print(f"🕐 Finished at: {end_time}")
    print(f"{'='*60}")

if __name__ == "__main__":
    main()