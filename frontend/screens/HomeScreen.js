// /screens/HomeScreen.js
import React from 'react'
import { View, Text, Button, StyleSheet } from 'react-native'
import { supabase } from '../supabase'

export default function HomeScreen({ user }) {
  const signOut = async () => {
    await supabase.auth.signOut()
  }

  const displayName = 
    user.user_metadata?.full_name || user.email

  return (
    <View style={styles.container}>
      <Text style={styles.title}>Welcome back, {displayName}</Text>
      <Button title="Sign Out" onPress={signOut} />
    </View>
  )
}

const styles = StyleSheet.create({
  container: { flex:1, justifyContent:'center', alignItems:'center', padding:24 },
  title:     { fontSize:24, marginBottom:16 }
})