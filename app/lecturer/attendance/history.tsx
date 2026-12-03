
import { useCallback, useEffect, useState } from "react";
import {
  ActivityIndicator,
  Pressable,
  Text,
  View,
} from "react-native";
import { useRouter } from "expo-router";

import {
  attendanceRepository,
  type AttendanceHistoryModule,
} from "@/services/supabase/attendanceRepository";

import { ScreenShell } from "@/components/ui/ScreenShell";
import { useAuthStore } from "@/store/authStore";
import { useRoleGuard } from "@/hooks/useRoleGuard";
import { colors } from "@/theme";

export default function AttendanceHistoryScreen() {
  useRoleGuard("lecturer");

  const router = useRouter();
  const user = useAuthStore((state) => state.user);

  const [modules, setModules] = useState<AttendanceHistoryModule[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadModules = useCallback(async () => {
    if (!user?.id) {
      setError("Your lecturer account could not be identified.");
      setLoading(false);
      return;
    }

    try {
      setLoading(true);
      setError(null);

      const result =
        await attendanceRepository.getAttendanceHistoryModules(user.id);

      setModules(result);
    } catch (e: unknown) {
      console.error("[STARS HISTORY] Module list failed:", e);
      setError(
        e instanceof Error
          ? e.message
          : "Could not load attendance history."
      );
    } finally {
      setLoading(false);
    }
  }, [user?.id]);

  useEffect(() => {
    void loadModules();
  }, [loadModules]);

  const cardStyle = {
    backgroundColor: colors.palette.lightBg,
    borderWidth: 1,
    borderColor: colors.border.subtle,
    borderRadius: 18,
    padding: 16,
  };

  const buttonStyle = {
    minHeight: 44,
    borderRadius: 24,
    alignItems: "center" as const,
    justifyContent: "center" as const,
    paddingHorizontal: 18,
  };

  return (
    <ScreenShell
      title="Attendance history"
      subtitle="View and download previous class registers"
      showBack
    >
      <View style={{ marginBottom: 16 }}>
        <Text
          style={{
            color: colors.ink.default,
            fontSize: 19,
            fontWeight: "900",
          }}
        >
          Your modules
        </Text>
        <Text
          style={{
            color: colors.ink.muted,
            fontSize: 13,
            marginTop: 5,
          }}
        >
          Select a module to view its completed sessions.
        </Text>
      </View>

      {loading ? (
        <View style={{ alignItems: "center", padding: 32 }}>
          <ActivityIndicator
            size="large"
            color={colors.palette.primary}
          />
          <Text style={{ color: colors.ink.muted, marginTop: 12 }}>
            Loading attendance history...
          </Text>
        </View>
      ) : error ? (
        <View style={cardStyle}>
          <Text style={{ color: "#B42318", marginBottom: 14 }}>
            {error}
          </Text>

          <Pressable
            onPress={() => void loadModules()}
            style={[
              buttonStyle,
              { backgroundColor: colors.palette.primary },
            ]}
          >
            <Text style={{ color: "#FFFFFF", fontWeight: "900" }}>
              Try again
            </Text>
          </Pressable>
        </View>
      ) : modules.length === 0 ? (
        <View style={cardStyle}>
          <Text
            style={{
              color: colors.ink.default,
              fontWeight: "900",
              fontSize: 15,
            }}
          >
            No attendance history
          </Text>
          <Text
            style={{
              color: colors.ink.muted,
              fontSize: 13,
              marginTop: 6,
            }}
          >
            Completed attendance sessions will appear here.
          </Text>
        </View>
      ) : (
        <View style={{ gap: 12 }}>
          {modules.map((module) => (
            <View key={module.moduleId} style={cardStyle}>
              <Text
                style={{
                  color: colors.ink.default,
                  fontSize: 17,
                  fontWeight: "900",
                }}
              >
                {module.moduleCode}
              </Text>

              <Text
                style={{
                  color: colors.ink.muted,
                  fontSize: 13,
                  marginTop: 5,
                }}
              >
                {module.totalSessions} completed{" "}
                {module.totalSessions === 1 ? "session" : "sessions"}
              </Text>

              <Text
                style={{
                  color: colors.ink.muted,
                  fontSize: 12,
                  marginTop: 5,
                  marginBottom: 14,
                }}
              >
                Latest:{" "}
                {new Date(module.latestSessionDate).toLocaleDateString()}
              </Text>

              <View style={{ flexDirection: "row", justifyContent: "flex-end" }}>
                <Pressable
                  onPress={() =>
                    router.push(
                      `/lecturer/attendance/module-history/${module.moduleId}` as never
                    )
                  }
                  style={[
                    buttonStyle,
                    { backgroundColor: colors.palette.primary },
                  ]}
                >
                  <Text
                    style={{
                      color: "#FFFFFF",
                      fontWeight: "900",
                      fontSize: 13,
                    }}
                  >
                    View module history
                  </Text>
                </Pressable>
              </View>
            </View>
          ))}
        </View>
      )}

      <Pressable
        onPress={() =>
          router.replace("/lecturer/(tabs)/dashboard" as never)
        }
        style={[
          buttonStyle,
          {
            backgroundColor: colors.ink.inverse,
            borderWidth: 1,
            borderColor: colors.border.subtle,
            marginTop: 18,
          },
        ]}
      >
        <Text
          style={{
            color: colors.ink.default,
            fontWeight: "800",
            fontSize: 13,
          }}
        >
          Back to lecturer dashboard
        </Text>
      </Pressable>
    </ScreenShell>
  );
}
