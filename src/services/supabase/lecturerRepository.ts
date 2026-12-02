
import { getRowById } from "@/supabase/queries";
import { TABLES } from "@/supabase/tables";
import type { LecturerModel } from "@/models/Lecturer";
import { requireSupabaseClient } from "@/supabase/client";
import { fromRow } from "@/supabase/mappers/idBasedMapper";

export async function getLecturerById(
  id: string
): Promise<LecturerModel | null> {
  return getRowById<LecturerModel>(TABLES.lecturers, id);
}

/** Retrieve all lecturers for Admin management and assignments. */
export async function listAllLecturers(): Promise<LecturerModel[]> {
  const client = requireSupabaseClient();

  const { data, error } = await client
    .from(TABLES.lecturers)
    .select("*")
    .order("full_name", { ascending: true });

  if (error) {
    console.error("Error fetching lecturers:", error);
    throw error;
  }

  return (data || []).map(
    (row) => fromRow(row) as LecturerModel
  );
}

/** Retrieve lecturers belonging to a specific department. */
export async function listLecturersByDepartment(
  departmentId: string
): Promise<LecturerModel[]> {
  const client = requireSupabaseClient();

  const { data, error } = await client
    .from(TABLES.lecturers)
    .select("*")
    .eq("department_id", departmentId)
    .order("full_name", { ascending: true });

  if (error) {
    console.error("Error fetching department lecturers:", error);
    throw error;
  }

  return (data || []).map(
    (row) => fromRow(row) as LecturerModel
  );
}

/** Retrieve lecturers belonging to a specific faculty. */
export async function listLecturersByFaculty(
  facultyId: string
): Promise<LecturerModel[]> {
  const client = requireSupabaseClient();

  const { data, error } = await client
    .from(TABLES.lecturers)
    .select("*")
    .eq("faculty_id", facultyId)
    .order("full_name", { ascending: true });

  if (error) {
    console.error("Error fetching faculty lecturers:", error);
    throw error;
  }

  return (data || []).map(
    (row) => fromRow(row) as LecturerModel
  );
}
