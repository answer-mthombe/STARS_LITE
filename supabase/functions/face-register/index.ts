import { createClient } from "npm:@supabase/supabase-js@2";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

const reply = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, "Content-Type": "application/json" } });

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });

  try {
    const { action, face_descriptor, student_number } = await req.json();
    const url = Deno.env.get("SUPABASE_URL")!;
    const admin = createClient(url, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);

    // Helper to calculate similarity between two 128-number arrays
    const getDistance = (a: number[], b: number[]) => {
      let sum = 0;
      for (let i = 0; i < a.length; i++) sum += Math.pow(a[i] - b[i], 2);
      return Math.sqrt(sum);
    };

    if (action === "enrol") {
      // 1. Get the logged-in user
      const authHeader = req.headers.get("Authorization") ?? "";
      const asUser = createClient(url, Deno.env.get("SUPABASE_ANON_KEY")!, {
        global: { headers: { Authorization: authHeader } },
      });
      const { data: { user } } = await asUser.auth.getUser();
      if (!user) throw new Error("Not signed in");

      // 2. Get linked student ID
      const { data: profile } = await admin.from("user_profiles").select("linked_student_id").eq("id", user.id).maybeSingle();
      if (!profile?.linked_student_id) throw new Error("No student linked to this account.");

      // 3. Check for duplicates (search all existing faces)
      const { data: allFaces } = await admin.from("student_biometrics").select("student_id, face_descriptor").not("face_descriptor", "is", null);
      for (const row of allFaces || []) {
        if (row.student_id !== profile.linked_student_id && row.face_descriptor) {
          if (getDistance(face_descriptor, row.face_descriptor) < 0.45) {
            throw new Error("This face is already registered to another student.");
          }
        }
      }

      // 4. Save to database
      await admin.from("student_biometrics").upsert({
        student_id: profile.linked_student_id,
        method: "face",
        face_descriptor: face_descriptor,
        face_enrolled_at: new Date().toISOString(),
      }, { onConflict: "student_id" });

      return reply(200, { ok: true });
    }

    if (action === "login-verify") {
      // 1. Find student by student number
      const { data: student } = await admin.from("students").select("id").eq("student_number", student_number).maybeSingle();
      if (!student) return reply(200, { passed: false, message: "Face did not match. Try again." });

      // 2. Get their saved face math
      const { data: bio } = await admin.from("student_biometrics").select("face_descriptor").eq("student_id", student.id).maybeSingle();
      if (!bio?.face_descriptor) return reply(404, { error: "not_enrolled", message: "No face registered." });

      // 3. Compare the math (0.45 is the standard face-api.js threshold)
      const distance = getDistance(face_descriptor, bio.face_descriptor);
      const passed = distance < 0.45; 

      return reply(200, { passed, message: passed ? "Face verified." : "Face did not match." });
    }

    return reply(400, { error: "bad_request", message: "Invalid action." });

  } catch (e: any) {
    return reply(400, { error: "error", message: e.message });
  }
});