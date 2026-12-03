
import { useEffect, useState } from "react";
import {
  ActivityIndicator,
  Pressable,
  Text,
  TextInput,
  View,
} from "react-native";
import { useLocalSearchParams, useRouter } from "expo-router";

import { getModuleById } from "@/services/supabase/moduleRepository";
import { attendanceRepository } from "@/services/supabase/attendanceRepository";
import { useAuthStore } from "@/store/authStore";
import { useRoleGuard } from "@/hooks/useRoleGuard";
import { ScreenShell } from "@/components/ui/ScreenShell";
import { colors } from "@/theme";

const DURATIONS = [30, 45, 60, 90, 120];
const MIN_DURATION = 1;
const MAX_DURATION = 480;

export default function StartAttendanceScreen() {
  useRoleGuard("lecturer");

  const router = useRouter();
  const params = useLocalSearchParams();

  const moduleId =
    typeof params.moduleId === "string" ? params.moduleId : "";

  const user = useAuthStore((state) => state.user);

  const [module, setModule] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [durationMinutes, setDurationMinutes] = useState(60);
  const [customDuration, setCustomDuration] = useState("");

  useEffect(() => {
    let mounted = true;

    async function load() {
      if (!moduleId) {
        setError("Module ID is missing.");
        setLoading(false);
        return;
      }

      try {
        const result = await getModuleById(moduleId);
        if (mounted) setModule(result);
      } catch (e: any) {
        if (mounted) setError(e?.message ?? "Failed to load module.");
      } finally {
        if (mounted) setLoading(false);
      }
    }

    void load();

    return () => {
      mounted = false;
    };
  }, [moduleId]);

  const customValue = customDuration.trim();
  const parsedCustomDuration = customValue ? Number(customValue) : null;
  const effectiveDuration =
    parsedCustomDuration !== null ? parsedCustomDuration : durationMinutes;

  async function handleStart() {
    if (!user?.id || !moduleId || busy) return;

    if (
      !Number.isInteger(effectiveDuration) ||
      effectiveDuration < MIN_DURATION ||
      effectiveDuration > MAX_DURATION
    ) {
      setError("Enter a whole number of minutes between 1 and 480.");
      return;
    }

    setBusy(true);
    setError(null);

    try {
      const { sessionId } =
        await attendanceRepository.startAttendanceSession(
          moduleId,
          user.id,
          "lecture",
          null,
          "UNKNOWN",
          effectiveDuration
        );

      if (!sessionId) {
        throw new Error("The session was created without returning an ID.");
      }

      router.replace(`/lecturer/attendance/live/${sessionId}` as never);
    } catch (e: any) {
      console.error("[STARS] Start session error:", e);
      setError(e?.message ?? "Failed to start session.");
      setBusy(false);
    }
  }

  const enrolledCount = module?.enrolledStudents?.length ?? 0;

  const cardStyle = {
    backgroundColor: colors.palette.lightBg,
    borderWidth: 1,
    borderColor: colors.border.subtle,
    borderRadius: 18,
    padding: 16,
    marginBottom: 16,
  };

  const sectionTitleStyle = {
    color: colors.ink.default,
    fontSize: 17,
    fontWeight: "900" as const,
    marginBottom: 12,
  };

  const mutedTextStyle = {
    color: colors.ink.muted,
    fontSize: 13,
  };

  return (
    <ScreenShell
      title="Start attendance"
      subtitle="Configure your classroom attendance session"
      showBack
    >
      {loading ? (
        <View style={{ alignItems: "center", padding: 32 }}>
          <ActivityIndicator size="large" color={colors.palette.primary} />
          <Text style={{ color: colors.ink.muted, marginTop: 12 }}>
            Loading module...
          </Text>
        </View>
      ) : !module ? (
        <View style={cardStyle}>
          <Text style={{ color: "#C0392B", fontWeight: "700" }}>
            {error ?? "Module not found."}
          </Text>
        </View>
      ) : (
        <>
          <View style={cardStyle}>
            <Text style={sectionTitleStyle}>Session details</Text>

            <Text
              style={{
                color: colors.ink.default,
                fontSize: 19,
                fontWeight: "900",
              }}
            >
              {module.moduleCode}
            </Text>

            <Text style={[mutedTextStyle, { marginTop: 5 }]}>
              {module.moduleName}
            </Text>

            <View
              style={{
                height: 1,
                backgroundColor: colors.border.subtle,
                marginVertical: 15,
              }}
            />

            <View style={{ flexDirection: "row", alignItems: "center" }}>
              <View style={{ flex: 1 }}>
                <Text style={mutedTextStyle}>Enrolled students</Text>
                <Text
                  style={{
                    color: colors.ink.default,
                    fontSize: 20,
                    fontWeight: "900",
                    marginTop: 3,
                  }}
                >
                  {enrolledCount}
                </Text>
              </View>

              <View style={{ alignItems: "flex-end" }}>
                <Text style={mutedTextStyle}>Attendance method</Text>
                <Text
                  style={{
                    color: colors.ink.default,
                    fontWeight: "800",
                    marginTop: 5,
                  }}
                >
                  STARS Beacon
                </Text>
              </View>
            </View>
          </View>

          <View style={cardStyle}>
            <Text style={sectionTitleStyle}>Session duration</Text>
            <Text style={[mutedTextStyle, { marginBottom: 14 }]}>
              Select a preset duration or enter a custom duration.
            </Text>

            <View
              style={{
                flexDirection: "row",
                flexWrap: "wrap",
                gap: 10,
              }}
            >
              {DURATIONS.map((minutes) => {
                const selected =
                  !customValue && durationMinutes === minutes;

                return (
                  <Pressable
                    key={minutes}
                    onPress={() => {
                      setDurationMinutes(minutes);
                      setCustomDuration("");
                      setError(null);
                    }}
                    style={{
                      borderRadius: 24,
                      paddingHorizontal: 17,
                      paddingVertical: 11,
                      backgroundColor: selected
                        ? colors.palette.primary
                        : colors.ink.inverse,
                      borderWidth: 1,
                      borderColor: selected
                        ? colors.palette.primary
                        : colors.border.subtle,
                    }}
                  >
                    <Text
                      style={{
                        color: selected
                          ? "#FFFFFF"
                          : colors.ink.default,
                        fontWeight: "800",
                        fontSize: 13,
                      }}
                    >
                      {minutes} min
                    </Text>
                  </Pressable>
                );
              })}
            </View>

            <Text
              style={{
                color: colors.ink.default,
                fontSize: 13,
                fontWeight: "800",
                marginTop: 20,
                marginBottom: 8,
              }}
            >
              Custom duration (minutes)
            </Text>

            <TextInput
              value={customDuration}
              onChangeText={(value) => {
                setCustomDuration(value.replace(/[^0-9]/g, ""));
                setError(null);
              }}
              placeholder="e.g. 75"
              placeholderTextColor={colors.ink.muted}
              keyboardType="number-pad"
              editable={!busy}
              style={{
                borderWidth: 1,
                borderColor: colors.border.subtle,
                borderRadius: 14,
                paddingHorizontal: 15,
                paddingVertical: 13,
                fontSize: 15,
                color: colors.ink.default,
                backgroundColor: colors.ink.inverse,
              }}
            />

            <View
              style={{
                backgroundColor: colors.ink.inverse,
                borderRadius: 14,
                borderWidth: 1,
                borderColor: colors.border.subtle,
                padding: 14,
                marginTop: 16,
              }}
            >
              <Text
                style={{
                  color: colors.ink.default,
                  fontWeight: "900",
                  fontSize: 15,
                }}
              >
                Selected duration: {effectiveDuration} minutes
              </Text>
              <Text style={[mutedTextStyle, { marginTop: 5 }]}>
                Attendance closes automatically when the session expires.
              </Text>
            </View>
          </View>

          {error ? (
            <View
              style={{
                backgroundColor: "#FDECEC",
                borderRadius: 14,
                padding: 13,
                marginBottom: 14,
              }}
            >
              <Text style={{ color: "#B42318", fontSize: 13 }}>
                {error}
              </Text>
            </View>
          ) : null}

          <Pressable
            onPress={handleStart}
            disabled={busy}
            style={{
              minHeight: 50,
              borderRadius: 26,
              backgroundColor: busy
                ? colors.ink.muted
                : colors.palette.primary,
              alignItems: "center",
              justifyContent: "center",
              paddingHorizontal: 20,
            }}
          >
            <Text
              style={{
                color: "#FFFFFF",
                fontWeight: "900",
                fontSize: 14,
              }}
            >
              {busy ? "Starting session..." : "Start attendance"}
            </Text>
          </Pressable>

          <Pressable
            onPress={() => router.back()}
            disabled={busy}
            style={{
              minHeight: 48,
              borderRadius: 26,
              borderWidth: 1,
              borderColor: colors.border.subtle,
              backgroundColor: colors.ink.inverse,
              alignItems: "center",
              justifyContent: "center",
              marginTop: 10,
            }}
          >
            <Text
              style={{
                color: colors.ink.default,
                fontWeight: "800",
                fontSize: 14,
              }}
            >
              Cancel
            </Text>
          </Pressable>
        </>
      )}
    </ScreenShell>
  );
}
