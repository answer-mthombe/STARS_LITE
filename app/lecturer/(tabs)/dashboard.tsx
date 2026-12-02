
import { useEffect, useState } from "react";
import { Pressable, ScrollView, Text, View } from "react-native";
import { useRouter } from "expo-router";

import { getDataSource } from "@/services/dataSource";
import { listModulesForLecturer } from "@/services/supabase/moduleRepository";

import {
  attendanceRepository,
  type LiveAttendanceSession,
} from "@/services/supabase/attendanceRepository";

import { ScreenShell } from "@/components/ui/ScreenShell";
import { useAuthStore } from "@/store/authStore";
import { useRoleGuard } from "@/hooks/useRoleGuard";
import { mockDB } from "@/mockDB/mockDBService";
import { useMockDbVersionStore } from "@/store/mockDbVersionStore";
import type { ModuleModel } from "@/models/Module";
import { colors } from "@/theme";

export default function LecturerDashboard() {
  useRoleGuard("lecturer");

  const router = useRouter();
  const user = useAuthStore((state) => state.user);
  const version = useMockDbVersionStore((state) => state.version);

  const [modules, setModules] = useState<ModuleModel[]>([]);
  const [live, setLive] = useState<LiveAttendanceSession[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let mounted = true;

    async function load() {
      if (!user || user.role !== "lecturer") {
        setLoading(false);
        return;
      }

      setLoading(true);

      try {
        if (getDataSource() === "supabase") {
          const [moduleList, liveSessions] = await Promise.all([
            listModulesForLecturer(user.id),
            attendanceRepository.getLiveAttendanceSessions(user.id),
          ]);

          if (!mounted) return;

          setModules(moduleList);
          setLive(liveSessions);
        } else {
          mockDB.touch();

          const all = mockDB.list("modules");

          if (!mounted) return;

          setModules(all.filter((module) => module.lecturerId === user.id));
          setLive([]);
        }
      } catch (error) {
        console.error("[STARS] Lecturer dashboard error:", error);
      } finally {
        if (mounted) setLoading(false);
      }
    }

    void load();

    return () => {
      mounted = false;
    };
  }, [user, version]);

  const first =
    user?.role === "lecturer"
      ? user.fullName?.trim().split(/\s+/)[0] ?? "Lecturer"
      : "Lecturer";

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

  return (
    <ScreenShell
      title={`Hi ${first}`}
      subtitle="Manage your modules and attendance"
    >
      <ScrollView
        showsVerticalScrollIndicator={false}
        contentContainerStyle={{ paddingBottom: 32 }}
      >
        {/* MY MODULES */}
        <View style={{ marginBottom: 16 }}>
          <Text
            style={{
              color: colors.ink.default,
              fontSize: 19,
              fontWeight: "900",
            }}
          >
            My modules
          </Text>
        </View>

        {loading ? (
          <Text
            style={{
              color: colors.ink.muted,
              paddingVertical: 12,
            }}
          >
            Loading your modules...
          </Text>
        ) : modules.length === 0 ? (
          <View
            style={{
              backgroundColor: colors.palette.lightBg,
              borderRadius: 18,
              padding: 18,
              borderWidth: 1,
              borderColor: colors.border.subtle,
            }}
          >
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
                color: colors.ink.muted,
                fontSize: 13,
                marginTop: 5,
              }}
            >
              You are not currently assigned to any modules.
            </Text>
          </View>
        ) : (
          <View style={{ gap: 12, marginBottom: 20 }}>
            {modules.map((module) => {
              const activeSession = live.find(
                (session) => session.moduleId === module.id
              );

              return (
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
                  {/* MODULE DETAILS */}
                  <View>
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
                        marginTop: 4,
                      }}
                    >
                      {module.moduleName}
                    </Text>
                  </View>

                  {/* ACTIVE SESSION STATUS */}
                  {activeSession ? (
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
                          color: colors.ink.muted,
                          fontSize: 12,
                          marginTop: 5,
                        }}
                      >
                        {activeSession.insideCount} of{" "}
                        {activeSession.totalStudents} students inside
                      </Text>
                    </View>
                  ) : null}

                  {/* BOTTOM-RIGHT ACTION */}
                  <View
                    style={{
                      flexDirection: "row",
                      justifyContent: "flex-end",
                      marginTop: 16,
                    }}
                  >
                    <Pressable
                      onPress={() =>
                        activeSession
                          ? router.push(
                              `/lecturer/attendance/live/${activeSession.id}` as never
                            )
                          : router.push(
                              `/lecturer/attendance/start/${module.id}` as never
                            )
                      }
                      style={{
                        ...actionButtonStyle,
                        backgroundColor: activeSession
                          ? colors.palette.accent
                          : colors.palette.primary,
                      }}
                    >
                      <Text style={actionTextStyle}>
                        {activeSession
                          ? "Open live attendance"
                          : "Start Attendance"}
                      </Text>
                    </Pressable>
                  </View>
                </View>
              );
            })}
          </View>
        )}

        {/* ATTENDANCE HISTORY */}
        <View
          style={{
            marginTop: 8,
            marginBottom: 12,
          }}
        >
          <Text
            style={{
              color: colors.ink.default,
              fontSize: 19,
              fontWeight: "900",
            }}
          >
            Attendance history
          </Text>
        </View>

        <View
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
              fontWeight: "800",
              fontSize: 15,
            }}
          >
            Previous registers
          </Text>

          <Text
            style={{
              color: colors.ink.muted,
              fontSize: 13,
              marginTop: 5,
              marginBottom: 14,
            }}
          >
            View and download completed class registers.
          </Text>

          <Pressable
            onPress={() =>
              router.push("/lecturer/attendance/history" as never)
            }
            style={{
              minHeight: 44,
              borderWidth: 1,
              borderColor: colors.border.subtle,
              borderRadius: 24,
              backgroundColor: colors.ink.inverse,
              alignItems: "center",
              justifyContent: "center",
              paddingHorizontal: 18,
              alignSelf: "flex-start",
            }}
          >
            <Text
              style={{
                color: colors.ink.default,
                fontWeight: "800",
                fontSize: 13,
              }}
            >
              View previous registers
            </Text>
          </Pressable>
        </View>

        <View style={{ height: 20 }} />
      </ScrollView>
    </ScreenShell>
  );
}
