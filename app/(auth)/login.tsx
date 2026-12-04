import { useState, useEffect, useCallback } from "react";
import { View, Alert, Image, ScrollView } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useRouter } from "expo-router";

import { mapAuthError } from "../../src/utils/supabase/mapAuthError";
import AsyncStorage from "@react-native-async-storage/async-storage";
import {
  AppButton, AppInput, AppText,
  InnovationLabFooter, LinkText, Stack, StarsWordmark,
} from "@/components/ui";
import { colors } from "@/theme";
import { useAuthStore } from "@/store/authStore";
import { useToastStore } from "@/store/toastStore";

import { FaceEnrolCapture } from "@/components/FaceEnrolCapture";
import { getEnrolledMethod, verifyFaceForLogin } from "@/services/faceService";
import { isSupabaseEnabled } from "@/supabase/client";

const ATTEMPTS_KEY = "@login_failed_attempts";

export default function LoginScreen() {
  const router = useRouter();
  const login = useAuthStore((s) => s.login);
  const show = useToastStore((s) => s.show);

  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [failedAttempts, setFailedAttempts] = useState(0);

  const [faceOpen, setFaceOpen] = useState(false);
  const [pendingStudentNumber, setPendingStudentNumber] = useState<string | null>(null);

  useEffect(() => {
    AsyncStorage.getItem(ATTEMPTS_KEY).then((s) => { if (s) setFailedAttempts(parseInt(s, 10)); });
  }, []);

  const handleFaceCaptured = useCallback(async (descriptor: number[]) => {
    setFaceOpen(false);
    if (!pendingStudentNumber) { router.replace("/"); return; }
    try {
      const result = await verifyFaceForLogin(pendingStudentNumber, descriptor);
      if (result.notEnrolled || result.passed) {
        router.replace("/");
      } else {
        show({ type: "error", title: "Face not recognised", message: result.message ?? "Face did not match. Try again." });
        setBusy(false);
      }
    } catch (e: any) {
      show({ type: "error", title: "Face check failed", message: e?.message ?? "Could not verify your face. Try again." });
      setBusy(false);
    } finally {
      setPendingStudentNumber(null);
    }
  }, [pendingStudentNumber, router, show]);

  const handleLogin = async () => {
    if (busy) return;
    setBusy(true);

    // A bare student number (no @) becomes a student email.
    let loginEmail = email.trim().toLowerCase();
    if (loginEmail && !loginEmail.includes("@")) {
      loginEmail = `${loginEmail}@live.mut.ac.za`;
    }

    try {
      // The account's own role decides where this person goes.
      await login({ email: loginEmail, password });

      // Face check for students who registered a face.
      const signedIn = useAuthStore.getState().user;
      if (isSupabaseEnabled() && signedIn?.role === "student") {
        const method = await getEnrolledMethod();

        if (method === "face") {
          const num = loginEmail.split("@")[0];
          setPendingStudentNumber(num);
          setFaceOpen(true);
        } else {
          router.replace("/");
        }
      } else {
        router.replace("/");
      }
    } catch (e: any) {
      setBusy(false);
      const nextCount = failedAttempts + 1;
      setFailedAttempts(nextCount);
      await AsyncStorage.setItem(ATTEMPTS_KEY, nextCount.toString());

      Alert.alert(
        "Login Failed",
        `Email sent: ${loginEmail}\n\nError: ${mapAuthError(e)}`
      );
    }
  };

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: colors.palette.lightBg }} edges={["top", "left", "right"]}>
      <ScrollView
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
        contentContainerStyle={{ flexGrow: 1, padding: 20, paddingBottom: 40 }}
      >
        <View style={{ alignItems: "center", marginBottom: 12 }}>
          <StarsWordmark />
        </View>

        {/* Picture and sign-in form sit together as one group, centred on the screen */}
        <View style={{ flex: 1, justifyContent: "center", paddingVertical: 16 }}>
          <Image
            source={require("../../assets/mut-picture.jpg")}
            resizeMode="cover"
            accessibilityLabel="Mangosuthu University of Technology entrance"
            style={{ width: "100%", height: 160, borderRadius: 18, marginBottom: 20 }}
          />

          <AppText variant="display">Sign in</AppText>

          <Stack gap="md" style={{ marginTop: 18 }}>
            <AppInput
              label="Email or student number"
              value={email}
              onChangeText={setEmail}
              autoCapitalize="none"
              keyboardType="email-address"
            />
            <AppInput label="Password" value={password} onChangeText={setPassword} secureTextEntry />

            {/* ❌ REMOVED THE FORGOT PASSWORD LINK HERE */}

            <AppButton
              title={busy ? "Signing in…" : "Sign in"}
              disabled={busy || !email.trim() || !password}
              fullWidth
              onPress={handleLogin}
            />

            <LinkText onPress={() => router.push("/register-student")}>
              Create a student account
            </LinkText>
          </Stack>
        </View>

        <InnovationLabFooter />
      </ScrollView>

      <FaceEnrolCapture
        visible={faceOpen}
        mode="verify"
        onCancel={() => { setFaceOpen(false); setPendingStudentNumber(null); setBusy(false); }}
        onCaptured={handleFaceCaptured}
      />
    </SafeAreaView>
  );
}