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
import { confirmFingerprintOnDevice, saveFingerprintEnrolment } from "@/services/biometricService";
import { FaceEnrolCapture } from "@/components/FaceEnrolCapture";
import { assertFaceNotRegistered, saveFaceEnrolment } from "@/services/faceService";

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

  const [fp, setFp] = useState<"idle" | "checking" | "done">("idle");
  const [fpMessage, setFpMessage] = useState<string | null>(null);

  const [faceDescriptor, setFaceDescriptor] = useState<number[] | null>(null);
  const [faceOpen, setFaceOpen] = useState(false);

  async function handleRegisterFingerprint() {
    setFpMessage(null);
    setFp("checking");
    try {
      const result = await confirmFingerprintOnDevice("Register your fingerprint for STARS");
      if (result.ok) setFp("done");
      else { setFp("idle"); setFpMessage(result.message); }
    } catch (e) {
      setFp("idle");
      setFpMessage(e instanceof Error ? e.message : "Could not read your fingerprint.");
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
          const [fData, cData] = await Promise.all([getAllFaculties(), getAllCourses()]);
          setFaculties(fData);
          setAllCourses(cData);
        } else {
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
    return allCourses.filter((c) => !facultyId || c.faculty_id === facultyId || c.facultyId === facultyId);
  }, [allCourses, facultyId]);

  return (
    <ScreenShell title="Create account" subtitle="STARS — student registration (simulation)" showBack>
      <View style={{ alignItems: "center", marginBottom: 14 }}>
        <StarsWordmark />
      </View>
      <AppInput label="Full name" value={fullName} onChangeText={setFullName} />
      <View style={{ height: 10 }} />
      <AppInput label="Student number" value={studentNumber} onChangeText={setStudentNumber} autoCapitalize="none" />
      <View style={{ height: 10 }} />
      <AppInput label="Password" value={password} onChangeText={setPassword} secureTextEntry />

      <View style={{ height: 14 }} />
      <Text style={{ color: colors.palette.accent, fontWeight: "900", marginBottom: 8 }}>Gender</Text>
      <View style={{ flexDirection: "row", gap: 8, flexWrap: "wrap" }}>
        {(["female", "male", "other"] as const).map((g) => (
          <Pressable key={g} onPress={() => setGender(g)} style={{ paddingVertical: 8, paddingHorizontal: 12, borderRadius: 999, borderWidth: 1, borderColor: colors.palette.accent, backgroundColor: gender === g ? colors.palette.accent : "transparent" }}>
            <Text style={{ color: gender === g ? colors.ink.inverse : colors.palette.accent, fontWeight: "900" }}>{g}</Text>
          </Pressable>
        ))}
      </View>

      <View style={{ height: 16 }} />
      <Text style={{ color: colors.palette.accent, fontWeight: "900", marginBottom: 8 }}>Faculty</Text>
      {loadingData ? <ActivityIndicator size="small" color={colors.palette.primary} /> : (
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
      {loadingData ? <ActivityIndicator size="small" color={colors.palette.primary} /> : (
        <View style={{ gap: 8 }}>
          {displayedCourses.map((c) => (
            <Pressable key={c.id} onPress={() => setCourseId(c.id)} style={{ padding: 12, borderRadius: 14, borderWidth: 1, borderColor: courseId === c.id ? colors.palette.primary : colors.palette.accent }}>
              <Text style={{ color: colors.ink.default, fontWeight: "800" }}>{c.course_name || c.courseName}</Text>
            </Pressable>
          ))}
        </View>
      )}

      <View style={{ height: 16 }} />
      <Text style={{ color: colors.palette.accent, fontWeight: "900", marginBottom: 4 }}>Fingerprint (optional)</Text>
      <AppButton title={fp === "done" ? "Fingerprint registered ✓" : "Register fingerprint"} variant={fp === "done" ? "outline" : "accent"} disabled={busy || fp === "done"} onPress={handleRegisterFingerprint} />
      {fpMessage ? <Text style={{ color: "#C0392B", marginTop: 8 }}>{fpMessage}</Text> : null}

      <View style={{ height: 16 }} />
      <Text style={{ color: colors.palette.accent, fontWeight: "900", marginBottom: 4 }}>Facial verification (required)</Text>
      <AppButton title={faceDescriptor ? "Face registered ✓" : "Register face"} variant={faceDescriptor ? "outline" : "accent"} disabled={busy || !!faceDescriptor} onPress={() => setFaceOpen(true)} />
      
      <FaceEnrolCapture
        visible={faceOpen}
        onCancel={() => setFaceOpen(false)}
        onCaptured={(descriptor) => { setFaceDescriptor(descriptor); setFaceOpen(false); }}
      />

      <View style={{ height: 18 }} />
      <AppButton
        title={busy ? "Creating…" : "Create account"}
        disabled={busy || !faceDescriptor || !fullName.trim() || !studentNumber.trim() || !facultyId || !courseId}
        onPress={async () => {
          setBusy(true);
          try {
            // 1. Check if the face is already registered before creating the account
            if (isSupabaseEnabled() && faceDescriptor) {
              try {
                await assertFaceNotRegistered(faceDescriptor);
              } catch (dupErr) {
                const msg = dupErr instanceof Error ? dupErr.message : "";
                // If it's a duplicate face, clear the scanned face and show the specific message
                if (msg.toLowerCase().includes("already registered") || msg.toLowerCase().includes("cannot create a second account")) {
                  setFaceDescriptor(null); 
                  throw new Error("This face is already registered to another student. You cannot create a second account using the same face.");
                }
                throw dupErr;
              }
            }

            // 2. Register the student
            await registerStudent({ fullName: fullName.trim(), studentNumber: studentNumber.trim(), gender, facultyId, courseId, password });

            // 3. Save fingerprint if chosen
            if (isSupabaseEnabled() && fp === "done") {
              try { await saveFingerprintEnrolment(); } catch (e) { console.error(e); }
            }

            // 4. Save face descriptor to database
            if (isSupabaseEnabled() && faceDescriptor) {
              try {
                const sid = useAuthStore.getState().user?.id;
                if (!sid) throw new Error("No student id after registration.");
                await saveFaceEnrolment(sid, faceDescriptor);
              } catch (faceErr: any) {
                show({ type: "info", title: "Face not saved", message: faceErr?.message ?? "Try again later." });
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