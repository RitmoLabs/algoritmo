// services/ContextService.js
import { useContextStore } from '../store/contextStore';
import { supabase } from '../supabase';

/**
 * Fetches the latest context (location data) for a user and updates the context store
 * @param {string} userId - The user ID to fetch context for
 * @returns {Promise<Object|null>} - The context data or null if not found
 */
export const fetchAndUpdateContext = async (userId) => {
  if (!userId) {
    console.warn('⚠️ [ContextService] No userId provided');
    return null;
  }

  try {
    const { data: locationData, error } = await supabase
      .from('user_locations')
      .select('user_id, latitude, longitude, location_category, time_of_day, time_of_day_category, day_of_week, day_of_week_category, weather_category, timestamp')
      .eq('user_id', userId)
      .order('timestamp', { ascending: false })
      .limit(1)
      .single();

    if (error) {
      // If no location data exists, that's okay - just return null
      if (error.code === 'PGRST116') {
        console.log('ℹ️ [ContextService] No location data available for user');
        return null;
      }
      throw error;
    }

    if (locationData) {
      useContextStore.getState().setCurrentContext(locationData);
      console.log('✅ [ContextService] Context updated successfully');
      return locationData;
    }

    return null;
  } catch (error) {
    console.error('❌ [ContextService] Error fetching context:', error);
    return null;
  }
};
