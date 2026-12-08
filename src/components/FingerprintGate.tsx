import { useCallback, useEffect, useRef, useState } from "react";
import { StyleSheet, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";

import { AppButton, AppText, StarsWordmark } from "@/components/ui";
import { UnlockMethodChooser } from "@/components/UnlockMethodChooser";
import { colors } from "@/theme";
import { useAuthStore } from "@/store/authStore";
import { useAppLockStore } from "@/store/appLockStore";
import { useRelockOnReturn } from "@/hooks/useRelockOnReturn";
import {
  resolveUnlockMethod,
  saveChosenMethod,
  verifyMethodOnDevice,
  UNLOCK_METHOD_LABEL,
  type UnlockMethod,
} from "@/unlock/chosenMethod";

/**
 * Lock screen for students. The student opens the app with the ONE method
 * they chose at registration (fingerprint or PIN).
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
  const [method, setMethod] = useState<UnlockMethod | null>(null);
  // Shown only when the student has no valid method on record yet.
  const [choosing, setChoosing] = useState(false);
  const [picked, setPicked] = useState<UnlockMethod | null>(null);
  const runningRef = useRef(false);

  useRelockOnReturn();

  const isStudent = user?.role === "student";
  const locked = status === "ready" && isStudent && (!decided || !unlocked);

  useEffect(() => {
    if (status === "ready" && !decided) decide(isStudent);
  }, [status, decided, isStudent, decide]);

  useEffect(() => {
    if (decided && !user && !unlocked) unlock();
  }, [decided, user, unlocked, unlock]);

  const tryUnlock = useCallback(async () => {
    if (runningRef.current) return;
    runningRef.current = true;
    setBusy(true);
    setMessage(null);
    try {
      const userId = useAuthStore.getState().user?.id ?? "";
      const resolved = await resolveUnlockMethod(userId);

      if (resolved === null) {
        setMessage("Couldn't check your unlock method. Check your connection and try again.");
        return;
      }
      if (resolved === "choose") {
        setMethod(null);
        setChoosing(true);
        return;
      }

      setChoosing(false);
      setMethod(resolved);
      const result = await verifyMethodOnDevice(resolved, "Unlock STARS");
      if (result.ok) unlock();
      else setMessage(result.message);
    } catch {
      setMessage("Couldn't check you. Try again.");
    } finally {
      runningRef.current = false;
      setBusy(false);
    }
  }, [unlock]);

  // For students who have not chosen yet (or only had the old face option).
  const registerChoice = useCallback(async () => {
    if (!picked || runningRef.current) return;
    runningRef.current = true;
    setBusy(true);
    setMessage(null);
    try {
      const checked = await verifyMethodOnDevice(picked, `Confirm your ${UNLOCK_METHOD_LABEL[picked]} for STARS`);
      if (!checked.ok) {
        setMessage(checked.message);
        return;
      }
      const userId = useAuthStore.getState().user?.id ?? "";
      await saveChosenMethod(userId, picked);
      setMethod(picked);
      setChoosing(false);
      unlock();
    } catch (e) {
      setMessage(e instanceof Error ? e.message : "Couldn't save your choice. Try again.");
    } finally {
      runningRef.current = false;
      setBusy(false);
    }
  }, [picked, unlock]);

  useEffect(() => {
    if (!locked || choosing) return;
    const t = setTimeout(() => {
      void tryUnlock();
    }, 400);
    return () => clearTimeout(t);
  }, [locked, choosing, tryUnlock]);

  if (!locked) return null;

  const label = method ? UNLOCK_METHOD_LABEL[method] : "";
  const bodyText = choosing
    ? "Choose how you will open STARS. You will use it every time you open the app."
    : method === "device_lock"
      ? "Use your PIN to open your student account."
      : "Use your fingerprint to open your student account.";

  return (
    <View style={styles.overlay}>
      <SafeAreaView style={styles.safe}>
        <View style={styles.content}>
          <StarsWordmark large />

          <AppText variant="heading" style={styles.title}>
            STARS is locked
          </AppText>
          <AppText variant="body" style={styles.body}>
            {bodyText}
          </AppText>

          {choosing ? (
            <View style={styles.chooser}>
              <UnlockMethodChooser value={picked} onChange={setPicked} disabled={busy} />
            </View>
          ) : null}

          {message ? (
            <AppText variant="body" style={styles.error}>
              {message}
            </AppText>
          ) : null}

          <View style={styles.actions}>
            <AppButton
              title={
                busy
                  ? "Checking…"
                  : choosing
                    ? "Save and continue"
                    : message
                      ? "Try again"
                      : `Unlock with ${label || "your method"}`
              }
              variant="accent"
              size="lg"
              fullWidth
              disabled={busy || (choosing && !picked)}
              onPress={choosing ? registerChoice : tryUnlock}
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
  chooser: { width: "100%", marginTop: 18 },
  error: { marginTop: 14, textAlign: "center", color: "#C0392B" },
  actions: { width: "100%", marginTop: 28 },
});