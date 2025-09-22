import * as Location from 'expo-location';
import * as TaskManager from 'expo-task-manager';
import { supabase } from '../supabase.js';

const BACKGROUND_LOCATION_TASK = 'background-location-task';

class LocationService {
  static lastKnownLocation = null;
  static isTracking = false;
  static lastKnownCategory = null;
  static commuteStopTime = null;
  static currentUserId = null;

  static async requestPermissions() {
    // Request background location permission
    const { status } = await Location.requestBackgroundPermissionsAsync();
    if (status !== 'granted') {
      console.warn('❌ Background location permission denied');
      // Fall back to foreground only
      const { status: foregroundStatus } = await Location.requestForegroundPermissionsAsync();
      return foregroundStatus === 'granted';
    }
    console.log('✅ Background location permission granted');
    return true;
  }

  static async getCurrentLocation() {
    try {
      const location = await Location.getCurrentPositionAsync({
        accuracy: Location.Accuracy.Balanced,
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

  static async updateUserLocation(userId, location) {
    try {
      console.log('📍 Processing location update...');
      
      const { latitude, longitude, speed } = location.coords;
      
      const speed_mps = speed;
      let finalCategory = "Other";
      let shouldUpdateDatabase = false;
      const COMMUTE_GRACE_PERIOD = 5 * 60 * 1000;

      // Check movement for battery optimization
      const hasMovedSignificantly = this.lastKnownLocation ? 
        this.haversine(this.lastKnownLocation.latitude, this.lastKnownLocation.longitude, latitude, longitude) >= 0.02 : 
        true;

      // Timer logic runs regardless of movement
      if (speed_mps && speed_mps > 8.9) {
        finalCategory = "Commute";
        this.commuteStopTime = null;
        shouldUpdateDatabase = true;
        console.log(`💨 Speed detected. Setting context to Commute.`);
      } 
      else if (this.lastKnownCategory === "Commute") {
        if (this.commuteStopTime === null) {
          this.commuteStopTime = Date.now();
          console.log(`🕐 Starting commute stop timer`);
        }
        
        const elapsed = Date.now() - this.commuteStopTime;
        
        if (Date.now() - this.commuteStopTime < COMMUTE_GRACE_PERIOD) {
          finalCategory = "Commute";
          console.log(`🛑 Stopped, but within grace period.`);
        } else {
          this.commuteStopTime = null;
          finalCategory = "Other";
          shouldUpdateDatabase = true;
          console.log(`🛑 Commute grace period expired.`);
        }
      }

      // Update database if: category changed OR moved significantly OR first location
      if (shouldUpdateDatabase || hasMovedSignificantly || !this.lastKnownLocation) {
        console.log('📍 Updating location...');
        
        const now = new Date();
        const hour = now.getHours();
        const dayOfWeek = now.getDay();
        const timeOfDayCategory = (hour >= 4 && hour < 11) ? 'morning' : (hour >= 11 && hour < 18) ? 'afternoon' : 'night';
        const dayNames = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
        
        const data = {
          user_id: userId, 
          latitude, 
          longitude,
          location_category: finalCategory,
          time_of_day: hour, 
          time_of_day_category: timeOfDayCategory,
          day_of_week: dayNames[dayOfWeek], 
          day_of_week_category: dayOfWeek,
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
      } else {
        console.log(`📍 No significant change, skipping update`);
      }
  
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
    this.currentUserId = userId;
    console.log('🎯 Starting background location tracking for user:', userId);

    // Do initial location update
    const location = await this.getCurrentLocation();
    if (location) {
      await this.updateUserLocation(userId, location);
    }

    // Start background location updates
    try {
      await Location.startLocationUpdatesAsync(BACKGROUND_LOCATION_TASK, {
        accuracy: Location.Accuracy.Balanced,
        timeInterval: 120000, // 2 minutes
        distanceInterval: 20, // 20 meters
        foregroundService: {
          notificationTitle: "RITMO",
          notificationBody: "Updating your music context",
        },
      });
      console.log('✅ Background location tracking started');
    } catch (error) {
      console.error('❌ Failed to start background tracking:', error);
    }
  }

  static async stopTracking() {
    if (!this.isTracking) return;
    
    try {
      await Location.stopLocationUpdatesAsync(BACKGROUND_LOCATION_TASK);
      this.isTracking = false;
      this.currentUserId = null;
      console.log('🛑 Background location tracking stopped');
    } catch (error) {
      console.error('❌ Error stopping tracking:', error);
    }
  }
}

// Define the background task
TaskManager.defineTask(BACKGROUND_LOCATION_TASK, async ({ data, error }) => {
  if (error) {
    console.error('❌ Background location error:', error);
    return;
  }
  
  if (data) {
    const { locations } = data;
    const location = locations[0];
    
    if (location && LocationService.currentUserId) {
      await LocationService.updateUserLocation(LocationService.currentUserId, location);
    }
  }
});

export default LocationService;