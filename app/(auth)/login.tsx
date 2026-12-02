import { useMemo, useState, useEffect, useCallback } from "react";
import { View, Alert } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useRouter } from "expo-router";

import { mapAuthError } from "../../src/utils/supabase/mapAuthError";
import AsyncStorage from "@react-native-async-storage/async-storage";
import {
  AppButton, AppInput, AppText, Chip, ChipPicker, ChipSelectGroup, 
  InnovationLabFooter, LinkText, Stack, StarsWordmark,
} from "@/components/ui";
import { colors } from "@/theme";
import { useAuthStore } from "@/store/authStore";
import { useToastStore } from "@/store/toastStore";
import type { UserRole } from "@/types/roles";
import { INSTITUTION_ROLES } from "@/types/roles";
import { DEMO_LOGIN_PRESETS } from "@/constants/demoLogins";
import { studentEmail } from "@/services/studentEmail";

import { FaceEnrolCapture } from "@/components/FaceEnrolCapture";
import { getEnrolledMethod, verifyFaceForLogin } from "@/services/faceService";
import { isSupabaseEnabled } from "@/supabase/client";

const ROLE_DEFAULT_EMAIL: Record<UserRole, string> = {
  student: "22001234@live.mut.ac.za", tutor: "22005678@live.mut.ac.za", 
  lecturer: "mkhize@mut.ac.za", hod: "hod.it@mut.ac.za", 
  dean: "dean.engineering@mut.ac.za", admin: "admin@mut.ac.za",
};

const ATTEMPTS_KEY = "@login_failed_attempts";

export default function LoginScreen() {
  const router = useRouter();
  const login = useAuthStore((s) => s.login);
  const show = useToastStore((s) => s.show);

  const [role, setRole] = useState<UserRole>("student");
  const [email, setEmail] = useState(ROLE_DEFAULT_EMAIL.student);
  const [password, setPassword] = useState("password");
  const [busy, setBusy] = useState(false);
  const [failedAttempts, setFailedAttempts] = useState(0);

  const [faceOpen, setFaceOpen] = useState(false);
  const [pendingStudentNumber, setPendingStudentNumber] = useState<string | null>(null);

  useEffect(() => {
    AsyncStorage.getItem(ATTEMPTS_KEY).then((s) => { if (s) setFailedAttempts(parseInt(s, 10)); });
  }, []);

  const hint = useMemo(() => {
    switch (role) {
      case "student": return "Student: any seeded @live.mut.ac.za (e.g. 22001234) / password";
      default: return "Password for all demo accounts: password";
    }
  }, [role]);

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

    // 1. Clean the email so it NEVER has a double domain
    let loginEmail = email.trim().toLowerCase();
    if (role === "student" && !loginEmail.includes("@")) {
      loginEmail = `${loginEmail}@live.mut.ac.za`;
    }

    try {
      // 2. Try to login with Supabase
      await login({ role, email: loginEmail, password });
      
      // 3. Login successful. Now check biometrics
      if (isSupabaseEnabled() && role === "student") {
        const method = await getEnrolledMethod();
        
        if (method === "face") {
          // Face is required -> open camera modal
          const num = loginEmail.split("@")[0]; // Safely gets just the student number
          setPendingStudentNumber(num);
          setFaceOpen(true);
        } else {
          // Fingerprint or none -> proceed directly
          router.replace("/");
        }
      } else {
        router.replace("/");
      }
    } catch (e: any) {
      setBusy(false);
      // Show the exact error from Supabase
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
      <View style={{ flex: 1, padding: 20, paddingBottom: 40 }}>
        <View style={{ alignItems: "center", marginBottom: 8 }}>
          <StarsWordmark />
        </View>

        <View style={{ flex: 1, justifyContent: "center", minHeight: 420 }}>
          <AppText variant="display">Sign in</AppText>
          <AppText variant="body" style={{ marginTop: 8 }}>{hint}</AppText>

          <Stack gap="md" style={{ marginTop: 18 }}>
            <ChipSelectGroup
              options={INSTITUTION_ROLES}
              value={role}
              capitalize
              onChange={(r) => {
                setRole(r);
                setEmail(ROLE_DEFAULT_EMAIL[r]);
                setPassword("password");
              }}
            />

            <AppInput label="Email" value={email} onChangeText={setEmail} autoCapitalize="none" />
            <AppInput label="Password" value={password} onChangeText={setPassword} secureTextEntry />

            <ChipPicker>
              {DEMO_LOGIN_PRESETS.map((p) => (
                <Chip
                  key={`${p.role}-${p.email}`}
                  label={p.label}
                  variant="muted"
                  onPress={() => {
                    setRole(p.role);
                    setEmail(p.email);
                    setPassword("password");
                  }}
                />
              ))}
            </ChipPicker>

            <AppButton
              title={busy ? "Signing in…" : "Sign in"}
              disabled={busy}
              fullWidth
              onPress={handleLogin}
            />

            <LinkText onPress={() => router.push("/register-student")}>
              Create a student account
            </LinkText>
          </Stack>
        </View>

        <InnovationLabFooter />
      </View>

      <FaceEnrolCapture
        visible={faceOpen}
        mode="verify"
        onCancel={() => { setFaceOpen(false); setPendingStudentNumber(null); setBusy(false); }}
        onCaptured={handleFaceCaptured}
      />
    </SafeAreaView>
  );
}