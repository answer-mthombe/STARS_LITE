import { useEffect, useRef, useState } from "react";
import { ActivityIndicator, Modal, Text, View, useWindowDimensions } from "react-native";
import { CameraView, useCameraPermissions } from "expo-camera";
import Svg, { Path } from "react-native-svg";

import { AppButton } from "@/components/ui/AppButton";

type Props = {
  visible: boolean;
  onCancel: () => void;
  onCaptured: (imageBase64: string) => void;
};

type Phase = "upright" | "fit" | "count" | "capturing" | "failed";

const TEAL = "#0B5F7F";
const RED = "#E0312B";
const BG = "#F4F4F8";
const STROKE = 5;

/**
 * One continuous silhouette: rounded dome, ears, tapered chin.
 * Drawn inside a (w x h) box, inset by half the stroke so the outline is never clipped.
 */
function headPath(w: number, h: number, headW: number, ear: number): string {
  const i = STROKE / 2;
  const cx = w / 2;
  const L = ear; // left edge of the head (ear sits outside this)
  const R = ear + headW; // right edge of the head

  const earTop = h * 0.4;
  const earMid = h * 0.51;
  const earBot = h * 0.64;

  return [
    // top centre, then right half of the dome down to the ear
    `M ${cx} ${i}`,
    `C ${cx + headW * 0.28} ${i}, ${R} ${h * 0.15}, ${R} ${h * 0.34}`,
    `L ${R} ${earTop}`,
    // right ear
    `C ${R + ear * 0.9} ${earTop - h * 0.01}, ${w - i} ${h * 0.43}, ${w - i} ${earMid}`,
    `C ${w - i} ${h * 0.58}, ${R + ear * 0.9} ${earBot - h * 0.01}, ${R} ${earBot}`,
    // right side of the face tapering to the chin
    `C ${R} ${h * 0.78}, ${cx + headW * 0.2} ${h - i}, ${cx} ${h - i}`,
    // left side of the face back up to the ear
    `C ${cx - headW * 0.2} ${h - i}, ${L} ${h * 0.78}, ${L} ${earBot}`,
    // left ear
    `C ${L - ear * 0.9} ${earBot - h * 0.01}, ${i} ${h * 0.58}, ${i} ${earMid}`,
    `C ${i} ${h * 0.43}, ${L - ear * 0.9} ${earTop - h * 0.01}, ${L} ${earTop}`,
    // left half of the dome back to the top
    `L ${L} ${h * 0.34}`,
    `C ${L} ${h * 0.15}, ${cx - headW * 0.28} ${i}, ${cx} ${i}`,
    "Z",
  ].join(" ");
}

