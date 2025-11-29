import NetInfo from "@react-native-community/netinfo";
export const hasInternet = async () => {
  let networkState = false;
  await NetInfo.fetch().then((state) => {
    networkState = state.isConnected;
  });
  return networkState;
};

export const generatePlaylistName = (context) => {
  if (!context) return "My RITMO Playlist";

  const timeMap = {
    morning: "Morning",
    afternoon: "Afternoon",
    evening: "Evening",
    night: "Night",
  };

  const dayMap = {
    0: "Sunday",
    1: "Monday",
    2: "Tuesday",
    3: "Wednesday",
    4: "Thursday",
    5: "Friday",
    6: "Saturday",
  };

  const time = timeMap[context.time_of_day_category];
  const day = dayMap[context.day_of_week_category];

  // Build name parts, excluding "unknown" values
  const nameParts = [];

  // Add weather first (if available and not "unknown" or "nice")
  if (
    context.weather_category &&
    context.weather_category !== "unknown" &&
    context.weather_category.toLowerCase() !== "nice"
  ) {
    nameParts.push(capitalizeFirstLetter(context.weather_category));
  }

  // Add day and time (these should always be available)
  if (day && time) {
    nameParts.push(`${day} ${time}`);
  }

  // Add location (if available and not "unknown")
  if (context.location_category && context.location_category !== "unknown") {
    nameParts.push(capitalizeFirstLetter(context.location_category));
  }

  // Add "Vibes" at the end
  nameParts.push("Vibes");

  let name = nameParts.join(" ").trim();

  // If we only have "Vibes" (all parts were unknown), use default name
  if (name === "Vibes" || !name) {
    name = "My RITMO Playlist";
  }

  // Replace unsupported characters for Spotify playlist names
  name = name.replace(/[^a-zA-Z0-9\s]/g, "");

  console.log("🎵 Generated playlist name:", name);
  return name;
};
const capitalizeFirstLetter = (string) => {
  if (!string) return "";
  return string.charAt(0).toUpperCase() + string.slice(1);
};
export const getGreeting = (timeOfDay, userTimezone) => {
  // If no timeOfDay value comes from your ML / API
  if (!timeOfDay) {
    const now = new Date();
    const userTime = new Date(
      now.toLocaleString("en-US", { timeZone: userTimezone })
    );
    const hour = userTime.getHours();

    if (hour < 12) return "Good morning";
    if (hour < 17) return "Good afternoon";
    if (hour < 22) return "Good evening";
    return "Good night";
  }

  switch (timeOfDay) {
    case "morning":
      return "Good morning";

    case "afternoon":
      return "Good afternoon";

    case "evening":
      return "Good evening";

    case "night":
      return "Good night";

    default:
      return "Good day";
  }
};
export const shuffleArray = (array) => {
  const newArray = [...array];
  for (let i = newArray.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [newArray[i], newArray[j]] = [newArray[j], newArray[i]];
  }
  return newArray;
};
export const getDayName = (dayNumber) => {
  const dayNames = [
    "Sunday",
    "Monday",
    "Tuesday",
    "Wednesday",
    "Thursday",
    "Friday",
    "Saturday",
  ];
  return dayNames[dayNumber];
};
export const isSafe = (val) => {
  return !(
    val === null ||
    val === undefined ||
    val === "" ||
    val === "unknown" ||
    val === "Unknown"
  );
};
export // Universal context validator
const isContextValid = (context) => {
  if (!context) return false;

  for (const [key, value] of Object.entries(context)) {
    if (
      value === undefined ||
      value === null ||
      value === "" ||
      value === "unknown" ||
      value === "Unknown"
    ) {
      console.log(`❌ Invalid context detected: ${key} = ${value}`);
      return false;
    }
  }

  return true;
};
