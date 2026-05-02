import React, { useState, useEffect, useRef } from "react";
import {
  View,
  Text,
  StyleSheet,
  Modal,
  TouchableOpacity,
  Platform,
  Animated,
  Easing,
  Linking,
  Dimensions,
} from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { CameraView, useCameraPermissions } from "expo-camera";
import { Colors } from "@/constants/colors";
import * as Haptics from "expo-haptics";

export interface ScanResult {
  success: boolean;
  message: string;
}

interface Props {
  visible: boolean;
  onClose: () => void;
  onScan: (code: string) => Promise<ScanResult>;
}

const VIEWFINDER = 260;
const TOAST_DURATION = 2000;

export function QRScannerOverlay({ visible, onClose, onScan }: Props) {
  const [permission, requestPermission] = useCameraPermissions();
  const [scanned, setScanned] = useState(false);
  const [processing, setProcessing] = useState(false);
  const [scanResult, setScanResult] = useState<ScanResult | null>(null);
  const toastOpacity = useRef(new Animated.Value(0)).current;
  const scanLine = useRef(new Animated.Value(0)).current;
  const scanAnim = useRef<Animated.CompositeAnimation | null>(null);
  const resetTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const { height: SCREEN_HEIGHT, width: SCREEN_WIDTH } = Dimensions.get("window");
  const VIEWFINDER_TOP = Math.round(SCREEN_HEIGHT * 0.25);
  const VIEWFINDER_SIDE = Math.round((SCREEN_WIDTH - VIEWFINDER) / 2);

  useEffect(() => {
    if (visible) {
      setScanned(false);
      setProcessing(false);
      setScanResult(null);
      toastOpacity.setValue(0);
      if (!permission?.granted) {
        requestPermission();
      }
      startScanAnimation();
    } else {
      scanAnim.current?.stop();
      if (resetTimer.current) clearTimeout(resetTimer.current);
    }
    return () => {
      scanAnim.current?.stop();
      if (resetTimer.current) clearTimeout(resetTimer.current);
    };
  }, [visible, permission?.granted]);

  const startScanAnimation = () => {
    scanLine.setValue(0);
    scanAnim.current = Animated.loop(
      Animated.sequence([
        Animated.timing(scanLine, {
          toValue: 1,
          duration: 1800,
          easing: Easing.inOut(Easing.ease),
          useNativeDriver: true,
        }),
        Animated.timing(scanLine, {
          toValue: 0,
          duration: 1800,
          easing: Easing.inOut(Easing.ease),
          useNativeDriver: true,
        }),
      ])
    );
    scanAnim.current.start();
  };

  const showToast = (result: ScanResult) => {
    setScanResult(result);
    toastOpacity.setValue(0);
    Animated.sequence([
      Animated.timing(toastOpacity, {
        toValue: 1,
        duration: 200,
        useNativeDriver: true,
      }),
      Animated.delay(TOAST_DURATION - 400),
      Animated.timing(toastOpacity, {
        toValue: 0,
        duration: 200,
        useNativeDriver: true,
      }),
    ]).start();
  };

  const resetForNextScan = () => {
    if (resetTimer.current) clearTimeout(resetTimer.current);
    resetTimer.current = setTimeout(() => {
      setScanned(false);
      setProcessing(false);
      setScanResult(null);
    }, TOAST_DURATION);
  };

  const handleBarcodeScanned = async ({ data }: { data: string }) => {
    if (scanned || processing) return;
    setScanned(true);
    setProcessing(true);

    try {
      const result = await onScan(data);
      if (result.success) {
        Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      } else {
        Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
      }
      showToast(result);
      resetForNextScan();
    } catch {
      const result: ScanResult = { success: false, message: "Something went wrong" };
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
      showToast(result);
      resetForNextScan();
    } finally {
      setProcessing(false);
    }
  };

  if (Platform.OS === "web") return null;

  return (
    <Modal
      visible={visible}
      animationType="slide"
      presentationStyle="fullScreen"
      statusBarTranslucent
      onRequestClose={onClose}
    >
      <View style={styles.container}>
        {permission === null ? null : permission.granted ? (
          <CameraView
            style={StyleSheet.absoluteFill}
            facing="back"
            barcodeScannerSettings={{ barcodeTypes: ["qr"] }}
            onBarcodeScanned={scanned ? undefined : handleBarcodeScanned}
          />
        ) : (
          <View style={styles.permDenied}>
            <View style={styles.permIcon}>
              <Ionicons name="camera-outline" size={44} color={Colors.light.textMuted} />
            </View>
            <Text style={styles.permTitle}>Camera Access Needed</Text>
            <Text style={styles.permText}>
              Allow Giftly to use the camera to scan gift QR codes.
            </Text>
            <TouchableOpacity
              style={styles.permBtn}
              onPress={() =>
                permission?.canAskAgain ? requestPermission() : Linking.openSettings()
              }
            >
              <Text style={styles.permBtnText}>
                {permission?.canAskAgain ? "Allow Camera" : "Open Settings"}
              </Text>
            </TouchableOpacity>
          </View>
        )}

        {/* Dimmed overlay — 4 numeric regions */}
        {permission?.granted && (
          <>
            <View
              style={[styles.overlayRegion, { top: 0, left: 0, right: 0, height: VIEWFINDER_TOP }]}
            />
            <View
              style={[
                styles.overlayRegion,
                { top: VIEWFINDER_TOP, left: 0, width: VIEWFINDER_SIDE, height: VIEWFINDER },
              ]}
            />
            <View
              style={[
                styles.overlayRegion,
                { top: VIEWFINDER_TOP, right: 0, width: VIEWFINDER_SIDE, height: VIEWFINDER },
              ]}
            />
            <View
              style={[
                styles.overlayRegion,
                { top: VIEWFINDER_TOP + VIEWFINDER, left: 0, right: 0, bottom: 0 },
              ]}
            />

            {/* Viewfinder box */}
            <View style={[styles.viewfinder, { top: VIEWFINDER_TOP, left: VIEWFINDER_SIDE }]}>
              <View style={[styles.corner, styles.cornerTL]} />
              <View style={[styles.corner, styles.cornerTR]} />
              <View style={[styles.corner, styles.cornerBL]} />
              <View style={[styles.corner, styles.cornerBR]} />

              <Animated.View
                style={[
                  styles.scanLine,
                  {
                    transform: [
                      {
                        translateY: scanLine.interpolate({
                          inputRange: [0, 1],
                          outputRange: [0, VIEWFINDER - 4],
                        }),
                      },
                    ],
                  },
                ]}
              />
            </View>
          </>
        )}

        {/* Processing spinner overlay on the viewfinder */}
        {processing && (
          <View
            style={[
              styles.processingOverlay,
              { top: VIEWFINDER_TOP, left: VIEWFINDER_SIDE },
            ]}
          >
            <Ionicons name="reload-circle" size={48} color="#fff" />
          </View>
        )}

        {/* Inline result toast */}
        {scanResult && (
          <Animated.View
            style={[
              styles.toast,
              scanResult.success ? styles.toastSuccess : styles.toastError,
              { opacity: toastOpacity },
            ]}
          >
            <Ionicons
              name={scanResult.success ? "checkmark-circle" : "close-circle"}
              size={22}
              color={scanResult.success ? Colors.success : Colors.error}
            />
            <Text
              style={[
                styles.toastText,
                { color: scanResult.success ? Colors.success : Colors.error },
              ]}
            >
              {scanResult.message}
            </Text>
          </Animated.View>
        )}

        {/* Instructions label */}
        {permission?.granted && !scanResult && !processing && (
          <View style={styles.instructions}>
            <Text style={styles.instructionText}>
              Point the camera at the customer's QR code
            </Text>
          </View>
        )}

        {/* Done button (primary exit) */}
        <TouchableOpacity onPress={onClose} style={styles.doneBtn}>
          <Text style={styles.doneBtnText}>Done</Text>
        </TouchableOpacity>

        {/* X close button (secondary, top-right) */}
        <TouchableOpacity onPress={onClose} style={styles.closeBtn}>
          <Ionicons name="close" size={24} color="#fff" />
        </TouchableOpacity>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: "#000",
  },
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
  permBtnText: {
    fontSize: 16,
    fontFamily: "Inter_600SemiBold",
    color: "#fff",
  },
  overlayRegion: {
    position: "absolute",
    backgroundColor: "rgba(0,0,0,0.6)",
  },
  viewfinder: {
    position: "absolute",
    width: VIEWFINDER,
    height: VIEWFINDER,
    overflow: "hidden",
  },
  corner: {
    position: "absolute",
    width: 28,
    height: 28,
    borderColor: Colors.primary,
    borderWidth: 3,
  },
  cornerTL: {
    top: 0,
    left: 0,
    borderRightWidth: 0,
    borderBottomWidth: 0,
    borderTopLeftRadius: 4,
  },
  cornerTR: {
    top: 0,
    right: 0,
    borderLeftWidth: 0,
    borderBottomWidth: 0,
    borderTopRightRadius: 4,
  },
  cornerBL: {
    bottom: 0,
    left: 0,
    borderRightWidth: 0,
    borderTopWidth: 0,
    borderBottomLeftRadius: 4,
  },
  cornerBR: {
    bottom: 0,
    right: 0,
    borderLeftWidth: 0,
    borderTopWidth: 0,
    borderBottomRightRadius: 4,
  },
  scanLine: {
    position: "absolute",
    left: 8,
    right: 8,
    height: 2,
    borderRadius: 1,
    backgroundColor: Colors.primary,
    shadowColor: Colors.primary,
    shadowOffset: { width: 0, height: 0 },
    shadowOpacity: 0.9,
    shadowRadius: 6,
    elevation: 4,
  },
  processingOverlay: {
    position: "absolute",
    width: VIEWFINDER,
    height: VIEWFINDER,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "rgba(0,0,0,0.45)",
  },
  toast: {
    position: "absolute",
    bottom: 160,
    left: 24,
    right: 24,
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    borderRadius: 16,
    paddingVertical: 14,
    paddingHorizontal: 18,
    borderWidth: 1.5,
  },
  toastSuccess: {
    backgroundColor: Colors.success + "18",
    borderColor: Colors.success + "55",
  },
  toastError: {
    backgroundColor: Colors.error + "18",
    borderColor: Colors.error + "55",
  },
  toastText: {
    flex: 1,
    fontSize: 15,
    fontFamily: "Inter_600SemiBold",
  },
  instructions: {
    position: "absolute",
    bottom: 160,
    left: 20,
    right: 20,
    alignItems: "center",
  },
  instructionText: {
    fontSize: 14,
    fontFamily: "Inter_500Medium",
    color: "#fff",
    textAlign: "center",
    backgroundColor: "rgba(0,0,0,0.55)",
    paddingHorizontal: 20,
    paddingVertical: 10,
    borderRadius: 24,
    overflow: "hidden",
  },
  doneBtn: {
    position: "absolute",
    bottom: 60,
    left: 40,
    right: 40,
    backgroundColor: "rgba(255,255,255,0.15)",
    borderWidth: 1.5,
    borderColor: "rgba(255,255,255,0.4)",
    borderRadius: 16,
    paddingVertical: 16,
    alignItems: "center",
  },
  doneBtnText: {
    fontSize: 17,
    fontFamily: "Inter_600SemiBold",
    color: "#fff",
  },
  closeBtn: {
    position: "absolute",
    top: 56,
    right: 20,
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: "rgba(0,0,0,0.5)",
    alignItems: "center",
    justifyContent: "center",
  },
});
