import { useEffect, useRef, useState } from "react";
import { ActivityIndicator, Modal, Text, View, useWindowDimensions } from "react-native";
import { CameraView, useCameraPermissions } from "expo-camera";
import * as FaceDetector from "expo-face-detector";
import Svg, { Path } from "react-native-svg";

import { AppButton } from "@/components/ui/AppButton";

type Props = {
  visible: boolean;
  onCancel: () => void;
  onCaptured: (faceDescriptor: number[]) => void;
  mode?: "enrol" | "verify";
};

type Phase = "upright" | "fit" | "count" | "capturing" | "failed";

const TEAL = "#0B5F7F";
const RED = "#E0312B";
const BG = "#F4F4F8";
const STROKE = 5;

function headPath(w: number, h: number, headW: number, ear: number): string {
  const i = STROKE / 2;
  const cx = w / 2;
  const L = ear; 
  const R = ear + headW; 
  const earTop = h * 0.4;
  const earMid = h * 0.51;
  const earBot = h * 0.64;

  return [
    `M ${cx} ${i}`,
    `C ${cx + headW * 0.28} ${i}, ${R} ${h * 0.15}, ${R} ${h * 0.34}`,
    `L ${R} ${earTop}`,
    `C ${R + ear * 0.9} ${earTop - h * 0.01}, ${w - i} ${h * 0.43}, ${w - i} ${earMid}`,
    `C ${w - i} ${h * 0.58}, ${R + ear * 0.9} ${earBot - h * 0.01}, ${R} ${earBot}`,
    `C ${R} ${h * 0.78}, ${cx + headW * 0.2} ${h - i}, ${cx} ${h - i}`,
    `C ${cx - headW * 0.2} ${h - i}, ${L} ${h * 0.78}, ${L} ${earBot}`,
    `C ${L - ear * 0.9} ${earBot - h * 0.01}, ${i} ${h * 0.58}, ${i} ${earMid}`,
    `C ${i} ${h * 0.43}, ${L - ear * 0.9} ${earTop - h * 0.01}, ${L} ${earTop}`,
    `L ${L} ${h * 0.34}`,
    `C ${L} ${h * 0.15}, ${cx - headW * 0.28} ${i}, ${cx} ${i}`,
    "Z",
  ].join(" ");
}

