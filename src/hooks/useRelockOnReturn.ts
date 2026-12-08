import { useEffect, useRef } from "react";
import { AppState } from "react-native";

import { FEATURES } from "@/config/features";
import { useAuthStore } from "@/store/authStore";
import { useAppLockStore } from "@/store/appLockStore";

/**
 * Locks the student app again when the student leaves it and comes back
 * after FEATURES.relockAfterMs. Short trips away (for example the phone's own
 * PIN screen) do not lock it.
 */
export function useRelockOnReturn() {
  const isStudent = useAuthStore((s) => s.user?.role === "student");
  const lock = useAppLockStore((s) => s.lock);
  const leftAt = useRef<number | null>(null);

  useEffect(() => {
    if (!FEATURES.relockOnReturn || !isStudent) return;

    const sub = AppState.addEventListener("change", (next) => {
      if (next === "background") {
        leftAt.current = Date.now();
        return;
      }
      if (next === "active") {
        const t = leftAt.current;
        leftAt.current = null;
        if (t !== null && Date.now() - t >= FEATURES.relockAfterMs) lock();
      }
    });

    return () => sub.remove();
  }, [isStudent, lock]);
}