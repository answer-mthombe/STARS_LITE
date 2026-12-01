import { useCallback, useEffect, useState } from "react";
import { Alert, View } from "react-native";

import { AppButton, AppText, SectionHeader, Spacer, Stack } from "@/components/ui";
import {
  friendlyProxyError,
  proxyAttendanceRepository,
  type LecturerProxyRequest,
} from "@/services/supabase/proxyAttendanceRepository";

const POLL_MS = 4000;

/**
 * Shown on the lecturer's live attendance screen. Lists "lost phone" requests
 * from students and lets the lecturer approve or reject each one. Nothing is
 * shown until at least one request exists.
 */
export function ProxyRequestsPanel({ sessionId }: { sessionId: string }) {
  const [requests, setRequests] = useState<LecturerProxyRequest[]>([]);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!sessionId) return;
    try {
      setRequests(await proxyAttendanceRepository.listForLecturer(sessionId));
    } catch {
      // Keep the last list; the live screen has its own error banner.
    }
  }, [sessionId]);

  useEffect(() => {
    void load();
    const t = setInterval(() => void load(), POLL_MS);
    return () => clearInterval(t);
  }, [load]);

  async function decide(request: LecturerProxyRequest, approve: boolean) {
    setBusyId(request.id);
    setError(null);
    try {
      await proxyAttendanceRepository.decide(request.id, approve);
      await load();
    } catch (e) {
      setError(friendlyProxyError(e));
    } finally {
      setBusyId(null);
    }
  }

  function confirmApprove(request: LecturerProxyRequest) {
    Alert.alert(
      "Mark as present?",
      `${request.targetName} (${request.targetNumber}) will be marked present.\n\nOnly approve if you can see this student in the class.`,
      [
        { text: "Cancel", style: "cancel" },
        { text: "Approve", onPress: () => void decide(request, true) },
      ]
    );
  }

  const pending = requests.filter((r) => r.status === "pending");
  const decided = requests.filter((r) => r.status !== "pending");

  if (requests.length === 0) return null;

  return (
    <View>
      <SectionHeader title={`Lost-phone requests${pending.length ? ` (${pending.length} waiting)` : ""}`} overline />

      <Stack gap="sm">
        {pending.map((r) => (
          <View
            key={r.id}
            style={{
              borderWidth: 1,
              borderColor: "#F2C94C",
              borderRadius: 10,
              padding: 13,
              backgroundColor: "#FFFBEA",
            }}
          >
            <AppText variant="body" style={{ fontWeight: "700" }}>
              {r.targetName}
            </AppText>
            <AppText variant="body" style={{ color: "#687076", fontSize: 12, marginTop: 2 }}>
              {r.targetNumber}
            </AppText>
            <AppText variant="body" style={{ fontSize: 12, marginTop: 6 }}>
              {`${r.reason} - requested by ${r.requestedByName} (${r.requestedByNumber})`}
            </AppText>

            <View style={{ flexDirection: "row", gap: 8, marginTop: 10 }}>
              <AppButton
                title="Approve"
                variant="accent"
                size="sm"
                disabled={busyId !== null}
                onPress={() => confirmApprove(r)}
              />
              <AppButton
                title="Reject"
                variant="outline"
                size="sm"
                disabled={busyId !== null}
                onPress={() => void decide(r, false)}
              />
            </View>
          </View>
        ))}

        {decided.map((r) => (
          <AppText key={r.id} variant="body" style={{ fontSize: 12, color: "#687076" }}>
            {`${r.targetName} (${r.targetNumber}) - ${r.status === "approved" ? "approved" : "rejected"}, requested by ${r.requestedByNumber}`}
          </AppText>
        ))}
      </Stack>

      {error ? (
        <AppText variant="body" style={{ color: "#C0392B", marginTop: 8 }}>
          {error}
        </AppText>
      ) : null}

      <Spacer size="md" />
    </View>
  );
}
