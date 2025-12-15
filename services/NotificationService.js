// services/NotificationService.js
import * as Notifications from 'expo-notifications'
import * as Device from 'expo-device'
import { Platform } from 'react-native'
import { supabase } from '../supabase.js'

// Configure how notifications are handled when the app is in the foreground
Notifications.setNotificationHandler({
  handleNotification: async () => ({
    shouldShowAlert: true,
    shouldPlaySound: true,
    shouldSetBadge: false,
  }),
})

class NotificationService {
  static expoPushToken = null

  static async registerForPushNotifications() {
    let token
    
    if (Platform.OS === 'android') {
      await Notifications.setNotificationChannelAsync('default', {
        name: 'default',
        importance: Notifications.AndroidImportance.MAX,
        vibrationPattern: [0, 250, 250, 250],
        lightColor: '#FF231F7C',
      })
    }

    if (Device.isDevice) {
      const { status: existingStatus } = await Notifications.getPermissionsAsync()
      let finalStatus = existingStatus
      
      if (existingStatus !== 'granted') {
        const { status } = await Notifications.requestPermissionsAsync()
        finalStatus = status
      }
      
      if (finalStatus !== 'granted') {
        console.warn('❌ Push notification permission denied')
        return null
      }
      
      try {
        const tokenData = await Notifications.getExpoPushTokenAsync({
          projectId: process.env.EXPO_PROJECT_ID, // Get from your app.config.js
        })
        token = tokenData.data
        console.log('🔔 Push token obtained:', token)
      } catch (error) {
        console.error('❌ Error getting push token:', error)
        return null
      }
    } else {
      console.warn('❌ Must use physical device for Push Notifications')
      return null
    }

    this.expoPushToken = token
    return token
  }

  static async savePushToken(userId, token) {
    try {
      // Save push token to your database (you might need to create this table)
      const { error } = await supabase
        .from('user_push_tokens')
        .upsert({
          user_id: userId,
          push_token: token,
          updated_at: new Date().toISOString()
        })

      if (error) {
        console.error('❌ Failed to save push token:', error)
      } else {
        console.log('✅ Push token saved successfully')
      }
    } catch (error) {
      console.error('❌ Error saving push token:', error)
    }
  }

  static async setupNotifications(userId) {
    const token = await this.registerForPushNotifications()
    // For Firebase, token management is handled automatically
    // No need to save to Supabase database
    
    if (token) {
      console.log('🔔 Push token ready for Firebase:', token)
    }

    // Listen for notifications received while app is running
    Notifications.addNotificationReceivedListener(notification => {
      console.log('🔔 Notification received:', notification)
    })

    // Listen for user tapping on notifications
    Notifications.addNotificationResponseReceivedListener(response => {
      console.log('👆 Notification tapped:', response)
      
      // Handle notification tap - navigate to playlist or home screen
      const data = response.notification.request.content.data
      if (data?.playlistId) {
        // TODO: Navigate to specific playlist
        console.log('📀 Navigate to playlist:', data.playlistId)
      }
    })
  }

  static async sendLocalNotification(title, body, data = {}) {
    await Notifications.scheduleNotificationAsync({
      content: {
        title,
        body,
        data,
        sound: 'default',
      },
      trigger: null, // Send immediately
    })
  }

  // This would be called from your backend when a new playlist is created
  static async notifyNewPlaylist(playlistName, context) {
    const title = "🎵 New playlist ready!"
    const body = `"${playlistName}" is perfect for your current vibe`
    
    await this.sendLocalNotification(title, body, {
      type: 'new_playlist',
      playlistName,
      context
    })
  }
}

export default NotificationService