


import { useEffect, useMemo, useState } from "react";
import { ActivityIndicator, Pressable, Text, View } from "react-native";
import { useRouter } from "expo-router";
 
import { ScreenShell } from "@/components/ui/ScreenShell";
import { AppInput } from "@/components/ui/AppInput";
import { AppButton } from "@/components/ui/AppButton";
import { StarsWordmark } from "@/components/ui/StarsWordmark";
import { colors } from "@/theme";
import { useAuthStore } from "@/store/authStore";
import { mockDB } from "@/mockDB/mockDBService";
import { useToastStore } from "@/store/toastStore";
import { getAllCourses } from "@/services/supabase";
import { getAllFaculties } from "@/services/supabase/facultyRepository";
import { isSupabaseEnabled } from "@/supabase/client";
// FINGERPRINT: sign-up enrolment
import {
  checkFingerprintAvailability,
  confirmDeviceLockOnDevice,
  confirmFingerprintOnDevice,
  saveDeviceLockEnrolment,
  saveFingerprintEnrolment,
} from "@/services/biometricService";
// FACE: sign-up enrolment
import { FaceEnrolCapture } from "@/components/FaceEnrolCapture";
import { saveFaceEnrolment } from "@/services/faceService";
 
export default function RegisterStudentScreen() {
  const router = useRouter();
  const registerStudent = useAuthStore((s) => s.registerStudent);
  const show = useToastStore((s) => s.show);
 
  const [fullName, setFullName] = useState("");
  const [studentNumber, setStudentNumber] = useState("");
  const [password, setPassword] = useState("password");
  const [facultyId, setFacultyId] = useState("");
  const [courseId, setCourseId] = useState("");
  const [gender, setGender] = useState<"male" | "female" | "other">("female");
  const [busy, setBusy] = useState(false);
 
  // FINGERPRINT: "done" means the phone confirmed a fingerprint during this sign-up.
  const [fp, setFp] = useState<"idle" | "checking" | "done">("idle");
  const [fpMessage, setFpMessage] = useState<string | null>(null);

  // PHONE LOCK: third option, shown only when this phone cannot do fingerprint.
  const [fpAvailable, setFpAvailable] = useState<boolean | null>(null);
  const [lock, setLock] = useState<"idle" | "checking" | "done">("idle");
  const [lockMessage, setLockMessage] = useState<string | null>(null);

  useEffect(() => {
    checkFingerprintAvailability()
      .then((r) => setFpAvailable(r.ok))
      .catch(() => setFpAvailable(false));
  }, []);

  async function handleRegisterPhoneLock() {
    setLockMessage(null);
    setLock("checking");
    try {
      const result = await confirmDeviceLockOnDevice("Confirm your phone lock to use it with STARS");
      if (result.ok) {
        setLock("done");
      } else {
        setLock("idle");
        setLockMessage(result.message);
      }
    } catch (e) {
      setLock("idle");
      setLockMessage(e instanceof Error ? e.message : "Could not check your phone lock. Try again.");
    }
  }
 
  // FACE: holds the captured enrolment photo (base64) until the account is created.
  const [faceImage, setFaceImage] = useState<string | null>(null);
  const [faceOpen, setFaceOpen] = useState(false);
 
  async function handleRegisterFingerprint() {
    setFpMessage(null);
    setFp("checking");
    try {
      const result = await confirmFingerprintOnDevice("Register your fingerprint for STARS");
      if (result.ok) {
        setFp("done");
      } else {
        setFp("idle");
        setFpMessage(result.message);
      }
    } catch (e) {
      setFp("idle");
      setFpMessage(e instanceof Error ? e.message : "Could not read your fingerprint. Try again.");
    }
  }
 
  const [faculties, setFaculties] = useState<any[]>([]);
  const [allCourses, setAllCourses] = useState<any[]>([]);
  const [loadingData, setLoadingData] = useState(true);
 
  useEffect(() => {
    async function loadInstitutionData() {
      setLoadingData(true);
      try {
        if (isSupabaseEnabled()) {
          // Fetch from your live Repositories!
          const [fData, cData] = await Promise.all([
            getAllFaculties(),
            getAllCourses()
          ]);
 
          console.log("LIVE FACULTIES:", fData);
          console.log("LIVE COURSES:", cData);
          setFaculties(fData);
          setAllCourses(cData);
        } else {
          // Fallback to mock
          setFaculties(mockDB.list("faculties"));
          setAllCourses(mockDB.list("courses"));
        }
      } catch (err) {
        console.error("Failed to load institution data:", err);
      } finally {
        setLoadingData(false);
      }
    }
    loadInstitutionData();
  }, []);
 
  const displayedCourses = useMemo(() => {
    return allCourses.filter((c) => {
      if (!facultyId) return true;
      // Handle both Supabase snake_case and Mock camelCase
      return c.faculty_id === facultyId || c.facultyId === facultyId;
    });
  }, [allCourses, facultyId]);
 
  return (
    <ScreenShell title="Create account" subtitle="STARS — student registration (simulation)" showBack>
      <View style={{ alignItems: "center", marginBottom: 14 }}>
        <StarsWordmark />
      </View>
      <AppInput label="Full name" value={fullName} onChangeText={setFullName} />
      <View style={{ height: 10 }} />
      <AppInput label="Student number" value={studentNumber} onChangeText={setStudentNumber} />
      <View style={{ height: 10 }} />
      <AppInput label="Password" value={password} onChangeText={setPassword} secureTextEntry />
 
      <View style={{ height: 14 }} />
      <Text style={{ color: colors.palette.accent, fontWeight: "900", marginBottom: 8 }}>Gender</Text>
      <View style={{ flexDirection: "row", gap: 8, flexWrap: "wrap" }}>
        {(["female", "male", "other"] as const).map((g) => (
          <Pressable
            key={g}
            onPress={() => setGender(g)}
            style={{
              paddingVertical: 8,
              paddingHorizontal: 12,
              borderRadius: 999,
              borderWidth: 1,
              borderColor: colors.palette.accent,
              backgroundColor: gender === g ? colors.palette.accent : "transparent",
            }}
          >
            <Text style={{ color: gender === g ? colors.ink.inverse : colors.palette.accent, fontWeight: "900" }}>{g}</Text>
          </Pressable>
        ))}
      </View>
 
      <View style={{ height: 16 }} />
      <Text style={{ color: colors.palette.accent, fontWeight: "900", marginBottom: 8 }}>Faculty</Text>
      {loadingData ? (
        <ActivityIndicator size="small" color={colors.palette.primary} style={{ alignSelf: "flex-start", marginVertical: 8 }} />
      ) : (
      <View style={{ gap: 8 }}>
        {faculties.map((f) => (
          <Pressable key={f.id} onPress={() => { setFacultyId(f.id); setCourseId(""); }} style={{ padding: 12, borderRadius: 14, borderWidth: 1, borderColor: facultyId === f.id ? colors.palette.primary : colors.palette.accent }}>
            <Text style={{ color: colors.ink.default, fontWeight: "800" }}>{f.faculty_name || f.facultyName}</Text>
          </Pressable>
        ))}
      </View>
      )}
      <View style={{ height: 16 }} />
      <Text style={{ color: colors.palette.accent, fontWeight: "900", marginBottom: 8 }}>Course</Text>
 
      {loadingData ? (
         <ActivityIndicator size="small" color={colors.palette.primary} style={{ alignSelf: "flex-start", marginVertical: 8 }} />
      ) : (
        <View style={{ gap: 8 }}>
          {displayedCourses.length === 0 && !!facultyId ? (
            <Text style={{ color: colors.palette.accent, fontStyle: "italic" }}>No courses found for this faculty.</Text>
          ) : (
            displayedCourses.map((c) => (
              <Pressable key={c.id} onPress={() => setCourseId(c.id)} style={{ padding: 12, borderRadius: 14, borderWidth: 1, borderColor: courseId === c.id ? colors.palette.primary : colors.palette.accent }}>
                <Text style={{ color: colors.ink.default, fontWeight: "800" }}>{c.course_name || c.courseName}</Text>
              </Pressable>
            ))
          )}
        </View>
      )}
 
      {/* FINGERPRINT: first verification option */}
      <View style={{ height: 16 }} />
      <Text style={{ color: colors.palette.accent, fontWeight: "900", marginBottom: 4 }}>Fingerprint</Text>
      <Text style={{ color: colors.ink.default, marginBottom: 8 }}>
        Register your fingerprint now. You will use it to unlock the app every time you open it.
      </Text>
      <AppButton
        title={fp === "done" ? "Fingerprint registered ✓" : fp === "checking" ? "Waiting for fingerprint…" : "Register fingerprint"}
        variant={fp === "done" ? "outline" : "accent"}
        disabled={busy || fp === "checking" || fp === "done"}
        onPress={handleRegisterFingerprint}
      />
      {fpMessage ? (
        <Text style={{ color: "#C0392B", marginTop: 8 }}>{fpMessage}</Text>
      ) : null}
 
      {/* FACIAL VERIFICATION: second option, alternative to fingerprint */}
      <View style={{ height: 16 }} />
      <Text style={{ color: colors.palette.accent, fontWeight: "900", marginBottom: 4 }}>Facial verification</Text>
      <Text style={{ color: colors.ink.default, marginBottom: 8 }}>
        Prefer not to use a fingerprint? Register your face instead. You can also register both.
      </Text>
      <AppButton
        title={faceImage ? "Face registered ✓" : "Register face"}
        variant={faceImage ? "outline" : "accent"}
        disabled={busy || !!faceImage}
        onPress={() => setFaceOpen(true)}
      />
      <FaceEnrolCapture
        visible={faceOpen}
        onCancel={() => setFaceOpen(false)}
        onCaptured={(img) => {
          setFaceImage(img);
          setFaceOpen(false);
        }}
      />
 
      {/* PHONE LOCK: third option, only offered when this phone has no usable fingerprint */}
      {fpAvailable === false ? (
        <>
          <View style={{ height: 16 }} />
          <Text style={{ color: colors.palette.accent, fontWeight: "900", marginBottom: 4 }}>Phone lock</Text>
          <Text style={{ color: colors.ink.default, marginBottom: 8 }}>
            No fingerprint on this phone and cannot use the camera? Use your phone's own screen lock (PIN, pattern or
            password) instead. You will use it to unlock the app every time you open it.
          </Text>
          <AppButton
            title={lock === "done" ? "Phone lock confirmed ✓" : lock === "checking" ? "Waiting for phone lock…" : "Use my phone lock"}
            variant={lock === "done" ? "outline" : "accent"}
            disabled={busy || lock === "checking" || lock === "done"}
            onPress={handleRegisterPhoneLock}
          />
          {lockMessage ? <Text style={{ color: "#C0392B", marginTop: 8 }}>{lockMessage}</Text> : null}
        </>
      ) : null}

      <View style={{ height: 18 }} />
      <AppButton
        title={busy ? "Creating…" : "Create account"}
        // At least one verification method (fingerprint, face or phone lock) is required.
        disabled={busy || (fp !== "done" && !faceImage && lock !== "done") || !fullName.trim() || !studentNumber.trim() || !facultyId || !courseId}
        onPress={async () => {
          setBusy(true);
          try {
            await registerStudent({ fullName, studentNumber, gender, facultyId, courseId, password });
 
            // FINGERPRINT: the account (and login session) exists now, so record the registration.
            // If this fails the account is still created; the lock screen asks them to register on next open.
            if (isSupabaseEnabled() && fp === "done") {
              try {
                await saveFingerprintEnrolment();
              } catch (enrolErr) {
                console.error("Fingerprint enrolment failed:", enrolErr);
                show({
                  type: "info",
                  title: "Fingerprint not saved",
                  message: "Your account is ready. You will be asked to register your fingerprint the next time you open the app.",
                });
              }
            }
 
            // PHONE LOCK: record that this student unlocks with the phone's own screen lock.
            // (Skipped when a fingerprint was registered, which is the stronger method.)
            if (isSupabaseEnabled() && lock === "done" && fp !== "done") {
              try {
                await saveDeviceLockEnrolment();
              } catch (lockErr) {
                console.error("Phone lock enrolment failed:", lockErr);
                show({
                  type: "info",
                  title: "Phone lock not saved",
                  message: "Your account is ready. You will be asked to confirm your phone lock the next time you open the app.",
                });
              }
            }

            // FACE: save the captured face now that the student exists.
            // If this fails the account is still created; they are asked to register their face on next open.
            if (isSupabaseEnabled() && faceImage) {
              try {
                const studentId = useAuthStore.getState().user?.id;
                if (!studentId) throw new Error("No student id after registration.");
                await saveFaceEnrolment(studentId, faceImage);
              } catch (faceErr) {
                console.error("Face enrolment failed:", faceErr);
                show({
                  type: "info",
                  title: "Face not saved",
                  message: "Your account is ready. You will be asked to register your face the next time you open the app.",
                });
              }
            }
 
            router.replace("/student/dashboard");
          } catch (e) {
            show({ type: "error", title: "Registration failed", message: e instanceof Error ? e.message : "Try again." });
          } finally {
            setBusy(false);
          }
        }}
      />
    </ScreenShell>
  );
}