export function FaceEnrolCapture({ visible, onCancel, onCaptured }: Props) {
  const { width, height } = useWindowDimensions();
  const [permission, requestPermission] = useCameraPermissions();
  const cameraRef = useRef<CameraView>(null);

  const [ready, setReady] = useState(false);
  const [phase, setPhase] = useState<Phase>("upright");
  const [count, setCount] = useState(3);
  const [error, setError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);

  // Head-shaped frame size
  const headW = Math.min(width * 0.42, 190);
  const headH = Math.min(headW * 1.6, height * 0.56);
  const ear = headW * 0.07;
  const frameW = headW + ear * 2;

  const silhouette = headPath(frameW, headH, headW, ear);
  // Full rectangle minus the silhouette (even-odd) hides the camera everywhere outside the head.
  const maskPath = `M -2 -2 H ${frameW + 2} V ${headH + 2} H -2 Z ${silhouette}`;

  // Camera unmounts when the modal closes, so it must report ready again next time.
  useEffect(() => {
    if (!visible) {
      setReady(false);
      setPhase("upright");
      setError(null);
    }
  }, [visible]);

  // Automatic flow: upright hint -> "fit your face" -> 3-2-1 -> capture immediately.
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
        const photo = await cameraRef.current?.takePictureAsync({ base64: true, quality: 0.6 });
        if (!photo?.base64) throw new Error("No image captured.");
        if (!cancelled) onCaptured(photo.base64);
      } catch (e) {
        if (!cancelled) {
          setError(e instanceof Error ? e.message : "Could not take the photo.");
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
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible, permission?.granted, ready, attempt]);

  const lines: string[] =
    phase === "upright"
      ? ["Hold", "phone", "upright"]
      : phase === "fit"
      ? ["Fit your face", "inside the", "space"]
      : phase === "count"
      ? ["Hold still", String(count)]
      : phase === "capturing"
      ? ["Registering", "your face…"]
      : ["Could not", "register face"];

  const shadow = {
    color: "#fff",
    textShadowColor: "rgba(0,0,0,0.6)",
    textShadowOffset: { width: 0, height: 1 },
    textShadowRadius: 6,
    fontWeight: "800" as const,
    textAlign: "center" as const,
  };

  return (
    <Modal visible={visible} animationType="slide" onRequestClose={onCancel}>
      <View style={{ flex: 1, backgroundColor: BG, alignItems: "center", justifyContent: "center" }}>
        {!permission ? (
          <ActivityIndicator color={TEAL} />
        ) : !permission.granted ? (
          <View style={{ padding: 24, gap: 12, width: "100%" }}>
            <Text style={{ color: "#222", textAlign: "center", fontSize: 16 }}>
              STARS needs camera access to register your face.
            </Text>
            <AppButton title="Allow camera" variant="accent" onPress={requestPermission} />
            <AppButton title="Cancel" variant="outline" onPress={onCancel} />
          </View>
        ) : (
          <>
            {/* Head-and-ears frame: camera fills the box, an SVG layer hides everything outside the silhouette and draws the red outline */}
            <View style={{ width: frameW, height: headH, backgroundColor: "#000" }}>
              <CameraView
                ref={cameraRef}
                style={{ position: "absolute", left: 0, top: 0, right: 0, bottom: 0 }}
                facing="front"
                onCameraReady={() => setReady(true)}
              />
              <Svg
                width={frameW + 4}
                height={headH + 4}
                viewBox={`-2 -2 ${frameW + 4} ${headH + 4}`}
                pointerEvents="none"
                style={{ position: "absolute", left: -2, top: -2 }}
              >
                <Path d={maskPath} fill={BG} fillRule="evenodd" />
                <Path
                  d={silhouette}
                  fill="none"
                  stroke={RED}
                  strokeWidth={STROKE}
                  strokeLinejoin="round"
                />
              </Svg>
            </View>

            {/* Instruction text over the face area */}
            <View
              pointerEvents="none"
              style={{
                position: "absolute",
                left: 0,
                right: 0,
                top: 0,
                bottom: 0,
                alignItems: "center",
                justifyContent: "center",
              }}
            >
              {lines.map((l, i) => (
                <Text
                  key={`${phase}-${i}`}
                  style={[
                    shadow,
                    {
                      fontSize: phase === "count" && i === 1 ? 72 : 34,
                      lineHeight: phase === "count" && i === 1 ? 84 : 52,
                    },
                  ]}
                >
                  {l}
                </Text>
              ))}
            </View>

            {/* STARS banner across the top of the head */}
            <View
              pointerEvents="none"
              style={{
                position: "absolute",
                left: 0,
                right: 0,
                top: height * 0.1,
                paddingVertical: 14,
                alignItems: "center",
                backgroundColor: "rgba(11,95,127,0.92)",
              }}
            >
              <Text style={{ color: "#fff", fontSize: 30, fontWeight: "900", letterSpacing: 8 }}>STARS</Text>
              <Text style={{ color: "#fff", fontSize: 15, fontWeight: "700", marginTop: 4 }}>
                Student Face Registration
              </Text>
            </View>

            {/* Bottom actions */}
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