import { Platform } from "react-native";
import * as SecureStore from "expo-secure-store";

import { isSupabaseEnabled } from "@/supabase/client";
import {
  confirmDeviceLockOnDevice,
  confirmFingerprintOnDevice,
  getUnlockStatus,
  saveDeviceLockEnrolment,
  saveFingerprintEnrolment,
  type PromptResult,
} from "@/services/biometricService";

/**
 * The two ways a student can open the app.
 *   fingerprint  = the phone's fingerprint sensor
 *   device_lock  = the phone's PIN (screen lock)
 * These names match the values stored in the database (student_biometrics.method).
 */
export type UnlockMethod = "fingerprint" | "device_lock";

export const UNLOCK_METHOD_LABEL: Record<UnlockMethod, string> = {
  fingerprint: "Fingerprint",
  device_lock: "PIN",
};

const keyFor = (userId: string) => `mut_unlock_method_${userId}`;

function isUnlockMethod(v: unknown): v is UnlockMethod {
  return v === "fingerprint" || v === "device_lock";
}

// ---------------------------------------------------------------------------
// Local copy (so the lock screen still works without internet)
// ---------------------------------------------------------------------------

export async function getChosenMethod(userId: string): Promise<UnlockMethod | null> {
  if (!userId) return null;
  try {
    const raw =
      Platform.OS === "web"
        ? globalThis.localStorage?.getItem(keyFor(userId)) ?? null
        : await SecureStore.getItemAsync(keyFor(userId));
    return isUnlockMethod(raw) ? raw : null;
  } catch {
    return null;
  }
}

export async function setChosenMethod(userId: string, method: UnlockMethod): Promise<void> {
  if (!userId) return;
  try {
    if (Platform.OS === "web") globalThis.localStorage?.setItem(keyFor(userId), method);
    else await SecureStore.setItemAsync(keyFor(userId), method);
  } catch {
    /* the server copy still exists */
  }
}

// ---------------------------------------------------------------------------
// Phone checks
// ---------------------------------------------------------------------------

/** Ask the phone to confirm the chosen method right now. */
export function verifyMethodOnDevice(method: UnlockMethod, promptMessage: string): Promise<PromptResult> {
  return method === "fingerprint"
    ? confirmFingerprintOnDevice(promptMessage)
    : confirmDeviceLockOnDevice(promptMessage);
}

// ---------------------------------------------------------------------------
// Saving / finding the choice
// ---------------------------------------------------------------------------

/**
 * Remember the student's choice on the server (when online mode is on) and on
 * this phone. Needs a signed-in student. Throws if the server save fails.
 */
export async function saveChosenMethod(userId: string, method: UnlockMethod): Promise<void> {
  if (isSupabaseEnabled()) {
    if (method === "fingerprint") await saveFingerprintEnrolment();
    else await saveDeviceLockEnrolment();
  }
  await setChosenMethod(userId, method);
}

/**
 * Which method must this student use to open the app?
 *   "fingerprint" | "device_lock" -> use it
 *   "choose"                      -> nothing valid on record: ask them to pick one
 *   null                          -> could not find out (offline and nothing saved here)
 */
export async function resolveUnlockMethod(userId: string): Promise<UnlockMethod | "choose" | null> {
  const local = await getChosenMethod(userId);
  if (local) return local;

  // Mock/offline mode: nothing on a server to ask, so the student picks once.
  if (!isSupabaseEnabled()) return "choose";

  const status = await getUnlockStatus();
  if (!status) return null;

  if (status.enrolled && isUnlockMethod(status.method)) {
    await setChosenMethod(userId, status.method);
    return status.method;
  }
  // Not registered yet, or an old face-only registration: pick fingerprint or PIN.
  return "choose";
}