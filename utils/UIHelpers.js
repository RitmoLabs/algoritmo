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

export function formatTimestamp(date) {
  if (!date) return;
  const pad = (n, z = 2) => n.toString().padStart(z, "0");
  const ms = (date.getMilliseconds() * 1000).toString().padStart(6, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(
    date.getDate()
  )} ${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(
    date.getSeconds()
  )}.${ms}`;
}

// Frontend execution guard - prevents UI hangs on incomplete context
export const isContextValid = (context) => {
  if (!context) return false;

  for (const [key, value] of Object.entries(context)) {
    if (
      value === undefined ||
      value === null ||
      value === "" ||
      value === "unknown" ||
      value === "Unknown"
    ) {
      console.log(`⚠️ Invalid context detected: ${key} = ${value}`);
      return false;
    }
  }

  return true;
};