export function formatTimestamp(date) {
  if (!date) return;
  const pad = (n, z = 2) => n.toString().padStart(z, "0");
  const ms = (date.getMilliseconds() * 1000).toString().padStart(6, "0"); // microseconds
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(
    date.getDate()
  )} ${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(
    date.getSeconds()
  )}.${ms}`;
}
export const getTimeOfDayCategory = (date) => {
  if (!date) return;
  const hour = date.getHours();
  if (hour >= 5 && hour < 12) return "morning";
  if (hour >= 12 && hour < 17) return "afternoon";
  if (hour >= 17 && hour < 22) return "evening";
  return "night";
};
export const getDayOfWeekCategory = (date) => {
  if (!date) return;
  return date.getDay();
};
