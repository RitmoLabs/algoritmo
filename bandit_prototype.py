import numpy as np
import pandas as pd

# Seed for reproducibility
np.random.seed(42)

# Number of simulated records
num_records = 100

# Create a synthetic DataFrame
simulated_songs = pd.DataFrame({
    'user_id': np.random.randint(1, 5, num_records),
    'song_id': np.random.randint(1, 20, num_records),
    'song_name': ['Song ' + str(i) for i in np.random.randint(1, 20, num_records)],
    'artist': ['Artist ' + str(i) for i in np.random.randint(1, 10, num_records)],
    'morning_weight': np.random.randint(0, 10, num_records),
    'commute_weight': np.random.randint(0, 10, num_records),
    'gym_weight': np.random.randint(0, 10, num_records),
    'home_weight': np.random.randint(0, 10, num_records),
    'nice_weight': np.random.randint(0, 10, num_records),
    'gloomy_weight': np.random.randint(0, 10, num_records)
})

print(simulated_songs.head())