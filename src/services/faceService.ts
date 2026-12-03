import { requireSupabaseClient } from "@/supabase/client";

export async function getEnrolledMethod(): Promise<"face" | "fingerprint" | null | undefined> {
  try {
    const supabase = requireSupabaseClient();
    const { data, error } = await supabase.from("student_biometrics").select("method").maybeSingle();
    if (error) return undefined;
    if (!data) return null;
    return data.method === "face" ? "face" : "fingerprint";
  } catch {
    return undefined;
  }
}

export async function verifyFace(faceDescriptor: number[]): Promise<{ passed: boolean; notEnrolled?: boolean; message?: string }> {
  const supabase = requireSupabaseClient();
  const { data, error } = await supabase.functions.invoke("face-register", {
    body: { action: "verify", face_descriptor: faceDescriptor },
  });

  if (error) {
    let code = "";
    let message = error.message;
    try {
      const body = await (error as any).context.json();
      code = body?.error ?? "";
      if (body?.message) message = body.message;
    } catch {}
    if (code === "not_enrolled") return { passed: false, notEnrolled: true, message };
    throw new Error(message);
  }
  return { passed: !!data?.passed, message: data?.message };
}

export async function verifyFaceForLogin(studentNumber: string, faceDescriptor: number[]): Promise<{ passed: boolean; notEnrolled?: boolean; message?: string }> {
  const supabase = requireSupabaseClient();
  const { data, error } = await supabase.functions.invoke("face-register", {
    body: { action: "login-verify", student_number: studentNumber, face_descriptor: faceDescriptor },
  });

  if (error) {
    let code = "";
    let message = error.message;
    try {
      const body = await (error as any).context.json();
      code = body?.error ?? "";
      if (body?.message) message = body.message;
    } catch {}
    if (code === "not_enrolled") return { passed: false, notEnrolled: true, message };
    throw new Error(message);
  }
  return { passed: !!data?.passed, message: data?.message };
}

export async function assertFaceNotRegistered(faceDescriptor: number[]) {
  const supabase = requireSupabaseClient();
  const { error } = await supabase.functions.invoke("face-register", {
    body: { action: "check", face_descriptor: faceDescriptor },
  });
  if (error) {
    let message = error.message;
    try {
      const body = await (error as any).context.json();
      if (body?.message) message = body.message;
    } catch {}
    throw new Error(message);
  }
}

export async function saveFaceEnrolment(_studentId: string, faceDescriptor: number[]) {
  const supabase = requireSupabaseClient();
  const { error } = await supabase.functions.invoke("face-register", {
    body: { action: "enrol", face_descriptor: faceDescriptor },
  });
  if (error) {
    let message = error.message;
    try {
      const body = await (error as any).context.json();
      if (body?.message) message = body.message;
    } catch {}
    throw new Error(message);
  }
}