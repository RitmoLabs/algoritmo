// screens/PlaylistsScreen.js
import React from 'react'
import { View, Text, StyleSheet } from 'react-native'

export default function PlaylistsScreen() {
  // later you'll fetch the list of all generated playlists here
  return (
    <View style={styles.container}>
      <Text style={styles.title}>Your Playlists</Text>
      {/* TODO: FlatList of playlists with “Listen on Spotify” buttons */}
    </View>
  )
}

const styles = StyleSheet.create({
  container: { flex:1, padding:24, backgroundColor:'#000' },
  title:     { fontSize:24, color:'#fff', marginBottom:16 },
})