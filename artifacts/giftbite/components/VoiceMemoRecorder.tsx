import React, { useEffect, useRef, useState } from "react";
import { View, Text, StyleSheet, TouchableOpacity, ActivityIndicator, Alert, Platform } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import * as Haptics from "expo-haptics";
import {
  AudioModule,
  RecordingPresets,
  setAudioModeAsync,
  useAudioPlayer,
  useAudioRecorder,
  useAudioRecorderState,
} from "expo-audio";
import { Colors } from "@/constants/colors";

const MAX_SECONDS = 30;

export interface RecordedMemo {
  uri: string;
  durationSeconds: number;
}

interface Props {
  memo: RecordedMemo | null;
  onChange: (memo: RecordedMemo | null) => void;
  tint?: string;
  disabled?: boolean;
}

/**
 * Inline voice-memo control. Lets the sender record up to 30s of audio
 * (`expo-audio`), preview the playback, and discard. The parent owns the
 * `memo` state so it can include the local URI in the checkout payload —
 * the URI is uploaded to object storage right before the gift is created.
 *
 * Web platforms hide the recorder entirely (mic recording flows are
 * intentionally mobile-only for this feature).
 */
export function VoiceMemoRecorder({ memo, onChange, tint, disabled }: Props) {
  const accent = tint || Colors.primary;
  const isWeb = Platform.OS === "web";
  const recorder = useAudioRecorder(RecordingPresets.HIGH_QUALITY);
  const recState = useAudioRecorderState(recorder, 250);
  const player = useAudioPlayer(memo?.uri ? { uri: memo.uri } : null);
  const [busy, setBusy] = useState(false);
  const [permissionDenied, setPermissionDenied] = useState(false);
  const stoppedAutoRef = useRef(false);

  const recordedSeconds = Math.floor(((recState.durationMillis || 0) as number) / 1000);

  // Auto-stop at the cap so the sender can't record past 30s.
  useEffect(() => {
    if (recState.isRecording && recordedSeconds >= MAX_SECONDS && !stoppedAutoRef.current) {
      stoppedAutoRef.current = true;
      void stopRecording();
    }
    if (!recState.isRecording) {
      stoppedAutoRef.current = false;
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [recState.isRecording, recordedSeconds]);

  const startRecording = async () => {
    if (isWeb || disabled) return;
    setBusy(true);
    try {
      const status = await AudioModule.requestRecordingPermissionsAsync();
      if (!status.granted) {
        setPermissionDenied(true);
        Alert.alert(
          "Microphone needed",
          "Please allow microphone access to record a voice memo.",
        );
        return;
      }
      await setAudioModeAsync({
        allowsRecording: true,
        playsInSilentMode: true,
      });
      await recorder.prepareToRecordAsync();
      recorder.record();
      Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
    } catch (e) {
      Alert.alert("Recording failed", e instanceof Error ? e.message : "Please try again.");
    } finally {
      setBusy(false);
    }
  };

  const stopRecording = async () => {
    setBusy(true);
    try {
      await recorder.stop();
      const uri = recorder.uri;
      const seconds = Math.min(MAX_SECONDS, Math.max(1, recordedSeconds));
      if (uri) {
        onChange({ uri, durationSeconds: seconds });
        Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      }
    } catch (e) {
      // Swallow — most stop errors are benign once we already have the file.
    } finally {
      setBusy(false);
    }
  };

  const togglePlayback = () => {
    if (!memo) return;
    if (player.playing) {
      player.pause();
    } else {
      // Restart from the beginning if we're at the end.
      const cur = player.currentTime ?? 0;
      const dur = player.duration ?? 0;
      if (dur > 0 && cur >= dur - 0.1) {
        player.seekTo(0);
      }
      player.play();
    }
  };

  const discard = () => {
    if (player.playing) player.pause();
    onChange(null);
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
  };

  if (isWeb) {
    return (
      <View style={[styles.webStub, { borderColor: accent + "40" }]}> 
        <Ionicons name="mic-outline" size={18} color={accent} />
        <Text style={styles.webStubText}>
          Voice memos record on the iPhone & Android app.
        </Text>
      </View>
    );
  }

  // Recorded state — show pill with playback + delete.
  if (memo) {
    const playing = player.playing;
    return (
      <View style={[styles.pill, { borderColor: accent + "55", backgroundColor: accent + "10" }]}>
        <TouchableOpacity
          onPress={togglePlayback}
          style={[styles.iconBtn, { backgroundColor: accent }]}
          activeOpacity={0.85}
        >
          <Ionicons name={playing ? "pause" : "play"} size={18} color="#fff" />
        </TouchableOpacity>
        <View style={{ flex: 1 }}>
          <Text style={[styles.pillTitle, { color: accent }]}>Voice memo attached</Text>
          <Text style={styles.pillSub}>
            {memo.durationSeconds}s · tap to {playing ? "pause" : "preview"}
          </Text>
        </View>
        <TouchableOpacity onPress={discard} hitSlop={12} style={styles.discardBtn}>
          <Ionicons name="trash-outline" size={18} color={Colors.error} />
        </TouchableOpacity>
      </View>
    );
  }

  // Recording state.
  if (recState.isRecording) {
    return (
      <View style={[styles.pill, { borderColor: Colors.error + "55", backgroundColor: Colors.error + "10" }]}>
        <View style={[styles.iconBtn, { backgroundColor: Colors.error }]}>
          <View style={styles.recordDot} />
        </View>
        <View style={{ flex: 1 }}>
          <Text style={[styles.pillTitle, { color: Colors.error }]}>Recording…</Text>
          <Text style={styles.pillSub}>
            {recordedSeconds}s / {MAX_SECONDS}s
          </Text>
        </View>
        <TouchableOpacity
          onPress={stopRecording}
          disabled={busy}
          style={[styles.stopBtn, { backgroundColor: Colors.error }]}
          activeOpacity={0.85}
        >
          {busy ? (
            <ActivityIndicator size="small" color="#fff" />
          ) : (
            <>
              <Ionicons name="stop" size={14} color="#fff" />
              <Text style={styles.stopBtnText}>Stop</Text>
            </>
          )}
        </TouchableOpacity>
      </View>
    );
  }

  // Idle state — record button.
  return (
    <View>
      <TouchableOpacity
        style={[styles.recordBtn, { borderColor: accent + "55" }]}
        onPress={startRecording}
        disabled={busy || disabled}
        activeOpacity={0.85}
      >
        <View style={[styles.iconBtn, { backgroundColor: accent }]}>
          <Ionicons name="mic" size={18} color="#fff" />
        </View>
        <View style={{ flex: 1 }}>
          <Text style={[styles.recordTitle, { color: accent }]}>Add a voice memo</Text>
          <Text style={styles.recordSub}>Up to {MAX_SECONDS} seconds</Text>
        </View>
        {busy ? (
          <ActivityIndicator size="small" color={accent} />
        ) : (
          <Ionicons name="chevron-forward" size={18} color={accent} />
        )}
      </TouchableOpacity>
      {permissionDenied && (
        <Text style={styles.permissionHint}>
          Microphone access was denied. Enable it in Settings to record a memo.
        </Text>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  recordBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    padding: 12,
    borderRadius: 14,
    borderWidth: 1.5,
    borderStyle: "dashed",
    backgroundColor: "#fff",
  },
  recordTitle: { fontSize: 15, fontFamily: "Inter_700Bold" },
  recordSub: { fontSize: 12, fontFamily: "Inter_400Regular", color: Colors.light.textMuted, marginTop: 2 },
  pill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    padding: 12,
    borderRadius: 14,
    borderWidth: 1,
  },
  iconBtn: {
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: "center",
    justifyContent: "center",
  },
  pillTitle: { fontSize: 14, fontFamily: "Inter_700Bold" },
  pillSub: { fontSize: 12, fontFamily: "Inter_400Regular", color: Colors.light.textMuted, marginTop: 2 },
  discardBtn: {
    width: 36,
    height: 36,
    alignItems: "center",
    justifyContent: "center",
  },
  recordDot: {
    width: 12,
    height: 12,
    borderRadius: 6,
    backgroundColor: "#fff",
  },
  stopBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 10,
  },
  stopBtnText: { fontSize: 13, fontFamily: "Inter_700Bold", color: "#fff" },
  webStub: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    padding: 12,
    borderRadius: 12,
    borderWidth: 1,
    backgroundColor: "#fff",
  },
  webStubText: { flex: 1, fontSize: 13, fontFamily: "Inter_500Medium", color: Colors.light.textSecondary },
  permissionHint: {
    marginTop: 8,
    fontSize: 12,
    fontFamily: "Inter_400Regular",
    color: Colors.error,
  },
});
