import * as Location from 'expo-location';
import * as TaskManager from 'expo-task-manager';
import { supabase } from '../supabase.js';

const BACKGROUND_LOCATION_TASK = 'background-location-task';

// CRITICAL: Define the background task FIRST, before the class
TaskManager.defineTask(BACKGROUND_LOCATION_TASK, async ({ data, error }) => {
  console.log('🎯 BACKGROUND TASK CALLED!', { 
    hasData: !!data, 
    hasError: !!error,
    timestamp: new Date().toISOString()
  });
  
  if (error) {
    console.error('❌ Background location error:', error);
    return;
  }
  
  if (data) {
    const { locations } = data;
    const location = locations[0];
    console.log('📍 Background location received:', {
      lat: location?.coords?.latitude,
      lng: location?.coords?.longitude,
      userId: LocationService.currentUserId
    });
    
    if (location && LocationService.currentUserId) {
      await LocationService.updateUserLocation(LocationService.currentUserId, location);
    } else {
      console.warn('⚠️ No location or userId in background task');
    }
  } else {
    console.warn('⚠️ No location data in background task');
  }
});

class LocationService {
  static lastKnownLocation = null;
  static isTracking = false;
  static lastKnownCategory = null;
  static commuteStopTime = null;
  static currentUserId = null;

  static async requestPermissions() {
    console.log('🔐 Requesting background permissions...');
    const { status } = await Location.requestBackgroundPermissionsAsync();
    console.log('🔐 Background permission status:', status);
    
    if (status !== 'granted') {
      console.warn('❌ Background location permission denied');
      const { status: foregroundStatus } = await Location.requestForegroundPermissionsAsync();
      console.log('🔐 Foreground permission status:', foregroundStatus);
      return foregroundStatus === 'granted';
    }
    console.log('✅ Background location permission granted');
    return true;
  }

  static async getCurrentLocation() {
    try {
      console.log('📍 Getting current location...');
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
    const R = 6371;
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
      console.log('📍 Processing location update for user:', userId);
      
      const { latitude, longitude, speed } = location.coords;
      console.log(`📍 Location: ${latitude}, ${longitude}, speed: ${speed}`);
      
      const speed_mps = speed;
      let finalCategory = "Other";
      let shouldUpdateDatabase = false;
      const COMMUTE_GRACE_PERIOD = 5 * 60 * 1000;

      const hasMovedSignificantly = this.lastKnownLocation ? 
        this.haversine(this.lastKnownLocation.latitude, this.lastKnownLocation.longitude, latitude, longitude) >= 0.02 : 
        true;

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

      if (shouldUpdateDatabase || hasMovedSignificantly || !this.lastKnownLocation) {
        console.log('📍 Writing to database...');
        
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

        console.log('📍 Database payload:', data);
    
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
    if (this.isTracking) {
      console.log('🎯 Already tracking, skipping...');
      return;
    }
    
    console.log('🎯 Starting location tracking for user:', userId);
    
    const hasPermission = await this.requestPermissions();
    if (!hasPermission) {
      console.error('❌ No location permission, cannot start tracking');
      return;
    }

    this.isTracking = true;
    this.currentUserId = userId;

    // Do initial location update
    console.log('📍 Getting initial location...');
    const location = await this.getCurrentLocation();
    if (location) {
      await this.updateUserLocation(userId, location);
    } else {
      console.error('❌ Failed to get initial location');
    }

    // Start background location updates
    try {
      console.log('🔄 Starting background location updates...');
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

export default LocationService;