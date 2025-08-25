import * as Location from 'expo-location';
import { supabase } from '../supabase.js';
import Constants from 'expo-constants';

class LocationService {
  static lastKnownLocation = null;
  static isTracking = false;
  static trackingInterval = null;
  static lastKnownCategory = null;
  static commuteStopTime = null;

  static async requestPermissions() {
    const { status } = await Location.requestForegroundPermissionsAsync();
    if (status !== 'granted') {
      console.warn('❌ Location permission denied');
      return false;
    }
    return true;
  }

  static async getCurrentLocation() {
    try {
      const location = await Location.getCurrentPositionAsync({
        accuracy: Location.Accuracy.High,
      });
      console.log(`📍 GPS Debug: ${location.coords.latitude},${location.coords.longitude}`);
      return location;
    } catch (error) {
      console.error('❌ Error getting location:', error);
      return null;
    }
  }

  static haversine(lat1, lon1, lat2, lon2) {
    const R = 6371; // Earth's radius in km
    const dLat = (lat2 - lat1) * Math.PI / 180;
    const dLon = (lon2 - lon1) * Math.PI / 180;
    const a =
      Math.sin(dLat / 2) * Math.sin(dLat / 2) +
      Math.cos(lat1 * Math.PI / 180) * Math.cos(lat2 * Math.PI / 180) *
      Math.sin(dLon / 2) * Math.sin(dLon / 2);
    return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  }

  static async getLocationCategory(lat, lon) {
    try {
      const extras = Constants.expoConfig?.extra || {};
      const GOOGLE_PLACES_API_KEY = extras.GOOGLE_PLACES_API_KEY;

      if (!GOOGLE_PLACES_API_KEY) {
        console.error('❌ Google Places API Key is missing from app.config.js!');
        return { category: "Other", city: "Unknown" };
      }
      
      const url = `https://maps.googleapis.com/maps/api/place/nearbysearch/json?location=${lat},${lon}&radius=50&key=${GOOGLE_PLACES_API_KEY}`;
      const response = await fetch(url);
      const data = await response.json();

      if (data.status !== 'OK' && data.status !== 'ZERO_RESULTS') {
        console.warn('📍 Google Places API returned status:', data.status);
        return { category: "Other", city: "Unknown" };
      }

      let closest = Infinity;
      let bestTypes = [];
      let city = "Unknown";
      if (data.results && data.results.length > 0) {
        city = data.results[0].vicinity?.split(',').pop().trim() || "Unknown";
      }

      for (const result of data.results || []) {
        const types = result.types || [];
        const plat = result.geometry.location.lat;
        const plon = result.geometry.location.lng;
        const distance = this.haversine(lat, lon, plat, plon);
        
        if (distance < closest) {
          closest = distance;
          bestTypes = types;
        }
      }

      let category = "Other";
      if (bestTypes.some(t => ["gym"].includes(t))) category = "Gym";
      else if (bestTypes.some(t => ["school", "university"].includes(t))) category = "School";
      else if (bestTypes.some(t => ["library"].includes(t))) category = "Library";
      else if (bestTypes.some(t => ["cafe"].includes(t))) category = "Cafe";
      else if (bestTypes.some(t => ["transit_station", "bus_station", "train_station"].includes(t))) category = "Commute";
      else if (bestTypes.some(t => ["lodging", "point_of_interest"].includes(t) && closest > 0.05)) category = "Other"; // If it's just a general POI far away, it's "Other"
      else if (bestTypes.length === 0 || bestTypes.some(t => ["route", "street_address", "premise"].includes(t))) category = "Home"; // Assume Home if it's just a residential address

      return { category, city };
    } catch (error) {
      console.error('❌ Google Places API error:', error);
      return { category: "Other", city: "Unknown" };
    }
  }

  static async getWeather(lat, lon) {
    try {
      const extras = Constants.expoConfig?.extra || {};
      const WEATHER_API_KEY = extras.WEATHER_API_KEY;

      if (!WEATHER_API_KEY) {
        console.error('❌ Weather API Key is missing from app.config.js!');
        return { weather: "Unknown", temperature: 20 };
      }
      
      const url = `https://api.weatherapi.com/v1/current.json?key=${WEATHER_API_KEY}&q=${lat},${lon}`;
      const response = await fetch(url);
      const data = await response.json();
      
      return {
        weather: data.current.condition.text,
        temperature: data.current.temp_c
      };
    } catch (error) {
      console.error('❌ Weather API error:', error);
      return { weather: "Unknown", temperature: 20 };
    }
  }

