
import { getRowById } from "@/supabase/queries";
import { TABLES } from "@/supabase/tables";
import type { ModuleModel } from "@/models/Module";
import { requireSupabaseClient } from "@/supabase/client";
import { fromRow, toRow } from "@/supabase/mappers/idBasedMapper";

export async function getModuleById(id: string): Promise<ModuleModel | null> {
  return getRowById<ModuleModel>(TABLES.modules, id);
}

export async function getModuleByClassCode(
  classCode: string
): Promise<ModuleModel | null> {
  const client = requireSupabaseClient();

  const { data, error } = await client
    .from(TABLES.modules)
    .select("*")
    .eq("class_code", classCode)
    .maybeSingle();

  if (error) {
    console.error("Error fetching module by class code:", error);
    throw error;
  }

  return data ? (fromRow(data) as ModuleModel) : null;
}

/** List all university modules for Admin management. */
export async function listAllModules(): Promise<ModuleModel[]> {
  const client = requireSupabaseClient();

  const { data, error } = await client
    .from(TABLES.modules)
    .select("*")
    .order("module_code", { ascending: true });

  if (error) {
    console.error("Error fetching all modules:", error);
    throw error;
  }

  return (data || []).map((row) => fromRow(row) as ModuleModel);
}

/** Create a module. Supabase generates its ID. */
export async function createModule(
  module: Omit<
    ModuleModel,
    "id" | "enrolledStudents" | "pendingRequests" | "activeSessionId"
  >
): Promise<ModuleModel> {
  const client = requireSupabaseClient();

  const payload = {
    module_code: module.moduleCode.trim(),
    module_name: module.moduleName.trim(),
    lecturer_id: module.lecturerId,
    co_lecturer_ids: module.coLecturerIds ?? [],
    tutor_ids: module.tutorIds ?? [],
    class_code: module.classCode.trim(),
    enrolled_students: [],
    pending_requests: [],
    course_id: module.courseId ?? null,
    active_session_id: null,
  };

  const { data, error } = await client
    .from(TABLES.modules)
    .insert(payload)
    .select("*")
    .single();

  if (error) {
    console.error("Error creating module:", error);
    throw error;
  }

  return fromRow(data) as ModuleModel;
}

/** Update module details without replacing enrolment or attendance data. */
export async function updateModule(
  module: ModuleModel
): Promise<void> {
  const client = requireSupabaseClient();

  const updates = toRow(module);
  delete updates.id;

  const { error } = await client
    .from(TABLES.modules)
    .update(updates)
    .eq("id", module.id);

  if (error) {
    console.error("Error updating module:", error);
    throw error;
  }
}

/** Assign a primary lecturer and optional co-lecturers. */
export async function assignModuleLecturers(
  moduleId: string,
  lecturerId: string,
  coLecturerIds: string[] = []
): Promise<void> {
  const client = requireSupabaseClient();

  const cleanCoLecturers = [...new Set(coLecturerIds)]
    .filter((id) => id && id !== lecturerId);

  const { error } = await client
    .from(TABLES.modules)
    .update({
      lecturer_id: lecturerId,
      co_lecturer_ids: cleanCoLecturers,
    })
    .eq("id", moduleId);

  if (error) {
    console.error("Error assigning module lecturers:", error);
    throw error;
  }
}

export async function updateModuleEnrollment(
  moduleId: string,
  enrolledStudents: string[],
  pendingRequests?: string[]
): Promise<void> {
  const client = requireSupabaseClient();

  const updates: {
    enrolled_students: string[];
    pending_requests?: string[];
  } = {
    enrolled_students: enrolledStudents,
  };

  if (pendingRequests !== undefined) {
    updates.pending_requests = pendingRequests;
  }

  const { error } = await client
    .from(TABLES.modules)
    .update(updates)
    .eq("id", moduleId);

  if (error) {
    console.error("Error updating module enrolment:", error);
    throw error;
  }
}

export async function listModulesForStudent(
  studentId: string
): Promise<ModuleModel[]> {
  const client = requireSupabaseClient();

  const { data, error } = await client
    .from(TABLES.modules)
    .select("*")
    .contains("enrolled_students", JSON.stringify([studentId]));

  if (error) {
    console.error("Error in listModulesForStudent:", error);
    throw error;
  }

  return (data || []).map((row) => fromRow(row) as ModuleModel);
}

export async function listModulesForLecturer(
  lecturerId: string
): Promise<ModuleModel[]> {
  const client = requireSupabaseClient();

  const { data, error } = await client
    .from(TABLES.modules)
    .select("*")
    .or(
      `lecturer_id.eq.${lecturerId},co_lecturer_ids.cs.${JSON.stringify([lecturerId])}`
    );

  if (error) {
    console.error("Error fetching lecturer modules:", error);
    throw error;
  }

  return (data || []).map((row) => fromRow(row) as ModuleModel);
}

export async function setActiveSession(
  moduleId: string,
  sessionId: string
): Promise<void> {
  const supabase = requireSupabaseClient();

  const { error } = await supabase
    .from(TABLES.modules)
    .update({ active_session_id: sessionId })
    .eq("id", moduleId);

  if (error) {
    console.error("[JOB-020] Failed to set active session:", error);
    throw error;
  }
}

export async function clearActiveSession(
  moduleId: string
): Promise<void> {
  const supabase = requireSupabaseClient();

  const { error } = await supabase
    .from(TABLES.modules)
    .update({ active_session_id: null })
    .eq("id", moduleId);

  if (error) {
    console.error("[JOB-020] Failed to clear active session:", error);
    throw error;
  }
}
