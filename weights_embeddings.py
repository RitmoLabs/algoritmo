import os
import pandas as pd
import numpy as np
from sklearn.linear_model import BayesianRidge
from sklearn.preprocessing import OneHotEncoder
from sklearn.compose import ColumnTransformer
from supabase import create_client, Client
from dotenv import load_dotenv

# --- Load environment variables ---
load_dotenv()
SUPABASE_URL = os.getenv("SUPABASE_URL")
SUPABASE_KEY = os.getenv("SUPABASE_KEY")

# --- Initialize clients ---
supabase: Client = create_client(SUPABASE_URL, os.getenv("SUPABASE_SERVICE_ROLE_KEY"))

# --- Helper: compute replay boost using the boolean "replayed" field ---
def get_weight_boost(row):
    return 2.0 if row.get('replayed', False) else 1.0

# --- Helper: convert numeric day to lowercase day name ---
def convert_day(val):
    try:
        day_int = int(val)
        day_mapping = {0: "sunday", 1: "monday", 2: "tuesday", 3: "wednesday", 4: "thursday", 5: "friday", 6: "saturday"}
        return day_mapping.get(day_int, val)
    except:
        return val

# --- 1. Retrieve listening history from Supabase ---
listening_data = supabase.table("spotify_listening_history").select("*").execute()
df = pd.DataFrame(listening_data.data)
print(f"Retrieved {len(df)} listening records from Supabase.")

# --- Drop rows with missing context or played value ---
features = ['location_category', 'weather_category', 'time_of_day_category', 'day_of_week_category']
df = df.dropna(subset=features + ['played'])

# --- Standardize case for certain features ---
for col in ['location_category', 'weather_category', 'time_of_day_category']:
    df[col] = df[col].str.lower().str.strip()

# --- Convert day_of_week_category to day name ---
df["day_of_week_category"] = df["day_of_week_category"].apply(convert_day)

# --- 2. Train Bayesian Regression to calculate context coefficients ---
X = df[features]
y = df['played'].astype(int)
encoder = OneHotEncoder(handle_unknown='ignore', sparse_output=False)
preprocessor = ColumnTransformer([('cat', encoder, features)])
X_encoded = preprocessor.fit_transform(X)
model = BayesianRidge()
model.fit(X_encoded, y)
feature_names = preprocessor.named_transformers_['cat'].get_feature_names_out(features)
coefs = dict(zip(feature_names, model.coef_))

print("Bayesian Regression trained.")
print("Top feature coefficients:")
for name, weight in sorted(coefs.items(), key=lambda x: abs(x[1]), reverse=True)[:5]:
    print(f"  {name}: {weight:.4f}")

# --- Complete weight mapping ---
# For day_of_week_category, mapping keys use the converted lowercase day names.
weight_mapping = {
    # location_category mapping
    "location_category_home": "home_weight",
    "location_category_gym": "gym_weight",
    "location_category_commute": "commute_weight",
    "location_category_work":    "work_weight",
    "location_category_school":  "school_weight",
    "location_category_cafe":    "cafe_weight",
    "location_category_library":"library_weight",
    "location_category_other":   "other_weight",
    
    # weather_category mapping
    "weather_category_cold": "cold_weight",
    "weather_category_gloomy": "gloomy_weight",
    "weather_category_nice": "nice_weight",
    
    # time_of_day_category mapping
    "time_of_day_category_morning": "morning_weight",
    "time_of_day_category_afternoon": "afternoon_weight",
    "time_of_day_category_night": "night_weight",
    
    # day_of_week_category mapping
    "day_of_week_category_monday": "m_weight",
    "day_of_week_category_tuesday": "t_weight",
    "day_of_week_category_wednesday": "w_weight",
    "day_of_week_category_thursday": "r_weight",
    "day_of_week_category_friday": "f_weight",
    "day_of_week_category_saturday": "s_weight",
    "day_of_week_category_sunday": "u_weight"
}

# --- 3. Update song weights in Supabase (frequency adjustment using played records only) ---
songs_data = supabase.table("songs").select("*").execute()
songs_df = pd.DataFrame(songs_data.data)
weights_to_update = []

for _, song_row in songs_df.iterrows():
    # Use only records where played is True
    song_plays = df[(df['song_id'] == song_row['song_id']) & (df['played'] == True)]
    if song_plays.empty:
        update_payload = {mapped_col: 0.0 for mapped_col in weight_mapping.values()}
    else:
        total_frequency = song_plays.apply(get_weight_boost, axis=1).sum()
        context_score = {key: 0.0 for key in coefs.keys()}
        for _, row in song_plays.iterrows():
            boost = get_weight_boost(row)
            for ctx in features:
                # For day_of_week_category, use the already-converted value.
                if ctx == "day_of_week_category":
                    key_value = row[ctx]
                else:
                    key_value = str(row[ctx]).lower().strip()
                col_key = f"{ctx}_{key_value}"
                if col_key in coefs:
                    context_score[col_key] += boost * coefs[col_key]
        total_abs = sum(abs(v) for v in context_score.values()) or 1.0
        adjusted_weights = {k: (v / total_abs) * total_frequency for k, v in context_score.items()}
        update_payload = {}
        for key, value in adjusted_weights.items():
            if key in weight_mapping:
                update_payload[weight_mapping[key]] = value

    supabase.table("songs").update(update_payload).eq("song_id", song_row['song_id']).execute()
    weights_to_update.append({"song_id": song_row['song_id'], **update_payload})

print(f"Updated weights for {len(weights_to_update)} songs in Supabase.")