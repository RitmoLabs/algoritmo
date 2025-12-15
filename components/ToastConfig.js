import { StyleSheet, Text, View } from "react-native";
import Toast from "react-native-toast-message";

export const toastConfig = {
  success: ({ text1, text2 }) => (
    <View style={[styles.toastContainer, styles.success]}>
      <Text style={styles.text1}>{text1}</Text>
      {text2 ? <Text style={styles.text2}>{text2}</Text> : null}
    </View>
  ),
  error: ({ text1, text2 }) => (
    <View style={[styles.toastContainer, styles.error]}>
      <Text style={styles.text1}>{text1}</Text>
      {text2 ? <Text style={styles.text2}>{text2}</Text> : null}
    </View>
  ),
  info: ({ text1, text2 }) => (
    <View style={[styles.toastContainer, styles.info]}>
      <Text style={styles.text1}>{text1}</Text>
      {text2 ? <Text style={styles.text2}>{text2}</Text> : null}
    </View>
  ),
};

export const showToast = (type, text1, message) => {
  Toast.show({
    type: type,
    text1: text1,
    text2: message,
    visibilityTime: 3000,
    position: "bottom",
  });
};

const styles = StyleSheet.create({
  toastContainer: {
    width: "90%",
    padding: 10,
    borderRadius: 8,
    marginTop: 10,
    shadowColor: "#000",
    shadowOpacity: 0.1,
    shadowRadius: 4,
    elevation: 5,
    alignSelf: "center",
    zIndex: 9999,
  },
  success: {
    backgroundColor: "#d4edda",
    borderLeftColor: "#1DB954",
    borderLeftWidth: 5,
  },
  error: {
    backgroundColor: "#f8d7da",
    borderLeftColor: "#dc3545",
    borderLeftWidth: 5,
  },
  info: {
    backgroundColor: "#d1ecf1",
    borderLeftColor: "#17a2b8",
    borderLeftWidth: 5,
  },
  text1: {
    fontSize: 16,
    fontFamily: "Proxima Nova Bold",
    color: "#434343",
  },
  text2: {
    fontSize: 14,
    fontFamily: "ProximaNova-Semibold",
    color: "#434343",
  },
});