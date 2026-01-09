import MaterialCommunityIcons from "@expo/vector-icons/MaterialCommunityIcons";
import { LinearGradient } from "expo-linear-gradient";
import {
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from "react-native";

export default function PermissionEducationModal({
  visible,
  onContinue,
  onClose,
  step = 1,
}) {
  const isFirstStep = step === 1;

  return (
    <Modal
      visible={visible}
      animationType="slide"
      transparent={false}
      statusBarTranslucent
    >
      <LinearGradient colors={["#040306", "#131624"]} style={styles.container}>
        <ScrollView
          contentContainerStyle={styles.scrollContent}
          showsVerticalScrollIndicator={false}
        >
          {/* Close button for step 2 */}
          {!isFirstStep && (
            <Pressable style={styles.closeButton} onPress={onClose}>
              <MaterialCommunityIcons
                name="close"
                size={24}
                color="rgba(255,255,255,0.7)"
              />
            </Pressable>
          )}

          <View style={styles.iconContainer}>
            <MaterialCommunityIcons
              name={isFirstStep ? "map-marker-radius" : "map-marker-check"}
              size={80}
              color="#1DB954"
            />
          </View>

          {/* Step indicator */}
          <View style={styles.stepIndicator}>
            <View
              style={[styles.stepDot, isFirstStep && styles.stepDotActive]}
            />
            <View style={styles.stepLine} />
            <View
              style={[styles.stepDot, !isFirstStep && styles.stepDotActive]}
            />
          </View>

          <Text style={styles.stepText}>
            {isFirstStep ? "Step 1 of 2" : "Step 2 of 2"}
          </Text>

          <Text style={styles.title}>
            {isFirstStep
              ? "Enable Location Access"
              : "Allow Background Location"}
          </Text>

          <Text style={styles.description}>
            {isFirstStep
              ? "RITMO creates personalized playlists based on where you are. We need location access to deliver the perfect vibe for every moment."
              : "To build your perfect ambient playlists over time, RITMO needs 'Always' location access. This ensures accurate song labeling even when the app is closed."}
          </Text>

          <View style={styles.benefitsContainer}>
            <View style={styles.benefit}>
              <MaterialCommunityIcons
                name="home-variant"
                size={24}
                color="#1DB954"
              />
              <View style={styles.benefitTextContainer}>
                <Text style={styles.benefitText}>
                  {isFirstStep
                    ? "Location-aware playlists"
                    : "Continuous context tracking"}
                </Text>
                <Text style={styles.benefitSubtext}>
                  {isFirstStep
                    ? "Music that matches your environment"
                    : "Works even when app is in background"}
                </Text>
              </View>
            </View>
            <View style={styles.benefit}>
              <MaterialCommunityIcons
                name="weather-partly-cloudy"
                size={24}
                color="#1DB954"
              />
              <View style={styles.benefitTextContainer}>
                <Text style={styles.benefitText}>
                  {isFirstStep
                    ? "Weather-based moods"
                    : "Real-time weather updates"}
                </Text>
                <Text style={styles.benefitSubtext}>
                  {isFirstStep
                    ? "Sunny vs rainy day playlists"
                    : "Automatic playlist adjustments"}
                </Text>
              </View>
            </View>
            <View style={styles.benefit}>
              <MaterialCommunityIcons name="brain" size={24} color="#1DB954" />
              <View style={styles.benefitTextContainer}>
                <Text style={styles.benefitText}>
                  {isFirstStep
                    ? "Learns your preferences"
                    : "Smarter over time"}
                </Text>
                <Text style={styles.benefitSubtext}>
                  {isFirstStep
                    ? "Personalized recommendations"
                    : "Improves with more context"}
                </Text>
              </View>
            </View>
          </View>

          {/* Visual Instructions */}
          <View style={styles.instructionsContainer}>
            <Text style={styles.instructionsTitle}>
              {isFirstStep ? "On the next screen:" : "Final step:"}
            </Text>

            <View style={styles.instructionStep}>
              <View style={styles.instructionNumber}>
                <Text style={styles.instructionNumberText}>1</Text>
              </View>
              <Text style={styles.instructionText}>
                {isFirstStep
                  ? 'Tap "Allow While Using App"'
                  : 'Select "Always Allow"'}
              </Text>
            </View>

            <View style={styles.instructionStep}>
              <View style={styles.instructionNumber}>
                <Text style={styles.instructionNumberText}>2</Text>
              </View>
              <Text style={styles.instructionText}>
                {isFirstStep
                  ? "We'll ask for background access next"
                  : 'Tap "Change to Always Allow" if needed'}
              </Text>
            </View>

            {/* Visual Demo */}
            <View style={styles.visualDemo}>
              <View style={styles.phoneMockup}>
                <View style={styles.phoneContent}>
                  <Text style={styles.phoneAppName}>RITMO</Text>
                  <Text style={styles.phonePrompt}>
                    Allow RITMO to use your location?
                  </Text>

                  <View style={styles.phoneButtons}>
                    <View
                      style={[styles.phoneButton, styles.phoneButtonHighlight]}
                    >
                      <MaterialCommunityIcons
                        name="check-circle"
                        size={16}
                        color="#007AFF"
                        style={styles.buttonIcon}
                      />
                      <Text
                        style={[
                          styles.phoneButtonText,
                          styles.phoneButtonHighlightText,
                        ]}
                      >
                        {isFirstStep
                          ? "Allow While Using App"
                          : Platform.OS === "ios"
                          ? "Always Allow"
                          : "Allow all the time"}
                      </Text>
                    </View>
                    {/* <View style={styles.phoneButton}>
                      <Text style={styles.phoneButtonText}>
                        {isFirstStep
                          ? "Allow While Using App"
                          : "Allow While Using App"}
                      </Text>
                    </View> */}
                    <View style={styles.phoneButton}>
                      <Text style={styles.phoneButtonText}>
                        {isFirstStep ? "Allow Once" : "Don't Allow"}
                      </Text>
                    </View>
                  </View>
                </View>
              </View>

              <View style={styles.demoArrow}>
                <MaterialCommunityIcons
                  name="arrow-down"
                  size={24}
                  color="#1DB954"
                />
                <Text style={styles.demoHint}>
                  {isFirstStep
                    ? "Tap this option first"
                    : "Select 'Always' for best experience"}
                </Text>
              </View>
            </View>
          </View>

          <Pressable style={styles.continueButton} onPress={onContinue}>
            <Text style={styles.continueButtonText}>
              {isFirstStep
                ? "Continue to Permission"
                : "Enable Background Access"}
            </Text>
            <MaterialCommunityIcons
              name="arrow-right"
              size={20}
              color="white"
            />
          </Pressable>

          {isFirstStep && (
            <Pressable style={styles.skipButton} onPress={onClose}>
              <Text style={styles.skipButtonText}>Skip for now</Text>
              <Text style={styles.skipSubtext}>
                You can enable this later in Settings
              </Text>
            </Pressable>
          )}

          <View style={styles.privacyContainer}>
            <MaterialCommunityIcons
              name="shield-check"
              size={16}
              color="#1DB954"
            />
            <Text style={styles.privacyNote}>
              Your location data is private and encrypted. We only use it to
              create your personalized playlists and never share it with third
              parties.
            </Text>
          </View>
        </ScrollView>
      </LinearGradient>
    </Modal>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  scrollContent: {
    flexGrow: 1,
    padding: 24,
    paddingTop: 60,
    paddingBottom: 40,
  },
  closeButton: {
    position: "absolute",
    top: 50,
    right: 24,
    zIndex: 10,
    padding: 8,
  },
  iconContainer: {
    alignItems: "center",
    marginBottom: 16,
  },
  stepIndicator: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    marginBottom: 8,
  },
  stepDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
    backgroundColor: "rgba(255,255,255,0.3)",
  },
  stepDotActive: {
    backgroundColor: "#1DB954",
    width: 12,
    height: 12,
    borderRadius: 6,
  },
  stepLine: {
    width: 40,
    height: 2,
    backgroundColor: "rgba(255,255,255,0.2)",
    marginHorizontal: 8,
  },
  stepText: {
    fontSize: 14,
    color: "rgba(255,255,255,0.6)",
    textAlign: "center",
    marginBottom: 24,
    fontWeight: "500",
  },
  title: {
    fontSize: 28,
    fontWeight: "bold",
    color: "white",
    textAlign: "center",
    marginBottom: 16,
  },
  description: {
    fontSize: 16,
    color: "rgba(255, 255, 255, 0.8)",
    textAlign: "center",
    lineHeight: 24,
    marginBottom: 32,
  },
  benefitsContainer: {
    marginBottom: 32,
    backgroundColor: "rgba(255,255,255,0.05)",
    borderRadius: 16,
    padding: 20,
  },
  benefit: {
    flexDirection: "row",
    alignItems: "flex-start",
    marginBottom: 20,
  },
  benefitTextContainer: {
    flex: 1,
    marginLeft: 12,
  },
  benefitText: {
    fontSize: 15,
    color: "white",
    fontWeight: "600",
    marginBottom: 2,
  },
  benefitSubtext: {
    fontSize: 13,
    color: "rgba(255,255,255,0.6)",
    lineHeight: 16,
  },
  instructionsContainer: {
    marginBottom: 32,
  },
  instructionsTitle: {
    fontSize: 18,
    fontWeight: "600",
    color: "white",
    marginBottom: 16,
    textAlign: "center",
  },
  instructionStep: {
    flexDirection: "row",
    alignItems: "center",
    marginBottom: 12,
    paddingHorizontal: 8,
  },
  instructionNumber: {
    width: 24,
    height: 24,
    borderRadius: 12,
    backgroundColor: "#1DB954",
    alignItems: "center",
    justifyContent: "center",
    marginRight: 12,
  },
  instructionNumberText: {
    color: "white",
    fontSize: 12,
    fontWeight: "bold",
  },
  instructionText: {
    fontSize: 15,
    color: "white",
    flex: 1,
    lineHeight: 20,
  },
  visualDemo: {
    marginTop: 20,
    alignItems: "center",
  },
  phoneMockup: {
    backgroundColor: "rgba(255, 255, 255, 0.9)",
    borderRadius: 12,
    padding: 2,
    width: 280,
    shadowColor: "#007AFF",
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.3,
    shadowRadius: 8,
    elevation: 8,
  },
  phoneHeader: {
    backgroundColor: "#000",
    paddingVertical: 8,
    borderTopLeftRadius: 10,
    borderTopRightRadius: 10,
    alignItems: "center",
  },
  phoneTime: {
    color: "white",
    fontSize: 14,
    fontWeight: "600",
  },
  phoneContent: {
    padding: 20,
    backgroundColor: "white",
    borderBottomLeftRadius: 10,
    borderBottomRightRadius: 10,
  },
  phoneAppName: {
    fontSize: 18,
    fontWeight: "bold",
    color: "#000",
    textAlign: "center",
    marginBottom: 8,
  },
  phonePrompt: {
    fontSize: 16,
    color: "#666",
    textAlign: "center",
    marginBottom: 20,
    lineHeight: 20,
  },
  phoneButtons: {
    gap: 8,
  },
  phoneButton: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    paddingVertical: 12,
    borderWidth: 1,
    borderColor: "#E5E5E5",
    borderRadius: 8,
  },
  phoneButtonHighlight: {
    borderColor: "#007AFF",
    backgroundColor: "rgba(0, 122, 255, 0.1)",
  },
  buttonIcon: {
    marginRight: 6,
  },
  phoneButtonText: {
    fontSize: 16,
    color: "#007AFF",
    fontWeight: "500",
  },
  phoneButtonHighlightText: {
    color: "#007AFF",
    fontWeight: "600",
  },
  demoArrow: {
    alignItems: "center",
    marginTop: 16,
  },
  demoHint: {
    color: "#1DB954",
    fontSize: 14,
    fontWeight: "600",
    marginTop: 8,
    textAlign: "center",
  },
  continueButton: {
    backgroundColor: "#1DB954",
    paddingVertical: 16,
    paddingHorizontal: 32,
    borderRadius: 30,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    marginBottom: 12,
    shadowColor: "#1DB954",
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.3,
    shadowRadius: 8,
    elevation: 8,
  },
  continueButtonText: {
    color: "white",
    fontSize: 18,
    fontWeight: "600",
    marginRight: 8,
  },
  skipButton: {
    paddingVertical: 12,
    paddingHorizontal: 32,
    borderRadius: 30,
    alignItems: "center",
    marginBottom: 16,
  },
  skipButtonText: {
    color: "rgba(255, 255, 255, 0.6)",
    fontSize: 16,
    fontWeight: "500",
  },
  skipSubtext: {
    color: "rgba(255, 255, 255, 0.4)",
    fontSize: 12,
    marginTop: 4,
  },
  privacyContainer: {
    flexDirection: "row",
    alignItems: "flex-start",
    backgroundColor: "rgba(76, 175, 80, 0.1)",
    padding: 16,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: "rgba(76, 175, 80, 0.3)",
  },
  privacyNote: {
    fontSize: 13,
    color: "rgba(255, 255, 255, 0.7)",
    lineHeight: 18,
    marginLeft: 8,
    flex: 1,
  },
});
