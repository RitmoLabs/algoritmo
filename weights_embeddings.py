import os
import pandas as pd
import numpy as np
from sklearn.linear_model import BayesianRidge
from sklearn.preprocessing import OneHotEncoder
from sklearn.compose import ColumnTransformer
from supabase import create_client, Client
from dotenv import load_dotenv
from datetime import datetime, timezone

# --- Load environment variables ---
load_dotenv()
SUPABASE_URL = os.getenv("SUPABASE_URL")
SUPABASE_KEY = os.getenv("SUPABASE_KEY")

# --- Initialize clients ---
supabase: Client = create_client(SUPABASE_URL, os.getenv("SUPABASE_SERVICE_ROLE_KEY"))

features = ['location_category', 'weather_category', 'time_of_day_category', 'day_of_week_category']

weight_mapping = {
    "location_category_home": "home_weight",
    "location_category_gym": "gym_weight",
    "location_category_commute": "commute_weight",
    "location_category_work": "work_weight",
    "location_category_school": "school_weight",
    "location_category_cafe": "cafe_weight",
    "location_category_library": "library_weight",
    "location_category_other": "other_weight",
    "weather_category_cold": "cold_weight",
    "weather_category_gloomy": "gloomy_weight",
    "weather_category_nice": "nice_weight",
    "time_of_day_category_morning": "morning_weight",
    "time_of_day_category_afternoon": "afternoon_weight",
    "time_of_day_category_night": "night_weight",
    "day_of_week_category_monday": "m_weight",
    "day_of_week_category_tuesday": "t_weight",
    "day_of_week_category_wednesday": "w_weight",
    "day_of_week_category_thursday": "r_weight",
    "day_of_week_category_friday": "f_weight",
    "day_of_week_category_saturday": "s_weight",
    "day_of_week_category_sunday": "u_weight"
}

# --- FIX 4: Temporal decay boost ---
def get_weight_boost(row, now=None):
    if now is None:
        now = datetime.now(timezone.utc)
    boost = 2.0 if row.get('replayed', False) else 1.0
    try:
        ts = pd.to_datetime(row['timestamp'], utc=True)
        days_ago = (now - ts).days
        decay = np.exp(-0.01 * days_ago)  # gentle decay, ~half weight after ~70 days
        boost *= decay
    except:
        pass
    return boost

# --- Helper: convert numeric day to lowercase day name ---
def convert_day(val):
    try:
        day_int = int(val)
        day_mapping = {0: "sunday", 1: "monday", 2: "tuesday", 3: "wednesday",
                       4: "thursday", 5: "friday", 6: "saturday"}
        return day_mapping.get(day_int, val)
    except:
        return val

# --- 1. Retrieve listening history ---
listening_data = supabase.table("spotify_listening_history").select("*").execute()
df = pd.DataFrame(listening_data.data)
print(f"Retrieved {len(df)} listening records from Supabase.")

df = df.dropna(subset=features + ['played'])

for col in ['location_category', 'weather_category', 'time_of_day_category']:
    df[col] = df[col].str.lower().str.strip()

df["day_of_week_category"] = df["day_of_week_category"].apply(convert_day)

# --- FIX 3: Add interaction features ---
df["location_time"] = df["location_category"] + "_" + df["time_of_day_category"]
df["location_day"] = df["location_category"] + "_" + df["day_of_week_category"]

extended_features = features + ["location_time", "location_day"]

# --- FIX 2: Per-user model training with global fallback ---
MIN_PLAYS_FOR_USER_MODEL = 20

all_user_ids = df['user_id'].unique()
user_models = {}
user_preprocessors = {}

# Train global fallback model first
X_global = df[extended_features]
y_global = df['played'].astype(int)
global_encoder = OneHotEncoder(handle_unknown='ignore', sparse_output=False)
global_preprocessor = ColumnTransformer([('cat', global_encoder, extended_features)])
X_global_encoded = global_preprocessor.fit_transform(X_global)
global_model = BayesianRidge()
global_model.fit(X_global_encoded, y_global)
print(f"Global model trained on {len(df)} records.")

