import React, { useState } from "react";
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  Platform,
  Alert,
  Image,
  ActivityIndicator,
  ActionSheetIOS,
} from "react-native";
import { router } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useBottomTabBarHeight } from "@react-navigation/bottom-tabs";
import { Ionicons } from "@expo/vector-icons";
import { Colors } from "@/constants/colors";
import { useApp } from "@/context/AppContext";
import * as Haptics from "expo-haptics";
import { pickAndUploadProfilePhoto, type PhotoSource } from "@/lib/profilePhotoUpload";

const API_BASE = process.env.EXPO_PUBLIC_DOMAIN
  ? `https://${process.env.EXPO_PUBLIC_DOMAIN}/api`
  : "/api";

function MenuItem({ icon, label, subtitle, onPress, danger = false }: {
  icon: string; label: string; subtitle?: string; onPress: () => void; danger?: boolean;
}) {
  return (
    <TouchableOpacity style={styles.menuItem} onPress={onPress} activeOpacity={0.8}>
      <View style={[styles.menuIconBg, danger && styles.menuIconBgDanger]}>
        <Ionicons name={icon as any} size={20} color={danger ? Colors.error : Colors.light.textSecondary} />
      </View>
      <View style={{ flex: 1 }}>
        <Text style={[styles.menuLabel, danger && { color: Colors.error }]}>{label}</Text>
        {subtitle && <Text style={styles.menuSubtitle}>{subtitle}</Text>}
      </View>
      <Ionicons name="chevron-forward" size={18} color={Colors.light.border} />
    </TouchableOpacity>
  );
}

