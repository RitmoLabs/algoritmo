// services/LocationService.js - FIXED to use backend for API calls
import * as Location from 'expo-location'
import { supabase } from '../supabase.js'

class LocationService {
  static lastKnownLocation = null
  static isTracking = false
  static trackingInterval = null

  static async requestPermissions() {
    const { status } = await Location.requestForegroundPermissionsAsync()
    if (status !== 'granted') {
      console.warn('❌ Location permission denied')
      return false
    }
    return true
  }

  static async getCurrentLocation() {
    try {
      const location = await Location.getCurrentPositionAsync({
        accuracy: Location.Accuracy.High,
        enableHighAccuracy: true,
        maximumAge: 1000,
      })
      console.log(`📍 GPS Debug: ${location.coords.latitude},${location.coords.longitude}`)
      return location
    } catch (error) {
      console.error('❌ Error getting location:', error)
      
      if (this.lastKnownLocation) {
        console.log(`📍 Using last known: ${this.lastKnownLocation.latitude},${this.lastKnownLocation.longitude}`)
        return {
          coords: this.lastKnownLocation
        }
      }
      
      console.log('📍 GPS unavailable; defaulting to 0,0')
      return {
        coords: { latitude: 0, longitude: 0 }
      }
    }
  }

  static haversine(lat1, lon1, lat2, lon2) {
    const R = 6371 // Earth's radius in km
    const phi1 = lat1 * Math.PI / 180
    const phi2 = lat2 * Math.PI / 180
    const dphi = (lat2 - lat1) * Math.PI / 180
    const dlmb = (lon2 - lon1) * Math.PI / 180
    
    const a = Math.sin(dphi/2) * Math.sin(dphi/2) + 
              Math.cos(phi1) * Math.cos(phi2) * 
              Math.sin(dlmb/2) * Math.sin(dlmb/2)
    
    return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a))
  }

  static async updateUserLocation(userId) {
    try {
      console.log('📍 Checking location...')
      
      const location = await this.getCurrentLocation()
      if (!location) return
  
      const { latitude, longitude } = location.coords
  
      if (latitude === 0 && longitude === 0) {
        console.log('📍 No valid location, skipping.')
        return
      }
  
      // Check if moved significantly
      if (this.lastKnownLocation) {
        const distance = this.haversine(
          this.lastKnownLocation.latitude,
          this.lastKnownLocation.longitude,
          latitude,
          longitude
        )
        
        if (distance < 0.02) {
          console.log(`📍 User hasn't moved much (${(distance * 1000).toFixed(1)}m), skipping update`)
          return
        }
      }
  
      console.log('📍 Significant location change detected, updating...')
  
      // GET LOCAL TIME INFO - This is LOCAL to the device!
      const now = new Date()
      const hour = now.getHours() // This is LOCAL hour on the device
      const dayOfWeek = now.getDay() // 0=Sunday, 6=Saturday - LOCAL day
      
      console.log(`⏰ Local time: ${hour}:00, Day: ${dayOfWeek}`)
      console.log(`⏰ Device timezone: ${Intl.DateTimeFormat().resolvedOptions().timeZone}`)
      
      // Determine time of day category based on LOCAL hour
      const timeOfDayCategory = 
        (hour >= 4 && hour < 11) ? 'morning' :
        (hour >= 11 && hour < 18) ? 'afternoon' : 'night'
      
      // Determine day of week name
      const dayNames = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']
      const dayOfWeekName = dayNames[dayOfWeek]
      
      // *** SIMPLIFIED: Just store location + time data, let backend handle APIs ***
      const data = {
        user_id: userId,
        latitude: latitude,
        longitude: longitude,
        time_of_day: hour,  // LOCAL hour stored as int4
        time_of_day_category: timeOfDayCategory,  // Based on LOCAL hour
        day_of_week: dayOfWeekName,  // LOCAL day name
        day_of_week_category: dayOfWeek,  // LOCAL day number (0-6)
        timestamp: new Date().toISOString(),  // UTC timestamp for consistency
        // Leave these fields for backend to fill:
        location_category: null,
        weather: null,
        weather_category: null,
        temperature: null,
        city: null,
        state: null
      }
  
      console.log('📤 Sending basic location data to database...')
  
      const { error } = await supabase
        .from('user_locations')
        .insert(data)
  
      if (error) {
        console.error('❌ Failed to update user location:', error)
      } else {
        console.log('✅ Saved basic location data successfully')
        this.lastKnownLocation = { latitude, longitude }
        
        // *** NOW trigger backend to process the location and add missing data ***
        await this.triggerBackendLocationProcessing(userId)
      }
  
    } catch (error) {
      console.error('❌ Location service error:', error)
    }
  }

  static async triggerBackendLocationProcessing(userId) {
    try {
      console.log('🎵 Triggering backend location processing...')
      
      const response = await fetch('https://ritmo-api.onrender.com/api/location-update', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ 
          user_id: userId,
          timestamp: new Date().toISOString()
        })
      })
      
      const result = await response.json()
      console.log('🎵 Backend processing result:', result)
      
    } catch (error) {
      console.error('❌ Failed to trigger backend processing:', error)
    }
  }

  static async startTracking(userId) {
    if (this.isTracking) return

    const hasPermission = await this.requestPermissions()
    if (!hasPermission) return

    this.isTracking = true
    console.log('🎯 Starting location tracking for user:', userId)

    await this.updateUserLocation(userId)

    this.trackingInterval = setInterval(() => {
      this.updateUserLocation(userId)
    }, 2 * 60 * 1000)
  }

  static stopTracking() {
    if (this.trackingInterval) {
      clearInterval(this.trackingInterval)
      this.trackingInterval = null
    }
    this.isTracking = false
    console.log('🛑 Location tracking stopped')
  }
}

export default LocationService