# Train per-user models where enough data exists
for user_id in all_user_ids:
    user_df = df[df['user_id'] == user_id]
    if len(user_df) >= MIN_PLAYS_FOR_USER_MODEL:
        try:
            X_user = user_df[extended_features]
            y_user = user_df['played'].astype(int)
            user_encoder = OneHotEncoder(handle_unknown='ignore', sparse_output=False)
            user_preprocessor = ColumnTransformer([('cat', user_encoder, extended_features)])
            X_user_encoded = user_preprocessor.fit_transform(X_user)
            user_model = BayesianRidge()
            user_model.fit(X_user_encoded, y_user)
            user_models[user_id] = user_model
            user_preprocessors[user_id] = user_preprocessor
            print(f"Per-user model trained for {user_id[:8]} on {len(user_df)} records.")
        except Exception as e:
            print(f"Failed to train model for {user_id[:8]}: {e}")

# --- FIX 1: Helper to get model coefficients for a given user ---
def get_coefs_for_user(user_id):
    if user_id in user_models:
        model = user_models[user_id]
        preprocessor = user_preprocessors[user_id]
    else:
        model = global_model
        preprocessor = global_preprocessor
    feature_names = preprocessor.named_transformers_['cat'].get_feature_names_out(extended_features)
    return dict(zip(feature_names, model.coef_)), model, preprocessor

# --- FIX 1: Generate prior weights for cold start songs using model.predict() ---
def get_prior_weights(model, preprocessor):
    """
    For songs with no play history, generate a prior weight estimate
    using the global model's coefficients directly rather than defaulting to zero.
    """
    prior_weights = {}
    coefs = dict(zip(
        preprocessor.named_transformers_['cat'].get_feature_names_out(extended_features),
        model.coef_
    ))
    total_abs = sum(abs(v) for v in coefs.values()) or 1.0
    for key, value in coefs.items():
        if key in weight_mapping:
            prior_weights[weight_mapping[key]] = (value / total_abs) * 0.1  # small prior, not zero
    # Fill any missing weights with small positive prior
    for mapped_col in weight_mapping.values():
        if mapped_col not in prior_weights:
            prior_weights[mapped_col] = 0.01
    return prior_weights

# --- 3. Update song weights per user ---
songs_data = supabase.table("songs").select("*").execute()
songs_df = pd.DataFrame(songs_data.data)
weights_to_update = []
now = datetime.now(timezone.utc)

for _, song_row in songs_df.iterrows():
    user_id = song_row['user_id']
    coefs, model, preprocessor = get_coefs_for_user(user_id)

    song_plays = df[
        (df['song_id'] == song_row['song_id']) &
        (df['user_id'] == user_id) &
        (df['played'] == True)
    ]

    if song_plays.empty:
        # FIX 1: Use model prior instead of zeros
        update_payload = get_prior_weights(model, preprocessor)
    else:
        total_frequency = song_plays.apply(lambda r: get_weight_boost(r, now), axis=1).sum()
        context_score = {key: 0.0 for key in coefs.keys()}

        for _, row in song_plays.iterrows():
            boost = get_weight_boost(row, now)
            for ctx in extended_features:
                if ctx == "day_of_week_category":
                    key_value = row[ctx]
                elif ctx == "location_time":
                    key_value = row["location_category"] + "_" + row["time_of_day_category"]
                elif ctx == "location_day":
                    key_value = row["location_category"] + "_" + row["day_of_week_category"]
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

        # Fill any missing weights with zero
        for mapped_col in weight_mapping.values():
            if mapped_col not in update_payload:
                update_payload[mapped_col] = 0.0

    supabase.table("songs").update(update_payload).eq("song_id", song_row['song_id']).eq("user_id", user_id).execute()
    weights_to_update.append({"song_id": song_row['song_id'], "user_id": user_id, **update_payload})

print(f"Updated weights for {len(weights_to_update)} songs in Supabase.")