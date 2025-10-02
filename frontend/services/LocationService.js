//LocationService.js
import * as Location from 'expo-location';
import { Alert } from 'react-native';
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

  static async updateUserLocation(userId) {
    try {
      console.log('📍 Checking location...');
      console.log(`🕐 DEBUG: commuteStopTime = ${this.commuteStopTime}, lastKnownCategory = ${this.lastKnownCategory}`);
      const location = await this.getCurrentLocation();
      if (!location) return;
  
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
        console.log(`💨 Speed detected. Setting context to Commute.`);
      } 
      else if (this.lastKnownCategory === "Commute") {
        if (this.commuteStopTime === null) {
          this.commuteStopTime = Date.now();
          console.log(`🕐 Starting commute stop timer`);
        }
        
        const elapsed = Date.now() - this.commuteStopTime;
        console.log(`🕐 Elapsed: ${(elapsed/1000/60).toFixed(1)} minutes`);
        
        if (Date.now() - this.commuteStopTime < COMMUTE_GRACE_PERIOD) {
          finalCategory = "Commute";
          console.log(`🛑 Stopped, but within the 5-minute commute grace period.`);
        } else {
          this.commuteStopTime = null;
          finalCategory = "Other";
          shouldUpdateDatabase = true;
          console.log(`🛑 Commute grace period expired. Backend will determine new context.`);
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
          Alert.alert('Location Insert Failed', JSON.stringify(error));
          return;
        } else {
          console.log('✅ Saved location data successfully');
          this.lastKnownLocation = { latitude, longitude };
          
          // Pass the location data directly to backend
          await this.triggerPlaylistGeneration(userId, data);
        }
        
        this.lastKnownCategory = finalCategory;
      } else {
        console.log(`📍 No significant change, skipping update`);
      }
  
    } catch (error) {
      console.error('❌ Location service error:', error);
    }
  }

  static async triggerPlaylistGeneration(userId, locationData) {
    try {
      console.log('🎵 Triggering playlist generation...');
      console.log('📤 Sending data:', JSON.stringify({ user_id: userId, location_data: locationData }));
      const response = await fetch('https://ritmo-api.onrender.com/api/location-update', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ 
          user_id: userId,
          location_data: locationData
        })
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