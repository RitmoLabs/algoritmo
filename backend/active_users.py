# Replace your entire active_users.py with this minimal version temporarily

import time
from datetime import datetime

print("🚀 MINIMAL TEST STARTING...")

counter = 0
while True:
    counter += 1
    print(f"💓 HEARTBEAT {counter} - {datetime.now()}")
    
    # Every 12th iteration (1 hour), show we're still alive
    if counter % 12 == 0:
        print(f"📊 Still running after {counter * 5} minutes")
    
    time.sleep(5)  # 5 seconds for quick testing