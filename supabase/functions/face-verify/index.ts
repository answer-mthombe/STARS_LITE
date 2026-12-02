// supabase/functions/face-verify/index.ts
//
// Body: { image_base64: string }  (the new selfie, JPEG, no data: prefix)
// Returns: { matched: boolean, similarity: number | null, reason?: string }
//
// The student is identified from the caller's login token, never from the request body,
// so one student cannot be verified as someone else.

import { createClient } from "npm:@supabase/supabase-js@2";
import { CompareFacesCommand, RekognitionClient } from "npm:@aws-sdk/client-rekognition";

const THRESHOLD = 90; // minimum similarity (%) to accept a match
const BUCKET = "face-enrolments";

const rek = new RekognitionClient({
  region: Deno.env.get("REKOGNITION_REGION") ?? "eu-west-1",
  credentials: {
    accessKeyId: Deno.env.get("REKOGNITION_KEY_ID")!,
    secretAccessKey: Deno.env.get("REKOGNITION_SECRET")!,
  },
});

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { ...cors, "Content-Type": "application/json" },
  });

const fromBase64 = (b64: string) => Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });

  try {
    const { image_base64 } = await req.json();
    if (!image_base64) return json({ matched: false, similarity: null, reason: "No image sent." }, 400);

    // 1. Who is calling? (from their login token)
    const url = Deno.env.get("SUPABASE_URL")!;
    const asUser = createClient(url, Deno.env.get("SUPABASE_ANON_KEY")!, {
      global: { headers: { Authorization: req.headers.get("Authorization") ?? "" } },
    });
    const { data: userData, error: userErr } = await asUser.auth.getUser();
    if (userErr || !userData.user) return json({ matched: false, similarity: null, reason: "Not signed in." }, 401);

    // 2. Find their student id and enrolled photo (server-side, bypassing RLS)
    const admin = createClient(url, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);

    const { data: profile } = await admin
      .from("user_profiles")
      .select("linked_student_id")
      .eq("id", userData.user.id) // TODO: change "id" if your user_profiles column is named differently
      .maybeSingle();
    const studentId = profile?.linked_student_id;
    if (!studentId) return json({ matched: false, similarity: null, reason: "No student linked to this account." }, 404);

    const path = `${studentId}.jpg`; // TODO: must match the path faceService uploads to
    const { data: file, error: dlErr } = await admin.storage.from(BUCKET).download(path);
    if (dlErr || !file) return json({ matched: false, similarity: null, reason: "No registered face found." }, 404);

    // 3. Compare the two faces
    const result = await rek.send(
      new CompareFacesCommand({
        SourceImage: { Bytes: new Uint8Array(await file.arrayBuffer()) },
        TargetImage: { Bytes: fromBase64(image_base64) },
        SimilarityThreshold: THRESHOLD,
        QualityFilter: "AUTO",
      }),
    );

    const similarity = result.FaceMatches?.[0]?.Similarity ?? null;
    return json({ matched: similarity !== null && similarity >= THRESHOLD, similarity });
  } catch (e) {
    const name = (e as Error)?.name ?? "";
    // Rekognition throws this when it cannot find a usable face in either photo
    if (name === "InvalidParameterException") {
      return json({ matched: false, similarity: null, reason: "No clear face found. Try again in good light." });
    }
    console.error("face-verify error", e);
    return json({ matched: false, similarity: null, reason: "Verification failed. Please try again." }, 500);
  }
});
