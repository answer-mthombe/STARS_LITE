import { requireSupabaseClient } from "@/supabase/client";

export type ProxyStatus = "pending" | "approved" | "rejected";

export type MyProxyRequest = {
  id: string;
  studentNumber: string;
  status: ProxyStatus;
  requestedAt: string;
};

export type LecturerProxyRequest = {
  id: string;
  status: ProxyStatus;
  reason: string;
  requestedAt: string;
  decidedAt: string | null;
  targetName: string;
  targetNumber: string;
  requestedByName: string;
  requestedByNumber: string;
};

/** Turn the database's error codes into messages a student or lecturer can act on. */
export function friendlyProxyError(e: unknown): string {
  const raw =
    e instanceof Error
      ? e.message
      : typeof e === "object" && e && "message" in e
        ? String((e as any).message)
        : "";

  if (raw.includes("REQUESTER_NOT_PRESENT")) return "You must be marked present in this class before you can help someone else.";
  if (raw.includes("STUDENT_NOT_IN_CLASS")) return "That student number isn't in this class. Check it and try again.";
  if (raw.includes("CANNOT_REQUEST_SELF")) return "You can't submit your own number here.";
  if (raw.includes("ALREADY_PRESENT")) return "That student is already marked present.";
  if (raw.includes("ALREADY_REQUESTED")) return "A request for that student is already waiting for the lecturer.";
  if (raw.includes("REQUEST_LIMIT")) return "You've reached the limit of 2 requests for this class.";
  if (raw.includes("SESSION_INACTIVE")) return "This class session has ended.";
  if (raw.includes("NOT_ENROLLED")) return "You're not enrolled in this module.";
  if (raw.includes("ALREADY_DECIDED")) return "This request was already answered.";
  if (raw.includes("NOT_AUTHORIZED")) return "Only the lecturer of this session can do that.";
  if (raw.includes("NOT_AUTHENTICATED")) return "Please sign in again.";
  return raw || "Something went wrong. Check your connection and try again.";
}

/**
 * Wrappers over the SQL functions in supabase/migrations/20261127120000_proxy_attendance.sql.
 * The server works out who is calling from the login session; the rules are enforced there.
 */
export const proxyAttendanceRepository = {
  async request(sessionId: string, studentNumber: string, reason?: string): Promise<void> {
    const client = requireSupabaseClient();
    const { error } = await client.rpc("request_proxy_attendance", {
      p_session_id: sessionId,
      p_student_number: studentNumber,
      p_reason: reason ?? null,
    });
    if (error) throw error;
  },

  async listMine(sessionId: string): Promise<MyProxyRequest[]> {
    const client = requireSupabaseClient();
    const { data, error } = await client.rpc("list_my_proxy_requests", { p_session_id: sessionId });
    if (error) throw error;

    return ((data as any[]) ?? []).map((r) => ({
      id: r.id,
      studentNumber: r.student_number,
      status: r.status,
      requestedAt: r.requested_at,
    }));
  },

  async listForLecturer(sessionId: string): Promise<LecturerProxyRequest[]> {
    const client = requireSupabaseClient();
    const { data, error } = await client.rpc("list_proxy_requests", { p_session_id: sessionId });
    if (error) throw error;

    return ((data as any[]) ?? []).map((r) => ({
      id: r.id,
      status: r.status,
      reason: r.reason,
      requestedAt: r.requested_at,
      decidedAt: r.decided_at ?? null,
      targetName: r.target_name,
      targetNumber: r.target_number,
      requestedByName: r.requested_by_name,
      requestedByNumber: r.requested_by_number,
    }));
  },

  async decide(requestId: string, approve: boolean): Promise<void> {
    const client = requireSupabaseClient();
    const { error } = await client.rpc("decide_proxy_request", {
      p_request_id: requestId,
      p_approve: approve,
    });
    if (error) throw error;
  },
};
