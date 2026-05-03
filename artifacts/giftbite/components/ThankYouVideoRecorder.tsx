import React, { useEffect, useRef, useState } from "react";
import {
  View,
  Text,
  StyleSheet,
  Modal,
  TouchableOpacity,
  Platform,
  Linking,
  ActivityIndicator,
} from "react-native";
import { Ionicons } from "@expo/vector-icons";
import {
  CameraView,
  useCameraPermissions,
  useMicrophonePermissions,
  type CameraType,
} from "expo-camera";
import { Colors } from "@/constants/colors";
import * as Haptics from "expo-haptics";

const MAX_DURATION_SECONDS = 30;

interface Props {
  visible: boolean;
  onClose: () => void;
  onRecorded: (uri: string) => void;
}

export function ThankYouVideoRecorder({ visible, onClose, onRecorded }: Props) {
  const [camPerm, requestCamPerm] = useCameraPermissions();
  const [micPerm, requestMicPerm] = useMicrophonePermissions();
  const [facing, setFacing] = useState<CameraType>("front");
  const [recording, setRecording] = useState(false);
  const [elapsed, setElapsed] = useState(0);
  const [cameraReady, setCameraReady] = useState(false);
  const cameraRef = useRef<CameraView>(null);
  const tickRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const stopTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const stoppingRef = useRef(false);
  const cancelledRef = useRef(false);

  useEffect(() => {
    if (visible) {
      setRecording(false);
      setElapsed(0);
      setCameraReady(false);
      stoppingRef.current = false;
      cancelledRef.current = false;
      if (!camPerm?.granted) requestCamPerm();
      if (!micPerm?.granted) requestMicPerm();
    }
    return () => {
      if (tickRef.current) clearInterval(tickRef.current);
      if (stopTimerRef.current) clearTimeout(stopTimerRef.current);
    };
  }, [visible]); // eslint-disable-line react-hooks/exhaustive-deps

  const clearTimers = () => {
    if (tickRef.current) {
      clearInterval(tickRef.current);
      tickRef.current = null;
    }
    if (stopTimerRef.current) {
      clearTimeout(stopTimerRef.current);
      stopTimerRef.current = null;
    }
  };

  const startRecording = async () => {
    if (!cameraRef.current || recording || !cameraReady) return;
    try {
      Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
      cancelledRef.current = false;
      setElapsed(0);
      setRecording(true);
      tickRef.current = setInterval(() => {
        setElapsed((s) => s + 1);
      }, 1000);
      stopTimerRef.current = setTimeout(() => {
        stopRecording();
      }, MAX_DURATION_SECONDS * 1000);

      const result = await cameraRef.current.recordAsync({
        maxDuration: MAX_DURATION_SECONDS,
      });
      clearTimers();
      setRecording(false);
      setElapsed(0);
      stoppingRef.current = false;
      // If the user cancelled while recording, do not surface the result —
      // that's the cancellation contract.
      if (cancelledRef.current) {
        cancelledRef.current = false;
        return;
      }
      if (result?.uri) {
        Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
        onRecorded(result.uri);
      }
    } catch (e) {
      clearTimers();
      setRecording(false);
      setElapsed(0);
      stoppingRef.current = false;
    }
  };

  const stopRecording = () => {
    if (!cameraRef.current || !recording || stoppingRef.current) return;
    stoppingRef.current = true;
    try {
      cameraRef.current.stopRecording();
    } catch {
      /* noop */
    }
  };

  const flip = () => {
    if (recording) return;
    Haptics.selectionAsync();
    setFacing((f) => (f === "front" ? "back" : "front"));
  };

  const handleClose = () => {
    if (recording) {
      cancelledRef.current = true;
      stopRecording();
    }
    clearTimers();
    onClose();
  };

  if (Platform.OS === "web") return null;

  const canRecord = camPerm?.granted && micPerm?.granted;
  const needsSettings =
    (camPerm && !camPerm.granted && !camPerm.canAskAgain) ||
    (micPerm && !micPerm.granted && !micPerm.canAskAgain);

  const remaining = Math.max(0, MAX_DURATION_SECONDS - elapsed);

  return (
    <Modal
      visible={visible}
      animationType="slide"
      presentationStyle="fullScreen"
      statusBarTranslucent
      onRequestClose={handleClose}
    >
      <View style={styles.container}>
        {camPerm === null || micPerm === null ? (
          <View style={styles.permLoading}>
            <ActivityIndicator color="#fff" />
          </View>
        ) : canRecord ? (
          <CameraView
            ref={cameraRef}
            style={StyleSheet.absoluteFill}
            facing={facing}
            mode="video"
            videoQuality="720p"
            onCameraReady={() => setCameraReady(true)}
          />
        ) : (
          <View style={styles.permDenied}>
            <View style={styles.permIcon}>
              <Ionicons name="videocam-outline" size={44} color={Colors.light.textMuted} />
            </View>
            <Text style={styles.permTitle}>Camera & Mic Access Needed</Text>
            <Text style={styles.permText}>
              Allow Giftly to use your camera and microphone to record a thank-you video.
            </Text>
            <TouchableOpacity
              style={styles.permBtn}
              onPress={() => {
                if (needsSettings) {
                  Linking.openSettings();
                } else {
                  if (!camPerm?.granted) requestCamPerm();
                  if (!micPerm?.granted) requestMicPerm();
                }
              }}
            >
              <Text style={styles.permBtnText}>
                {needsSettings ? "Open Settings" : "Allow Access"}
              </Text>
            </TouchableOpacity>
          </View>
        )}

        {/* Top bar */}
        <View style={styles.topBar} pointerEvents="box-none">
          <TouchableOpacity onPress={handleClose} style={styles.closeBtn}>
            <Ionicons name="close" size={26} color="#fff" />
          </TouchableOpacity>
          {recording && (
            <View style={styles.timerPill}>
              <View style={styles.recDot} />
              <Text style={styles.timerText}>0:{String(remaining).padStart(2, "0")}</Text>
            </View>
          )}
          <View style={{ width: 44 }} />
        </View>

        {canRecord && (
          <View style={styles.bottomBar} pointerEvents="box-none">
            <View style={styles.controlsRow}>
              <View style={{ width: 56 }} />
              <TouchableOpacity
                onPress={recording ? stopRecording : startRecording}
                disabled={!cameraReady}
                activeOpacity={0.85}
                style={[styles.recordOuter, !cameraReady && { opacity: 0.5 }]}
              >
                <View style={[styles.recordInner, recording && styles.recordInnerActive]} />
              </TouchableOpacity>
              <TouchableOpacity
                onPress={flip}
                disabled={recording}
                style={[styles.flipBtn, recording && { opacity: 0.4 }]}
              >
                <Ionicons name="camera-reverse" size={26} color="#fff" />
              </TouchableOpacity>
            </View>
            <Text style={styles.hint}>
              {recording
                ? "Tap stop when you're done"
                : `Tap to record (up to ${MAX_DURATION_SECONDS}s)`}
            </Text>
          </View>
        )}
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: "#000" },
  permLoading: { flex: 1, alignItems: "center", justifyContent: "center" },
  permDenied: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    padding: 40,
    gap: 16,
    backgroundColor: Colors.light.background,
  },
  permIcon: {
    width: 90,
    height: 90,
    borderRadius: 45,
    backgroundColor: Colors.light.surface,
    alignItems: "center",
    justifyContent: "center",
    marginBottom: 8,
  },
  permTitle: {
    fontSize: 20,
    fontFamily: "Inter_700Bold",
    color: Colors.light.text,
    textAlign: "center",
  },
  permText: {
    fontSize: 14,
    fontFamily: "Inter_400Regular",
    color: Colors.light.textSecondary,
    textAlign: "center",
    lineHeight: 21,
  },
  permBtn: {
    backgroundColor: Colors.primary,
    borderRadius: 14,
    paddingVertical: 14,
    paddingHorizontal: 36,
    marginTop: 8,
  },
  permBtnText: { fontSize: 16, fontFamily: "Inter_600SemiBold", color: "#fff" },
  topBar: {
    position: "absolute",
    top: 56,
    left: 20,
    right: 20,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  closeBtn: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: "rgba(0,0,0,0.5)",
    alignItems: "center",
    justifyContent: "center",
  },
  timerPill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    backgroundColor: "rgba(0,0,0,0.55)",
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 20,
  },
  recDot: {
    width: 10,
    height: 10,
    borderRadius: 5,
    backgroundColor: "#ff3b30",
  },
  timerText: {
    color: "#fff",
    fontSize: 15,
    fontFamily: "Inter_600SemiBold",
    fontVariant: ["tabular-nums"],
  },
  bottomBar: {
    position: "absolute",
    bottom: 56,
    left: 0,
    right: 0,
    alignItems: "center",
    gap: 16,
  },
  controlsRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    width: "80%",
  },
  recordOuter: {
    width: 84,
    height: 84,
    borderRadius: 42,
    borderWidth: 4,
    borderColor: "#fff",
    alignItems: "center",
    justifyContent: "center",
  },
  recordInner: {
    width: 64,
    height: 64,
    borderRadius: 32,
    backgroundColor: "#ff3b30",
  },
  recordInnerActive: {
    width: 30,
    height: 30,
    borderRadius: 6,
  },
  flipBtn: {
    width: 56,
    height: 56,
    borderRadius: 28,
    backgroundColor: "rgba(0,0,0,0.5)",
    alignItems: "center",
    justifyContent: "center",
  },
  hint: {
    color: "#fff",
    fontSize: 13,
    fontFamily: "Inter_500Medium",
    backgroundColor: "rgba(0,0,0,0.45)",
    paddingHorizontal: 14,
    paddingVertical: 6,
    borderRadius: 16,
    overflow: "hidden",
  },
});
