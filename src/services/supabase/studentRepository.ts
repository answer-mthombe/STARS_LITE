
import { getRowById } from "@/supabase/queries";
import { TABLES } from "@/supabase/tables";
import type { StudentModel } from "@/models/Student";
import { requireSupabaseClient } from "@/supabase/client";
import { fromRow } from "@/supabase/mappers/idBasedMapper";

export async function getStudentById(
  id: string
): Promise<StudentModel | null> {
  return getRowById<StudentModel>(TABLES.students, id);
}

/**
 * Batch lookup by student IDs.
 */
export async function getStudentsByIds(
  ids: string[]
): Promise<StudentModel[]> {
  if (ids.length === 0) return [];

  const client = requireSupabaseClient();

  const { data, error } = await client
    .from(TABLES.students)
    .select("*")
    .in("id", ids);

  if (error) {
    console.error("Error fetching students by ids:", error);
    throw error;
  }

  return (data || []).map(
    (row) => fromRow(row) as StudentModel
  );
}

/**
 * Batch lookup by student numbers.
 * Used for bulk module enrolment from Excel or CSV.
 */
export async function getStudentsByStudentNumbers(
  studentNumbers: string[]
): Promise<StudentModel[]> {
  const numbers = Array.from(
    new Set(
      studentNumbers
        .map((number) => number.trim())
        .filter(Boolean)
    )
  );

  if (numbers.length === 0) return [];

  const client = requireSupabaseClient();

  const { data, error } = await client
    .from(TABLES.students)
    .select("*")
    .in("student_number", numbers);

  if (error) {
    console.error(
      "Error fetching students by student numbers:",
      error
    );
    throw error;
  }

  return (data || []).map(
    (row) => fromRow(row) as StudentModel
  );
}

export async function updateRegisteredModules(
  studentId: string,
  registeredModules: string[]
): Promise<void> {
  const client = requireSupabaseClient();

  const { error } = await client
    .from(TABLES.students)
    .update({
      registered_modules: registeredModules,
    })
    .eq("id", studentId);

  if (error) {
    console.error(
      "Error updating student registered modules:",
      error
    );
    throw error;
  }
}
