import { useCallback, useEffect, useRef, useState } from "react";
import { StyleSheet, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";

import { AppButton, AppText, StarsWordmark } from "@/components/ui";
import { colors } from "@/theme";
import { useAuthStore } from "@/store/authStore";
import { useAppLockStore } from "@/store/appLockStore";
import {
  checkDeviceLockAvailability,
  checkFingerprintAvailability,
  getUnlockStatus,
  promptDeviceLock,
  promptFingerprint,
  registerDeviceLockNow,
  registerFingerprintNow,
} from "@/services/biometricService";

type Mode = "fingerprint" | "device_lock";

/**
 * Full-screen lock shown over the app whenever a signed-in STUDENT opens the app.
 * The student reaches the dashboard (and Join class) only after the phone confirms
 * them, using the method they registered at sign-up:
 *   - fingerprint  -> the phone's fingerprint prompt (no PIN fallback)
 *   - device_lock  -> the phone's own screen lock (PIN / pattern / password)
 *   - face         -> face check at app open is not built yet, so for now these students
 *                     unlock with the phone's own security (same as device_lock)
 *
 * It does not appear right after sign-up or sign-in, because the student has
 * just proved who they are in this same app run.
 */
export function FingerprintGate() {
  const status = useAuthStore((s) => s.status);
  const user = useAuthStore((s) => s.user);
  const logout = useAuthStore((s) => s.logout);

  const decided = useAppLockStore((s) => s.decided);
  const unlocked = useAppLockStore((s) => s.unlocked);
  const decide = useAppLockStore((s) => s.decide);
  const unlock = useAppLockStore((s) => s.unlock);

  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  // Set when the student has no registration on record and must register first.
  const [registerMode, setRegisterMode] = useState<Mode | null>(null);
  // How the unlock button should behave when pressed again.
  const [promptMode, setPromptMode] = useState<Mode>("fingerprint");
  const runningRef = useRef(false);

  const isStudent = user?.role === "student";
  // Locked from the very first render after the app loads, so the dashboard never flashes.
  const locked = status === "ready" && isStudent && (!decided || !unlocked);

  // Decide once, when we first know who (if anyone) is signed in at app start.
  useEffect(() => {
    if (status === "ready" && !decided) decide(isStudent);
  }, [status, decided, isStudent, decide]);

  // Signed out while locked: clear the lock so the next sign-in isn't blocked.
  useEffect(() => {
    if (decided && !user && !unlocked) unlock();
  }, [decided, user, unlocked, unlock]);

  const runPrompt = useCallback(
    async (mode: Mode) => {
      setPromptMode(mode);
      const result =
        mode === "fingerprint"
          ? await promptFingerprint("Unlock STARS")
          : await promptDeviceLock("Unlock STARS");
      if (result.ok) unlock();
      else setMessage(result.message);
    },
    [unlock]
  );

  const tryUnlock = useCallback(async () => {
    if (runningRef.current) return;
    runningRef.current = true;
    setBusy(true);
    setMessage(null);
    try {
      // null = couldn't check the registration (offline / Supabase off): use what the phone offers.
      const status = await getUnlockStatus();

      if (status?.enrolled) {
        setRegisterMode(null);
        if (status.method === "fingerprint") {
          const fp = await checkFingerprintAvailability();
          if (!fp.ok) return setMessage(fp.message);
          return await runPrompt("fingerprint");
        }
        // device_lock, or face (face check at app open isn't built yet)
        const lock = await checkDeviceLockAvailability();
        if (!lock.ok) return setMessage(lock.message);
        return await runPrompt("device_lock");
      }

      if (status && !status.enrolled) {
        // No registration on record (e.g. it failed at sign-up): register with the best method this phone has.
        const fp = await checkFingerprintAvailability();
        if (fp.ok) return setRegisterMode("fingerprint");
        const lock = await checkDeviceLockAvailability();
        if (lock.ok) return setRegisterMode("device_lock");
        return setMessage(`${fp.message} ${lock.message}`);
      }

      // Couldn't check: fingerprint if the phone has it, otherwise the phone lock.
      setRegisterMode(null);
      const fp = await checkFingerprintAvailability();
      if (fp.ok) return await runPrompt("fingerprint");
      const lock = await checkDeviceLockAvailability();
      if (lock.ok) return await runPrompt("device_lock");
      setMessage(`${fp.message} ${lock.message}`);
    } catch {
      setMessage("Couldn't check your phone. Try again.");
    } finally {
      runningRef.current = false;
      setBusy(false);
    }
  }, [runPrompt]);

  const registerNow = useCallback(async () => {
    if (runningRef.current || !registerMode) return;
    runningRef.current = true;
    setBusy(true);
    setMessage(null);
    try {
      const result = registerMode === "fingerprint" ? await registerFingerprintNow() : await registerDeviceLockNow();
      if (result.ok) {
        setRegisterMode(null);
        unlock();
      } else {
        setMessage(result.message);
      }
    } catch {
      setMessage("Couldn't register. Try again.");
    } finally {
      runningRef.current = false;
      setBusy(false);
    }
  }, [registerMode, unlock]);

  // Ask automatically as soon as the lock screen appears.
  useEffect(() => {
    if (!locked) return;
    const t = setTimeout(() => {
      void tryUnlock();
    }, 400);
    return () => clearTimeout(t);
  }, [locked, tryUnlock]);

  if (!locked) return null;

  const body = registerMode
    ? registerMode === "fingerprint"
      ? "Register your fingerprint to continue. You will use it every time you open the app."
      : "Use your phone's screen lock (PIN, pattern or password) to unlock STARS. You will use it every time you open the app."
    : promptMode === "fingerprint"
      ? "Use your fingerprint to open your student account."
      : "Use your phone's screen lock to open your student account.";

  const buttonTitle = busy
    ? "Waiting…"
    : registerMode === "fingerprint"
      ? "Register fingerprint"
      : registerMode === "device_lock"
        ? "Use my phone lock"
        : promptMode === "fingerprint"
          ? "Unlock with fingerprint"
          : "Unlock with phone lock";

  return (
    <View style={styles.overlay}>
      <SafeAreaView style={styles.safe}>
        <View style={styles.content}>
          <StarsWordmark large />

          <AppText variant="heading" style={styles.title}>
            STARS is locked
          </AppText>
          <AppText variant="body" style={styles.body}>
            {body}
          </AppText>

          {message ? (
            <AppText variant="body" style={styles.error}>
              {message}
            </AppText>
          ) : null}

          <View style={styles.actions}>
            <AppButton
              title={buttonTitle}
              variant="accent"
              size="lg"
              fullWidth
              disabled={busy}
              onPress={registerMode ? registerNow : tryUnlock}
            />
            <View style={{ height: 10 }} />
            <AppButton title="Sign out" variant="outline" size="lg" fullWidth disabled={busy} onPress={logout} />
          </View>
        </View>
      </SafeAreaView>
    </View>
  );
}

const styles = StyleSheet.create({
  overlay: {
    ...StyleSheet.absoluteFillObject,
    zIndex: 1000,
    elevation: 1000,
    backgroundColor: colors.palette.lightBg,
  },
  safe: { flex: 1 },
  content: { flex: 1, alignItems: "center", justifyContent: "center", padding: 24 },
  title: { marginTop: 24, textAlign: "center" },
  body: { marginTop: 8, textAlign: "center", color: colors.ink.muted },
  error: { marginTop: 14, textAlign: "center", color: "#C0392B" },
  actions: { width: "100%", marginTop: 28 },
});