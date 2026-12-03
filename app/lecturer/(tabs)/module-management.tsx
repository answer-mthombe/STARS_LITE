import { useCallback, useState } from "react";
import { Pressable, ScrollView, Text, View } from "react-native";
import { useRouter } from "expo-router";
import { useFocusEffect } from "@react-navigation/native";

import { getDataSource } from "@/services/dataSource";
import { listModulesForLecturer } from "@/services/supabase/moduleRepository";

import { ScreenShell } from "@/components/ui/ScreenShell";
import { useAuthStore } from "@/store/authStore";
import { useRoleGuard } from "@/hooks/useRoleGuard";
import { mockDB } from "@/mockDB/mockDBService";
import { useMockDbVersionStore } from "@/store/mockDbVersionStore";
import type { ModuleModel } from "@/models/Module";
import { colors } from "@/theme";

export default function LecturerModuleManagementScreen() {
  useRoleGuard("lecturer");

  const router = useRouter();
  const user = useAuthStore((state) => state.user);
  const version = useMockDbVersionStore((state) => state.version);

  const [modules, setModules] = useState<ModuleModel[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState("");

  const loadModules = useCallback(
    async (isRefresh = false) => {
      if (!user || user.role !== "lecturer") {
        setModules([]);
        setLoading(false);
        return;
      }

      try {
        if (isRefresh) {
          setRefreshing(true);
        } else {
          setLoading(true);
        }

        setError("");

        if (getDataSource() === "supabase") {
          const result = await listModulesForLecturer(user.id);
          setModules(result);
        } else {
          mockDB.touch();
          const allModules = mockDB.list("modules");
          setModules(
            allModules.filter((module) => module.lecturerId === user.id)
          );
        }
      } catch (err) {
        console.error("[STARS] Failed to load lecturer modules:", err);
        setError("We couldn't load your modules. Please try again.");
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [user, version]
  );

  useFocusEffect(
    useCallback(() => {
      void loadModules();
    }, [loadModules])
  );

  // Compact button styles
  const actionButtonStyle = {
    minHeight: 36,
    minWidth: 120,
    borderRadius: 20,
    alignItems: "center" as const,
    justifyContent: "center" as const,
    paddingHorizontal: 14,
  };

  const actionTextStyle = {
    color: "#FFFFFF",
    fontSize: 12,
    fontWeight: "800" as const,
  };

  // Compact card style
  const cardStyle = {
    backgroundColor: colors.palette.lightBg,
    borderWidth: 1,
    borderColor: colors.border.subtle,
    borderRadius: 14,
    padding: 12,
  };

  return (
    <ScreenShell
      title="My modules"
      subtitle="View and manage your assigned modules"
      showBack
    >
      <ScrollView
        showsVerticalScrollIndicator={false}
        contentContainerStyle={{ paddingBottom: 24 }}
      >
        {/* MY MODULES */}
        <View style={{ marginBottom: 12 }}>
          <Text
            style={{
              color: colors.ink.default,
              fontSize: 18,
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
              paddingVertical: 10,
            }}
          >
            Loading your modules...
          </Text>
        ) : error ? (
          <View style={cardStyle}>
            <Text
              style={{
                color: colors.ink.default,
                fontWeight: "800",
                fontSize: 14,
              }}
            >
              Unable to load modules
            </Text>

            <Text
              style={{
                color: colors.ink.muted,
                fontSize: 12,
                marginTop: 4,
              }}
            >
              {error}
            </Text>

            <Pressable
              onPress={() => void loadModules()}
              style={{
                ...actionButtonStyle,
                backgroundColor: colors.palette.primary,
                alignSelf: "flex-start",
                marginTop: 10,
              }}
            >
              <Text style={actionTextStyle}>Try again</Text>
            </Pressable>
          </View>
        ) : modules.length === 0 ? (
          <View style={cardStyle}>
            <Text
              style={{
                color: colors.ink.default,
                fontWeight: "800",
                fontSize: 14,
              }}
            >
              No modules found
            </Text>

            <Text
              style={{
                color: colors.ink.muted,
                fontSize: 12,
                marginTop: 4,
              }}
            >
              You are not currently assigned to any modules.
            </Text>
          </View>
        ) : (
          <View style={{ gap: 8, marginBottom: 14 }}>
            {modules.map((module) => (
              <View key={module.id} style={cardStyle}>
                {/* MODULE DETAILS */}
                <View>
                  <Text
                    style={{
                      color: colors.ink.default,
                      fontSize: 15,
                      fontWeight: "900",
                    }}
                  >
                    {module.moduleCode}
                  </Text>

                  <Text
                    style={{
                      color: colors.ink.muted,
                      fontSize: 12,
                      marginTop: 2,
                    }}
                  >
                    {module.moduleName}
                  </Text>

                  <Text
                    style={{
                      color: colors.ink.muted,
                      fontSize: 11,
                      marginTop: 5,
                    }}
                  >
                    Class code:{" "}
                    <Text
                      style={{
                        color: colors.ink.default,
                        fontWeight: "800",
                      }}
                    >
                      {module.classCode}
                    </Text>
                  </Text>
                </View>

                {/* BOTTOM-RIGHT ACTION */}
                <View
                  style={{
                    flexDirection: "row",
                    justifyContent: "flex-end",
                    marginTop: 10,
                  }}
                >
                  <Pressable
                    onPress={() =>
                      router.push(
                        `/lecturer/student-management/${module.id}` as never
                      )
                    }
                    style={{
                      ...actionButtonStyle,
                      backgroundColor: colors.palette.primary,
                    }}
                  >
                    <Text style={actionTextStyle}>Manage module</Text>
                  </Pressable>
                </View>
              </View>
            ))}
          </View>
        )}

        <Pressable
          onPress={() => void loadModules(true)}
          disabled={loading || refreshing}
          style={{
            alignSelf: "center",
            paddingVertical: 8,
            paddingHorizontal: 14,
            marginTop: 4,
            opacity: loading || refreshing ? 0.5 : 1,
          }}
        >
          <Text
            style={{
              color: colors.ink.muted,
              fontSize: 12,
              fontWeight: "700",
            }}
          >
            {refreshing ? "Refreshing modules..." : "Refresh modules"}
          </Text>
        </Pressable>

        <View style={{ height: 12 }} />
      </ScrollView>
    </ScreenShell>
  );
}