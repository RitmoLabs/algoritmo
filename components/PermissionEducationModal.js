// components/PermissionEducationModal.js
import React from 'react'
import { View, Text, Modal, StyleSheet, Pressable, Image, ScrollView } from 'react-native'
import { LinearGradient } from 'expo-linear-gradient'
import MaterialCommunityIcons from '@expo/vector-icons/MaterialCommunityIcons'

export default function PermissionEducationModal({ visible, onContinue, step }) {
  const isFirstStep = step === 1

  return (
    <Modal
      visible={visible}
      animationType="slide"
      transparent={false}
      statusBarTranslucent
    >
      <LinearGradient colors={['#040306', '#131624']} style={styles.container}>
        <ScrollView contentContainerStyle={styles.scrollContent}>
          <View style={styles.iconContainer}>
            <MaterialCommunityIcons 
              name={isFirstStep ? "map-marker-radius" : "map-marker-check"} 
              size={80} 
              color="#1DB954" 
            />
          </View>

          <Text style={styles.title}>
            {isFirstStep ? 'Location for Smart Playlists' : 'Enable Background Tracking'}
          </Text>

          <Text style={styles.description}>
            {isFirstStep 
              ? 'RITMO creates personalized playlists based on where you are - home, gym, commute, or cafe. We need your location to deliver the perfect vibe for every moment.'
              : 'To label every song you listen to with accurate context, RITMO needs to track your location in the background. This builds your perfect ambient playlists over time.'
            }
          </Text>

          <View style={styles.benefitsContainer}>
            <View style={styles.benefit}>
              <MaterialCommunityIcons name="home-variant" size={24} color="#1DB954" />
              <Text style={styles.benefitText}>
                {isFirstStep ? 'Context-aware recommendations' : 'Every song gets location context'}
              </Text>
            </View>
            <View style={styles.benefit}>
              <MaterialCommunityIcons name="lightning-bolt" size={24} color="#1DB954" />
              <Text style={styles.benefitText}>
                {isFirstStep ? 'Instant playlist updates' : 'Seamless tracking while listening'}
              </Text>
            </View>
            <View style={styles.benefit}>
              <MaterialCommunityIcons name="brain" size={24} color="#1DB954" />
              <Text style={styles.benefitText}>
                {isFirstStep ? 'Learns your patterns' : 'Smarter recommendations over time'}
              </Text>
            </View>
          </View>

          {/* Placeholder for screenshot - replace with actual iOS permission dialog screenshot */}
          <View style={styles.screenshotContainer}>
            <View style={styles.screenshotPlaceholder}>
              <MaterialCommunityIcons name="cellphone-screenshot" size={60} color="rgba(255,255,255,0.3)" />
              <Text style={styles.screenshotText}>
                {isFirstStep 
                  ? 'Tap "While Using App" on the next screen'
                  : 'Tap "Change to Always Allow" on the next screen'
                }
              </Text>
            </View>
            <Text style={styles.screenshotCaption}>
              {isFirstStep 
                ? 'We\'ll ask for full background access in the next step'
                : 'This enables accurate song labeling for better playlists'
              }
            </Text>
          </View>

          <Pressable style={styles.continueButton} onPress={onContinue}>
            <Text style={styles.continueButtonText}>
              {isFirstStep ? 'I Understand' : 'Ready to Enable'}
            </Text>
            <MaterialCommunityIcons name="arrow-right" size={20} color="white" />
          </Pressable>

          <Text style={styles.privacyNote}>
            Your location data is private and never shared. It's only used to create your personalized playlists.
          </Text>
        </ScrollView>
      </LinearGradient>
    </Modal>
  )
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  scrollContent: {
    flexGrow: 1,
    padding: 24,
    paddingTop: 60,
  },
  iconContainer: {
    alignItems: 'center',
    marginBottom: 24,
  },
  title: {
    fontSize: 28,
    fontWeight: 'bold',
    color: 'white',
    textAlign: 'center',
    marginBottom: 16,
  },
  description: {
    fontSize: 16,
    color: 'rgba(255, 255, 255, 0.8)',
    textAlign: 'center',
    lineHeight: 24,
    marginBottom: 32,
  },
  benefitsContainer: {
    marginBottom: 32,
  },
  benefit: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 16,
    paddingHorizontal: 16,
  },
  benefitText: {
    fontSize: 15,
    color: 'white',
    marginLeft: 12,
    flex: 1,
  },
  screenshotContainer: {
    marginBottom: 32,
  },
  screenshotPlaceholder: {
    backgroundColor: 'rgba(255, 255, 255, 0.05)',
    borderRadius: 12,
    padding: 40,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 2,
    borderColor: 'rgba(29, 185, 84, 0.3)',
    borderStyle: 'dashed',
  },
  screenshotText: {
    color: 'rgba(255, 255, 255, 0.6)',
    fontSize: 14,
    marginTop: 12,
    textAlign: 'center',
  },
  screenshotCaption: {
    fontSize: 13,
    color: 'rgba(255, 255, 255, 0.6)',
    textAlign: 'center',
    marginTop: 12,
    fontStyle: 'italic',
  },
  continueButton: {
    backgroundColor: '#1DB954',
    paddingVertical: 16,
    paddingHorizontal: 32,
    borderRadius: 30,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 16,
  },
  continueButtonText: {
    color: 'white',
    fontSize: 18,
    fontWeight: '600',
    marginRight: 8,
  },
  privacyNote: {
    fontSize: 12,
    color: 'rgba(255, 255, 255, 0.5)',
    textAlign: 'center',
    lineHeight: 18,
  },
})