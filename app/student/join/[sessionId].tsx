
import { useCallback, useEffect, useState } from "react";
import { Pressable, Text, View } from "react-native";
import { useLocalSearchParams, useRouter } from "expo-router";

import { useBeaconScanner } from "@/hooks/useBeaconScanner";
import { useAuthStore } from "@/store/authStore";
import { useRoleGuard } from "@/hooks/useRoleGuard";

import { studentAttendanceRepository } from "@/services/supabase/studentAttendanceRepository";
import { ScreenShell } from "@/components/ui/ScreenShell";
import { colors } from "@/theme";

type JoinStatus = "checking_data" | "missing_data" | "ready";

const SESSION_POLL_MS = 3000;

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

const titleStyle = {
  color: colors.ink.default,
  fontSize: 17,
  fontWeight: "900" as const,
};

const mutedStyle = {
  color: colors.ink.muted,
  fontSize: 13,
};

export default function JoinSessionScreen() {
  useRoleGuard("student");

  const router = useRouter();
  const params = useLocalSearchParams();

  const rawSessionId = Array.isArray(params.sessionId)
    ? params.sessionId[0]
    : params.sessionId;

  const sessionId =
    typeof rawSessionId === "string" && rawSessionId.trim()
      ? rawSessionId.trim()
      : null;

  const user = useAuthStore((s) => s.user);

  const studentId =
    typeof user?.id === "string" && user.id.trim()
      ? user.id.trim()
      : null;

  const [status, setStatus] = useState<JoinStatus>("checking_data");
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [sessionLoading, setSessionLoading] = useState(true);
  const [sessionActive, setSessionActive] = useState(false);
  const [expiresAt, setExpiresAt] = useState<string | null>(null);
  const [remainingSeconds, setRemainingSeconds] = useState(0);
  const [leaving, setLeaving] = useState(false);

  useEffect(() => {
    if (!sessionId) {
      setErrorMsg(
        "Session ID is missing. Return to My Classes and try again."
      );
      setStatus("missing_data");
      return;
    }

    if (!studentId) {
      setErrorMsg(
        "Your student account could not be identified. Please sign in again."
      );
      setStatus("missing_data");
      return;
    }

    setErrorMsg(null);
    setStatus("ready");
  }, [sessionId, studentId]);

  useEffect(() => {
    if (status !== "ready" || !sessionId) return;

    let mounted = true;

    const checkSession = async () => {
      try {
        const session =
          await studentAttendanceRepository.getSessionStatus(sessionId);

        if (!mounted) return;

        if (!session) {
          setSessionActive(false);
          setRemainingSeconds(0);
          setExpiresAt(null);
          setErrorMsg("This attendance session could not be found.");
          setSessionLoading(false);
          return;
        }

        setExpiresAt(session.expiresAt);

        const seconds = getRemainingSeconds(session.expiresAt);

        const live =
          session.isActive &&
          session.active &&
          !session.endedAt &&
          seconds > 0;

        setSessionActive(live);
        setRemainingSeconds(live ? seconds : 0);
        setSessionLoading(false);

        if (live) setErrorMsg(null);
      } catch (error: any) {
        console.error("[STARS] Student session check failed:", error);

        if (mounted) {
          setErrorMsg(
            error?.message ?? "Unable to check the attendance session."
          );
          setSessionLoading(false);
        }
      }
    };

    void checkSession();

    const interval = setInterval(() => {
      void checkSession();
    }, SESSION_POLL_MS);

    return () => {
      mounted = false;
      clearInterval(interval);
    };
  }, [status, sessionId]);

  useEffect(() => {
    if (!expiresAt || !sessionActive) return;

    let timeout: ReturnType<typeof setTimeout>;

    const updateCountdown = () => {
      const now = Date.now();
      const seconds = getRemainingSeconds(expiresAt);

      setRemainingSeconds(seconds);

      if (seconds <= 0) {
        setSessionActive(false);
        return;
      }

      timeout = setTimeout(updateCountdown, 1000 - (now % 1000));
    };

    updateCountdown();

    return () => clearTimeout(timeout);
  }, [expiresAt, sessionActive]);

  // Existing BLE scanner is preserved.
  const scanner = useBeaconScanner(
    status === "ready" && sessionActive ? sessionId : null,
    status === "ready" && sessionActive ? studentId : null
  );

  const handleLeaveClass = useCallback(async () => {
    if (!sessionId || !studentId || leaving) return;

    setLeaving(true);
    setErrorMsg(null);

    try {
      const session =
        await studentAttendanceRepository.getSessionStatus(sessionId);

      const stillLive =
        !!session &&
        session.isActive &&
        session.active &&
        !session.endedAt &&
        new Date(session.expiresAt).getTime() > Date.now();

      if (stillLive) {
        const lastEvent =
          await studentAttendanceRepository.getLastEventForStudent(
            sessionId,
            studentId
          );

        if (
          lastEvent &&
          lastEvent.eventType !== "exit" &&
          lastEvent.eventType !== "emergency"
        ) {
          await studentAttendanceRepository.logPresence(
            sessionId,
            studentId,
            "exit",
            scanner.rssi
          );
        }
      }

      setSessionActive(false);
      router.back();
    } catch (error: any) {
      console.error("[STARS] Manual leave failed:", error);

      try {
        const latest =
          await studentAttendanceRepository.getSessionStatus(sessionId);

        const hasEnded =
          !latest ||
          !latest.isActive ||
          !latest.active ||
          !!latest.endedAt ||
          new Date(latest.expiresAt).getTime() <= Date.now();

        if (hasEnded) {
          setSessionActive(false);
          router.back();
          return;
        }
      } catch {
        // Keep the screen open if session status cannot be confirmed.
      }

      setErrorMsg(
        error?.message ?? "Could not record your exit. Please try again."
      );
      setLeaving(false);
    }
  }, [sessionId, studentId, leaving, scanner.rssi, router]);

  const dot = !sessionActive
    ? "⚪"
    : scanner.error
      ? "🔴"
      : scanner.inside
        ? "🟢"
        : scanner.scanning
          ? "🟡"
          : "⚪";

  const label = !sessionActive
    ? "Session ended"
    : scanner.error
      ? "Scanner problem"
      : scanner.inside
        ? "Present — inside classroom"
        : scanner.scanning
          ? "Searching for classroom beacon..."
          : "Waiting for scanner";

  const statusBackground = !sessionActive
    ? "#F0F2F4"
    : scanner.error
      ? "#FDECEC"
      : scanner.inside
        ? "#EAF5EC"
        : colors.palette.lightBg;

  if (status === "checking_data") {
    return (
      <ScreenShell title="Join class">
        <Text style={{ color: colors.ink.muted }}>
          Preparing your attendance session...
        </Text>
      </ScreenShell>
    );
  }

  if (status === "missing_data") {
    return (
      <ScreenShell title="Join class" showBack>
        <View style={cardStyle}>
          <Text style={titleStyle}>
            Attendance information missing
          </Text>

          <Text style={[mutedStyle, { marginTop: 7 }]}>
            {errorMsg}
          </Text>
        </View>

        <ActionButton
          label="Go back"
          onPress={() => router.back()}
        />
      </ScreenShell>
    );
  }

  return (
    <ScreenShell
      title="Join class"
      subtitle="Your classroom attendance is monitored during this session."
    >
      <View
        style={{
          ...cardStyle,
          marginBottom: 18,
          borderColor:
            remainingSeconds <= 60 && sessionActive
              ? "#F2C078"
              : colors.border.subtle,
        }}
      >
        <Text style={mutedStyle}>
          SESSION TIME REMAINING
        </Text>

        <Text
          style={{
            color: !sessionActive
              ? colors.ink.muted
              : remainingSeconds <= 60
                ? "#B45309"
                : colors.ink.default,
            fontSize: 36,
            fontWeight: "900",
            marginTop: 5,
          }}
        >
          {sessionLoading ? "--:--" : formatTime(remainingSeconds)}
        </Text>

        <Text style={[mutedStyle, { marginTop: 5 }]}>
          {expiresAt
            ? `Ends at ${new Date(expiresAt).toLocaleTimeString()}`
            : "Loading session expiry..."}
        </Text>

        {!sessionLoading && !sessionActive ? (
          <Text
            style={{
              color: "#B42318",
              fontWeight: "800",
              fontSize: 13,
              marginTop: 10,
            }}
          >
            This attendance session has ended.
          </Text>
        ) : null}
      </View>

      <View style={{ marginBottom: 12 }}>
        <Text style={titleStyle}>
          Attendance status
        </Text>
      </View>

      <View
        style={{
          ...cardStyle,
          backgroundColor: statusBackground,
          marginBottom: 14,
        }}
      >
        <Text
          style={{
            color: colors.ink.default,
            fontSize: 18,
            fontWeight: "900",
            marginBottom: 15,
          }}
        >
          {dot} {label}
        </Text>

        <InfoLine
          label="Bluetooth"
          value={scanner.scanning ? "Active" : "Inactive"}
        />

        <InfoLine
          label="RSSI"
          value={`${scanner.rssi ?? "—"} dBm`}
        />

        <InfoLine
          label="Last event"
          value={scanner.lastEvent ?? "—"}
        />
      </View>

      {scanner.error && sessionActive ? (
        <View
          style={{
            ...cardStyle,
            backgroundColor: "#FDECEC",
            marginBottom: 14,
          }}
        >
          <Text style={{ color: "#B42318", fontWeight: "900" }}>
            Scanner message
          </Text>

          <Text
            style={{
              color: "#B42318",
              fontSize: 13,
              marginTop: 5,
            }}
          >
            {scanner.error}
          </Text>
        </View>
      ) : null}

      {errorMsg ? (
        <Text
          style={{
            color: "#B42318",
            fontSize: 13,
            marginBottom: 12,
          }}
        >
          {errorMsg}
        </Text>
      ) : null}

      <Text style={mutedStyle}>
        {sessionActive
          ? "STARS monitors the classroom beacon while this session is active."
          : "Attendance monitoring has stopped for this session."}
      </Text>

      <View
        style={{
          flexDirection: "row",
          justifyContent: "flex-end",
          marginTop: 16,
        }}
      >
        <ActionButton
          label={leaving ? "Leaving class..." : "Leave class"}
          disabled={leaving}
          onPress={handleLeaveClass}
        />
      </View>
    </ScreenShell>
  );
}

function InfoLine({
  label,
  value,
}: {
  label: string;
  value: string;
}) {
  return (
    <View
      style={{
        flexDirection: "row",
        justifyContent: "space-between",
        paddingVertical: 7,
        borderTopWidth: 1,
        borderTopColor: colors.border.subtle,
      }}
    >
      <Text style={{ color: colors.ink.muted, fontSize: 13 }}>
        {label}
      </Text>

      <Text
        style={{
          color: colors.ink.default,
          fontSize: 13,
          fontWeight: "800",
          flexShrink: 1,
          textAlign: "right",
        }}
      >
        {value}
      </Text>
    </View>
  );
}

function ActionButton({
  label,
  onPress,
  disabled = false,
}: {
  label: string;
  onPress: () => void | Promise<void>;
  disabled?: boolean;
}) {
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      style={{
        ...actionButtonStyle,
        backgroundColor: colors.palette.primary,
        opacity: disabled ? 0.6 : 1,
      }}
    >
      <Text style={actionTextStyle}>
        {label}
      </Text>
    </Pressable>
  );
}
