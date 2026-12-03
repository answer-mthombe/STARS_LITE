
import { useCallback, useEffect, useMemo, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  Pressable,
  StyleSheet,
  TextInput,
  View,
} from "react-native";

import {
  AppButton,
  AppCard,
  AppText,
  Row,
  ScreenShell,
  SectionHeader,
  Spacer,
  Stack,
} from "@/components/ui";

import { useRoleGuard } from "@/hooks/useRoleGuard";

import {
  createModule,
  listAllModules,
} from "@/services/supabase/moduleRepository";

import { listAllLecturers } from "@/services/supabase/lecturerRepository";

import type { ModuleModel } from "@/models/Module";
import type { LecturerModel } from "@/models/Lecturer";

const MODULES_PER_PAGE = 5;
const LECTURERS_PER_PAGE = 10;

function safeText(value: unknown): string {
  if (value === null || value === undefined) return "";
  return String(value);
}

function normalise(value: unknown): string {
  return safeText(value).trim().toLowerCase();
}

export default function AdminModulesScreen() {
  useRoleGuard("admin");

  const [modules, setModules] = useState<ModuleModel[]>([]);
  const [lecturers, setLecturers] = useState<LecturerModel[]>([]);

  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [search, setSearch] = useState("");
  const [lecturerSearch, setLecturerSearch] = useState("");

  const [showCreateForm, setShowCreateForm] = useState(false);
  const [showAllModules, setShowAllModules] = useState(false);

  // New module details
  const [moduleCode, setModuleCode] = useState("");
  const [moduleName, setModuleName] = useState("");
  const [classCode, setClassCode] = useState("");
  const [selectedLecturer, setSelectedLecturer] = useState("");

  const loadData = useCallback(async () => {
    try {
      setLoading(true);
      setError(null);

      const [moduleData, lecturerData] = await Promise.all([
        listAllModules(),
        listAllLecturers(),
      ]);

      setModules(Array.isArray(moduleData) ? moduleData : []);
      setLecturers(Array.isArray(lecturerData) ? lecturerData : []);
    } catch (err: unknown) {
      setError(
        err instanceof Error
          ? err.message
          : "Unable to load modules. Please try again."
      );
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const filteredModules = useMemo(() => {
    const query = normalise(search);

    if (!query) return modules;

    return modules.filter((module) => {
      return (
        normalise(module?.moduleCode).includes(query) ||
        normalise(module?.moduleName).includes(query) ||
        normalise(module?.classCode).includes(query)
      );
    });
  }, [modules, search]);

  const visibleModules = useMemo(() => {
    return showAllModules
      ? filteredModules
      : filteredModules.slice(0, MODULES_PER_PAGE);
  }, [filteredModules, showAllModules]);

  const filteredLecturers = useMemo(() => {
    const query = normalise(lecturerSearch);

    const results = query
      ? lecturers.filter(
          (lecturer) =>
            normalise(lecturer?.fullName).includes(query) ||
            normalise(lecturer?.email).includes(query)
        )
      : lecturers;

    return results.slice(0, LECTURERS_PER_PAGE);
  }, [lecturers, lecturerSearch]);

  const getLecturerName = (lecturerId: unknown) => {
    if (!lecturerId) return "Not assigned";

    const lecturer = lecturers.find(
      (item) => safeText(item?.id) === safeText(lecturerId)
    );

    return safeText(lecturer?.fullName) || "Lecturer not found";
  };

  const resetForm = () => {
    setModuleCode("");
    setModuleName("");
    setClassCode("");
    setSelectedLecturer("");
    setLecturerSearch("");
    setShowCreateForm(false);
  };

  const handleOpenForm = () => {
    setError(null);
    setShowCreateForm(true);
    setShowAllModules(false);
  };

  const handleCreateModule = async () => {
    const cleanModuleCode = moduleCode.trim().toUpperCase();
    const cleanModuleName = moduleName.trim();
    const cleanClassCode = classCode.trim().toUpperCase();

    if (!cleanModuleCode || !cleanModuleName || !cleanClassCode) {
      Alert.alert(
        "Missing information",
        "Please complete all module details."
      );
      return;
    }

    if (!selectedLecturer) {
      Alert.alert(
        "Select a lecturer",
        "Please select a lecturer for this module."
      );
      return;
    }

    const duplicateModule = modules.some(
      (module) =>
        normalise(module?.moduleCode) === normalise(cleanModuleCode)
    );

    if (duplicateModule) {
      Alert.alert(
        "Duplicate module",
        "A module with this module code already exists."
      );
      return;
    }

    const duplicateClassCode = modules.some(
      (module) =>
        normalise(module?.classCode) === normalise(cleanClassCode)
    );

    if (duplicateClassCode) {
      Alert.alert(
        "Duplicate class code",
        "This class code is already being used."
      );
      return;
    }

    try {
      setSaving(true);

      const newModule = await createModule({
        moduleCode: cleanModuleCode,
        moduleName: cleanModuleName,
        classCode: cleanClassCode,
        lecturerId: selectedLecturer,
        coLecturerIds: [],
      });

      setModules((current) => [newModule, ...current]);
      setSearch("");
      setShowAllModules(false);

      resetForm();

      Alert.alert(
        "Module created",
        "The module has been created successfully."
      );
    } catch (err: unknown) {
      Alert.alert(
        "Could not create module",
        err instanceof Error ? err.message : "Please try again."
      );
    } finally {
      setSaving(false);
    }
  };

  return (
    <ScreenShell
      title="Manage Modules"
      subtitle="Create and manage university modules"
      scroll
    >
      {/* PAGE HEADER */}
      <Row style={styles.headerActions}>
        {showCreateForm ? (
          <AppText variant="body">
            New module
          </AppText>
        ) : (
          <AppText variant="body">
            {modules.length} {modules.length === 1 ? "module" : "modules"}
          </AppText>
        )}

        <AppButton
          title={showCreateForm ? "Cancel" : "Add module"}
          onPress={() => {
            if (showCreateForm) {
              resetForm();
            } else {
              handleOpenForm();
            }
          }}
        />
      </Row>

      <Spacer size="md" />

      {/* CREATE MODULE FORM */}
      {showCreateForm ? (
        <AppCard>
          <SectionHeader title="Module information" />

          <AppText variant="caption">Module code</AppText>
          <TextInput
            style={styles.input}
            placeholder="e.g. ICT301"
            value={moduleCode}
            onChangeText={setModuleCode}
            autoCapitalize="characters"
          />

          <Spacer size="sm" />

          <AppText variant="caption">Module name</AppText>
          <TextInput
            style={styles.input}
            placeholder="Enter module name"
            value={moduleName}
            onChangeText={setModuleName}
          />

          <Spacer size="sm" />

          <AppText variant="caption">Class code</AppText>
          <TextInput
            style={styles.input}
            placeholder="Enter unique class code"
            value={classCode}
            onChangeText={setClassCode}
            autoCapitalize="characters"
          />

          <Spacer size="md" />

          <SectionHeader title="Lecturer" />

          <TextInput
            style={styles.input}
            placeholder="Search lecturer by name or email..."
            value={lecturerSearch}
            onChangeText={setLecturerSearch}
          />

          <Spacer size="sm" />

          {lecturers.length === 0 ? (
            <AppText variant="caption">
              No lecturers are currently available.
            </AppText>
          ) : filteredLecturers.length === 0 ? (
            <AppText variant="caption">
              No lecturers match your search.
            </AppText>
          ) : (
            <Stack gap="xs">
              {filteredLecturers.map((lecturer) => {
                const selected = selectedLecturer === lecturer.id;

                return (
                  <Pressable
                    key={lecturer.id}
                    onPress={() => setSelectedLecturer(lecturer.id)}
                    style={[
                      styles.lecturerOption,
                      selected && styles.selectedOption,
                    ]}
                  >
                    <View style={styles.optionContent}>
                      <AppText variant="body">
                        {safeText(lecturer.fullName) || "Unnamed lecturer"}
                      </AppText>

                      <AppText variant="caption">
                        {safeText(lecturer.email)}
                      </AppText>
                    </View>

                    <AppText variant="body">
                      {selected ? "✓" : "○"}
                    </AppText>
                  </Pressable>
                );
              })}
            </Stack>
          )}

          {lecturers.length > LECTURERS_PER_PAGE && (
            <>
              <Spacer size="xs" />
              <AppText variant="caption">
                Showing up to 10 lecturers. Search to find others.
              </AppText>
            </>
          )}

          <Spacer size="md" />

          {selectedLecturer !== "" && (
            <AppText variant="caption">
              Selected lecturer: {getLecturerName(selectedLecturer)}
            </AppText>
          )}

          <Spacer size="md" />

          <AppButton
            title={saving ? "Creating..." : "Create module"}
            onPress={handleCreateModule}
            disabled={saving || lecturers.length === 0}
          />
        </AppCard>
      ) : (
        <>
          {/* EXISTING MODULES */}
          <SectionHeader title="Existing modules" />

          <TextInput
            style={styles.input}
            placeholder="Search module code, name or class code..."
            value={search}
            onChangeText={(value) => {
              setSearch(value);
              setShowAllModules(false);
            }}
          />

          <Spacer size="md" />

          {loading ? (
            <View style={styles.loading}>
              <ActivityIndicator size="large" />
              <Spacer size="sm" />
              <AppText variant="caption">
                Loading modules...
              </AppText>
            </View>
          ) : error ? (
            <AppCard>
              <AppText variant="body">{error}</AppText>
              <Spacer size="sm" />
              <AppButton
                title="Try again"
                onPress={loadData}
              />
            </AppCard>
          ) : filteredModules.length === 0 ? (
            <AppCard>
              <AppText variant="body">
                {search
                  ? "No modules match your search."
                  : "No modules have been created yet."}
              </AppText>
            </AppCard>
          ) : (
            <>
              <Stack gap="sm">
                {visibleModules.map((module) => (
                  <AppCard key={module.id}>
                    <AppText variant="body">
                      {safeText(module.moduleCode)} —{" "}
                      {safeText(module.moduleName)}
                    </AppText>

                    <Spacer size="xs" />

                    <AppText variant="caption">
                      Class code: {safeText(module.classCode) || "—"}
                    </AppText>

                    <AppText variant="caption">
                      Lecturer: {getLecturerName(module.lecturerId)}
                    </AppText>

                    <AppText variant="caption">
                      Enrolled students:{" "}
                      {module.enrolledStudents?.length ?? 0}
                    </AppText>
                  </AppCard>
                ))}
              </Stack>

              {filteredModules.length > MODULES_PER_PAGE && (
                <>
                  <Spacer size="md" />

                  <AppButton
  title={
    showAllModules
      ? "Show less"
      : `View more (${filteredModules.length - MODULES_PER_PAGE} remaining)`
  }
  onPress={() => setShowAllModules((current) => !current)}
/>
                </>
              )}
            </>
          )}

          <Spacer size="md" />

          <AppButton
  title="Refresh modules"
  onPress={loadData}
  disabled={loading}
/>
        </>
      )}
    </ScreenShell>
  );
}

const styles = StyleSheet.create({
  headerActions: {
    alignItems: "center",
    justifyContent: "space-between",
  },
  input: {
    borderWidth: 1,
    borderColor: "#D1D5DB",
    borderRadius: 12,
    paddingHorizontal: 14,
    paddingVertical: 12,
    fontSize: 15,
    color: "#111827",
    backgroundColor: "transparent",
  },
  lecturerOption: {
    borderWidth: 1,
    borderColor: "#D1D5DB",
    borderRadius: 12,
    padding: 12,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  selectedOption: {
    borderColor: "#2563EB",
    backgroundColor: "#EFF6FF",
  },
  optionContent: {
    flex: 1,
    gap: 3,
  },
  loading: {
    alignItems: "center",
    paddingVertical: 24,
  },
});
