
import { useCallback, useEffect, useRef, useState } from "react";
import { Pressable, Text, View } from "react-native";
import { useLocalSearchParams, useRouter } from "expo-router";
import { stopBroadcast } from "@blunt-ly/ble-advertiser";
import { Audio } from "expo-av";

import { attendanceRepository } from "@/services/supabase/attendanceRepository";
import { ScreenShell } from "@/components/ui/ScreenShell";
import { colors } from "@/theme";

type StudentStatus = {
  studentId: string;
  fullName: string;
  studentNumber: string;
  status: "inside" | "on_break" | "left" | "not_seen";
  lastEventAt: string | null;
  lastRssi: number | null;
  exitCount: number;
  lastBreakAt: string | null;
  wasPresent: boolean;
};

const POLL_MS = 3000;

function formatTime(seconds: number) {
  const safe = Math.max(0, seconds);
  const minutes = Math.floor(safe / 60);
  const remainingSeconds = safe % 60;

  return `${String(minutes).padStart(2, "0")}:${String(
    remainingSeconds
  ).padStart(2, "0")}`;
}

function getRemainingSeconds(expiresAt: string): number {
  return Math.max(
    0,
    Math.ceil((new Date(expiresAt).getTime() - Date.now()) / 1000)
  );
}

const cardStyle = {
  backgroundColor: colors.palette.lightBg,
  borderWidth: 1,
  borderColor: colors.border.subtle,
  borderRadius: 18,
  padding: 16,
};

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
  const [expiresAt, setExpiresAt] = useState<string | null>(null);
  const [remainingSeconds, setRemainingSeconds] = useState(0);
  const [lastSync, setLastSync] = useState<Date | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [ending, setEnding] = useState(false);

  const closingRef = useRef(false);
  const prevLeftCountRef = useRef(0);

  const goToFinalRegister = useCallback(() => {
    router.replace(`/lecturer/attendance/final/${sessionId}` as never);
  }, [router, sessionId]);

  const closeSession = useCallback(
    async (navigate = true) => {
      if (!sessionId || closingRef.current) return;

      closingRef.current = true;
      setEnding(true);

      try {
        try {
          await stopBroadcast();
          console.log("[STARS] Lecturer beacon stopped.");
        } catch (stopError) {
          console.warn("[STARS] Beacon stop warning:", stopError);
        }

        await attendanceRepository.endAttendanceSession(sessionId);

        if (navigate) goToFinalRegister();
      } catch (e: any) {
        console.error("[STARS] Could not close session:", e);
        setError(e?.message ?? "Could not close the session.");
        closingRef.current = false;
        setEnding(false);
      }
    },
    [sessionId, goToFinalRegister]
  );

  const load = useCallback(async () => {
    if (!sessionId || closingRef.current) return;

    try {
      const [session, data] = await Promise.all([
        attendanceRepository.getAttendanceSession(sessionId),
        attendanceRepository.getSessionRosterWithNames(sessionId),
      ]);

      if (!session) {
        setError("Attendance session could not be found.");
        setLoading(false);
        return;
      }

      setRoster(data);
      setExpiresAt(session.expiresAt);
      setLastSync(new Date());
      setError(null);

      const expired =
        new Date(session.expiresAt).getTime() <= Date.now();

      if (
        expired ||
        !session.isActive ||
        !session.active ||
        session.endedAt
      ) {
        await closeSession(true);
      }
    } catch (e: any) {
      console.error("[STARS] Live roster load failed:", e);
      setError(e?.message ?? "Failed to load the attendance register.");
    } finally {
      setLoading(false);
    }
  }, [sessionId, closeSession]);

  useEffect(() => {
    void load();

    const interval = setInterval(() => {
      void load();
    }, POLL_MS);

    return () => clearInterval(interval);
  }, [load]);

  useEffect(() => {
    if (!expiresAt || closingRef.current) return;

    let timeout: ReturnType<typeof setTimeout>;

    const updateCountdown = () => {
      const now = Date.now();
      const seconds = getRemainingSeconds(expiresAt);

      setRemainingSeconds(seconds);

      if (seconds <= 0) {
        void closeSession(true);
        return;
      }

      timeout = setTimeout(updateCountdown, 1000 - (now % 1000));
    };

    updateCountdown();

    return () => clearTimeout(timeout);
  }, [expiresAt, closeSession]);

  const inside = roster.filter((s) => s.status === "inside").length;
  const onBreak = roster.filter((s) => s.status === "on_break").length;
  const left = roster.filter((s) => s.status === "left").length;
  const notSeen = roster.filter((s) => s.status === "not_seen").length;
  const total = roster.length;

  useEffect(() => {
    if (left > prevLeftCountRef.current) {
      void playAlarm();
    }

    prevLeftCountRef.current = left;
  }, [left]);

  async function handleEnd() {
    await closeSession(true);
  }

  const timerWarning = remainingSeconds <= 60;

  return (
    <ScreenShell
      title="Live attendance"
      subtitle={
        lastSync
          ? `Last synced ${lastSync.toLocaleTimeString()}`
          : "Syncing attendance..."
      }
    >
      <View
        style={{
          ...cardStyle,
          marginBottom: 20,
          borderColor: timerWarning ? "#F2C078" : colors.border.subtle,
        }}
      >
        <Text
          style={{
            color: colors.ink.muted,
            fontSize: 12,
            fontWeight: "800",
            letterSpacing: 0.5,
          }}
        >
          SESSION TIME REMAINING
        </Text>

        <Text
          style={{
            color: timerWarning ? "#B45309" : colors.ink.default,
            fontSize: 36,
            fontWeight: "900",
            marginTop: 5,
          }}
        >
          {formatTime(remainingSeconds)}
        </Text>

        <Text
          style={{
            color: colors.ink.muted,
            fontSize: 12,
            marginTop: 5,
          }}
        >
          {expiresAt
            ? `Ends at ${new Date(expiresAt).toLocaleTimeString()}`
            : "Loading session expiry..."}
        </Text>
      </View>

      <View style={{ marginBottom: 12 }}>
        <Text
          style={{
            color: colors.ink.default,
            fontSize: 19,
            fontWeight: "900",
          }}
        >
          Live summary
        </Text>
      </View>

      <View
        style={{
          flexDirection: "row",
          flexWrap: "wrap",
          gap: 10,
          marginBottom: 20,
        }}
      >
        <SummaryCard label="Inside" value={inside} color="#2E7D32" />
        <SummaryCard label="On break" value={onBreak} color="#B7791F" />
        <SummaryCard label="Left" value={left} color="#C0392B" />
        <SummaryCard
          label="Not seen"
          value={notSeen}
          color={colors.ink.muted}
        />
        <SummaryCard
          label="Total"
          value={total}
          color={colors.ink.default}
        />
      </View>

      <View
        style={{
          flexDirection: "row",
          justifyContent: "space-between",
          alignItems: "center",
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
          Students
        </Text>

        <Text style={{ color: colors.ink.muted, fontSize: 12 }}>
          {roster.length} enrolled
        </Text>
      </View>

      {loading ? (
        <Text style={{ color: colors.ink.muted }}>
          Loading students...
        </Text>
      ) : roster.length === 0 ? (
        <View style={cardStyle}>
          <Text style={{ color: colors.ink.muted }}>
            No enrolled students were found.
          </Text>
        </View>
      ) : (
        <View style={{ gap: 10 }}>
          {roster.map((student) => (
            <StudentRow key={student.studentId} student={student} />
          ))}
        </View>
      )}

      {error ? (
        <Text style={{ color: "#B42318", marginTop: 12 }}>
          {error}
        </Text>
      ) : null}

      <View
        style={{
          flexDirection: "row",
          justifyContent: "flex-end",
          marginTop: 20,
        }}
      >
        <Pressable
          onPress={handleEnd}
          disabled={ending}
          style={{
            ...actionButtonStyle,
            backgroundColor: colors.palette.primary,
            opacity: ending ? 0.6 : 1,
          }}
        >
          <Text style={actionTextStyle}>
            {ending ? "Ending session..." : "End session"}
          </Text>
        </Pressable>
      </View>
    </ScreenShell>
  );
}

function SummaryCard({
  label,
  value,
  color,
}: {
  label: string;
  value: number;
  color: string;
}) {
  return (
    <View
      style={{
        flexGrow: 1,
        minWidth: "28%",
        backgroundColor: colors.palette.lightBg,
        borderWidth: 1,
        borderColor: colors.border.subtle,
        borderRadius: 16,
        padding: 13,
      }}
    >
      <Text style={{ color: colors.ink.muted, fontSize: 12 }}>
        {label}
      </Text>

      <Text
        style={{
          color,
          fontSize: 23,
          fontWeight: "900",
          marginTop: 3,
        }}
      >
        {value}
      </Text>
    </View>
  );
}

async function playAlarm() {
  try {
    const { sound } = await Audio.Sound.createAsync(
      require("../../../../assets/alarm.mp3.wav")
    );

    await sound.playAsync();

    setTimeout(() => {
      void sound.unloadAsync().catch(() => {});
    }, 3000);
  } catch (e) {
    console.warn("[STARS] Alarm playback failed:", e);
  }
}

function StudentRow({ student }: { student: StudentStatus }) {
  const statusConfig = {
    inside: {
      label: "Inside",
      color: "#2E7D32",
      background: "#EAF5EC",
    },
    on_break: {
      label: "On break",
      color: "#9A6700",
      background: "#FFF5DF",
    },
    left: {
      label: "Left",
      color: "#B42318",
      background: "#FDECEC",
    },
    not_seen: {
      label: "Not seen",
      color: colors.ink.muted,
      background: "#F0F2F4",
    },
  }[student.status];

  return (
    <View style={{ ...cardStyle, padding: 14 }}>
      <View
        style={{
          flexDirection: "row",
          alignItems: "center",
          justifyContent: "space-between",
          gap: 10,
        }}
      >
        <View style={{ flex: 1 }}>
          <Text
            style={{
              color: colors.ink.default,
              fontSize: 14,
              fontWeight: "900",
            }}
          >
            {student.fullName}
          </Text>

          <Text
            style={{
              color: colors.ink.muted,
              fontSize: 12,
              marginTop: 4,
            }}
          >
            {student.studentNumber}
          </Text>
        </View>

        <View
          style={{
            backgroundColor: statusConfig.background,
            borderRadius: 20,
            paddingHorizontal: 11,
            paddingVertical: 7,
          }}
        >
          <Text
            style={{
              color: statusConfig.color,
              fontSize: 11,
              fontWeight: "900",
            }}
          >
            {statusConfig.label}
          </Text>
        </View>
      </View>
    </View>
  );
}
