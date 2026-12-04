import { useCallback, useEffect, useState } from "react";
import {
  Pressable,
  ScrollView,
  Text,
  View,
} from "react-native";
import { useRouter } from "expo-router";

import { requireSupabaseClient } from "@/supabase/client";
import { TABLES } from "@/supabase/tables";

import {
  studentAttendanceRepository,
  type ActiveSessionForStudent,
} from "@/services/supabase/studentAttendanceRepository";

import { useAuthStore } from "@/store/authStore";
import { useRoleGuard } from "@/hooks/useRoleGuard";
import { ScreenShell } from "@/components/ui/ScreenShell";
import { colors } from "@/theme";
// PROXY ATTENDANCE: "classmate lost their phone" form
import { ProxyAttendanceCard } from "@/components/ProxyAttendanceCard";

type EnrolledModule = {
  id: string;
  moduleCode: string;
  moduleName: string;
};

export default function StudentDashboard() {
  useRoleGuard("student");

  const router = useRouter();
  const user = useAuthStore((s) => s.user);

  const [sessions, setSessions] = useState<ActiveSessionForStudent[]>([]);
  const [modules, setModules] = useState<EnrolledModule[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!user?.id) {
      setLoading(false);
      return;
    }

    try {
      const client = requireSupabaseClient();

      // Load enrolled modules.
      const { data: mods, error: modErr } = await client
        .from(TABLES.modules)
        .select("id, module_code, module_name")
        .contains("enrolled_students", JSON.stringify([user.id]));

      if (modErr) throw modErr;

      setModules(
        (mods ?? []).map((m: any) => ({
          id: m.id,
          moduleCode: m.module_code,
          moduleName: m.module_name,
        }))
      );

      // Load active attendance sessions.
      const active =
        await studentAttendanceRepository.getActiveSessionsForStudent(
          user.id
        );

      setSessions(active);
      setError(null);
    } catch (e: any) {
      console.error("[STARS] Dashboard loading error:", e);
      setError(e?.message ?? "Failed to load data.");
    } finally {
      setLoading(false);
    }
  }, [user?.id]);

  useEffect(() => {
    void load();

    const interval = setInterval(() => {
      void load();
    }, 5000);

    return () => clearInterval(interval);
  }, [load]);

  // Open an attendance session.
  const joinSession = (rawSessionId: string | null | undefined) => {
    const sessionId = rawSessionId?.trim();

    if (!sessionId) {
      console.error("[STARS] Cannot join: session ID is empty.");
      setError("Invalid attendance session. Please refresh.");
      return;
    }

    if (!user?.id) {
      console.error("[STARS] Cannot join: student ID is missing.");
      setError("Your account is not ready. Please sign in again.");
      return;
    }

    router.push({
      pathname: "/student/join/[sessionId]",
      params: { sessionId },
    } as never);
  };

  const first =
    user?.role === "student"
      ? user.fullName?.trim().split(/\s+/)[0] ?? "Student"
      : "Student";

  const actionButtonStyle = {
    minHeight: 44,
    minWidth: 142,
    borderRadius: 24,
    alignItems: "center" as const,
    justifyContent: "center" as const,
    paddingHorizontal: 18,
  };

  const actionTextStyle = {
    color: "#FFFFFF",
    fontSize: 13,
    fontWeight: "800" as const,
  };

  const emptyCardStyle = {
    backgroundColor: colors.palette.lightBg,
    borderRadius: 18,
    padding: 18,
    borderWidth: 1,
    borderColor: colors.border.subtle,
  };

  const sectionTitleStyle = {
    color: colors.ink.default,
    fontSize: 19,
    fontWeight: "900" as const,
  };

  const mutedTextStyle = {
    color: colors.ink.muted,
    fontSize: 13,
  };

  return (
    <ScreenShell
      title={`Hi ${first}`}
      subtitle="View your classes and join attendance"
    >
      <ScrollView
        showsVerticalScrollIndicator={false}
        contentContainerStyle={{ paddingBottom: 32 }}
      >
        {/* ACTIVE SESSIONS */}
        <View style={{ marginBottom: 16 }}>
          <Text style={sectionTitleStyle}>
            Active sessions
          </Text>
        </View>

        {loading ? (
          <Text
            style={{
              ...mutedTextStyle,
              paddingVertical: 12,
            }}
          >
            Checking for active sessions...
          </Text>
        ) : sessions.length === 0 ? (
          <View style={{ ...emptyCardStyle, marginBottom: 20 }}>
            <Text
              style={{
                color: colors.ink.default,
                fontWeight: "800",
              }}
            >
              No active sessions
            </Text>

            <Text
              style={{
                ...mutedTextStyle,
                marginTop: 5,
              }}
            >
              Your lecturer will start an attendance session when class begins.
            </Text>
          </View>
        ) : (
          <View style={{ gap: 12, marginBottom: 20 }}>
            {sessions.map((session) => (
              <View
                key={session.sessionId}
                style={{
                  backgroundColor: colors.palette.lightBg,
                  borderWidth: 1,
                  borderColor: colors.border.subtle,
                  borderRadius: 18,
                  padding: 16,
                }}
              >
                {/* MODULE DETAILS */}
                <View>
                  <Text
                    style={{
                      color: colors.ink.default,
                      fontSize: 17,
                      fontWeight: "900",
                    }}
                  >
                    {session.moduleCode}
                  </Text>

                  <Text
                    style={{
                      ...mutedTextStyle,
                      marginTop: 4,
                    }}
                  >
                    {session.moduleName}
                  </Text>
                </View>

                {/* SESSION STATUS */}
                <View
                  style={{
                    backgroundColor: colors.palette.lightBg,
                    borderWidth: 1,
                    borderColor: colors.palette.accent,
                    borderRadius: 14,
                    padding: 12,
                    marginTop: 14,
                  }}
                >
                  <Text
                    style={{
                      color: colors.ink.default,
                      fontWeight: "800",
                      fontSize: 13,
                    }}
                  >
                    Attendance is currently running
                  </Text>

                  <Text
                    style={{
                      ...mutedTextStyle,
                      fontSize: 12,
                      marginTop: 5,
                    }}
                  >
                    Started{" "}
                    {new Date(session.startedAt).toLocaleTimeString()}
                  </Text>
                </View>

                {/* BOTTOM-RIGHT ACTION */}
                <View
                  style={{
                    flexDirection: "row",
                    justifyContent: "flex-end",
                    marginTop: 16,
                  }}
                >
                  <Pressable
                    onPress={() => joinSession(session.sessionId)}
                    style={{
                      ...actionButtonStyle,
                      backgroundColor: colors.palette.primary,
                    }}
                  >
                    <Text style={actionTextStyle}>
                      Join class
                    </Text>
                  </Pressable>
                </View>

                {/* PROXY ATTENDANCE: lecturer must approve before the classmate shows as present */}
                <ProxyAttendanceCard sessionId={session.sessionId} />
              </View>
            ))}
          </View>
        )}

        {/* MY MODULES */}
        <View
          style={{
            marginTop: 8,
            marginBottom: 12,
          }}
        >
          <Text style={sectionTitleStyle}>
            My modules
          </Text>
        </View>

        {loading ? (
          <Text
            style={{
              ...mutedTextStyle,
              paddingVertical: 12,
            }}
          >
            Loading your modules...
          </Text>
        ) : modules.length === 0 ? (
          <View style={emptyCardStyle}>
            <Text
              style={{
                color: colors.ink.default,
                fontWeight: "800",
              }}
            >
              No modules found
            </Text>

            <Text
              style={{
                ...mutedTextStyle,
                marginTop: 5,
              }}
            >
              You're not enrolled in any modules yet. Ask your lecturer to add you.
            </Text>
          </View>
        ) : (
          <View style={{ gap: 12 }}>
            {modules.map((module) => (
              <View
                key={module.id}
                style={{
                  backgroundColor: colors.palette.lightBg,
                  borderWidth: 1,
                  borderColor: colors.border.subtle,
                  borderRadius: 18,
                  padding: 16,
                }}
              >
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
                    ...mutedTextStyle,
                    marginTop: 4,
                  }}
                >
                  {module.moduleName}
                </Text>
              </View>
            ))}
          </View>
        )}

        {/* ERROR MESSAGE */}
        {error ? (
          <View
            style={{
              backgroundColor: colors.palette.lightBg,
              borderWidth: 1,
              borderColor: "#E5B7B7",
              borderRadius: 14,
              padding: 12,
              marginTop: 16,
            }}
          >
            <Text
              style={{
                color: "#C0392B",
                fontSize: 13,
                fontWeight: "600",
              }}
            >
              {error}
            </Text>
          </View>
        ) : null}

        <View style={{ height: 20 }} />
      </ScrollView>
    </ScreenShell>
  );
}