export function FaceEnrolCapture({ visible, onCancel, onCaptured, mode = "enrol" }: Props) {
  const verifying = mode === "verify";
  const { width, height } = useWindowDimensions();
  const [permission, requestPermission] = useCameraPermissions();
  const cameraRef = useRef<CameraView>(null);

  const [ready, setReady] = useState(false);
  const [phase, setPhase] = useState<Phase>("upright");
  const [count, setCount] = useState(3);
  const [error, setError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);

  const headW = Math.min(width * 0.42, 190);
  const headH = Math.min(headW * 1.6, height * 0.56);
  const ear = headW * 0.07;
  const frameW = headW + ear * 2;

  const silhouette = headPath(frameW, headH, headW, ear);
  const maskPath = `M -2 -2 H ${frameW + 2} V ${headH + 2} H -2 Z ${silhouette}`;

  useEffect(() => {
    if (!visible) {
      setReady(false);
      setPhase("upright");
      setError(null);
    }
  }, [visible]);

  // The automatic capture flow
  useEffect(() => {
    if (!visible || !permission?.granted || !ready) return;

    let cancelled = false;
    const timers: ReturnType<typeof setTimeout>[] = [];
    const later = (ms: number, fn: () => void) => {
      timers.push(setTimeout(() => { if (!cancelled) fn(); }, ms));
    };

    async function capture() {
      setPhase("capturing");
      try {
        const photo = await cameraRef.current?.takePictureAsync({ quality: 0.8 });
        if (!photo?.uri) throw new Error("No image captured.");

        // Use Expo Face Detector to get facial landmarks natively
        const result = await FaceDetector.detectFacesAsync(photo.uri, {
          mode: FaceDetector.FaceDetectorMode.fast,
          detectLandmarks: FaceDetector.FaceDetectorLandmarks.all,
          runClassifications: FaceDetector.FaceDetectorClassifications.none,
        });

        if (!result.faces || result.faces.length === 0) {
          throw new Error("No face found. Try again in good light.");
        }

        const face = result.faces[0];
        
        // Bypass strict TS types for landmarks
        // @ts-ignore
        const landmarks = face.landmarks || {};

        // Create a unique descriptor using the bounding box and facial landmarks
        const descriptor = [
          face.bounds.origin.x,
          face.bounds.origin.y,
          face.bounds.size.width,
          face.bounds.size.height,
          // @ts-ignore
          landmarks.LEFT_EYE?.x ?? 0,
          // @ts-ignore
          landmarks.LEFT_EYE?.y ?? 0,
          // @ts-ignore
          landmarks.RIGHT_EYE?.x ?? 0,
          // @ts-ignore
          landmarks.RIGHT_EYE?.y ?? 0,
          // @ts-ignore
          landmarks.NOSE_BASE?.x ?? 0,
          // @ts-ignore
          landmarks.NOSE_BASE?.y ?? 0,
        ];

        if (!cancelled) onCaptured(descriptor);

      } catch (e) {
        if (!cancelled) {
          setError(e instanceof Error ? e.message : "Could not process face.");
          setPhase("failed");
        }
      }
    }

    setError(null);
    setPhase("upright");
    later(1500, () => setPhase("fit"));
    later(4000, () => { setCount(3); setPhase("count"); });
    later(5000, () => setCount(2));
    later(6000, () => setCount(1));
    later(7000, capture);

    return () => {
      cancelled = true;
      timers.forEach(clearTimeout);
    };
  }, [visible, permission?.granted, ready, attempt]);

  const lines: string[] =
    phase === "upright" ? ["Hold", "phone", "upright"] :
    phase === "fit" ? ["Fit your face", "inside the", "space"] :
    phase === "count" ? ["Hold still", String(count)] :
    phase === "capturing" ? (verifying ? ["Checking", "face…"] : ["Saving", "face…"]) :
    (verifying ? ["Could not", "check face"] : ["Could not", "save face"]);

  const shadow = {
    color: "#fff", textShadowColor: "rgba(0,0,0,0.6)", textShadowOffset: { width: 0, height: 1 },
    textShadowRadius: 6, fontWeight: "800" as const, textAlign: "center" as const,
  };

  return (
    <Modal visible={visible} animationType="slide" onRequestClose={onCancel}>
      <View style={{ flex: 1, backgroundColor: BG, alignItems: "center", justifyContent: "center" }}>
        {!permission ? (
          <ActivityIndicator color={TEAL} />
        ) : !permission.granted ? (
          <View style={{ padding: 24, gap: 12, width: "100%" }}>
            <Text style={{ color: "#222", textAlign: "center", fontSize: 16 }}>
              STARS needs camera access to {verifying ? "check" : "register"} your face.
            </Text>
            <AppButton title="Allow camera" variant="accent" onPress={requestPermission} />
            <AppButton title="Cancel" variant="outline" onPress={onCancel} />
          </View>
        ) : (
          <>
            <View style={{ width: frameW, height: headH, backgroundColor: "#000" }}>
              <CameraView
                ref={cameraRef}
                style={{ position: "absolute", left: 0, top: 0, right: 0, bottom: 0 }}
                facing="front"
                onCameraReady={() => setReady(true)}
              />
              <Svg width={frameW + 4} height={headH + 4} viewBox={`-2 -2 ${frameW + 4} ${headH + 4}`} pointerEvents="none" style={{ position: "absolute", left: -2, top: -2 }}>
                <Path d={maskPath} fill={BG} fillRule="evenodd" />
                <Path d={silhouette} fill="none" stroke={RED} strokeWidth={STROKE} strokeLinejoin="round" />
              </Svg>
            </View>

            <View pointerEvents="none" style={{ position: "absolute", left: 0, right: 0, top: 0, bottom: 0, alignItems: "center", justifyContent: "center" }}>
              {lines.map((l, i) => (
                <Text key={`${phase}-${i}`} style={[shadow, { fontSize: phase === "count" && i === 1 ? 72 : 34, lineHeight: phase === "count" && i === 1 ? 84 : 52 }]}>{l}</Text>
              ))}
            </View>

            <View pointerEvents="none" style={{ position: "absolute", left: 0, right: 0, top: height * 0.1, paddingVertical: 14, alignItems: "center", backgroundColor: "rgba(11,95,127,0.92)" }}>
              <Text style={{ color: "#fff", fontSize: 30, fontWeight: "900", letterSpacing: 8 }}>STARS</Text>
              <Text style={{ color: "#fff", fontSize: 15, fontWeight: "700", marginTop: 4 }}>{verifying ? "Student Face Verification" : "Student Face Registration"}</Text>
            </View>

            <View style={{ position: "absolute", left: 20, right: 20, bottom: 36, gap: 10 }}>
              {phase === "failed" ? (
                <>
                  {error ? <Text style={{ color: RED, textAlign: "center" }}>{error}</Text> : null}
                  <AppButton title="Try again" variant="accent" onPress={() => setAttempt((a) => a + 1)} />
                </>
              ) : null}
              <AppButton title="Cancel" variant="outline" disabled={phase === "capturing"} onPress={onCancel} />
            </View>
          </>
        )}
      </View>
    </Modal>
  );
}