export default function ProfileScreen() {
  const insets = useSafeAreaInsets();
  const tabBarHeight = useBottomTabBarHeight();
  const { user, token, logout, updateUser, apiPost } = useApp();
  const [uploading, setUploading] = useState(false);
  const [photoVersion, setPhotoVersion] = useState(0);
  const topPad = insets.top + (Platform.OS === "web" ? 67 : 0);

  const runUpload = async (source: PhotoSource) => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
    setUploading(true);
    try {
      const objectPath = await pickAndUploadProfilePhoto(apiPost, updateUser, source);
      if (objectPath) {
        // Cache-bust the <Image> so the new photo loads even when the
        // /users/me/photo URL is otherwise identical.
        setPhotoVersion((v) => v + 1);
        Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
      }
    } catch (e: any) {
      Alert.alert("Couldn't update photo", e?.message || "Please try again.");
    } finally {
      setUploading(false);
    }
  };

  const handlePickPhoto = () => {
    if (uploading) return;
    if (Platform.OS === "ios") {
      ActionSheetIOS.showActionSheetWithOptions(
        {
          options: ["Cancel", "Take Photo", "Choose from Library"],
          cancelButtonIndex: 0,
        },
        (idx) => {
          if (idx === 1) runUpload("camera");
          else if (idx === 2) runUpload("library");
        },
      );
    } else {
      Alert.alert("Profile Photo", undefined, [
        { text: "Take Photo", onPress: () => runUpload("camera") },
        { text: "Choose from Library", onPress: () => runUpload("library") },
        { text: "Cancel", style: "cancel" },
      ]);
    }
  };

  const photoUri =
    user?.profilePhoto && token
      ? `${API_BASE}/users/me/photo?token=${encodeURIComponent(token)}&v=${encodeURIComponent(
          user.profilePhoto,
        )}-${photoVersion}`
      : null;

  if (!user) {
    return (
      <View style={[styles.container, { paddingTop: topPad + 20 }]}>
        <View style={styles.signedOut}>
          <View style={styles.avatarLarge}>
            <Ionicons name="person" size={48} color={Colors.light.textMuted} />
          </View>
          <Text style={styles.signedOutTitle}>You're not signed in</Text>
          <Text style={styles.signedOutSubtitle}>Sign in to view your profile and gift history</Text>
          <TouchableOpacity style={styles.signInBtn} onPress={() => router.push("/(auth)/login")}>
            <Text style={styles.signInBtnText}>Sign In</Text>
          </TouchableOpacity>
        </View>
      </View>
    );
  }

  const handleLogout = () => {
    Alert.alert("Sign Out", "Are you sure you want to sign out?", [
      { text: "Cancel", style: "cancel" },
      {
        text: "Sign Out",
        style: "destructive",
        onPress: async () => {
          await logout();
          router.replace("/(auth)/login");
        },
      },
    ]);
  };

  return (
    <ScrollView
      style={styles.container}
      contentContainerStyle={{
        paddingBottom: tabBarHeight + (Platform.OS === "web" ? 34 : 24),
      }}
      showsVerticalScrollIndicator={false}
    >
      {/* Header */}
      <View style={[styles.header, { paddingTop: topPad + 24 }]}>
        <TouchableOpacity
          style={styles.avatarLarge}
          activeOpacity={0.85}
          onPress={handlePickPhoto}
          disabled={uploading}
          accessibilityLabel="Change profile photo"
          accessibilityRole="button"
        >
          {photoUri ? (
            <Image source={{ uri: photoUri }} style={styles.avatarImage} />
          ) : (
            <Ionicons name="person" size={36} color={Colors.primary} />
          )}
          {uploading && (
            <View style={styles.avatarOverlay}>
              <ActivityIndicator color="#fff" />
            </View>
          )}
          {!uploading && (
            <View style={styles.avatarBadge}>
              <Ionicons name="camera" size={14} color="#fff" />
            </View>
          )}
        </TouchableOpacity>
        <Text style={styles.userName}>{user.name || "Giftly User"}</Text>
        <Text style={styles.userPhone}>{user.phone}</Text>
        {user.email && <Text style={styles.userEmail}>{user.email}</Text>}
      </View>

      {/* Gift Balance */}
      {(user.giftBalance || 0) > 0 && (
        <View style={styles.balanceCard}>
          <View style={styles.balanceContent}>
            <Ionicons name="wallet-outline" size={24} color={Colors.primary} />
            <View>
              <Text style={styles.balanceLabel}>Gift Balance</Text>
              <Text style={styles.balanceAmount}>${(user.giftBalance || 0).toFixed(2)}</Text>
            </View>
          </View>
        </View>
      )}

      {/* You — preferences gift-givers can see */}
      <View style={styles.section}>
        <Text style={styles.sectionTitle}>You</Text>
        <View style={styles.sectionCard}>
          <MenuItem
            icon="person-circle-outline"
            label="Account Details"
            subtitle="Name, contact, location, dietary needs & allergies"
            onPress={() => router.push("/account-details")}
          />
          <View style={styles.divider} />
          <MenuItem
            icon="heart-outline"
            label="Favorite Restaurants"
            subtitle="Spots you love — gift-givers can see these"
            onPress={() => router.push("/favorites/restaurants")}
          />
          <View style={styles.divider} />
          <MenuItem
            icon="restaurant-outline"
            label="Favorite Items"
            subtitle="Dishes & drinks you'd love to receive"
            onPress={() => router.push("/favorites/items")}
          />
          <View style={styles.divider} />
          <MenuItem
            icon="lock-closed-outline"
            label="Privacy & Sharing"
            subtitle={user.favoritesVisible === false
              ? "Profile hidden from gift-givers"
              : "Choose what gift-givers can see"}
            onPress={() => router.push("/privacy-sharing")}
          />
        </View>
      </View>

      {/* Account */}
      <View style={styles.section}>
        <Text style={styles.sectionTitle}>Account</Text>
        <View style={styles.sectionCard}>
          <MenuItem
            icon="card-outline"
            label="Payment Methods"
            subtitle="Manage saved cards"
            onPress={() => router.push("/payment-methods")}
          />
          <View style={styles.divider} />
          <MenuItem
            icon="notifications-outline"
            label="Notifications"
            subtitle="Push & SMS preferences"
            onPress={() => router.push("/notifications")}
          />
          <View style={styles.divider} />
          <MenuItem
            icon="help-circle-outline"
            label="Help & Support"
            subtitle="FAQs, contact us, report a problem"
            onPress={() => router.push("/help-support")}
          />
        </View>
      </View>

      <View style={styles.section}>
        <View style={styles.sectionCard}>
          <MenuItem
            icon="log-out-outline"
            label="Sign Out"
            onPress={handleLogout}
            danger
          />
        </View>
      </View>

      <Text style={styles.version}>Giftly v1.0.0</Text>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: Colors.light.background },
  header: {
    alignItems: "center",
    paddingHorizontal: 24,
    paddingBottom: 32,
    borderBottomWidth: 1,
    borderBottomColor: Colors.light.border,
    marginBottom: 4,
  },
  avatarLarge: {
    width: 96,
    height: 96,
    borderRadius: 48,
    backgroundColor: Colors.light.surface,
    alignItems: "center",
    justifyContent: "center",
    marginBottom: 16,
    borderWidth: 2,
    borderColor: Colors.light.border,
    overflow: "hidden",
    position: "relative",
  },
  avatarImage: {
    width: "100%",
    height: "100%",
  },
  avatarOverlay: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: "rgba(0,0,0,0.35)",
    alignItems: "center",
    justifyContent: "center",
  },
  avatarBadge: {
    position: "absolute",
    right: 2,
    bottom: 2,
    width: 28,
    height: 28,
    borderRadius: 14,
    backgroundColor: Colors.primary,
    alignItems: "center",
    justifyContent: "center",
    borderWidth: 2,
    borderColor: "#fff",
  },
  userName: {
    fontSize: 24,
    fontFamily: "Inter_700Bold",
    color: Colors.light.text,
    marginBottom: 4,
  },
  userPhone: {
    fontSize: 15,
    fontFamily: "Inter_400Regular",
    color: Colors.light.textSecondary,
  },
  userEmail: {
    fontSize: 14,
    fontFamily: "Inter_400Regular",
    color: Colors.light.textMuted,
    marginTop: 2,
  },
  balanceCard: {
    margin: 20,
    borderRadius: 20,
    backgroundColor: Colors.light.surface,
    borderWidth: 1.5,
    borderColor: Colors.primary + "30",
    overflow: "hidden",
  },
  balanceContent: {
    flexDirection: "row",
    alignItems: "center",
    gap: 16,
    padding: 20,
  },
  balanceLabel: {
    fontSize: 13,
    fontFamily: "Inter_500Medium",
    color: Colors.light.textSecondary,
    marginBottom: 4,
  },
  balanceAmount: {
    fontSize: 28,
    fontFamily: "Inter_700Bold",
    color: Colors.primary,
  },
  section: { marginTop: 20, paddingHorizontal: 20 },
  sectionTitle: {
    fontSize: 13,
    fontFamily: "Inter_600SemiBold",
    color: Colors.light.textMuted,
    letterSpacing: 0.5,
    textTransform: "uppercase",
    marginBottom: 10,
    marginLeft: 4,
  },
  sectionCard: {
    backgroundColor: Colors.light.card,
    borderRadius: 20,
    borderWidth: 1,
    borderColor: Colors.light.border,
    overflow: "hidden",
  },
  menuItem: {
    flexDirection: "row",
    alignItems: "center",
    gap: 14,
    padding: 16,
  },
  menuIconBg: {
    width: 36,
    height: 36,
    borderRadius: 10,
    backgroundColor: Colors.light.surface,
    alignItems: "center",
    justifyContent: "center",
  },
  menuIconBgDanger: {
    backgroundColor: Colors.error + "15",
  },
  menuLabel: {
    fontSize: 16,
    fontFamily: "Inter_500Medium",
    color: Colors.light.text,
    marginBottom: 1,
  },
  menuSubtitle: {
    fontSize: 12,
    fontFamily: "Inter_400Regular",
    color: Colors.light.textMuted,
  },
  divider: {
    height: 1,
    backgroundColor: Colors.light.border,
    marginLeft: 66,
  },
  version: {
    textAlign: "center",
    fontSize: 12,
    fontFamily: "Inter_400Regular",
    color: Colors.light.textMuted,
    marginTop: 32,
    marginBottom: 8,
  },
  signedOut: {
    flex: 1,
    alignItems: "center",
    paddingHorizontal: 32,
    paddingTop: 60,
    gap: 12,
  },
  signedOutTitle: {
    fontSize: 22,
    fontFamily: "Inter_700Bold",
    color: Colors.light.text,
  },
  signedOutSubtitle: {
    fontSize: 15,
    fontFamily: "Inter_400Regular",
    color: Colors.light.textSecondary,
    textAlign: "center",
    lineHeight: 22,
  },
  signInBtn: {
    backgroundColor: Colors.primary,
    borderRadius: 16,
    paddingVertical: 14,
    paddingHorizontal: 40,
    marginTop: 16,
  },
  signInBtnText: {
    fontSize: 16,
    fontFamily: "Inter_600SemiBold",
    color: "#fff",
  },
});
