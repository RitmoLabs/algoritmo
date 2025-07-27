import 'react-native-url-polyfill/auto'
import React, { useState, useEffect } from 'react'
import { NavigationContainer } from '@react-navigation/native'
import * as Localization from 'expo-localization'
import { supabase } from './supabase'

import AuthScreen   from './screens/AuthScreen'
import BottomTabs   from './navigation/BottomTabs'

export default function App() {
  const [user, setUser] = useState(null)

  useEffect(() => {
    // 1) Subscribe to login/logout
    const {
      data: { subscription }
    } = supabase.auth.onAuthStateChange((_, session) => {
      const u = session?.user
      if (u) {
        // Persist their timezone
        supabase
          .from('users')
          .upsert(
            { id: u.id, timezone: Localization.timezone },
            { onConflict: ['id'] }
          )
          .catch(e => console.warn('Users upsert failed:', e.message))
        setUser(u)
      } else {
        setUser(null)
      }
    })

    // 2) On mount, check if we already have a session
    supabase.auth.getSession().then(({ data: { session } }) => {
      if (session?.user) {
        setUser(session.user)
      }
    })

    return () => subscription.unsubscribe()
  }, [])

  return (
    <NavigationContainer>
      {user
        ? <BottomTabs />
        : <AuthScreen onSignIn={setUser} />
      }
    </NavigationContainer>
  )
}