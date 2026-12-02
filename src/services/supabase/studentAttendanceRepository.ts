
import { requireSupabaseClient } from "@/supabase/client";
import { TABLES } from "@/supabase/tables";
import type { PresenceEventType } from "./attendanceRepository";

export type ActiveSessionForStudent = {
  sessionId: string;
  moduleId: string;
  moduleCode: string;
  moduleName: string;
  sessionType: string;
  startedAt: string;
  expiresAt: string;
};

export type StudentSessionStatus = {
  sessionId: string;
  expiresAt: string;
  isActive: boolean;
  active: boolean;
  endedAt: string | null;
};

function isSessionLive(session: StudentSessionStatus): boolean {
  return (
    session.isActive &&
    session.active &&
    !session.endedAt &&
    new Date(session.expiresAt).getTime() > Date.now()
  );
}

export const studentAttendanceRepository = {
  // Find active, unexpired sessions for modules this student is enrolled in.
  async getActiveSessionsForStudent(
    studentId: string
  ): Promise<ActiveSessionForStudent[]> {
    const client = requireSupabaseClient();
    const now = new Date().toISOString();

    const { data: modules, error: modErr } = await client
      .from(TABLES.modules)
      .select("id, module_code, module_name, enrolled_students")
      .contains("enrolled_students", JSON.stringify([studentId]));

    if (modErr) {
      console.error("[student] module query error:", modErr);
      throw modErr;
    }

    if (!modules || modules.length === 0) return [];

    const moduleIds = modules.map((m: any) => m.id);
    const moduleMap = new Map(modules.map((m: any) => [m.id, m]));

    const { data: sessions, error: sessErr } = await client
      .from(TABLES.attendanceSessions)
      .select(
        "id, module_id, session_type, created_at, expires_at"
      )
      .in("module_id", moduleIds)
      .eq("is_active", true)
      .eq("active", true)
      .gt("expires_at", now);

    if (sessErr) {
      console.error("[student] session query error:", sessErr);
      throw sessErr;
    }

    if (!sessions) return [];

    return sessions.map((s: any) => {
      const m: any = moduleMap.get(s.module_id);

      return {
        sessionId: s.id,
        moduleId: s.module_id,
        moduleCode: m?.module_code ?? "—",
        moduleName: m?.module_name ?? "—",
        sessionType: s.session_type ?? "lecture",
        startedAt: s.created_at,
        expiresAt: s.expires_at,
      };
    });
  },

  // Get the authoritative session status and expiry time.
  async getSessionStatus(
    sessionId: string
  ): Promise<StudentSessionStatus | null> {
    const client = requireSupabaseClient();

    const { data, error } = await client
      .from(TABLES.attendanceSessions)
      .select("id, expires_at, is_active, active, ended_at")
      .eq("id", sessionId)
      .maybeSingle();

    if (error) {
      console.error("[student] getSessionStatus error:", error);
      throw error;
    }

    if (!data) return null;

    return {
      sessionId: data.id,
      expiresAt: data.expires_at,
      isActive: data.is_active === true,
      active: data.active === true,
      endedAt: data.ended_at ?? null,
    };
  },

  // Log a presence event only while the session is live.
  async logPresence(
    sessionId: string,
    studentId: string,
    eventType: PresenceEventType,
    rssi: number | null
  ): Promise<void> {
    const client = requireSupabaseClient();

    const session = await this.getSessionStatus(sessionId);

    if (!session || !isSessionLive(session)) {
      throw new Error("This attendance session has ended.");
    }

    const { error } = await client
      .from(TABLES.attendanceEvents)
      .insert({
        session_id: sessionId,
        student_id: studentId,
        event_type: eventType,
        rssi_value: rssi,
        timestamp: new Date().toISOString(),
      });

    if (error) {
      console.error("[student] logPresence error:", error);
      throw error;
    }
  },

  // Get the latest event for this student + session to avoid duplicates.
  async getLastEventForStudent(
    sessionId: string,
    studentId: string
  ): Promise<{ eventType: string; timestamp: string } | null> {
    const client = requireSupabaseClient();

    const { data, error } = await client
      .from(TABLES.attendanceEvents)
      .select("event_type, timestamp")
      .eq("session_id", sessionId)
      .eq("student_id", studentId)
      .order("timestamp", { ascending: false })
      .limit(1)
      .maybeSingle();

    if (error) {
      console.error("[student] getLastEventForStudent error:", error);
      throw error;
    }

    if (!data) return null;

    return {
      eventType: data.event_type,
      timestamp: data.timestamp,
    };
  },
};
