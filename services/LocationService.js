//LocationService.js - With background location support and commute timer fix
import * as Location from 'expo-location';
import * as TaskManager from 'expo-task-manager';
import { Alert } from 'react-native';
import { supabase } from '../supabase.js';

const LOCATION_TASK_NAME = 'background-location-task';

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

  static async requestPermissions() {
    // Request foreground permission first
    const { status: foregroundStatus } = await Location.requestForegroundPermissionsAsync();
    if (foregroundStatus !== 'granted') {
      console.warn('Location permission denied');
      return { foreground: false, background: false };
    }

    return { foreground: true, background: false };
  }

  static async requestBackgroundPermission() {
    // Request background permission (must be called separately after foreground)
    const { status: backgroundStatus } = await Location.requestBackgroundPermissionsAsync();
    if (backgroundStatus !== 'granted') {
      console.warn('Background location permission denied');
      return false;
    }
    return true;
  }

  static async getCurrentLocation() {
    try {
      const location = await Location.getCurrentPositionAsync({
        accuracy: Location.Accuracy.High,
        timeout: 10000,
      });
      console.log(`GPS Debug: ${location.coords.latitude},${location.coords.longitude}`);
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

  static async processLocationUpdate(location, userId) {
    try {
      console.log('Processing location update...');
      console.log(`DEBUG: commuteStopTime = ${this.commuteStopTime}, lastKnownCategory = ${this.lastKnownCategory}`);

      this.currentUserId = userId; // Store for timer callback

      const { latitude, longitude } = location.coords;
      
      const speed_mps = location.coords.speed;
      let finalCategory = "Other";
      let shouldUpdateDatabase = false;
      const COMMUTE_GRACE_PERIOD = 5 * 60 * 1000;

      // Check movement for battery optimization
      const hasMovedSignificantly = this.lastKnownLocation ? 
        this.haversine(this.lastKnownLocation.latitude, this.lastKnownLocation.longitude, latitude, longitude) >= 0.02 : 
        true; // Always true for first location

      // Timer logic runs regardless of movement
      if (speed_mps && speed_mps > 8.9) {
        finalCategory = "Commute";
        this.commuteStopTime = null;
        shouldUpdateDatabase = true;
        
        // Clear any existing grace period timer since we're moving again
        if (this.commuteGracePeriodTimer) {
          clearTimeout(this.commuteGracePeriodTimer);
          this.commuteGracePeriodTimer = null;
        }
        
        console.log(`Speed detected. Setting context to Commute.`);
      } 
      else if (this.lastKnownCategory === "Commute") {
        if (this.commuteStopTime === null) {
          this.commuteStopTime = Date.now();
          console.log(`Starting commute stop timer`);
          
          // NEW: Schedule a forced check after grace period expires
          if (this.commuteGracePeriodTimer) {
            clearTimeout(this.commuteGracePeriodTimer);
          }
          this.commuteGracePeriodTimer = setTimeout(async () => {
            console.log('⏰ Grace period expired, forcing location check to end commute');
            const newLocation = await this.getCurrentLocation();
            if (newLocation && this.currentUserId) {
              await this.processLocationUpdate(newLocation, this.currentUserId);
            }
            this.commuteGracePeriodTimer = null;
          }, COMMUTE_GRACE_PERIOD + 1000); // 5 minutes + 1 second buffer
        }
        
        const elapsed = Date.now() - this.commuteStopTime;
        console.log(`Elapsed: ${(elapsed/1000/60).toFixed(1)} minutes`);
        
        if (Date.now() - this.commuteStopTime < COMMUTE_GRACE_PERIOD) {
          finalCategory = "Commute";
          console.log(`Stopped, but within the 5-minute commute grace period.`);
        } else {
          this.commuteStopTime = null;
          finalCategory = "Other";
          shouldUpdateDatabase = true;
          
          // Clear timer since grace period naturally expired
          if (this.commuteGracePeriodTimer) {
            clearTimeout(this.commuteGracePeriodTimer);
            this.commuteGracePeriodTimer = null;
          }
          
          console.log(`Commute grace period expired. Backend will determine new context.`);
        }
      }

      // Update database if: category changed OR moved significantly OR first location
      if (shouldUpdateDatabase || hasMovedSignificantly || !this.lastKnownLocation) {
        console.log('Updating location...');
        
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
          console.error('Failed to update user location:', error);
          return;
        } else {
          console.log('Saved location data successfully');
          this.lastKnownLocation = { latitude, longitude };
          
          // Pass the location data directly to backend
          await this.triggerPlaylistGeneration(userId, data);
        }
        
        this.lastKnownCategory = finalCategory;
      } else {
        console.log(`No significant change, skipping update`);
      }
  
    } catch (error) {
      console.error('Location processing error:', error);
    }
  }

  static async triggerPlaylistGeneration(userId, locationData) {
    try {
      console.log('Triggering playlist generation...');
      console.log('Sending data:', JSON.stringify({ user_id: userId, location_data: locationData }));
      const response = await fetch('https://ritmo-api.onrender.com/api/location-update', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ 
          user_id: userId,
          location_data: locationData
        })
      });
      const result = await response.json();
      console.log('Render response:', result);
    } catch (error) {
      console.error('Failed to trigger playlist generation:', error);
    }
  }

  static async startBackgroundTracking(userId) {
    if (this.isTracking) {
      console.log('Background tracking already active');
      return;
    }

    try {
      // Check if background permission is granted
      const { status } = await Location.getBackgroundPermissionsAsync();
      if (status !== 'granted') {
        console.warn('Background location permission not granted');
        return;
      }

      this.currentUserId = userId;

      // Get initial location
      const location = await this.getCurrentLocation();
      if (location && userId) {
        await this.processLocationUpdate(location, userId);
      }

      // Start background location updates
      await Location.startLocationUpdatesAsync(LOCATION_TASK_NAME, {
        accuracy: Location.Accuracy.Balanced,
        distanceInterval: 500, // Update when user moves 500m (significant change)
        deferredUpdatesInterval: 300000, // 5 minutes
        foregroundService: {
          notificationTitle: 'RITMO is tracking your music context',
          notificationBody: 'Location is being used to personalize your playlists',
        },
      });

      this.isTracking = true;
      console.log('Background location tracking started for user:', userId);
    } catch (error) {
      console.error('Error starting background tracking:', error);
    }
  }

  static async stopTracking() {
    try {
      const isTaskDefined = await TaskManager.isTaskDefined(LOCATION_TASK_NAME);
      if (isTaskDefined) {
        await Location.stopLocationUpdatesAsync(LOCATION_TASK_NAME);
      }
      
      // Clear any pending grace period timer
      if (this.commuteGracePeriodTimer) {
        clearTimeout(this.commuteGracePeriodTimer);
        this.commuteGracePeriodTimer = null;
      }
      
      this.isTracking = false;
      console.log('Background location tracking stopped');
    } catch (error) {
      console.error('Error stopping background tracking:', error);
    }
  }

  // Manual test method for debugging
  static async manuallySaveCurrentLocation(userId) {
    try {
      console.log('🧪 Manual location save triggered...');
      const location = await this.getCurrentLocation();
      if (location && userId) {
        await this.processLocationUpdate(location, userId);
        return true;
      }
      return false;
    } catch (error) {
      console.error('❌ Manual location save failed:', error);
      return false;
    }
  }
}

// Define the background task
TaskManager.defineTask(LOCATION_TASK_NAME, async ({ data, error }) => {
  if (error) {
    console.error('❌ Background location task error:', error);
    return;
  }

  if (data) {
    const { locations } = data;
    const location = locations[0];

    if (location) {
      console.log('Background location update:', location.coords);

      // Get user ID from async storage or session
      try {
        const { data: { user } } = await supabase.auth.getUser();
        if (user) {
          await LocationService.processLocationUpdate(location, user.id);
        }
      } catch (error) {
        console.error('Error in background task:', error);
      }
    }
  }
});

export default LocationService;