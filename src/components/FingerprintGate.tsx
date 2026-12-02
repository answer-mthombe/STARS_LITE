import { useCallback, useEffect, useRef, useState } from "react";
import { StyleSheet, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";

import { AppButton, AppText, StarsWordmark } from "@/components/ui";
import { FaceEnrolCapture } from "@/components/FaceEnrolCapture";
import { colors } from "@/theme";
import { useAuthStore } from "@/store/authStore";
import { useAppLockStore } from "@/store/appLockStore";
import {
  checkFingerprintAvailability,
  getFingerprintEnrolled,
  promptFingerprint,
  registerFingerprintNow,
} from "@/services/biometricService";
// FACE: unlock with the face the student registered
import { getEnrolledMethod, saveFaceEnrolment, verifyFace } from "@/services/faceService";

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
  const [needsRegister, setNeedsRegister] = useState(false);
  const runningRef = useRef(false);

  // FACE
  const [mode, setMode] = useState<"fingerprint" | "face">("fingerprint");
  const [faceOpen, setFaceOpen] = useState(false);
  // "verify" = compare with the saved face, "enrol" = no face saved yet, register one
  const [faceStep, setFaceStep] = useState<"verify" | "enrol">("verify");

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

  const tryUnlock = useCallback(async () => {
    if (runningRef.current) return;
    runningRef.current = true;
    setBusy(true);
    setMessage(null);
    try {
      // FACE: if the student registered a face, use the camera instead of the fingerprint.
      const method = await getEnrolledMethod();
      if (method === "face") {
        setMode("face");
        setNeedsRegister(false);
        setFaceStep("verify");
        setFaceOpen(true);
        return;
      }
      setMode("fingerprint");

      const available = await checkFingerprintAvailability();
      if (!available.ok) {
        setMessage(available.message);
        return;
      }

      const enrolled = await getFingerprintEnrolled();
      if (enrolled === false) {
        setNeedsRegister(true);
        return;
      }
      setNeedsRegister(false);

      const result = await promptFingerprint("Unlock STARS");
      if (result.ok) unlock();
      else setMessage(result.message);
    } catch {
      setMessage("Couldn't check you. Try again.");
    } finally {
      runningRef.current = false;
      setBusy(false);
    }
  }, [unlock]);

  const registerNow = useCallback(async () => {
    if (runningRef.current) return;
    runningRef.current = true;
    setBusy(true);
    setMessage(null);
    try {
      const result = await registerFingerprintNow();
      if (result.ok) {
        setNeedsRegister(false);
        unlock();
      } else {
        setMessage(result.message);
      }
    } catch {
      setMessage("Couldn't register your fingerprint. Try again.");
    } finally {
      runningRef.current = false;
      setBusy(false);
    }
  }, [unlock]);

  // FACE: the camera took a photo. Either check it, or register it if none is saved yet.
  const handleFaceCaptured = useCallback(
    async (faceDescriptor: number[]) => { // FIXED: Changed from string to number[]
      setFaceOpen(false);
      setBusy(true);
      setMessage(null);
      try {
        if (faceStep === "enrol") {
          const studentId = useAuthStore.getState().user?.id ?? "";
          await saveFaceEnrolment(studentId, faceDescriptor);
          setFaceStep("verify");
          unlock();
          return;
        }

        const result = await verifyFace(faceDescriptor);
        if (result.passed) {
          unlock();
        } else if (result.notEnrolled) {
          setFaceStep("enrol");
          setMessage("No face is saved for this account yet. Register your face to continue.");
        } else {
          setMessage(result.message ?? "Your face did not match. Try again.");
        }
      } catch (e) {
        setMessage(e instanceof Error ? e.message : "Couldn't check your face. Try again.");
      } finally {
        setBusy(false);
      }
    },
    [faceStep, unlock],
  );

  const openFaceCamera = useCallback(() => {
    setMessage(null);
    setFaceOpen(true);
  }, []);

  // Ask automatically as soon as the lock screen appears.
  useEffect(() => {
    if (!locked) return;
    const t = setTimeout(() => {
      void tryUnlock();
    }, 400);
    return () => clearTimeout(t);
  }, [locked, tryUnlock]);

  if (!locked) return null;

  const isFace = mode === "face";

  const bodyText = isFace
    ? faceStep === "enrol"
      ? "Register your face to continue. You will use it every time you open the app."
      : "Use your face to open your student account."
    : needsRegister
      ? "Register your fingerprint to continue. You will use it every time you open the app."
      : "Use your fingerprint to open your student account.";

  const buttonTitle = busy
    ? isFace
      ? "Checking your face…"
      : "Waiting for fingerprint…"
    : isFace
      ? faceStep === "enrol"
        ? "Register face"
        : "Unlock with face"
      : needsRegister
        ? "Register fingerprint"
        : "Unlock with fingerprint";

  const onMainPress = isFace ? openFaceCamera : needsRegister ? registerNow : tryUnlock;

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
              onPress={onMainPress}
            />
            <View style={{ height: 10 }} />
            <AppButton title="Sign out" variant="outline" size="lg" fullWidth disabled={busy} onPress={logout} />
          </View>
        </View>
      </SafeAreaView>

      {/* FACE: camera screen, used to unlock or to register a missing face */}
      <FaceEnrolCapture
        visible={faceOpen}
        mode={faceStep === "enrol" ? "enrol" : "verify"}
        onCancel={() => setFaceOpen(false)}
        onCaptured={handleFaceCaptured}
      />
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