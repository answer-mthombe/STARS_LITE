
import { useCallback, useEffect, useRef, useState } from "react";
import { View } from "react-native";
import { Audio } from "expo-av";
import { useLocalSearchParams, useRouter } from "expo-router";

import { attendanceRepository } from "@/services/supabase/attendanceRepository";
import {
  AppText,
  Chip,
  Row,
  ScreenShell,
  SectionHeader,
  Spacer,
  Stack,
} from "@/components/ui";

type StudentStatus = {
  studentId: string;
  status: "inside" | "on_break" | "left" | "not_seen";
  lastEventAt: string | null;
  lastRssi: number | null;
  exitCount: number;
  lastBreakAt: string | null;
};

const POLL_MS = 1000;
const BREAK_LIMIT_MS = 7 * 60 * 1000;
const ALARM_DURATION_MS = 3000;

export default function LiveAttendanceScreen() {
  const router = useRouter();
  const params = useLocalSearchParams();

  const sessionId =
    typeof params.sessionId === "string"
      ? params.sessionId
      : Array.isArray(params.sessionId)
        ? params.sessionId[0]
        : "";

  const [roster, setRoster] = useState<StudentStatus[]>([]);
  const [lastSync, setLastSync] = useState<Date | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [ending, setEnding] = useState(false);

  // Previous roster is used to identify NEW exits.
  const previousRosterRef = useRef<Map<string, StudentStatus> | null>(
    null
  );

  const alarmSoundRef = useRef<Audio.Sound | null>(null);
  const alarmTimeoutRef =
    useRef<ReturnType<typeof setTimeout> | null>(null);

  const loadingRef = useRef(false);
  const mountedRef = useRef(true);

  // ============================================
  // PLAY ALARM
  // ============================================

  const playAlarm = useCallback(async () => {
    try {
      // Stop any previous alarm.
      if (alarmTimeoutRef.current) {
        clearTimeout(alarmTimeoutRef.current);
        alarmTimeoutRef.current = null;
      }

      if (alarmSoundRef.current) {
        const oldSound = alarmSoundRef.current;
        alarmSoundRef.current = null;

        await oldSound.stopAsync().catch(() => {});
        await oldSound.unloadAsync().catch(() => {});
      }

      if (!mountedRef.current) return;

      const { sound } = await Audio.Sound.createAsync(
        require("../../../../assets/alarm.mp3.wav"),
        {
          shouldPlay: false,
          volume: 1.0,
        }
      );

      if (!mountedRef.current) {
        await sound.unloadAsync().catch(() => {});
        return;
      }

      alarmSoundRef.current = sound;

      await sound.playAsync();

      console.log("[STARS] NEW STUDENT EXIT DETECTED - ALARM PLAYING");

      alarmTimeoutRef.current = setTimeout(async () => {
        if (alarmSoundRef.current === sound) {
          alarmSoundRef.current = null;

          await sound.stopAsync().catch(() => {});
          await sound.unloadAsync().catch(() => {});
        }

        alarmTimeoutRef.current = null;
      }, ALARM_DURATION_MS);
    } catch (e) {
      console.error("[STARS] Alarm playback failed:", e);
    }
  }, []);

  // ============================================
  // DETECT NEW STUDENT EXITS
  // ============================================

  const detectNewExits = useCallback(
    (currentRoster: StudentStatus[]) => {
      const previousRoster = previousRosterRef.current;

      // Do not alarm for students who were already marked
      // as left when the lecturer first opens the page.
      if (previousRoster === null) {
        const initialMap = new Map<string, StudentStatus>();

        currentRoster.forEach((student) => {
          initialMap.set(student.studentId, student);
        });

        previousRosterRef.current = initialMap;
        return;
      }

      let newExitDetected = false;

      for (const student of currentRoster) {
        const previous = previousRoster.get(student.studentId);

        if (!previous) continue;

        const newlyLeft =
          student.status === "left" &&
          previous.status !== "left";

        const exitCountIncreased =
          student.exitCount > previous.exitCount;

        if (newlyLeft || exitCountIncreased) {
          newExitDetected = true;

          console.log(
            `[STARS] Student exit detected: ${student.studentId}`
          );
        }
      }

      // Save the latest roster for the next comparison.
      const nextMap = new Map<string, StudentStatus>();

      currentRoster.forEach((student) => {
        nextMap.set(student.studentId, student);
      });

      previousRosterRef.current = nextMap;

      if (newExitDetected) {
        void playAlarm();
      }
    },
    [playAlarm]
  );

  // ============================================
  // LOAD LIVE ROSTER
  // ============================================

  const load = useCallback(async () => {
    if (!sessionId || ending || loadingRef.current) return;

    loadingRef.current = true;

    try {
      const session =
        await attendanceRepository.getAttendanceSession(sessionId);

      if (!mountedRef.current) return;

      if (
        !session ||
        !session.isActive ||
        !session.active ||
        session.endedAt !== null ||
        new Date(session.expiresAt).getTime() <= Date.now()
      ) {
        if (session) {
          await attendanceRepository.endAttendanceSession(sessionId);

          if (mountedRef.current) {
            router.replace(
              `/lecturer/student-management/${session.moduleId}` as never
            );
          }
        } else {
          setError("Attendance session not found.");
        }

        return;
      }

      const data =
        await attendanceRepository.getSessionRoster(sessionId);

      if (!mountedRef.current) return;

      // Detect exits before updating the displayed roster.
      detectNewExits(data);

      setRoster(data);
      setLastSync(new Date());
      setError(null);
    } catch (e: any) {
      console.error("[STARS] Live roster load failed:", e);

      if (mountedRef.current) {
        setError(e?.message ?? "Failed to load roster");
      }
    } finally {
      loadingRef.current = false;

      if (!mountedRef.current) return;

      setLoading(false);
    }
  }, [sessionId, ending, router, detectNewExits]);

  // ============================================
  // START LIVE MONITORING
  // ============================================

  useEffect(() => {
    mountedRef.current = true;

    if (!sessionId || ending) return;

    void load();

    const interval = setInterval(() => {
      void load();
    }, POLL_MS);

    return () => {
      clearInterval(interval);
    };
  }, [load, sessionId, ending]);

  // ============================================
  // STUDENT COUNTS
  // ============================================

  const inside = roster.filter(
    (s) => s.status === "inside"
  ).length;

  const onBreak = roster.filter(
    (s) => s.status === "on_break"
  ).length;

  const left = roster.filter(
    (s) => s.status === "left"
  ).length;

  const notSeen = roster.filter(
    (s) => s.status === "not_seen"
  ).length;

  const total = roster.length;
  const hasAlerts = left > 0;

  // ============================================
  // BREAK MONITORING
  // ============================================

  const now = Date.now();

  const expiredBreaks = roster.filter(
    (s) =>
      s.status === "on_break" &&
      s.lastBreakAt &&
      now - new Date(s.lastBreakAt).getTime() > BREAK_LIMIT_MS
  );

  // ============================================
  // END SESSION
  // ============================================

  async function handleEnd() {
    if (!sessionId || ending) return;

    setEnding(true);
    setError(null);

    try {
      const session =
        await attendanceRepository.getAttendanceSession(sessionId);

      if (!session) {
        throw new Error("Attendance session not found.");
      }

      await attendanceRepository.endAttendanceSession(sessionId);

      router.replace(
        `/lecturer/student-management/${session.moduleId}` as never
      );
    } catch (e: any) {
      console.error("[STARS] End session failed:", e);

      setError(e?.message ?? "Failed to end session");
      setEnding(false);
    }
  }

  // ============================================
  // CLEANUP
  // ============================================

  useEffect(() => {
    return () => {
      mountedRef.current = false;

      if (alarmTimeoutRef.current) {
        clearTimeout(alarmTimeoutRef.current);
        alarmTimeoutRef.current = null;
      }

      const sound = alarmSoundRef.current;
      alarmSoundRef.current = null;

      if (sound) {
        void sound.stopAsync().catch(() => {});
        void sound.unloadAsync().catch(() => {});
      }
    };
  }, []);

  // ============================================
  // UI
  // ============================================

  return (
    <ScreenShell
      title="Live attendance"
      subtitle={
        lastSync
          ? `Synced ${lastSync.toLocaleTimeString()}`
          : "Syncing…"
      }
      right={
        <Chip
          label={ending ? "Ending…" : "End session"}
          variant="outline"
          onPress={ending ? undefined : handleEnd}
        />
      }
    >
      {hasAlerts ? (
        <View
          style={{
            backgroundColor: "#FDECEA",
            borderLeftWidth: 4,
            borderLeftColor: "#C0392B",
            padding: 12,
            borderRadius: 8,
            marginBottom: 12,
          }}
        >
          <AppText
            variant="body"
            style={{
              color: "#C0392B",
              fontWeight: "600",
            }}
          >
            ⚠ {left} student{left > 1 ? "s" : ""} left the room
          </AppText>

          <AppText
            variant="body"
            style={{
              color: "#7A1F16",
              fontSize: 13,
            }}
          >
            Check the roster below for names
          </AppText>
        </View>
      ) : null}

      <SectionHeader title="Summary" overline />

      <Row
        gap="sm"
        style={{
          flexWrap: "wrap",
          marginBottom: 16,
        }}
      >
        <Chip
          label={`🟢 ${inside} inside`}
          variant="accent"
        />

        <Chip
          label={`🟡 ${onBreak} on break`}
          variant="outline"
        />

        <Chip
          label={`🔴 ${left} left`}
          variant="outline"
        />

        <Chip
          label={`⚪ ${notSeen} not seen`}
          variant="outline"
        />

        <Chip
          label={`Total ${total}`}
          variant="outline"
        />
      </Row>

      {expiredBreaks.length > 0 ? (
        <View
          style={{
            backgroundColor: "#FFF4E5",
            borderLeftWidth: 4,
            borderLeftColor: "#E67E22",
            padding: 12,
            borderRadius: 8,
            marginBottom: 12,
          }}
        >
          <AppText
            variant="body"
            style={{
              color: "#A05000",
              fontWeight: "600",
            }}
          >
            ⏱ {expiredBreaks.length} break(s) exceeded 7 minutes
          </AppText>
        </View>
      ) : null}

      <SectionHeader title="Students" overline />

      {loading ? (
        <AppText
          variant="body"
          style={{ color: "#687076" }}
        >
          Loading roster…
        </AppText>
      ) : roster.length === 0 ? (
        <AppText
          variant="body"
          style={{ color: "#687076" }}
        >
          No students enrolled in this module.
        </AppText>
      ) : (
        <Stack gap="sm">
          {roster.map((s) => (
            <StudentRow
              key={s.studentId}
              student={s}
            />
          ))}
        </Stack>
      )}

      {error ? (
        <AppText
          variant="body"
          style={{
            color: "#C0392B",
            marginTop: 12,
          }}
        >
          {error}
        </AppText>
      ) : null}

      <Spacer size="lg" />
    </ScreenShell>
  );
}

