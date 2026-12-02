import * as LocalAuthentication from "expo-local-authentication";

import { getOrCreateDeviceId } from "@/utils/deviceId";
import { isSupabaseEnabled } from "@/supabase/client";
import { biometricRepository, type BiometricMethod } from "@/services/supabase/biometricRepository";

/**
 * Fingerprint only for the fingerprint option. Face verification is separate
 * (see faceService.ts); the phone-lock option is the third way in.
 */
const FINGERPRINT_ONLY = true;

export type PromptResult = { ok: true } | { ok: false; message: string };
export type UnlockStatus = { enrolled: boolean; method?: BiometricMethod };

/** Turn a Supabase/Postgres error into something a student can act on. */
function friendlyServerError(e: unknown): string {
  const raw =
    e instanceof Error
      ? e.message
      : typeof e === "object" && e && "message" in e
        ? String((e as any).message)
        : "";

  if (raw.includes("NOT_AUTHENTICATED")) return "Please sign in again.";
  if (raw.includes("NOT_STUDENT")) return "Only student accounts can register an unlock method.";
  return raw || "Something went wrong. Check your connection and try again.";
}

/** Map the phone's "failed" answer to a message a student understands. */
function mapPromptFailure(error: string | undefined): PromptResult {
  switch (error) {
    case "user_cancel":
    case "system_cancel":
    case "app_cancel":
      return { ok: false, message: "Check cancelled." };
    case "lockout":
      return { ok: false, message: "Too many wrong attempts. Wait 30 seconds and try again." };
    case "not_enrolled":
      return { ok: false, message: "No fingerprint or screen lock is set up on this phone." };
    default:
      return { ok: false, message: "Not recognised. Try again." };
  }
}

// ---------------------------------------------------------------------------
// Fingerprint
// ---------------------------------------------------------------------------

/** Does this phone have a fingerprint sensor with at least one finger registered? */
export async function checkFingerprintAvailability(): Promise<PromptResult> {
  const hasHardware = await LocalAuthentication.hasHardwareAsync();
  if (!hasHardware) {
    return { ok: false, message: "This phone has no fingerprint sensor." };
  }

  if (FINGERPRINT_ONLY) {
    const types = await LocalAuthentication.supportedAuthenticationTypesAsync();
    if (!types.includes(LocalAuthentication.AuthenticationType.FINGERPRINT)) {
      return { ok: false, message: "This phone doesn't support fingerprint verification." };
    }
  }

  const enrolled = await LocalAuthentication.isEnrolledAsync();
  if (!enrolled) {
    return {
      ok: false,
      message: "No fingerprint is set up on this phone. Add one in Settings > Security > Fingerprints, then try again.",
    };
  }

  return { ok: true };
}

/** Show the phone's own fingerprint prompt. No PIN/pattern fallback. */
export async function promptFingerprint(promptMessage: string): Promise<PromptResult> {
  const result = await LocalAuthentication.authenticateAsync({
    promptMessage,
    cancelLabel: "Cancel",
    disableDeviceFallback: true,
    // Android: only accept strong biometrics (fingerprint), not weak face unlock.
    biometricsSecurityLevel: "strong",
  } as LocalAuthentication.LocalAuthenticationOptions);

  if (result.success) return { ok: true };
  return mapPromptFailure(result.error);
}

/** Availability check + prompt. Used at sign-up, before the account exists. */
export async function confirmFingerprintOnDevice(promptMessage: string): Promise<PromptResult> {
  const available = await checkFingerprintAvailability();
  if (!available.ok) return available;
  return promptFingerprint(promptMessage);
}

// ---------------------------------------------------------------------------
// Phone lock (the phone's own PIN / pattern / password)
// ---------------------------------------------------------------------------

/** Is a screen lock (PIN, pattern or password) set on this phone? */
export async function checkDeviceLockAvailability(): Promise<PromptResult> {
  const level = await LocalAuthentication.getEnrolledLevelAsync();
  if (level === LocalAuthentication.SecurityLevel.NONE) {
    return {
      ok: false,
      message: "No screen lock is set on this phone. Set a PIN, pattern or password in Settings > Lock screen, then try again.",
    };
  }
  return { ok: true };
}

/**
 * Ask the phone for its own security: fingerprint if the phone offers it,
 * otherwise the screen-lock PIN / pattern / password. The phone checks it and
 * limits wrong attempts; the app never sees the code.
 */
export async function promptDeviceLock(promptMessage: string): Promise<PromptResult> {
  const result = await LocalAuthentication.authenticateAsync({
    promptMessage,
    cancelLabel: "Cancel",
    disableDeviceFallback: false,
  });

  if (result.success) return { ok: true };
  return mapPromptFailure(result.error);
}

/** Availability check + prompt. Used at sign-up, before the account exists. */
export async function confirmDeviceLockOnDevice(promptMessage: string): Promise<PromptResult> {
  const available = await checkDeviceLockAvailability();
  if (!available.ok) return available;
  return promptDeviceLock(promptMessage);
}

// ---------------------------------------------------------------------------
// Saving / reading the registration (needs a signed-in student)
// ---------------------------------------------------------------------------

async function saveEnrolment(method: BiometricMethod): Promise<void> {
  const deviceId = await getOrCreateDeviceId();
  await biometricRepository.enroll(deviceId, method);
}

/** Call AFTER sign-up has created the account. */
export async function saveFingerprintEnrolment(): Promise<void> {
  await saveEnrolment("fingerprint");
}

/** Call AFTER sign-up has created the account. */
export async function saveDeviceLockEnrolment(): Promise<void> {
  await saveEnrolment("device_lock");
}

/**
 * Which unlock method (if any) is on record for the signed-in student?
 * Returns null when it can't be checked (offline, Supabase off) so callers
 * can carry on with just what the phone offers.
 */
export async function getUnlockStatus(): Promise<UnlockStatus | null> {
  if (!isSupabaseEnabled()) return null;
  try {
    const status = await biometricRepository.getStatus();
    return { enrolled: status.enrolled, method: status.method };
  } catch {
    return null;
  }
}

/** Kept for older callers: is any registration on record? null = couldn't check. */
export async function getFingerprintEnrolled(): Promise<boolean | null> {
  const status = await getUnlockStatus();
  return status ? status.enrolled : null;
}

/** Prompt + save the fingerprint registration. Used by the lock screen. */
export async function registerFingerprintNow(): Promise<PromptResult> {
  const checked = await confirmFingerprintOnDevice("Register your fingerprint for STARS");
  if (!checked.ok) return checked;

  try {
    await saveFingerprintEnrolment();
    return { ok: true };
  } catch (e) {
    return { ok: false, message: friendlyServerError(e) };
  }
}

/** Prompt + save the phone-lock registration. Used by the lock screen. */
export async function registerDeviceLockNow(): Promise<PromptResult> {
  const checked = await confirmDeviceLockOnDevice("Confirm your phone lock to use it with STARS");
  if (!checked.ok) return checked;

  try {
    await saveDeviceLockEnrolment();
    return { ok: true };
  } catch (e) {
    return { ok: false, message: friendlyServerError(e) };
  }
}