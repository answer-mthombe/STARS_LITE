import { requireSupabaseClient } from "@/supabase/client";

const B64_CHARS = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";

// Converts a base64 string into bytes, so no extra package is needed.
function base64ToBytes(base64: string): Uint8Array {
  const clean = base64.replace(/[^A-Za-z0-9+/]/g, "");
  const bytes: number[] = [];
  let buffer = 0;
  let bits = 0;
  for (let i = 0; i < clean.length; i++) {
    buffer = (buffer << 6) | B64_CHARS.indexOf(clean[i]);
    bits += 6;
    if (bits >= 8) {
      bits -= 8;
      bytes.push((buffer >> bits) & 0xff);
    }
  }
  return new Uint8Array(bytes);
}

/**
 * Saves the student's enrolment face so login can compare against it.
 * ASSUMPTIONS (adjust to match your project):
 *  - a private Storage bucket called "face-enrolments"
 *  - student_biometrics has student_id (text), face_image_path (text), face_enrolled_at (timestamptz)
 */
export async function saveFaceEnrolment(studentId: string, imageBase64: string) {
  const supabase = requireSupabaseClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) throw new Error("Not signed in.");

  const path = `${user.id}/enrolment.jpg`;

  const { error: uploadError } = await supabase.storage
    .from("face-enrolments")
    .upload(path, base64ToBytes(imageBase64), { contentType: "image/jpeg", upsert: true });
  if (uploadError) throw uploadError;

  const { error: dbError } = await supabase
    .from("student_biometrics")
    .upsert(
      { student_id: studentId, face_image_path: path, face_enrolled_at: new Date().toISOString() },
      { onConflict: "student_id" },
    );
  if (dbError) throw dbError;
}