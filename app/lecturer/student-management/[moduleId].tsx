
import { useCallback, useRef, useState } from "react";
import { Pressable, ScrollView, Text, View } from "react-native";
import { useLocalSearchParams, useRouter } from "expo-router";
import { useFocusEffect } from "@react-navigation/native";
import * as DocumentPicker from "expo-document-picker";
import * as FileSystem from "expo-file-system/legacy";
import * as Sharing from "expo-sharing";
import * as XLSX from "xlsx";

import { ScreenShell } from "@/components/ui/ScreenShell";
import { AppInput } from "@/components/ui/AppInput";
import { AppButton } from "@/components/ui/AppButton";
import { colors } from "@/theme";
import { useRoleGuard } from "@/hooks/useRoleGuard";
import { mockDB } from "@/mockDB/mockDBService";
import { moduleEnrollmentService } from "@/services/moduleEnrollmentService";
import { useToastStore } from "@/store/toastStore";
import { useMockDbVersionStore } from "@/store/mockDbVersionStore";
import { isSupabaseEnabled } from "@/supabase/client";
import { getModuleById, clearActiveSession } from "@/services/supabase/moduleRepository";
import { getStudentsByIds } from "@/services/supabase/studentRepository";
import type { StudentModel } from "@/models/Student";
import { attendanceRepository } from "@/services/supabase/attendanceRepository";

type ImportRow = {
  studentNumber: string;
  fullName: string;
  email: string;
  valid: boolean;
  message: string;
};

