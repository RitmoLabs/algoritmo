// services/LocationService.js
import * as Location from 'expo-location'
import { supabase } from '../supabase.js'
import Constants from 'expo-constants'

// Get API keys from your environment
const extras = 
  Constants.expoConfig?.extra ||
  Constants.manifest?.extra || {}

const GOOGLE_PLACES_API_KEY = extras.GOOGLE_PLACES_API_KEY || process.env.GOOGLE_PLACES_API_KEY
const WEATHER_API_KEY = extras.WEATHER_API_KEY || process.env.WEATHER_API_KEY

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

  static async getLocationCategory(lat, lon) {
    try {
      const url = `https://maps.googleapis.com/maps/api/place/nearbysearch/json?location=${lat},${lon}&radius=50&key=${GOOGLE_PLACES_API_KEY}`
      const response = await fetch(url)
      const data = await response.json()
      
      console.log('🏢 Places response:', JSON.stringify(data, null, 2))

      let closest = Infinity
      let bestTypes = []
      
      for (const result of data.results || []) {
        const types = result.types || []
        const plat = result.geometry.location.lat
        const plon = result.geometry.location.lng
        const distance = this.haversine(lat, lon, plat, plon)
        
        console.log(`   • ${result.name} | ${types} | ${distance.toFixed(3)}km`)
        
        if (distance <= 0.05 && distance < closest) {
          closest = distance
          bestTypes = types
        }
      }

      let category = "Other"
      
      if (bestTypes.some(t => ["gym", "health_club"].includes(t))) {
        category = "Gym"
      } else if (bestTypes.some(t => ["school", "university"].includes(t))) {
        category = "School"
      } else if (bestTypes.some(t => ["library", "public_library"].includes(t))) {
        category = "Library"
      } else if (bestTypes.some(t => ["office", "workplace"].includes(t))) {
        category = "Work"
      } else if (bestTypes.some(t => ["cafe", "coffee", "coffee_shop"].includes(t))) {
        category = "Cafe"
      } else if (bestTypes.some(t => ["subway_station", "bus_station", "train_station"].includes(t))) {
        category = "Commute"
      } else if (bestTypes.some(t => ["street_address", "premise", "residential"].includes(t))) {
        category = "Home"
      }

      const city = data.results?.[0]?.vicinity || "Unknown"
      console.log(`🏢 Base categorized as ${category} in ${city}`)
      
      return { category, city }
    } catch (error) {
      console.error('❌ Google Places API error:', error)
      return { category: "Other", city: "Unknown" }
    }
  }

static async getWeather(lat, lon) {
    try {
      // Use HTTPS and add timeout
      const url = `https://api.weatherapi.com/v1/current.json?key=${WEATHER_API_KEY}&q=${lat},${lon}`
      
      console.log('🌤️ Fetching weather...')
      
      const response = await fetch(url, {
        method: 'GET',
        headers: {
          'Accept': 'application/json',
        },
        // Add timeout for mobile
        timeout: 10000
      }).catch(error => {
        console.error('🌤️ Weather fetch error:', error)
        // Return default if network fails
        return null
      })
      
      if (!response) {
        console.log('🌤️ No weather response, using defaults')
        return { 
          weather: "Unknown", 
          temperature: 20  // Default temp so trigger can categorize
        }
      }
      
      const data = await response.json()
      
      if (data.current) {
        const weather = data.current.condition.text
        const temperature = data.current.temp_c
        
        console.log(`🌤️ Weather: ${weather}, Temp: ${temperature}°C`)
        
        return {
          weather: weather,
          temperature: temperature
        }
      }
      
      return { 
        weather: "Unknown", 
        temperature: 20  // Default temp
      }
    } catch (error) {
      console.error('❌ Weather API error:', error)
      // Return with default temperature so trigger can still categorize
      return { 
        weather: "Unknown", 
        temperature: 20  // Default temp that will be categorized as "nice"
      }
    }
  }

  static async isCarBluetoothConnected() {
    try {
      console.log('🔊 Checking for car Bluetooth connection...')
      
      // TODO: Implement proper Bluetooth car detection with native modules
      // Would check for device names like:
      // "HandsFreeLink", "Uconnect", "SYNC", "MyLink", "Toyota", "Honda", etc.
      
      // For testing, you could manually return true when in your car
      return false // Change to true when testing in your car
    } catch (error) {
      console.error('❌ Bluetooth detection failed:', error)
      return false
    }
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

      const { category, city } = await this.getLocationCategory(latitude, longitude)
      const { weather, temperature } = await this.getWeather(latitude, longitude)

      // Just send lat/lng to backend - let backend handle categorization
      const data = {
        user_id: userId,
        latitude: latitude,
        longitude: longitude,
        location_category: category,
        weather: weather,
        temperature: temperature,
        city: city,
        timestamp: new Date().toISOString()
      }

      const { error } = await supabase
        .from('user_locations')
        .insert(data)

      if (error) {
        console.error('❌ Failed to update user location:', error)
      } else {
        console.log('✅ Saved location data successfully')
        this.lastKnownLocation = { latitude, longitude }
        
        // Trigger backend playlist generation
        this.triggerPlaylistGeneration(userId)
      }

    } catch (error) {
      console.error('❌ Location service error:', error)
    }
  }

  static async triggerPlaylistGeneration(userId) {
    try {
      console.log('🎵 Triggering playlist generation on Render...')
      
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
      console.log('🎵 Render response:', result)
      
    } catch (error) {
      console.error('❌ Failed to trigger playlist generation:', error)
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