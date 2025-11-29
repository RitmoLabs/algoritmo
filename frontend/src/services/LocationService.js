// LocationService.js - FINAL FIXED VERSION
import Constants from "expo-constants";
import * as Location from "expo-location";
import * as TaskManager from "expo-task-manager";
import { supabase } from "../../supabase.js";
const LOCATION_TASK_NAME = "background-location-task";
const { WEATHER_API_KEY } = Constants.expoConfig.extra;
function formatTimestamp(date) {
  if (!date) return;
  const pad = (n, z = 2) => n.toString().padStart(z, "0");
  const ms = (date.getMilliseconds() * 1000).toString().padStart(6, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(
    date.getDate()
  )} ${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(
    date.getSeconds()
  )}.${ms}`;
}
class LocationService {
  static lastKnownLocation = null;
  static isTracking = false;
  static lastKnownCategory = null;
  static commuteStopTime = null;
  static commuteGracePeriodTimer = null;
  static currentUserId = null;
  static async getCurrentLocation() {
    try {
      const location = await Location.getCurrentPositionAsync({
        accuracy: Location.Accuracy.Balanced,
        timeout: 10000,
      });

      return location;
    } catch (error) {
      console.error("❌ Error getting location:", error);
      return null;
    }
  }
  static async getWeatherData(latitude, longitude) {
    try {
      // === Reverse Geocoding ===
      const geoRes = await fetch(
        `https://nominatim.openstreetmap.org/reverse?lat=${latitude}&lon=${longitude}&format=json`,
        {
          headers: {
            "User-Agent": "RITMO/1.0 (lorraine@houseofgold.io)",
            "Accept-Language": "en",
          },
        }
      );

      let geoData = {};
      try {
        geoData = await geoRes.json();
      } catch {
        console.warn("Could not parse geocoding response");
      }

      const city =
        geoData.address?.city ||
        geoData.address?.town ||
        geoData.address?.village ||
        geoData.address?.hamlet ||
        null;

      const state = geoData.address?.state || null;

      // === Weather API ===
      const weatherUrl = `https://api.weatherapi.com/v1/current.json?key=${WEATHER_API_KEY}&q=${latitude},${longitude}`;

      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), 20000);

      const weatherRes = await fetch(weatherUrl, {
        signal: controller.signal,
        headers: {
          Accept: "application/json",
        },
      });

      clearTimeout(timeoutId);

      if (!weatherRes.ok) {
        throw new Error("Weather API request failed");
      }

      const weatherResponse = await weatherRes.json();

      // console.log("🌤️ Weather API response status:", weatherResponse);

      const current = weatherResponse.current;
      const location = weatherResponse.location;

      const temperature = current.temp_c;
      const weatherCondition = current.condition.text;
      const weatherCode = current.condition.code;

      // Get detailed weather category for music/playlist generation
      const weatherCategory = this.mapWeatherApiCodeToMusicCategory(
        weatherCode,
        temperature
      );
      const weatherMood = this.getWeatherMood(weatherCode, temperature);
      const musicIntensity = this.getMusicIntensity(weatherCode, temperature);

      return {
        temperature: temperature,
        weather_code: weatherCode,
        weather: weatherCondition,
        weather_category: weatherCategory.category,
        weather_mood: weatherMood,
        music_intensity: musicIntensity,
        music_genres: weatherCategory.genres,
        activity_suggestions: weatherCategory.activities,
        city: city || location.name,
        state: state || location.region,
        latitude,
        longitude,
        is_day: current.is_day,
        humidity: current.humidity,
        wind_speed: current.wind_kph,
      };
    } catch (error) {
      console.warn("❌ Could not fetch weather data:", error);
      return null;
    }
  }

  // Complete WeatherAPI code to music category mapping
  static mapWeatherApiCodeToMusicCategory(weatherCode, temperature) {
    const weatherCategories = {
      // === SUNNY/CLEAR ===
      1000: {
        category: "sunny",
        genres: ["pop", "indie", "reggae", "dance", "tropical house"],
        activities: ["beach", "outdoor", "driving", "picnic"],
        mood: "happy",
      },

      // === PARTLY CLOUDY ===
      1003: {
        category: "partly_cloudy",
        genres: ["indie pop", "alternative", "acoustic", "folk"],
        activities: ["walking", "cafe", "reading", "light exercise"],
        mood: "content",
      },

      // === CLOUDY ===
      1006: {
        category: "cloudy",
        genres: ["indie", "lo-fi", "jazz", "soft rock"],
        activities: ["shopping", "museum", "coffee shop", "studying"],
        mood: "calm",
      },

      // === OVERCAST ===
      1009: {
        category: "overcast",
        genres: ["ambient", "post-rock", "shoegaze", "dream pop"],
        activities: ["reading", "writing", "indoor projects", "relaxing"],
        mood: "contemplative",
      },

      // === FOG/MIST ===
      1030: {
        // Mist
        category: "foggy",
        genres: ["ambient", "downtempo", "trip-hop", "cinematic"],
        activities: [
          "photography",
          "writing",
          "meditation",
          "quiet reflection",
        ],
        mood: "mysterious",
      },
      1135: {
        // Fog
        category: "foggy",
        genres: ["ambient", "downtempo", "trip-hop", "cinematic"],
        activities: [
          "photography",
          "writing",
          "meditation",
          "quiet reflection",
        ],
        mood: "mysterious",
      },
      1147: {
        // Freezing Fog
        category: "foggy",
        genres: ["ambient", "downtempo", "trip-hop", "cinematic"],
        activities: [
          "photography",
          "writing",
          "meditation",
          "quiet reflection",
        ],
        mood: "mysterious",
      },

      // === LIGHT RAIN ===
      1063: {
        // Patchy rain possible
        category: "light_rain",
        genres: ["acoustic", "folk", "singer-songwriter", "jazz"],
        activities: ["cafe", "reading", "cooking", "indoor hobbies"],
        mood: "cozy",
      },
      1180: {
        // Patchy light rain
        category: "light_rain",
        genres: ["acoustic", "folk", "singer-songwriter", "jazz"],
        activities: ["cafe", "reading", "cooking", "indoor hobbies"],
        mood: "cozy",
      },
      1183: {
        // Light rain
        category: "light_rain",
        genres: ["acoustic", "folk", "singer-songwriter", "jazz"],
        activities: ["cafe", "reading", "cooking", "indoor hobbies"],
        mood: "cozy",
      },

      // === MODERATE RAIN ===
      1186: {
        // Moderate rain at times
        category: "moderate_rain",
        genres: ["indie", "alternative", "piano", "chillhop"],
        activities: [
          "movie watching",
          "board games",
          "baking",
          "indoor relaxation",
        ],
        mood: "relaxed",
      },
      1189: {
        // Moderate rain
        category: "moderate_rain",
        genres: ["indie", "alternative", "piano", "chillhop"],
        activities: [
          "movie watching",
          "board games",
          "baking",
          "indoor relaxation",
        ],
        mood: "relaxed",
      },

      // === HEAVY RAIN ===
      1192: {
        // Heavy rain at times
        category: "heavy_rain",
        genres: ["post-rock", "cinematic", "electronic", "dark ambient"],
        activities: [
          "movie marathon",
          "creative projects",
          "deep work",
          "storm watching",
        ],
        mood: "intense",
      },
      1195: {
        // Heavy rain
        category: "heavy_rain",
        genres: ["post-rock", "cinematic", "electronic", "dark ambient"],
        activities: [
          "movie marathon",
          "creative projects",
          "deep work",
          "storm watching",
        ],
        mood: "intense",
      },

      // === FREEZING RAIN ===
      1198: {
        // Light freezing rain
        category: "freezing_rain",
        genres: ["ambient", "electronic", "minimal", "experimental"],
        activities: [
          "staying warm indoors",
          "hot drinks",
          "fireplace",
          "winter crafts",
        ],
        mood: "isolated",
      },
      1201: {
        // Moderate or heavy freezing rain
        category: "freezing_rain",
        genres: ["ambient", "electronic", "minimal", "experimental"],
        activities: [
          "staying warm indoors",
          "hot drinks",
          "fireplace",
          "winter crafts",
        ],
        mood: "isolated",
      },

      // === LIGHT SNOW ===
      1066: {
        // Patchy snow possible
        category: "light_snow",
        genres: ["indie folk", "acoustic", "winter jazz", "holiday"],
        activities: [
          "winter walks",
          "hot chocolate",
          "reading",
          "light shoveling",
        ],
        mood: "festive",
      },
      1114: {
        // Blowing snow
        category: "snow_storm",
        genres: ["ambient", "drone", "cinematic", "orchestral"],
        activities: [
          "staying indoors",
          "emergency prep",
          "winter survival",
          "documentaries",
        ],
        mood: "dramatic",
      },
      1117: {
        // Blizzard
        category: "snow_storm",
        genres: ["ambient", "drone", "cinematic", "orchestral"],
        activities: [
          "staying indoors",
          "emergency prep",
          "winter survival",
          "documentaries",
        ],
        mood: "dramatic",
      },
      1204: {
        // Light sleet
        category: "light_snow",
        genres: ["indie folk", "acoustic", "winter jazz", "holiday"],
        activities: [
          "winter walks",
          "hot chocolate",
          "reading",
          "light shoveling",
        ],
        mood: "festive",
      },
      1207: {
        // Moderate or heavy sleet
        category: "moderate_snow",
        genres: ["alternative", "indie rock", "winter pop", "folk rock"],
        activities: [
          "indoor exercises",
          "cooking",
          "movie watching",
          "winter sports prep",
        ],
        mood: "energetic",
      },
      1210: {
        // Patchy light snow
        category: "light_snow",
        genres: ["indie folk", "acoustic", "winter jazz", "holiday"],
        activities: [
          "winter walks",
          "hot chocolate",
          "reading",
          "light shoveling",
        ],
        mood: "festive",
      },
      1213: {
        // Light snow
        category: "light_snow",
        genres: ["indie folk", "acoustic", "winter jazz", "holiday"],
        activities: [
          "winter walks",
          "hot chocolate",
          "reading",
          "light shoveling",
        ],
        mood: "festive",
      },

      // === MODERATE SNOW ===
      1216: {
        // Patchy moderate snow
        category: "moderate_snow",
        genres: ["alternative", "indie rock", "winter pop", "folk rock"],
        activities: [
          "indoor exercises",
          "cooking",
          "movie watching",
          "winter sports prep",
        ],
        mood: "energetic",
      },
      1219: {
        // Moderate snow
        category: "moderate_snow",
        genres: ["alternative", "indie rock", "winter pop", "folk rock"],
        activities: [
          "indoor exercises",
          "cooking",
          "movie watching",
          "winter sports prep",
        ],
        mood: "energetic",
      },

      // === HEAVY SNOW ===
      1222: {
        // Patchy heavy snow
        category: "heavy_snow",
        genres: ["rock", "metal", "electronic", "orchestral rock"],
        activities: [
          "snow shoveling",
          "winter sports",
          "intense workouts",
          "adventure prep",
        ],
        mood: "powerful",
      },
      1225: {
        // Heavy snow
        category: "heavy_snow",
        genres: ["rock", "metal", "electronic", "orchestral rock"],
        activities: [
          "snow shoveling",
          "winter sports",
          "intense workouts",
          "adventure prep",
        ],
        mood: "powerful",
      },

      // === THUNDERSTORM ===
      1087: {
        // Thundery outbreaks possible
        category: "storm_approaching",
        genres: ["electronic", "dubstep", "rock", "orchestral"],
        activities: [
          "storm watching",
          "creative energy",
          "intense workouts",
          "adventure",
        ],
        mood: "anticipatory",
      },
      1273: {
        // Patchy light rain with thunder
        category: "thunderstorm_light",
        genres: ["alternative rock", "electronic", "indie", "cinematic"],
        activities: [
          "indoor activities",
          "creative work",
          "storm appreciation",
          "cozy spaces",
        ],
        mood: "electric",
      },
      1276: {
        // Moderate or heavy rain with thunder
        category: "thunderstorm_heavy",
        genres: ["hard rock", "metal", "industrial", "drum and bass"],
        activities: [
          "staying safe indoors",
          "intense creative work",
          "storm documentation",
          "emergency prep",
        ],
        mood: "intense",
      },
      1279: {
        // Patchy light snow with thunder
        category: "thunder_snow",
        genres: ["experimental", "electronic", "ambient rock", "post-rock"],
        activities: [
          "winter storm watching",
          "unique photography",
          "scientific curiosity",
          "documentation",
        ],
        mood: "rare",
      },
      1282: {
        // Moderate or heavy snow with thunder
        category: "thunder_snow",
        genres: ["experimental", "electronic", "ambient rock", "post-rock"],
        activities: [
          "winter storm watching",
          "unique photography",
          "scientific curiosity",
          "documentation",
        ],
        mood: "rare",
      },
    };

    // Default category for unknown codes
    const defaultCategory = {
      category: "unknown",
      genres: ["pop", "indie", "electronic"],
      activities: ["general activities"],
      mood: "neutral",
    };

    const category = weatherCategories[weatherCode] || defaultCategory;

    // Adjust for temperature extremes
    if (temperature < 0) {
      category.genres = [
        ...new Set([...category.genres, "winter", "ambient", "cozy"]),
      ];
      category.mood = "chilly";
    } else if (temperature > 30) {
      category.genres = [
        ...new Set([...category.genres, "summer", "tropical", "chill"]),
      ];
      category.mood = "hot";
    }

    return category;
  }

  // Get weather mood for playlist curation
  static getWeatherMood(weatherCode, temperature) {
    const moodMap = {
      1000: "happy", // Sunny
      1003: "content", // Partly cloudy
      1006: "calm", // Cloudy
      1009: "contemplative", // Overcast
      1030: "mysterious", // Mist
      1135: "mysterious", // Fog
      1063: "cozy", // Patchy rain
      1180: "cozy", // Light rain
      1183: "cozy", // Light rain
      1186: "relaxed", // Moderate rain
      1189: "relaxed", // Moderate rain
      1192: "intense", // Heavy rain
      1195: "intense", // Heavy rain
      1066: "festive", // Light snow
      1210: "festive", // Light snow
      1213: "festive", // Light snow
      1216: "energetic", // Moderate snow
      1219: "energetic", // Moderate snow
      1222: "powerful", // Heavy snow
      1225: "powerful", // Heavy snow
      1087: "anticipatory", // Thunder possible
      1273: "electric", // Light thunderstorm
      1276: "intense", // Heavy thunderstorm
      1279: "rare", // Thunder snow
      1282: "rare", // Thunder snow
    };

    let mood = moodMap[weatherCode] || "neutral";

    // Adjust mood based on temperature
    if (temperature < -10) mood = "freezing";
    if (temperature < 0) mood = "chilly";
    if (temperature > 35) mood = "scorching";
    if (temperature > 25) mood = "warm";

    return mood;
  }

  // Get music intensity level (1-10) for tempo selection
  static getMusicIntensity(weatherCode, temperature) {
    const intensityMap = {
      1000: 7, // Sunny - energetic
      1003: 5, // Partly cloudy - medium
      1006: 4, // Cloudy - calm
      1009: 3, // Overcast - low
      1030: 2, // Mist - very low
      1135: 2, // Fog - very low
      1063: 4, // Patchy rain - medium low
      1180: 3, // Light rain - low
      1183: 3, // Light rain - low
      1186: 5, // Moderate rain - medium
      1189: 5, // Moderate rain - medium
      1192: 8, // Heavy rain - high
      1195: 8, // Heavy rain - high
      1066: 6, // Light snow - medium high
      1210: 6, // Light snow - medium high
      1213: 6, // Light snow - medium high
      1216: 7, // Moderate snow - high
      1219: 7, // Moderate snow - high
      1222: 9, // Heavy snow - very high
      1225: 9, // Heavy snow - very high
      1087: 6, // Thunder possible - medium high
      1273: 7, // Light thunderstorm - high
      1276: 9, // Heavy thunderstorm - very high
      1279: 8, // Thunder snow - high
      1282: 9, // Thunder snow - very high
    };

    let intensity = intensityMap[weatherCode] || 5;

    // Adjust intensity based on temperature
    if (temperature < -10) intensity = 4; // Very cold - lower intensity
    if (temperature > 35) intensity = 6; // Very hot - medium high intensity

    return intensity;
  }

  static async getWeatherByZipcode(zipcode) {
    try {
      // For WeatherAPI, we can directly use the zipcode
      const weatherUrl = `https://api.weatherapi.com/v1/current.json?key=${WEATHER_API_KEY}&q=${zipcode}`;

      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), 20000);

      const weatherRes = await fetch(weatherUrl, {
        signal: controller.signal,
        headers: {
          Accept: "application/json",
        },
      });

      clearTimeout(timeoutId);

      if (!weatherRes.ok) {
        throw new Error("Weather API request failed");
      }

      const weatherResponse = await weatherRes.json();

      console.log(`📍 Zipcode ${zipcode} weather data:`, weatherResponse);

      const current = weatherResponse.current;
      const location = weatherResponse.location;

      const temperature = current.temp_c;
      const weatherCondition = current.condition.text;
      const weatherCode = current.condition.code;

      // Get detailed weather category for music/playlist generation
      const weatherCategory = this.mapWeatherApiCodeToMusicCategory(
        weatherCode,
        temperature
      );
      const weatherMood = this.getWeatherMood(weatherCode, temperature);
      const musicIntensity = this.getMusicIntensity(weatherCode, temperature);

      return {
        temperature: temperature,
        weather_code: weatherCode,
        weather: weatherCondition,
        weather_category: weatherCategory.category,
        weather_mood: weatherMood,
        music_intensity: musicIntensity,
        music_genres: weatherCategory.genres,
        activity_suggestions: weatherCategory.activities,
        city: location.name,
        state: location.region,
        country: location.country,
        latitude: parseFloat(location.lat),
        longitude: parseFloat(location.lon),
        is_day: current.is_day,
        humidity: current.humidity,
        wind_speed: current.wind_kph,
        feels_like: current.feelslike_c,
        precipitation: current.precip_mm,
        uv_index: current.uv,
        visibility: current.vis_km,
        last_updated: current.last_updated,
      };
    } catch (error) {
      console.warn("❌ Could not fetch weather by zipcode:", error);

      // Provide more specific error messages
      if (error.name === "AbortError") {
        console.warn("Weather API request timed out");
      } else if (error.message.includes("Weather API request failed")) {
        console.warn("Weather API returned an error response");
      } else {
        console.warn("Network or other error:", error.message);
      }

      return null;
    }
  }

  // Haversine distance calculation (km)
  static haversine(lat1, lon1, lat2, lon2) {
    const R = 6371; // Earth's radius in km
    const dLat = ((lat2 - lat1) * Math.PI) / 180;
    const dLon = ((lon2 - lon1) * Math.PI) / 180;
    const a =
      Math.sin(dLat / 2) * Math.sin(dLat / 2) +
      Math.cos((lat1 * Math.PI) / 180) *
        Math.cos((lat2 * Math.PI) / 180) *
        Math.sin(dLon / 2) *
        Math.sin(dLon / 2);
    const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
    return R * c;
  }

  static async processLocationUpdate(location, userId) {
    try {
      this.currentUserId = userId;

      const { latitude, longitude, speed } = location.coords;

      if (!latitude || !longitude) {
        console.warn("❌ Invalid coordinates");
        return;
      }

      // === Get weather + city/state ===
      const weatherData = await this.getWeatherData(latitude, longitude);
      if (!weatherData) {
        console.warn("❌ Weather data not available, skipping insert");
        return;
      }

      let finalCategory = "other";

      // Check movement (simplified, always update)
      const hasMovedSignificantly = this.lastKnownLocation
        ? this.haversine(
            this.lastKnownLocation.latitude,
            this.lastKnownLocation.longitude,
            latitude,
            longitude
          ) >= 0.01
        : true;

      // Enhanced commute detection using speed and context
      if (speed && speed > 8.9) {
        finalCategory = "commute";
      } else {
        // Use weather and time context for other categories
        finalCategory = this.determineLocationCategory(weatherData, speed);
      }

      // Prepare database fields
      const now = new Date();
      const hour = now.getHours();
      const dayOfWeek = now.getDay();
      let time_of_day_category;

      if (hour >= 5 && hour < 12) {
        time_of_day_category = "morning";
      } else if (hour >= 12 && hour < 17) {
        time_of_day_category = "afternoon";
      } else if (hour >= 17 && hour < 21) {
        time_of_day_category = "evening";
      } else {
        time_of_day_category = "night";
      }

      const formattedTimestamp = formatTimestamp(now);

      // Enhanced data object with new weather fields
      const data = {
        user_id: userId,
        location_category: finalCategory,
        latitude,
        longitude,
        timestamp: formattedTimestamp,
        time_of_day: hour,
        time_of_day_category,
        day_of_week: [
          "Sunday",
          "Monday",
          "Tuesday",
          "Wednesday",
          "Thursday",
          "Friday",
          "Saturday",
        ][dayOfWeek],
        day_of_week_category: dayOfWeek,
        mood: "NULL",
        temperature: weatherData.temperature,
        weather: weatherData.weather,
        weather_category: weatherData.weather_category,
        city: weatherData.city,
        state: weatherData.state,
      };

      const { data: insertData, error } = await supabase
        .from("user_locations")
        .insert(data)
        .select();

      if (error) {
        console.error("❌ Failed to update user location:", error);
      } else {
        // console.log(
        //   "✅ Location saved with enhanced weather and music data",
        //   insertData
        // );

        this.lastKnownLocation = { latitude, longitude };
        this.lastKnownCategory = finalCategory;
      }
      return insertData[0];
    } catch (err) {
      console.error("💥 Location processing error:", err);
    }
    return null;
  }
  static async categorizeLocation(location) {
    try {
      const { speed } = location.coords;

      // Commute detection based on speed
      if (speed && speed > 8.9) {
        return "commute";
      }

      // You could add more sophisticated logic here:
      // - Check time of day for home/work patterns
      // - Use geofencing for known locations
      // - Integrate with other sensors

      const now = new Date();
      const hour = now.getHours();

      // Simple time-based categorization
      if (hour >= 9 && hour <= 17) {
        return "work"; // Assume work hours
      } else if (hour >= 18 && hour <= 23) {
        return "home"; // Assume evening at home
      } else {
        return "other"; // Default
      }
    } catch (error) {
      console.error("Error categorizing location:", error);
      return "other";
    }
  }
  // NEW: Helper method to determine location category based on weather and context
  static determineLocationCategory(weatherData, speed) {
    // If moving slowly but in nice weather, could be "walking" or "outdoor"
    if (speed && speed > 1 && speed < 5) {
      if (
        weatherData.weather_category === "sunny" ||
        weatherData.weather_category === "partly_cloudy"
      ) {
        return "walking";
      }
    }

    // Indoor activities during bad weather
    if (speed === 0 || !speed) {
      if (
        [
          "heavy_rain",
          "snow_storm",
          "thunderstorm_heavy",
          "freezing_rain",
        ].includes(weatherData.weather_category)
      ) {
        return "indoor";
      }
    }

    // Exercise during moderate weather
    if (speed && speed > 5 && speed < 10) {
      if (
        ["partly_cloudy", "cloudy", "light_rain"].includes(
          weatherData.weather_category
        )
      ) {
        return "exercise";
      }
    }

    return "other";
  }
  // Start background tracking
  static async startBackgroundTracking(userId) {
    if (this.isTracking) {
      // console.log("📍 Background tracking already active");
      return;
    }

    try {
      // console.log("🚀 Starting background tracking for user:", userId);

      // Check permissions
      const { status } = await Location.getBackgroundPermissionsAsync();
      if (status !== "granted") {
        console.warn("❌ Background permission not granted");
        return;
      }

      this.currentUserId = userId;

      // Get initial location
      const location = await this.getCurrentLocation();
      if (location && userId) {
        // console.log("📍 Processing initial location...");
        await this.processLocationUpdate(location, userId);
      } else {
        console.warn("❌ Could not get initial location");
      }

      // Start background updates
      try {
        await Location.startLocationUpdatesAsync(LOCATION_TASK_NAME, {
          accuracy: Location.Accuracy.Balanced,
          distanceInterval: 50,
          deferredUpdatesInterval: 30000,
          deferredUpdatesDistance: 100,
          showsBackgroundLocationIndicator: true,
          foregroundService: {
            notificationTitle: "RITMO is tracking your location",
            notificationBody: "Location is used to personalize your playlists",
            notificationColor: "#1DB954",
          },
        });

        this.isTracking = true;
        // console.log("✅ Background location tracking started successfully");
      } catch (taskError) {
        console.error("❌ Error starting location updates:", taskError);
      }
    } catch (err) {
      console.error("💥 Error starting background tracking:", err);
    }
  }

  // Stop tracking
  static async stopTracking() {
    try {
      const isTaskDefined = await TaskManager.isTaskDefined(LOCATION_TASK_NAME);
      if (isTaskDefined) {
        await Location.stopLocationUpdatesAsync(LOCATION_TASK_NAME);
        // console.log("🛑 Location updates stopped");
      }

      if (this.commuteGracePeriodTimer) {
        clearTimeout(this.commuteGracePeriodTimer);
        this.commuteGracePeriodTimer = null;
      }

      this.isTracking = false;
      this.lastKnownLocation = null;
      this.lastKnownCategory = null;
      // console.log("✅ Background tracking stopped completely");
    } catch (err) {
      console.error("❌ Error stopping tracking:", err);
    }
  }

  // Manual test method to force location save
  static async manuallySaveCurrentLocation(userId) {
    try {
      // console.log("🧪 Manual location save triggered...");
      const location = await this.getCurrentLocation();
      if (location && userId) {
        await this.processLocationUpdate(location, userId);
        return true;
      }
      return false;
    } catch (error) {
      console.error("❌ Manual location save failed:", error);
      return false;
    }
  }
}

// Background task definition
TaskManager.defineTask(LOCATION_TASK_NAME, async ({ data, error }) => {
  if (error) {
    console.error("❌ Background task error:", error);
    return;
  }

  if (data && data.locations) {
    const locations = data.locations;
    const location = locations[0];

    if (location) {
      // console.log("📍 Background location update received");

      try {
        const {
          data: { user },
        } = await supabase.auth.getUser();
        if (user && user.id) {
          // console.log("👤 User found in background task:", user.id);
          await LocationService.processLocationUpdate(location, user.id);
        } else {
          console.warn("⚠️ No user found in background task");
        }
      } catch (err) {
        console.error("💥 Error in background task:", err);
      }
    }
  }
});

export default LocationService;