export default function LecturerStudentManagementScreen() {
  useRoleGuard("lecturer");

  const { moduleId } = useLocalSearchParams() as {
    moduleId: string;
  };

  const router = useRouter();
  const show = useToastStore((s) => s.show);
  const version = useMockDbVersionStore((s) => s.version);

  const [mod, setMod] = useState<any>(null);
  const [studentsById, setStudentsById] = useState<
    Record<string, StudentModel>
  >({});

  const [manualId, setManualId] = useState("");
  const [showManualEntry, setShowManualEntry] = useState(false);
  const [showAllStudents, setShowAllStudents] = useState(false);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const importInProgressRef = useRef(false);
  const [templateBusy, setTemplateBusy] = useState(false);

  const [fileName, setFileName] = useState("");
  const [importRows, setImportRows] = useState<ImportRow[]>([]);
  const [importResult, setImportResult] = useState<{
    added: number;
    alreadyEnrolled: number;
    notFound: string[];
  } | null>(null);

  const fetchModuleData = useCallback(async () => {
    setLoading(true);

    try {
      if (isSupabaseEnabled()) {
        const liveMod = await getModuleById(String(moduleId));
        setMod(liveMod);

        const ids = Array.from(new Set(liveMod?.enrolledStudents || []));

        if (ids.length) {
          const students = await getStudentsByIds(ids);
          const map: Record<string, StudentModel> = {};

          students.forEach((student) => {
            map[student.id] = student;
          });

          setStudentsById(map);
        } else {
          setStudentsById({});
        }
      } else {
        mockDB.touch();
        setMod(mockDB.read("modules", String(moduleId)));
      }
    } catch (error) {
      console.error("Module loading failed:", error);
      show({
        type: "error",
        title: "Could not load students",
        message: error instanceof Error ? error.message : undefined,
      });
    } finally {
      setLoading(false);
    }
  }, [moduleId, show]);

  useFocusEffect(
    useCallback(() => {
      fetchModuleData();
    }, [fetchModuleData, version])
  );

  function studentName(studentId: string) {
    if (isSupabaseEnabled()) {
      return studentsById[studentId]?.fullName ?? "Student name unavailable";
    }

    return (
      mockDB.read("students", studentId)?.fullName ??
      "Student name unavailable"
    );
  }

  function studentNumber(studentId: string) {
    if (isSupabaseEnabled()) {
      return (
        studentsById[studentId]?.studentNumber ??
        "Student number unavailable"
      );
    }

    return (
      mockDB.read("students", studentId)?.studentNumber ??
      "Student number unavailable"
    );
  }

  const enrolledStudentIds: string[] = mod?.enrolledStudents || [];
  const enrolledCount = enrolledStudentIds.length;

  const visibleStudentIds = showAllStudents
    ? enrolledStudentIds
    : enrolledStudentIds.slice(0, 10);

  const hiddenStudentCount = Math.max(0, enrolledCount - 10);

  function normalizeHeader(value: unknown) {
    return String(value ?? "")
      .toLowerCase()
      .replace(/[^a-z0-9]/g, "");
  }

  async function handleDownloadTemplate() {
    if (templateBusy) return;

    setTemplateBusy(true);

    try {
      const workbook = XLSX.utils.book_new();

      const studentsSheet = XLSX.utils.aoa_to_sheet([
        ["Student Number", "Full Name", "Email"],
        ["22001234", "Example Student", "22001234@live.mut.ac.za"],
      ]);

      studentsSheet["!cols"] = [
        { wch: 20 },
        { wch: 32 },
        { wch: 38 },
      ];

      const instructionsSheet = XLSX.utils.aoa_to_sheet([
        ["STARS BULK STUDENT ENROLMENT"],
        [""],
        ["How to complete the template"],
        ["1. Replace the example row with your actual students."],
        ["2. Enter each student's official student number."],
        ["3. Enter the student's full name."],
        ["4. Use studentnumber@live.mut.ac.za as the email format."],
        ["5. Enter one student per row."],
        ["6. Do not change the column headings."],
        ["7. Remove duplicate student numbers."],
        [""],
        ["Selected module"],
        [mod?.moduleCode || ""],
        [mod?.moduleName || ""],
      ]);

      instructionsSheet["!cols"] = [{ wch: 85 }];

      XLSX.utils.book_append_sheet(
        workbook,
        studentsSheet,
        "Students"
      );

      XLSX.utils.book_append_sheet(
        workbook,
        instructionsSheet,
        "Instructions"
      );

      const base64 = XLSX.write(workbook, {
        type: "base64",
        bookType: "xlsx",
      });

      const directory = FileSystem.cacheDirectory;

      if (!directory) {
        throw new Error("File storage is unavailable.");
      }

      const safeCode = String(mod?.moduleCode || "module")
        .replace(/[^a-zA-Z0-9_-]/g, "_");

      const uri = `${directory}STARS_${safeCode}_Enrolment_Template.xlsx`;

      await FileSystem.writeAsStringAsync(uri, base64, {
        encoding: FileSystem.EncodingType.Base64,
      });

      if (!(await Sharing.isAvailableAsync())) {
        throw new Error("File sharing is unavailable on this device.");
      }

      await Sharing.shareAsync(uri, {
        mimeType:
          "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        dialogTitle: "Save STARS enrolment template",
      });
    } catch (error) {
      show({
        type: "error",
        title: "Template unavailable",
        message: error instanceof Error ? error.message : undefined,
      });
    } finally {
      setTemplateBusy(false);
    }
  }

  async function handleChooseFile() {
    if (busy) return;

    try {
      const result = await DocumentPicker.getDocumentAsync({
        type: [
          "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
          "application/vnd.ms-excel",
          "text/csv",
        ],
        copyToCacheDirectory: true,
        multiple: false,
      });

      if (result.canceled || !result.assets?.length) return;

      const file = result.assets[0];

      const base64 = await FileSystem.readAsStringAsync(file.uri, {
        encoding: FileSystem.EncodingType.Base64,
      });

      const workbook = XLSX.read(base64, {
        type: "base64",
      });

      const firstSheet = workbook.Sheets[workbook.SheetNames[0]];

      if (!firstSheet) {
        throw new Error("The selected file has no worksheet.");
      }

      const rows = XLSX.utils.sheet_to_json<unknown[]>(firstSheet, {
        header: 1,
        defval: "",
        raw: false,
      });

      if (rows.length < 2) {
        throw new Error("The spreadsheet has no student records.");
      }

      const headers = (rows[0] as unknown[]).map(normalizeHeader);

      const numberIndex = headers.indexOf("studentnumber");
      const nameIndex = headers.indexOf("fullname");
      const emailIndex = headers.indexOf("email");

      if (
        numberIndex === -1 ||
        nameIndex === -1 ||
        emailIndex === -1
      ) {
        throw new Error(
          "The spreadsheet must contain Student Number, Full Name and Email columns. Please use the STARS template."
        );
      }

      const seen = new Set<string>();

      const parsed: ImportRow[] = rows
        .slice(1)
        .filter((row) =>
          (row as unknown[]).some(
            (cell) => String(cell ?? "").trim() !== ""
          )
        )
        .map((rawRow) => {
          const row = rawRow as unknown[];

          const studentNumber = String(
            row[numberIndex] ?? ""
          ).trim();

          const fullName = String(
            row[nameIndex] ?? ""
          ).trim();

          const email = String(
            row[emailIndex] ?? ""
          ).trim().toLowerCase();

          let valid = true;
          let message = "Ready to check";

          if (!studentNumber || !fullName || !email) {
            valid = false;
            message = "Missing student details";
          } else if (seen.has(studentNumber)) {
            valid = false;
            message = "Duplicate in spreadsheet";
          } else if (
            email !== `${studentNumber.toLowerCase()}@live.mut.ac.za`
          ) {
            valid = false;
            message = "Email does not match student number";
          }

          seen.add(studentNumber);

          return {
            studentNumber,
            fullName,
            email,
            valid,
            message,
          };
        });

      if (!parsed.length) {
        throw new Error("No student rows were found.");
      }

      setFileName(file.name);
      setImportRows(parsed);
      setImportResult(null);

      show({
        type: "success",
        title: "Spreadsheet loaded",
        message: `${parsed.length} student rows found. Review them before confirming.`,
      });
    } catch (error) {
      show({
        type: "error",
        title: "Could not read spreadsheet",
        message:
          error instanceof Error
            ? error.message
            : "Please check the Excel file.",
      });
    }
  }

  async function handleConfirmImport() {
    if (!mod || busy || importInProgressRef.current || importResult) return;

    const validRows = importRows.filter((row) => row.valid);

    if (!validRows.length) {
      show({
        type: "error",
        title: "Nothing to enrol",
        message: "There are no valid student rows to process.",
      });
      return;
    }

    importInProgressRef.current = true;
    setBusy(true);

    try {
      const result = await moduleEnrollmentService.bulkAddStudents(
        mod.id,
        validRows.map((row) => row.studentNumber)
      );

      setImportResult(result);
      setImportRows([]);
      setFileName("");

      await fetchModuleData();

      show({
        type: "success",
        title: "Import processed",
        message: `${result.added} students enrolled successfully.`,
      });
    } catch (error) {
      show({
        type: "error",
        title: "Enrolment failed",
        message:
          error instanceof Error
            ? error.message
            : "Please try again.",
      });
    } finally {
      importInProgressRef.current = false;
      setBusy(false);
    }
  }

  async function handleManualAdd() {
    const studentId = manualId.trim();

    if (!studentId) return;

    setBusy(true);

    try {
      await moduleEnrollmentService.manualAddStudent(
        mod.id,
        studentId
      );

      setManualId("");
      setShowManualEntry(false);
      await fetchModuleData();

      show({ type: "success", title: "Student added" });
    } catch (error) {
      show({
        type: "error",
        title: "Could not add student",
        message:
          error instanceof Error ? error.message : "Check student ID.",
      });
    } finally {
      setBusy(false);
    }
  }

  if (loading) {
    return (
      <ScreenShell title="Manage students" showBack>
        <Text style={{ color: colors.ink.muted }}>
          Loading students...
        </Text>
      </ScreenShell>
    );
  }

  if (!mod) {
    return (
      <ScreenShell title="Manage students" showBack>
        <Text style={{ color: colors.ink.muted }}>
          Module not found.
        </Text>
      </ScreenShell>
    );
  }

  return (
    <ScreenShell
      title="Manage students"
      subtitle={`${mod.moduleCode} · ${mod.moduleName}`}
      showBack
    >
      <ScrollView
        showsVerticalScrollIndicator={false}
        contentContainerStyle={{ paddingBottom: 32 }}
      >
        <View
          style={{
            flexDirection: "row",
            alignItems: "center",
            justifyContent: "space-between",
            marginBottom: 16,
          }}
        >
          <Text
            style={{
              color: colors.ink.default,
              fontSize: 19,
              fontWeight: "900",
            }}
          >
            Class list
          </Text>

          <View
            style={{
              backgroundColor: colors.palette.lightBg,
              borderRadius: 20,
              paddingHorizontal: 12,
              paddingVertical: 6,
            }}
          >
            <Text style={{ color: colors.ink.default, fontWeight: "800" }}>
              {enrolledCount} enrolled
            </Text>
          </View>
        </View>

        {!importResult ? (
          <View
            style={{
              flexDirection: "row",
              gap: 10,
              marginBottom: 8,
            }}
          >
            <Pressable
              onPress={handleChooseFile}
              disabled={busy}
              style={{
                flex: 1,
                minHeight: 48,
                borderRadius: 10,
                backgroundColor: colors.palette.primary,
                alignItems: "center",
                justifyContent: "center",
                paddingHorizontal: 10,
                opacity: busy ? 0.6 : 1,
              }}
            >
              <Text
                style={{
                  color: "#FFFFFF",
                  fontWeight: "800",
                  textAlign: "center",
                }}
              >
                Upload class list
              </Text>
            </Pressable>

            <Pressable
              onPress={() => setShowManualEntry((current) => !current)}
              disabled={busy}
              style={{
                flex: 1,
                minHeight: 48,
                borderRadius: 10,
                borderWidth: 1,
                borderColor: colors.border.subtle,
                alignItems: "center",
                justifyContent: "center",
                paddingHorizontal: 10,
                opacity: busy ? 0.6 : 1,
              }}
            >
              <Text
                style={{
                  color: colors.ink.default,
                  fontWeight: "800",
                  textAlign: "center",
                }}
              >
                {showManualEntry ? "Close" : "Add one student"}
              </Text>
            </Pressable>
          </View>
        ) : null}

        {!importResult && !importRows.length ? (
          <Pressable
            onPress={handleDownloadTemplate}
            disabled={templateBusy}
            style={{ alignSelf: "flex-start", paddingVertical: 8 }}
          >
            <Text style={{ color: colors.palette.primary, fontWeight: "700" }}>
              {templateBusy ? "Preparing template..." : "Download Excel template"}
            </Text>
          </Pressable>
        ) : null}

        {showManualEntry && !importResult ? (
          <View
            style={{
              marginTop: 8,
              marginBottom: 16,
              padding: 12,
              borderRadius: 10,
              backgroundColor: colors.palette.lightBg,
            }}
          >
            <Text
              style={{
                color: colors.ink.default,
                fontWeight: "800",
                marginBottom: 8,
              }}
            >
              Add existing student
            </Text>

            <AppInput
              label="Student ID"
              value={manualId}
              onChangeText={setManualId}
              autoCapitalize="none"
              placeholder="Enter student ID"
            />

            <View style={{ height: 8 }} />

            <AppButton
              title="Add student"
              disabled={busy || !manualId.trim()}
              onPress={handleManualAdd}
            />
          </View>
        ) : null}

        {fileName && !importResult ? (
          <Text
            style={{
              color: colors.ink.muted,
              fontSize: 12,
              marginTop: 8,
              marginBottom: 4,
            }}
            numberOfLines={1}
          >
            File: {fileName}
          </Text>
        ) : null}

        {importRows.length > 0 && !importResult ? (
          <View style={{ marginTop: 16 }}>
            <Text
              style={{
                color: colors.ink.default,
                fontSize: 17,
                fontWeight: "900",
                marginBottom: 4,
              }}
            >
              Review spreadsheet
            </Text>

            <Text
              style={{
                color: colors.ink.muted,
                fontSize: 13,
                marginBottom: 10,
              }}
            >
              {importRows.filter((row) => row.valid).length} ready ·{" "}
              {importRows.filter((row) => !row.valid).length} need fixing
            </Text>

            {importRows.map((row, index) => (
              <View
                key={`${row.studentNumber}-${index}`}
                style={{
                  paddingVertical: 10,
                  borderBottomWidth: 1,
                  borderBottomColor: colors.border.subtle,
                }}
              >
                <View
                  style={{
                    flexDirection: "row",
                    justifyContent: "space-between",
                    alignItems: "center",
                    gap: 8,
                  }}
                >
                  <View style={{ flex: 1 }}>
                    <Text
                      style={{ color: colors.ink.default, fontWeight: "700" }}
                    >
                      {row.fullName || "Name missing"}
                    </Text>

                    <Text
                      style={{
                        color: colors.ink.muted,
                        fontSize: 12,
                        marginTop: 2,
                      }}
                    >
                      {row.studentNumber || "Student number missing"}
                    </Text>
                  </View>

                  <Text
                    style={{
                      color: row.valid
                        ? colors.palette.accent
                        : colors.palette.primary,
                      fontSize: 12,
                      fontWeight: "700",
                    }}
                  >
                    {row.valid ? "Ready" : "Fix row"}
                  </Text>
                </View>

                {!row.valid ? (
                  <Text
                    style={{
                      color: colors.palette.primary,
                      fontSize: 12,
                      marginTop: 4,
                    }}
                  >
                    {row.message}
                  </Text>
                ) : null}
              </View>
            ))}

            <View style={{ height: 12 }} />

            <AppButton
              title={
                busy
                  ? "Enrolling..."
                  : `Confirm enrolment (${importRows.filter((row) => row.valid).length})`
              }
              disabled={busy || importRows.every((row) => !row.valid)}
              onPress={handleConfirmImport}
            />

            <View style={{ height: 6 }} />

            <AppButton
              title="Cancel import"
              variant="outline"
              disabled={busy}
              onPress={() => {
                setImportRows([]);
                setFileName("");
                setImportResult(null);
              }}
            />
          </View>
        ) : null}

        {importResult ? (
          <View
            style={{
              marginTop: 12,
              marginBottom: 20,
              padding: 14,
              borderRadius: 10,
              backgroundColor: colors.palette.lightBg,
            }}
          >
            <Text
              style={{
                color: colors.ink.default,
                fontWeight: "900",
                marginBottom: 10,
              }}
            >
              Import results
            </Text>

            <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 16 }}>
              <Text style={{ color: colors.palette.accent, fontWeight: "700" }}>
                Added: {importResult.added}
              </Text>

              <Text style={{ color: colors.ink.muted, fontWeight: "700" }}>
                Already enrolled: {importResult.alreadyEnrolled}
              </Text>

              <Text style={{ color: colors.palette.primary, fontWeight: "700" }}>
                Not found: {importResult.notFound.length}
              </Text>
            </View>

            {importResult.notFound.length > 0 ? (
              <Text
                style={{
                  color: colors.ink.muted,
                  fontSize: 12,
                  marginTop: 8,
                }}
              >
                Not found: {importResult.notFound.join(", ")}
              </Text>
            ) : null}

            <Pressable
              onPress={() => setImportResult(null)}
              style={{ alignSelf: "flex-start", paddingTop: 12 }}
            >
              <Text style={{ color: colors.palette.primary, fontWeight: "700" }}>
                Done
              </Text>
            </Pressable>
          </View>
        ) : null}

        <View style={{ height: 20 }} />

        <AppButton
          title="Start attendance"
          onPress={() => router.push(`/lecturer/create-session/${mod.id}`)}
        />

        {mod.activeSessionId ? (
          <>
            <View style={{ height: 8 }} />

            <AppButton
              title="Open live attendance"
              variant="outline"
              onPress={() =>
                router.push(`/lecturer/active-session/${mod.activeSessionId}`)
              }
            />
          </>
        ) : null}

        <View style={{ height: 24 }} />

        <View
          style={{
            flexDirection: "row",
            alignItems: "center",
            justifyContent: "space-between",
            marginBottom: 8,
          }}
        >
          <Text
            style={{
              color: colors.ink.default,
              fontSize: 17,
              fontWeight: "900",
            }}
          >
            Enrolled students
          </Text>

          
        </View>

        {enrolledCount === 0 ? (
          <Text style={{ color: colors.ink.muted, paddingVertical: 12 }}>
            No students enrolled yet.
          </Text>
        ) : (
          <>
            {visibleStudentIds.map((studentId: string) => (
              <View
                key={studentId}
                style={{
                  paddingVertical: 11,
                  borderBottomWidth: 1,
                  borderBottomColor: colors.border.subtle,
                }}
              >
                <Text
                  style={{ color: colors.ink.default, fontWeight: "700" }}
                >
                  {studentName(studentId)}
                </Text>

                <Text
                  style={{
                    color: colors.ink.muted,
                    fontSize: 12,
                    marginTop: 2,
                  }}
                >
                  Student number: {studentNumber(studentId)}
                </Text>
              </View>
            ))}

            {enrolledCount > 10 ? (
              <Pressable
                onPress={() => setShowAllStudents((current) => !current)}
                style={{
                  alignSelf: "flex-start",
                  paddingVertical: 12,
                }}
              >
                <Text
                  style={{
                    color: colors.palette.primary,
                    fontWeight: "800",
                  }}
                >
                  {showAllStudents
                    ? "Show less"
                    : `Show more (${hiddenStudentCount})`}
                </Text>
              </Pressable>
            ) : null}
          </>
        )}
      </ScrollView>
    </ScreenShell>
  );
}
