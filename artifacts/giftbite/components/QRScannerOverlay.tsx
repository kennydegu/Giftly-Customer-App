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

interface Props {
  visible: boolean;
  onClose: () => void;
  onScan: (code: string) => void;
}

const VIEWFINDER = 260;

export function QRScannerOverlay({ visible, onClose, onScan }: Props) {
  const [permission, requestPermission] = useCameraPermissions();
  const [scanned, setScanned] = useState(false);
  const scanLine = useRef(new Animated.Value(0)).current;
  const scanAnim = useRef<Animated.CompositeAnimation | null>(null);

  // Compute overlay dimensions in pixels — React Native does not support CSS calc()
  const { height: SCREEN_HEIGHT, width: SCREEN_WIDTH } = Dimensions.get("window");
  const VIEWFINDER_TOP = Math.round(SCREEN_HEIGHT * 0.25);
  const VIEWFINDER_SIDE = Math.round((SCREEN_WIDTH - VIEWFINDER) / 2);

  useEffect(() => {
    if (visible) {
      setScanned(false);
      if (!permission?.granted) {
        requestPermission();
      }
      startScanAnimation();
    } else {
      scanAnim.current?.stop();
    }
    return () => {
      scanAnim.current?.stop();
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

  const handleBarcodeScanned = ({ data }: { data: string }) => {
    if (scanned) return;
    setScanned(true);
    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    onScan(data);
    onClose();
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
        {/* Camera or permission states.
            permission === null means the hook hasn't resolved yet — show nothing
            to avoid flashing the denied UI before we know the actual state. */}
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

        {/* Dimmed overlay — 4 numeric regions, no CSS calc() */}
        {permission?.granted && (
          <>
            {/* Top dark strip */}
            <View
              style={[styles.overlayRegion, { top: 0, left: 0, right: 0, height: VIEWFINDER_TOP }]}
            />
            {/* Left strip alongside viewfinder */}
            <View
              style={[
                styles.overlayRegion,
                {
                  top: VIEWFINDER_TOP,
                  left: 0,
                  width: VIEWFINDER_SIDE,
                  height: VIEWFINDER,
                },
              ]}
            />
            {/* Right strip alongside viewfinder */}
            <View
              style={[
                styles.overlayRegion,
                {
                  top: VIEWFINDER_TOP,
                  right: 0,
                  width: VIEWFINDER_SIDE,
                  height: VIEWFINDER,
                },
              ]}
            />
            {/* Bottom dark strip */}
            <View
              style={[
                styles.overlayRegion,
                {
                  top: VIEWFINDER_TOP + VIEWFINDER,
                  left: 0,
                  right: 0,
                  bottom: 0,
                },
              ]}
            />

            {/* Viewfinder box — corner brackets + scan line */}
            <View
              style={[
                styles.viewfinder,
                { top: VIEWFINDER_TOP, left: VIEWFINDER_SIDE },
              ]}
            >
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

        {/* Chrome: close button + instructions */}
        <TouchableOpacity onPress={onClose} style={styles.closeBtn}>
          <Ionicons name="close" size={24} color="#fff" />
        </TouchableOpacity>

        {permission?.granted && (
          <View style={styles.instructions}>
            <Text style={styles.instructionText}>
              Point the camera at the customer's QR code
            </Text>
            {scanned && (
              <Text style={styles.scannedText}>✓ Code scanned!</Text>
            )}
          </View>
        )}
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
  instructions: {
    position: "absolute",
    bottom: 100,
    left: 20,
    right: 20,
    alignItems: "center",
    gap: 8,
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
  scannedText: {
    fontSize: 15,
    fontFamily: "Inter_700Bold",
    color: Colors.success,
    backgroundColor: "rgba(0,0,0,0.55)",
    paddingHorizontal: 20,
    paddingVertical: 8,
    borderRadius: 24,
    overflow: "hidden",
  },
});