// ============================================
// STUDENT ROW
// ============================================

function StudentRow({
  student,
}: {
  student: StudentStatus;
}) {
  const {
    status,
    studentId,
    lastEventAt,
    lastRssi,
    exitCount,
  } = student;

  const dot =
    status === "inside"
      ? "🟢"
      : status === "on_break"
        ? "🟡"
        : status === "left"
          ? "🔴"
          : "⚪";

  const label =
    status === "inside"
      ? "Inside"
      : status === "on_break"
        ? "On break"
        : status === "left"
          ? "Left room"
          : "Not seen yet";

  const time = lastEventAt
    ? new Date(lastEventAt).toLocaleTimeString()
    : "—";

  return (
    <View
      style={{
        flexDirection: "row",
        alignItems: "center",
        paddingVertical: 10,
        paddingHorizontal: 12,
        borderRadius: 8,
        backgroundColor:
          status === "left"
            ? "#FDECEA"
            : status === "on_break"
              ? "#FFF9E5"
              : "#F6F8FA",
      }}
    >
      <AppText
        variant="body"
        style={{
          fontSize: 18,
          marginRight: 10,
        }}
      >
        {dot}
      </AppText>

      <View style={{ flex: 1 }}>
        <AppText
          variant="body"
          style={{ fontWeight: "600" }}
        >
          {shortId(studentId)}
        </AppText>

        <AppText
          variant="body"
          style={{
            fontSize: 12,
            color: "#687076",
          }}
        >
          {label} · {time}
          {lastRssi != null ? ` · RSSI ${lastRssi}` : ""}
          {exitCount > 0
            ? ` · ${exitCount} exit${exitCount > 1 ? "s" : ""}`
            : ""}
        </AppText>
      </View>
    </View>
  );
}

function shortId(id: string): string {
  if (id.length <= 10) return id;

  return id.slice(0, 6) + "…" + id.slice(-4);
}
