// screens/AuthScreen.js - FIXED with correct token storage
import * as AuthSession from "expo-auth-session";
import { useAuthRequest } from "expo-auth-session";
import Constants from "expo-constants";
import { LinearGradient } from "expo-linear-gradient";
import * as WebBrowser from "expo-web-browser";
import { useEffect, useState } from "react";
import {
  Alert,
  Image,
  Pressable,
  SafeAreaView,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { supabase } from "../../supabase";
import { hasInternet } from "../constants/CommonHelpers";
import { showToast } from "../constants/ToastConfig";
import { onboardNewUser } from "../utils/onboardNewUser";

const extras = Constants.expoConfig?.extra ||
  Constants.manifest?.extra || {
    SPOTIFY_CLIENT_ID: process.env.SPOTIFY_CLIENT_ID,
    SPOTIFY_CLIENT_SECRET: process.env.SPOTIFY_CLIENT_SECRET,
  };

const clientId = extras.SPOTIFY_CLIENT_ID;

WebBrowser.maybeCompleteAuthSession();

const discovery = {
  authorizationEndpoint: "https://accounts.spotify.com/authorize",
  tokenEndpoint: "https://accounts.spotify.com/api/token",
};

export default function AuthScreen() {
  const [loading, setLoading] = useState(false);

  const redirectUri = AuthSession.makeRedirectUri({
    scheme: "ritmo",
    path: "auth",
    useProxy: false,
  });

  // console.log("🔗 redirectUri =", redirectUri);
  // console.log("🎵 clientId =", clientId);

  // CRITICAL: Use show_dialog and access_type to force refresh token
  const [request, response, promptAsync] = useAuthRequest(
    {
      clientId,
      scopes: [
        "user-read-email",
        "user-read-recently-played",
        "user-read-currently-playing",
        "playlist-read-private",
        "playlist-modify-private",
        "playlist-modify-public",
        "user-read-playback-state",
        "user-library-read",
        "streaming", // Added for better playback access
      ],
      redirectUri,
      usePKCE: true,
      responseType: "code",
      // Force showing the authorization dialog
      extraParams: {
        show_dialog: "true", // Forces re-authorization
        access_type: "offline", // Ensures refresh token is returned
      },
    },
    discovery
  );

  useEffect(() => {
    const handleAuthResponse = async () => {
      if (response?.type === "success" && response.params?.code) {
        // console.log("✅ Got auth code:", response.params.code);
        setLoading(true);

        try {
          // Step 1: Exchange code for Spotify tokens using PKCE
          // console.log("🔄 Exchanging code for tokens...");
          // console.log(
          //   "📝 Code verifier:",
          //   request.codeVerifier ? "Present" : "Missing"
          // );

          const tokenRequestBody = new URLSearchParams({
            grant_type: "authorization_code",
            code: response.params.code,
            redirect_uri: redirectUri,
            client_id: clientId,
            code_verifier: request.codeVerifier,
          }).toString();

          const tokenResponse = await fetch(
            "https://accounts.spotify.com/api/token",
            {
              method: "POST",
              headers: {
                "Content-Type": "application/x-www-form-urlencoded",
              },
              body: tokenRequestBody,
            }
          );

          const tokenText = await tokenResponse.text();
          // console.log("📥 Token response status:", tokenResponse.status);

          let tokens;
          try {
            tokens = JSON.parse(tokenText);
          } catch (e) {
            console.error("❌ Failed to parse token response:", tokenText);
            throw new Error("Invalid token response from Spotify");
          }

          // console.log("🔑 Spotify tokens received:", {
          //   access_token: tokens.access_token
          //     ? `Present (${tokens.access_token.substring(0, 10)}...)`
          //     : "Missing",
          //   refresh_token: tokens.refresh_token
          //     ? `Present (${tokens.refresh_token.substring(0, 10)}...)`
          //     : "Missing",
          //   expires_in: tokens.expires_in,
          //   scope: tokens.scope,
          // });

          // console.log(
          //   "💾 Storing original refresh token without testing to prevent rotation..."
          // );

          if (!tokens.access_token) {
            throw new Error("No access token received from Spotify");
          }

          if (!tokens.refresh_token) {
            console.warn(
              "⚠️ WARNING: No refresh token received! This might be because:"
            );
            console.warn("  1. User didn't approve all scopes");
            console.warn("  2. User has already authorized the app before");
            console.warn("  3. PKCE flow issue");
            Alert.alert(
              "Spotify Connection Issue",
              "Spotify did not provide a refresh token. You may need to disconnect and reconnect your Spotify account in Settings.",
              [{ text: "OK" }]
            );
          }

          // Step 2: Get Spotify user profile
          const profileResponse = await fetch("https://api.spotify.com/v1/me", {
            headers: {
              Authorization: `Bearer ${tokens.access_token}`,
            },
          });

          const profileText = await profileResponse.text();
          // console.log("profileText", profileText);
          let profileJson;

          try {
            profileJson = JSON.parse(profileText);
          } catch {
            profileJson = null;
          }

          if (!profileResponse.ok) {
            if (profileResponse.status === 403) {
              Alert.alert(
                "Spotify Developer Access",
                "Spotify returned a 403 error. Please ensure your Spotify account is added as a tester in developer.spotify.com under 'Users and Access'."
              );
            } else if (profileResponse.status === 401) {
              Alert.alert(
                "Invalid Token",
                "Spotify rejected the access token. Please reconnect your Spotify account."
              );
            } else {
              Alert.alert(
                "Spotify Error",
                `Spotify returned an unexpected error (${profileResponse.status}).`
              );
            }
          }

          const profile = profileJson;
          // console.log("👤 Spotify profile:", profile);

          // // const profile = await profileResponse.json();
          // console.log("👤 Spotify profile:", {
          //   id: profile.id,
          //   email: profile.email,
          //   display_name: profile.display_name,
          // });

          const deviceTimezone =
            Intl.DateTimeFormat().resolvedOptions().timeZone;
          // console.log(`🕐 Device timezone detected: ${deviceTimezone}`);

          // Step 3: Try to sign in first (most users are returning)
          let user = null;
          let session = null;

          // console.log("👤 Attempting sign in for returning user...");
          const { data: signInData, error: signInError } =
            await supabase.auth.signInWithPassword({
              email: profile.email,
              password: `spotify_${profile.id}_${profile.email}`,
            });

          if (signInData?.user) {
            // Existing user - update tokens and profile data
            // console.log("✅ Sign in successful for existing user");
            user = signInData.user;
            session = signInData.session;

            if (tokens.refresh_token) {
              const { error: updateError } = await supabase.auth.updateUser({
                data: {
                  full_name: profile.display_name,
                  spotify_access_token: tokens.access_token,
                  spotify_refresh_token: tokens.refresh_token,
                },
              });
              if (updateError)
                console.warn("⚠️ Failed to update user metadata:", updateError);
            }
          } else {
            // Try alternate password
            console.log(
              "⚠️ Primary sign in failed, trying alternate password..."
            );
            const { data: altSignInData, error: altSignInError } =
              await supabase.auth.signInWithPassword({
                email: profile.email,
                password: `spotify_${profile.id}_temp`,
              });

            if (altSignInData?.user) {
              user = altSignInData.user;
              session = altSignInData.session;

              if (tokens.refresh_token) {
                const { error: updateError } = await supabase.auth.updateUser({
                  data: {
                    full_name: profile.display_name,
                    spotify_access_token: tokens.access_token,
                    spotify_refresh_token: tokens.refresh_token,
                  },
                });
                if (updateError)
                  console.warn(
                    "⚠️ Failed to update user metadata:",
                    updateError
                  );
              }
            } else {
              // New user - create account
              console.log("👤 Creating new user...");
              const { data: signUpData, error: signUpError } =
                await supabase.auth.signUp({
                  email: profile.email,
                  password: `spotify_${profile.id}_${profile.email}`,
                  options: {
                    data: {
                      full_name: profile.display_name,
                      spotify_id: profile.id,
                      avatar_url: profile.images?.[0]?.url,
                      spotify_access_token: tokens.access_token,
                      spotify_refresh_token:
                        tokens.refresh_token || "PENDING_REFRESH_TOKEN",
                    },
                  },
                });

              if (signUpError) throw signUpError;

              const { data: newSignInData, error: newSignInError } =
                await supabase.auth.signInWithPassword({
                  email: profile.email,
                  password: `spotify_${profile.id}_${profile.email}`,
                });

              if (newSignInError) throw newSignInError;

              user = newSignInData?.user;
              session = newSignInData?.session;
            }
          }

          if (user) {
            // Step 4: CRITICAL - Store the refresh token in active_listeners
            const refreshTokenToStore =
              tokens.refresh_token || `MANUAL_${profile.id}_${Date.now()}`;

            console.log("💾 Storing refresh token in active_listeners...");
            const { error: listenerError } = await supabase
              .from("active_listeners")
              .upsert(
                {
                  user_id: user.id,
                  spotify_refresh_token: refreshTokenToStore,
                  is_listening: false,
                  last_checked: new Date().toISOString(),
                },
                {
                  onConflict: "user_id",
                }
              );

            if (listenerError) {
              console.error("❌ Failed to store refresh token:", listenerError);
              Alert.alert(
                "Setup Incomplete",
                "Account created but Spotify connection failed. You may need to reconnect in Settings.",
                [{ text: "OK" }]
              );
            } else {
              console.log(
                "✅ Refresh token stored successfully in active_listeners."
              );
            }

            // Step 5: Onboard user (to set timezone etc.) and sign in
            const userWithOnboardingData = {
              ...user,
              user_metadata: {
                ...user.user_metadata,
                spotify_refresh_token: tokens.refresh_token,
                spotify_access_token: tokens.access_token,
                timezone: deviceTimezone,
              },
            };

            try {
              await onboardNewUser(userWithOnboardingData);
              console.log("✅ User onboarded successfully");
            } catch (onboardError) {
              console.error("⚠️ Onboarding error (non-fatal):", onboardError);
            }

            // onSignIn(user);
          } else {
            throw new Error("Failed to create or sign in user");
          }
        } catch (err) {
          console.error("❌ Auth process failed:", err);
          Alert.alert(
            "Authentication Error",
            err.message || "Failed to authenticate with Spotify"
          );
        } finally {
          setLoading(false);
        }
      } else if (response?.type === "error") {
        console.error("❌ Auth error:", response.error);
        Alert.alert(
          "Authentication Error",
          response.error?.description || "Authentication failed"
        );
      }
    };

    handleAuthResponse();
  }, [response]);

  const onSpotifyPress = async () => {
    const isConnected = await hasInternet();
    if (!isConnected) {
      showToast("info", "Info", "No Internet Connection");

      return;
    }

    if (!request) {
      Alert.alert("Auth not ready", "Please wait a moment and try again");
      return;
    }
    setLoading(true);
    // console.log("🚀 Starting OAuth flow...");
    // console.log("📋 Request details:", {
    //   clientId: request.clientId,
    //   redirectUri: request.redirectUri,
    //   scopes: request.scopes,
    //   codeChallenge: request.codeChallenge ? "Present" : "Missing",
    // });
    const result = await promptAsync();
    // console.log("🎯 OAuth prompt result:", result);
    setLoading(false);
  };

  return (
    <LinearGradient colors={["#040306", "#131624"]} style={styles.container}>
      <SafeAreaView style={{ height: 80 }} />
      <View style={styles.content}>
        <Image
          source={require("../../assets/images/splash.png")}
          style={styles.logo}
          resizeMode="contain"
        />
        <Text style={styles.tagline}>
          Your songs exactly when you want to hear them.
        </Text>
        <Pressable
          style={[styles.button, (!request || loading) && { opacity: 0.5 }]}
          onPress={onSpotifyPress}
          disabled={loading || !request}
        >
          <Text style={styles.buttonText}>
            {loading ? "Connecting..." : "Continue with Spotify"}
          </Text>
        </Pressable>
      </View>
    </LinearGradient>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  content: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    padding: 16,
  },
  logo: { width: 150, height: 150 },
  tagline: {
    color: "#fff",
    fontSize: 30,
    fontWeight: "bold",
    textAlign: "center",
    marginTop: 40,
  },
  button: {
    backgroundColor: "#1DB954",
    padding: 10,
    marginTop: 40,
    width: 300,
    borderRadius: 25,
    alignItems: "center",
  },
  buttonText: { color: "#fff", fontSize: 18, fontWeight: "600" },
});
