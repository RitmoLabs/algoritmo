// onboardNewUser.js - SIMPLIFIED

import * as Localization from "expo-localization";
import { supabase } from "../../supabase.js";

export async function onboardNewUser(user) {
  const userId = user.id;
  // The timezone should be passed in the user object from AuthScreen
  const timezone =
    user.user_metadata?.timezone || Localization.timezone || "UTC";

  // console.log('🆔 Onboarding user:', userId)
  // console.log('🌍 Device timezone:', timezone)

  // 1️⃣ Upsert into `users` table
  // This is the primary job of this function now.
  const { error: userError } = await supabase.from("users").upsert(
    {
      id: userId,
      timezone,
    },
    {
      onConflict: "id",
    }
  );

  if (userError) {
    console.error("❌ Failed to insert into users table:", userError.message);
    // Don't throw an error for this, just log it. The primary function can continue.
  }

  // 2️⃣ The active_listeners logic has been REMOVED from here.
  // It is now handled exclusively in AuthScreen.js, which is more reliable.

  console.log("✅ User onboarded (users table updated):", userId);
}