  static async updateUserLocation(userId) {
    try {
      console.log('📍 Checking location...');
      const location = await this.getCurrentLocation();
      if (!location) return;
  
      const { latitude, longitude } = location.coords;
  
      if (this.lastKnownLocation) {
        const distance = this.haversine(this.lastKnownLocation.latitude, this.lastKnownLocation.longitude, latitude, longitude);
        if (distance < 0.02) {
          console.log(`📍 User hasn't moved much (${(distance * 1000).toFixed(1)}m), skipping update.`);
          return;
        }
      }
  
      console.log('📍 Significant location change detected, updating...');
      const { category, city } = await this.getLocationCategory(latitude, longitude);
      const { weather, temperature } = await this.getWeather(latitude, longitude);
      
      const speed_mps = location.coords.speed;
      let finalCategory = category;
      const COMMUTE_GRACE_PERIOD = 5 * 60 * 1000;

      if (speed_mps && speed_mps > 8.9) {
        finalCategory = "Commute";
        this.commuteStopTime = null;
        console.log(`💨 Speed detected. Setting context to Commute.`);
      } 
      else if (this.lastKnownCategory === "Commute") {
        if (this.commuteStopTime === null) this.commuteStopTime = Date.now();
        
        if (Date.now() - this.commuteStopTime < COMMUTE_GRACE_PERIOD) {
          finalCategory = "Commute";
          console.log(`🛑 Stopped, but within the 5-minute commute grace period.`);
        } else {
          this.commuteStopTime = null;
          console.log(`🛑 Commute grace period expired. Switching to new context: ${finalCategory}`);
        }
      }

      const now = new Date();
      const hour = now.getHours();
      const dayOfWeek = now.getDay();
      const timeOfDayCategory = (hour >= 4 && hour < 11) ? 'morning' : (hour >= 11 && hour < 18) ? 'afternoon' : 'night';
      const dayNames = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
      
      let weatherCategory = 'nice';
      const weatherLower = (weather || '').toLowerCase();
      if (temperature < 10) {
        weatherCategory = 'cold';
      } else {
        const gloomyConditions = ['rain', 'drizzle', 'thunderstorm', 'storm', 'showers', 'fog', 'mist', 'haze', 'overcast'];
        if (gloomyConditions.some(condition => weatherLower.includes(condition))) {
          weatherCategory = 'gloomy';
        }
      }
      
      const data = {
        user_id: userId, latitude, longitude,
        location_category: finalCategory,
        weather, weather_category: weatherCategory, temperature, city,
        time_of_day: hour, time_of_day_category: timeOfDayCategory,
        day_of_week: dayNames[dayOfWeek], day_of_week_category: dayOfWeek,
        timestamp: new Date().toISOString()
      };
  
      const { error } = await supabase.from('user_locations').insert(data);
  
      if (error) {
        console.error('❌ Failed to update user location:', error);
      } else {
        console.log('✅ Saved location data successfully');
        this.lastKnownLocation = { latitude, longitude };
        await this.triggerPlaylistGeneration(userId);
      }
      
      this.lastKnownCategory = finalCategory;
  
    } catch (error) {
      console.error('❌ Location service error:', error);
    }
  }

  static async triggerPlaylistGeneration(userId) {
    try {
      console.log('🎵 Triggering playlist generation...');
      const response = await fetch('https://ritmo-api.onrender.com/api/location-update', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ user_id: userId })
      });
      const result = await response.json();
      console.log('🎵 Render response:', result);
    } catch (error) {
      console.error('❌ Failed to trigger playlist generation:', error);
    }
  }

  static async startTracking(userId) {
    if (this.isTracking) return;
    const hasPermission = await this.requestPermissions();
    if (!hasPermission) return;

    this.isTracking = true;
    console.log('🎯 Starting location tracking for user:', userId);

    await this.updateUserLocation(userId);
    this.trackingInterval = setInterval(() => {
      this.updateUserLocation(userId);
    }, 2 * 60 * 1000);
  }

  static stopTracking() {
    if (this.trackingInterval) {
      clearInterval(this.trackingInterval);
      this.trackingInterval = null;
    }
    this.isTracking = false;
    console.log('🛑 Location tracking stopped');
  }
}

export default LocationService;