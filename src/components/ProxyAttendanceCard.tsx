import { useCallback, useEffect, useState } from "react";
import { Alert, View } from "react-native";

import { AppButton, AppInput, AppText } from "@/components/ui";
import {
  friendlyProxyError,
  proxyAttendanceRepository,
  type MyProxyRequest,
} from "@/services/supabase/proxyAttendanceRepository";

const STATUS_TEXT: Record<MyProxyRequest["status"], { label: string; color: string }> = {
  pending: { label: "Waiting for the lecturer", color: "#B7791F" },
  approved: { label: "Approved - marked present", color: "#2E7D32" },
  rejected: { label: "Rejected by the lecturer", color: "#C0392B" },
};

/**
 * "A classmate lost their phone" - shown inside an active session card on the
 * student dashboard. The student types the classmate's student number; the
 * lecturer must approve before the classmate appears present.
 */
export function ProxyAttendanceCard({ sessionId }: { sessionId: string }) {
  const [open, setOpen] = useState(false);
  const [studentNumber, setStudentNumber] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ text: string; ok: boolean } | null>(null);
  const [requests, setRequests] = useState<MyProxyRequest[]>([]);

  const loadRequests = useCallback(async () => {
    try {
      setRequests(await proxyAttendanceRepository.listMine(sessionId));
    } catch {
      // The list is a nicety; the submit button shows its own errors.
    }
  }, [sessionId]);

  // While the form is open, keep the status of earlier requests fresh.
  useEffect(() => {
    if (!open) return;
    void loadRequests();
    const t = setInterval(() => void loadRequests(), 6000);
    return () => clearInterval(t);
  }, [open, loadRequests]);

  async function send(number: string) {
    setBusy(true);
    setMessage(null);
    try {
      await proxyAttendanceRepository.request(sessionId, number);
      setStudentNumber("");
      setMessage({ text: "Sent. Your lecturer must approve it before your classmate shows as present.", ok: true });
      await loadRequests();
    } catch (e) {
      setMessage({ text: friendlyProxyError(e), ok: false });
    } finally {
      setBusy(false);
    }
  }

  function submit() {
    const number = studentNumber.trim();
    if (!number) {
      setMessage({ text: "Enter your classmate's student number.", ok: false });
      return;
    }

    // One extra tap to stop accidental or careless submissions.
    Alert.alert(
      "Send to your lecturer?",
      `Student number ${number}.\n\nOnly do this for a classmate who is in this class right now and has lost their phone. Your lecturer will be asked to approve it.`,
      [
        { text: "Cancel", style: "cancel" },
        { text: "Send", onPress: () => void send(number) },
      ]
    );
  }

  if (!open) {
    return (
      <View style={{ marginTop: 12 }}>
        <AppButton title="Classmate lost their phone?" variant="outline" size="sm" onPress={() => setOpen(true)} />
      </View>
    );
  }

  return (
    <View
      style={{
        marginTop: 14,
        paddingTop: 12,
        borderTopWidth: 1,
        borderTopColor: "#C8E6C9",
        gap: 8,
      }}
    >
      <AppText variant="body" style={{ fontWeight: "700" }}>
        Classmate lost their phone?
      </AppText>
      <AppText variant="body" style={{ fontSize: 12, color: "#555" }}>
        Enter their student number. Your lecturer will check and approve it before they are marked present.
      </AppText>

      <AppInput
        label="Classmate's student number"
        value={studentNumber}
        onChangeText={setStudentNumber}
        keyboardType="number-pad"
        autoCapitalize="none"
        autoCorrect={false}
        editable={!busy}
      />

      <AppButton title={busy ? "Sending…" : "Submit"} variant="accent" disabled={busy} onPress={submit} />

      {message ? (
        <AppText variant="body" style={{ color: message.ok ? "#2E7D32" : "#C0392B", fontSize: 13 }}>
          {message.text}
        </AppText>
      ) : null}

      {requests.length > 0 ? (
        <View style={{ marginTop: 4, gap: 4 }}>
          <AppText variant="body" style={{ fontSize: 12, color: "#687076", fontWeight: "700" }}>
            YOUR REQUESTS
          </AppText>
          {requests.map((r) => (
            <AppText key={r.id} variant="body" style={{ fontSize: 13 }}>
              {r.studentNumber} {" - "}
              <AppText variant="body" style={{ fontSize: 13, color: STATUS_TEXT[r.status].color, fontWeight: "700" }}>
                {STATUS_TEXT[r.status].label}
              </AppText>
            </AppText>
          ))}
        </View>
      ) : null}

      <AppButton title="Close" variant="ghost" size="sm" onPress={() => setOpen(false)} />
    </View>
  );
}
