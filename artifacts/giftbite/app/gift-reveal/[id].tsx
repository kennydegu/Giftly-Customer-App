import React, { useState, useEffect, useCallback, useMemo, useRef } from "react";
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  ActivityIndicator,
  Platform,
  TextInput,
  Modal,
  Image,
  Alert,
  KeyboardAvoidingView,
  Dimensions,
} from "react-native";
import { router, useLocalSearchParams } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Ionicons } from "@expo/vector-icons";
import QRCode from "react-native-qrcode-svg";
import * as ImagePicker from "expo-image-picker";
import { useVideoPlayer, VideoView } from "expo-video";
import {
  useAudioPlayer,
  useAudioPlayerStatus,
  setAudioModeAsync,
} from "expo-audio";
import Animated, {
  useSharedValue,
  useAnimatedStyle,
  withTiming,
  Easing,
  interpolate,
} from "react-native-reanimated";
import { Colors } from "@/constants/colors";
import { useApp } from "@/context/AppContext";
import * as Haptics from "expo-haptics";
import { CoverArtCard } from "@/components/CoverArtCard";
import { HandwrittenMessageInput } from "@/components/HandwrittenMessageInput";
import { ThankYouVideoRecorder } from "@/components/ThankYouVideoRecorder";
import { getCoverArtTheme, themeIdForOccasion } from "@/lib/coverArtThemes";

const DEFAULT_THANK_YOU = "Thank you so much! That meal was incredible 😊";
const API_BASE = process.env.EXPO_PUBLIC_DOMAIN
  ? `https://${process.env.EXPO_PUBLIC_DOMAIN}/api`
  : "/api";

export default function GiftRevealScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const insets = useSafeAreaInsets();
  const { apiGet, apiPost, user, token } = useApp() as any;
  const [gift, setGift] = useState<any>(null);
  const [qrData, setQrData] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [showQr, setShowQr] = useState(false);
  const [thankSheetOpen, setThankSheetOpen] = useState(false);
  const [thankPlaybackOpen, setThankPlaybackOpen] = useState(false);

  const loadGift = useCallback(async () => {
    try {
      const [giftData, qrResp] = await Promise.all([
        apiGet(`/gifts/${id}`),
        apiGet(`/gifts/${id}/qr`).catch(() => null),
      ]);
      setGift(giftData.gift);
      setQrData(qrResp);
    } catch (e) {
      console.error(e);
    } finally {
      setLoading(false);
    }
  }, [apiGet, id]);

  useEffect(() => {
    if (id) loadGift();
  }, [id, loadGift]);

  // Auto-prompt the recipient to send a thank-you the moment we render a
  // freshly-redeemed gift with no thank-you on it yet.
  useEffect(() => {
    if (!gift || !user) return;
    const isRecipient =
      gift.recipientId === user.id || gift.recipientPhone === user.phone;
    if (
      isRecipient &&
      gift.status === "redeemed" &&
      !gift.thankYouSentAt &&
      !thankSheetOpen
    ) {
      setThankSheetOpen(true);
    }
  }, [gift, user]); // eslint-disable-line react-hooks/exhaustive-deps

  const topPad = insets.top + (Platform.OS === "web" ? 67 : 0);

  const handleRevealQr = () => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Heavy);
    setShowQr(true);
  };

  if (loading) {
    return (
      <View style={styles.loading}>
        <ActivityIndicator size="large" color={Colors.primary} />
      </View>
    );
  }

  if (!gift) {
    return (
      <View style={styles.loading}>
        <Text style={{ color: Colors.light.textMuted }}>Gift not found</Text>
        <TouchableOpacity onPress={() => router.back()} style={{ marginTop: 16 }}>
          <Text style={{ color: Colors.primary }}>Go back</Text>
        </TouchableOpacity>
      </View>
    );
  }

  const isRedeemed = gift.status === "redeemed";
  const isExpired = gift.status === "expired";
  const isScheduled = gift.status === "scheduled";
  const isRefunded = gift.status === "refunded";
  const isSender = user && gift.senderId === user.id;
  const isRecipient =
    user && (gift.recipientId === user.id || gift.recipientPhone === user.phone);
  const hasThankYou = !!gift.thankYouSentAt;
  const canSendThankYou = isRecipient && isRedeemed && !hasThankYou;
  const canCancelScheduled = isSender && isScheduled;

  const handleCancelScheduled = () => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
    Alert.alert(
      "Cancel scheduled gift?",
      `We'll refund $${Number(gift.totalAmount).toFixed(2)} to your original payment method. The recipient won't be notified.`,
      [
        { text: "Keep gift", style: "cancel" },
        {
          text: "Cancel & refund",
          style: "destructive",
          onPress: async () => {
            try {
              await apiPost(`/gifts/${id}/cancel`, {});
              Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
              await loadGift();
            } catch (e: any) {
              Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
              Alert.alert("Couldn't cancel gift", e?.message || "Please try again.");
            }
          },
        },
      ],
    );
  };

  const scheduledLabel = (() => {
    if (!gift.scheduledFor) return null;
    const d = new Date(gift.scheduledFor);
    if (isNaN(d.getTime())) return null;
    return d.toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric" });
  })();

  return (
    <View style={styles.container}>
      <ScrollView showsVerticalScrollIndicator={false}>
        <View style={[styles.header, { paddingTop: topPad + 16 }]}>
          <TouchableOpacity onPress={() => router.back()} style={styles.backBtn}>
            <Ionicons name="arrow-back" size={24} color={Colors.light.text} />
          </TouchableOpacity>
          <Text style={styles.headerTitle}>Your Gift</Text>
        </View>

        {/* Status banner */}
        {isRedeemed && (
          <View style={[styles.statusBanner, { backgroundColor: Colors.success + "20" }]}>
            <Ionicons name="checkmark-circle" size={20} color={Colors.success} />
            <Text style={[styles.statusText, { color: Colors.success }]}>Gift Redeemed</Text>
          </View>
        )}
        {isExpired && (
          <View style={[styles.statusBanner, { backgroundColor: Colors.light.textMuted + "20" }]}>
            <Ionicons name="time-outline" size={20} color={Colors.light.textMuted} />
            <Text style={[styles.statusText, { color: Colors.light.textMuted }]}>Gift Expired</Text>
          </View>
        )}
        {isScheduled && (
          <View style={[styles.statusBanner, { backgroundColor: Colors.primary + "18" }]}>
            <Ionicons name="calendar-outline" size={20} color={Colors.primary} />
            <Text style={[styles.statusText, { color: Colors.primary }]}>
              {scheduledLabel ? `Scheduled for ${scheduledLabel}` : "Scheduled"}
            </Text>
          </View>
        )}
        {isRefunded && (
          <View style={[styles.statusBanner, { backgroundColor: Colors.light.textMuted + "20" }]}>
            <Ionicons name="close-circle-outline" size={20} color={Colors.light.textMuted} />
            <Text style={[styles.statusText, { color: Colors.light.textMuted }]}>
              Cancelled & refunded
            </Text>
          </View>
        )}

        {/* Cover art reveal — full-bleed wrap that flips open to expose the
            handwritten note. Recipients tap to "open" once, then the note
            and (auto-playing) voice memo are revealed. */}
        <CoverArtReveal gift={gift} token={token} isRecipient={!!isRecipient} />

        {/* Gift items + restaurant */}
        <View style={styles.giftCard}>
          <View style={styles.giftDetails}>
            <Text style={styles.restaurantName}>{gift.restaurantName}</Text>
            {gift.occasion && (
              <View style={styles.occasionBadge}>
                <Text style={styles.occasionText}>{gift.occasion}</Text>
              </View>
            )}
            <View style={styles.itemsList}>
              {gift.items?.map((item: any, i: number) => (
                <View key={i} style={styles.itemRow}>
                  <Ionicons name="restaurant-outline" size={14} color={Colors.light.textMuted} />
                  <Text style={styles.itemText}>
                    {item.name}{item.quantity > 1 ? ` ×${item.quantity}` : ""}
                  </Text>
                  <Text style={styles.itemPrice}>${(item.price * item.quantity).toFixed(2)}</Text>
                </View>
              ))}
            </View>
          </View>
        </View>

        {/* QR Code section */}
        {!isRedeemed && !isExpired && isRecipient && (
          <View style={styles.qrSection}>
            <Text style={styles.qrTitle}>Redeem at Restaurant</Text>
            <Text style={styles.qrSubtitle}>
              Show this QR code to staff at {gift.restaurantName} to redeem your gift
            </Text>

            {!showQr ? (
              <TouchableOpacity style={styles.revealBtn} onPress={handleRevealQr} activeOpacity={0.9}>
                <Ionicons name="qr-code" size={24} color="#fff" />
                <Text style={styles.revealBtnText}>Reveal QR Code</Text>
              </TouchableOpacity>
            ) : (
              <View style={styles.qrContainer}>
                {qrData?.qrCode ? (
                  <View style={styles.qrWrapper}>
                    <QRCode
                      value={qrData.qrCode}
                      size={220}
                      color={Colors.light.text}
                      backgroundColor="#fff"
                    />
                    <Text style={styles.qrNote}>
                      Gift valid until {new Date(gift.expiresAt).toLocaleDateString()}
                    </Text>
                  </View>
                ) : (
                  <View style={styles.qrPlaceholder}>
                    <Ionicons name="qr-code-outline" size={80} color={Colors.light.border} />
                    <Text style={styles.qrPlaceholderText}>QR code unavailable</Text>
                  </View>
                )}
              </View>
            )}
          </View>
        )}

        {/* Cancel CTA — sender of a still-scheduled birthday gift. Refunds
            the Stripe charge and prevents the worker from delivering. */}
        {canCancelScheduled && (
          <View style={styles.cancelSection}>
            <TouchableOpacity
              style={styles.cancelBtn}
              onPress={handleCancelScheduled}
              activeOpacity={0.85}
            >
              <Ionicons name="close-circle-outline" size={20} color="#fff" />
              <Text style={styles.cancelBtnText}>Cancel scheduled gift</Text>
            </TouchableOpacity>
            <Text style={styles.cancelSub}>
              We'll refund ${Number(gift.totalAmount).toFixed(2)} to your original
              payment method. The recipient won't be notified.
            </Text>
          </View>
        )}

        {/* Thank-you CTA — recipient, redeemed, no thank-you sent yet. */}
        {canSendThankYou && (
          <View style={styles.thankCtaSection}>
            <TouchableOpacity
              style={styles.thankCtaBtn}
              onPress={() => {
                Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
                setThankSheetOpen(true);
              }}
              activeOpacity={0.9}
            >
              <Ionicons name="heart" size={20} color="#fff" />
              <Text style={styles.thankCtaText}>Send a thank-you</Text>
            </TouchableOpacity>
            <Text style={styles.thankCtaSub}>
              Let {gift.senderName || "them"} know you enjoyed it
            </Text>
          </View>
        )}

        {/* Thank-you received badge — visible to both parties once sent. */}
        {hasThankYou && (
          <View style={styles.thankReceivedSection}>
            <TouchableOpacity
              style={styles.thankReceivedCard}
              onPress={() => {
                Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
                setThankPlaybackOpen(true);
              }}
              activeOpacity={0.9}
            >
              <View style={styles.thankBadgeIcon}>
                <Text style={{ fontSize: 22 }}>💌</Text>
              </View>
              <View style={{ flex: 1 }}>
                <Text style={styles.thankReceivedTitle}>
                  {isSender ? "Thank-you received" : "Thank-you sent"}
                </Text>
                <Text style={styles.thankReceivedSub} numberOfLines={1}>
                  {gift.thankYouMediaType === "video"
                    ? "Tap to play video"
                    : gift.thankYouMediaType === "photo"
                      ? "Tap to view photo"
                      : gift.thankYouText || "Tap to view"}
                </Text>
              </View>
              <Ionicons name="chevron-forward" size={20} color={Colors.primary} />
            </TouchableOpacity>
          </View>
        )}

        <View style={{ height: insets.bottom + 24 }} />
      </ScrollView>

      <ThankYouSheet
        visible={thankSheetOpen}
        onClose={() => setThankSheetOpen(false)}
        giftId={String(id)}
        token={token}
        apiPost={apiPost}
        onSent={async () => {
          setThankSheetOpen(false);
          await loadGift();
        }}
      />

      <ThankYouPlayback
        visible={thankPlaybackOpen}
        onClose={() => setThankPlaybackOpen(false)}
        gift={gift}
        token={token}
      />
    </View>
  );
}

// ----------- Cover-art reveal + voice memo -----------

/**
 * Renders the gift's themed cover art as a full-bleed envelope. On first
 * mount it animates in (fade + slide) and shows a "Tap to open" prompt; on
 * tap it flips/scales away to expose the handwritten note. If the gift
 * carries a voice memo, it auto-plays once the cover opens (with a mute
 * toggle the recipient can use to silence it).
 *
 * Falls back gracefully when there is no message + no memo + no theme set
 * (renders nothing) so older gifts don't show an empty envelope.
 */
function CoverArtReveal({
  gift,
  token,
  isRecipient,
}: {
  gift: any;
  token: string | null;
  isRecipient: boolean;
}) {
  const theme = useMemo(
    () => getCoverArtTheme(gift?.coverArtTheme || themeIdForOccasion(gift?.occasion)),
    [gift?.coverArtTheme, gift?.occasion],
  );
  const screenWidth = Dimensions.get("window").width;
  const cardWidth = Math.min(screenWidth - 40, 360);
  const cardHeight = Math.round(cardWidth * 1.25);

  // Recipients see the wrap closed by default and tap to open. Senders (or
  // anyone viewing their own outgoing gift) see it pre-opened — they wrote
  // it, so the reveal moment isn't for them.
  const [opened, setOpened] = useState(!isRecipient);
  const [muted, setMuted] = useState(false);

  // Reanimated shared values driving the open animation.
  const flip = useSharedValue(opened ? 1 : 0);
  const enter = useSharedValue(0);
  useEffect(() => {
    enter.value = withTiming(1, { duration: 480, easing: Easing.out(Easing.cubic) });
    if (opened) flip.value = 1;
  }, []); // eslint-disable-line

  const open = () => {
    if (opened) return;
    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    flip.value = withTiming(1, { duration: 720, easing: Easing.inOut(Easing.cubic) });
    setTimeout(() => setOpened(true), 380);
  };

  const coverStyle = useAnimatedStyle(() => ({
    opacity: interpolate(enter.value, [0, 1], [0, 1]) *
      interpolate(flip.value, [0, 0.55, 1], [1, 1, 0]),
    transform: [
      { perspective: 1000 },
      { translateY: interpolate(enter.value, [0, 1], [24, 0]) },
      { rotateY: `${interpolate(flip.value, [0, 1], [0, -110])}deg` },
      { scale: interpolate(flip.value, [0, 1], [1, 0.92]) },
    ],
  }));

  const noteStyle = useAnimatedStyle(() => ({
    opacity: interpolate(flip.value, [0, 0.6, 1], [0, 0, 1]),
    transform: [{ translateY: interpolate(flip.value, [0, 1], [16, 0]) }],
  }));

  // Voice memo playback. expo-audio's `useAudioPlayer` accepts a remote
  // URL — we point it at the auth-protected /voice-memo endpoint with a
  // query token so the recipient can stream without extra headers.
  const memoUrl = useMemo(() => {
    if (!gift?.voiceMemoUrl) return null;
    return `${API_BASE}/gifts/${gift.id}/voice-memo${
      token ? `?token=${encodeURIComponent(token)}` : ""
    }`;
  }, [gift?.voiceMemoUrl, gift?.id, token]);

  const player = useAudioPlayer(memoUrl ? { uri: memoUrl } : null);
  const status = useAudioPlayerStatus(player);
  const autoplayedRef = useRef(false);

  useEffect(() => {
    setAudioModeAsync({ playsInSilentMode: true }).catch(() => {});
  }, []);

  // Auto-play the memo the first time the cover opens. After that the user
  // controls playback via the play/pause button.
  useEffect(() => {
    if (!opened || !memoUrl || autoplayedRef.current) return;
    autoplayedRef.current = true;
    try {
      player.volume = muted ? 0 : 1;
      player.play();
    } catch {
      /* noop */
    }
  }, [opened, memoUrl]); // eslint-disable-line

  useEffect(() => {
    try {
      player.volume = muted ? 0 : 1;
    } catch {
      /* noop */
    }
  }, [muted]); // eslint-disable-line

  const togglePlay = () => {
    if (!memoUrl) return;
    if (status.playing) {
      player.pause();
    } else {
      const cur = status.currentTime ?? 0;
      const dur = status.duration ?? 0;
      if (dur > 0 && cur >= dur - 0.1) {
        player.seekTo(0);
      }
      player.play();
    }
  };

  const hasAnything =
    !!gift?.coverArtTheme || !!gift?.message || !!gift?.voiceMemoUrl || !!gift?.senderName;
  if (!hasAnything) return null;

  const memoSeconds = gift?.voiceMemoSeconds || 0;
  const elapsed = Math.min(memoSeconds, Math.floor(status.currentTime || 0));

  return (
    <View style={revealStyles.wrap}>
      {/* The cover */}
      {!opened && (
        <TouchableOpacity activeOpacity={0.9} onPress={open}>
          <Animated.View style={[{ width: cardWidth, height: cardHeight }, coverStyle]}>
            <CoverArtCard
              theme={theme}
              width={cardWidth}
              height={cardHeight}
              showLabel
              recipientName={gift.recipientName}
              occasion={gift.occasion}
            />
            <View style={revealStyles.tapHint}>
              <Ionicons name="hand-left" size={14} color="#fff" />
              <Text style={revealStyles.tapHintText}>Tap to open</Text>
            </View>
          </Animated.View>
        </TouchableOpacity>
      )}

      {/* The note + voice memo */}
      {opened && (
        <Animated.View style={[revealStyles.noteWrap, noteStyle, { width: cardWidth }]}>
          {gift.senderName && (
            <Text style={[revealStyles.fromText, { color: theme.accent }]}>
              A gift from {gift.senderName}
            </Text>
          )}

          <HandwrittenMessageInput
            value={gift.message || ""}
            onChangeText={() => {}}
            theme={theme}
            recipientName={gift.recipientName}
            senderName={gift.senderName}
            placeholder="(no message)"
            editable={false}
          />

          {memoUrl && (
            <VoiceMemoPlayback
              theme={theme}
              status={status}
              player={player}
              memoSeconds={memoSeconds}
              elapsed={elapsed}
              onTogglePlay={togglePlay}
              muted={muted}
              onToggleMute={() => setMuted((m) => !m)}
              senderName={gift.senderName}
              autoplayed={autoplayedRef.current}
            />
          )}
        </Animated.View>
      )}
    </View>
  );
}

/**
 * Voice memo card with play/pause, mute toggle, and a tap-to-seek scrubber.
 * The scrubber is a layout-driven progress bar — tapping or dragging on it
 * seeks to that position via `player.seekTo`. Avoids pulling in a heavier
 * slider library and works on web + native.
 */
function VoiceMemoPlayback({
  theme,
  status,
  player,
  memoSeconds,
  elapsed,
  onTogglePlay,
  muted,
  onToggleMute,
  senderName,
  autoplayed,
}: {
  theme: ReturnType<typeof getCoverArtTheme>;
  status: { playing: boolean; currentTime?: number; duration?: number };
  player: { seekTo: (s: number) => void };
  memoSeconds: number;
  elapsed: number;
  onTogglePlay: () => void;
  muted: boolean;
  onToggleMute: () => void;
  senderName?: string | null;
  autoplayed: boolean;
}) {
  const [barWidth, setBarWidth] = useState(0);
  const duration = Math.max(
    status.duration && Number.isFinite(status.duration) ? status.duration : 0,
    memoSeconds || 0,
  );
  const cur = Math.max(0, Math.min(duration || 0, status.currentTime || 0));
  const progress = duration > 0 ? cur / duration : 0;

  const seekFromX = (x: number) => {
    if (!duration || barWidth <= 0) return;
    const clamped = Math.max(0, Math.min(barWidth, x));
    const target = (clamped / barWidth) * duration;
    try {
      player.seekTo(target);
      Haptics.selectionAsync();
    } catch {
      /* noop */
    }
  };

  const fmt = (s: number) => {
    const total = Math.max(0, Math.round(s));
    const m = Math.floor(total / 60);
    const sec = total % 60;
    return `${m}:${sec.toString().padStart(2, "0")}`;
  };

  return (
    <View
      style={[
        revealStyles.memoCard,
        { borderColor: theme.accent + "55", backgroundColor: theme.paper },
      ]}
    >
      <View style={revealStyles.memoTopRow}>
        <TouchableOpacity
          onPress={onTogglePlay}
          style={[revealStyles.memoPlay, { backgroundColor: theme.accent }]}
          activeOpacity={0.85}
        >
          <Ionicons name={status.playing ? "pause" : "play"} size={20} color="#fff" />
        </TouchableOpacity>
        <View style={{ flex: 1 }}>
          <Text style={[revealStyles.memoTitle, { color: theme.ink }]}>
            Voice memo from {senderName || "the sender"}
          </Text>
          <Text style={revealStyles.memoSub}>
            {status.playing
              ? `Playing · ${elapsed}s${memoSeconds ? ` / ${memoSeconds}s` : ""}`
              : memoSeconds
                ? `${memoSeconds}s · tap to ${autoplayed ? "replay" : "play"}`
                : "Tap to play"}
          </Text>
        </View>
        <TouchableOpacity onPress={onToggleMute} style={revealStyles.memoMute} hitSlop={10}>
          <Ionicons
            name={muted ? "volume-mute" : "volume-high"}
            size={20}
            color={theme.accent}
          />
        </TouchableOpacity>
      </View>

      {/* Tap-to-seek scrubber. Captures bar width via onLayout, then maps
          touch x → playback position. Drag-to-scrub also works because the
          underlying View receives move events (responder system). */}
      <View
        style={revealStyles.scrubRow}
        onStartShouldSetResponder={() => true}
        onMoveShouldSetResponder={() => true}
        onResponderGrant={(e) => seekFromX(e.nativeEvent.locationX)}
        onResponderMove={(e) => seekFromX(e.nativeEvent.locationX)}
        onLayout={(e) => setBarWidth(e.nativeEvent.layout.width)}
      >
        <View style={[revealStyles.scrubTrack, { backgroundColor: theme.accent + "22" }]}>
          <View
            style={[
              revealStyles.scrubFill,
              {
                width: `${Math.round(progress * 100)}%`,
                backgroundColor: theme.accent,
              },
            ]}
          />
          {duration > 0 && (
            <View
              style={[
                revealStyles.scrubKnob,
                {
                  left: `${Math.round(progress * 100)}%`,
                  backgroundColor: theme.accent,
                },
              ]}
            />
          )}
        </View>
      </View>

      <View style={revealStyles.scrubLabels}>
        <Text style={[revealStyles.scrubLabel, { color: theme.ink }]}>{fmt(cur)}</Text>
        <Text style={[revealStyles.scrubLabel, { color: theme.ink + "99" }]}>
          {fmt(duration)}
        </Text>
      </View>
    </View>
  );
}

const revealStyles = StyleSheet.create({
  wrap: {
    alignItems: "center",
    paddingHorizontal: 20,
    paddingTop: 8,
    paddingBottom: 20,
  },
  tapHint: {
    position: "absolute",
    bottom: 16,
    alignSelf: "center",
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    paddingHorizontal: 14,
    paddingVertical: 7,
    borderRadius: 999,
    backgroundColor: "rgba(0,0,0,0.42)",
  },
  tapHintText: {
    color: "#fff",
    fontSize: 12,
    fontFamily: "Inter_600SemiBold",
    letterSpacing: 0.4,
  },
  noteWrap: {
    gap: 14,
    alignItems: "stretch",
  },
  fromText: {
    fontSize: 18,
    fontFamily: "Caveat_700Bold",
    textAlign: "center",
  },
  memoCard: {
    padding: 14,
    borderRadius: 16,
    borderWidth: 1.5,
    gap: 10,
  },
  memoTopRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
  },
  scrubRow: {
    paddingVertical: 8,
  },
  scrubTrack: {
    height: 6,
    borderRadius: 3,
    position: "relative",
  },
  scrubFill: {
    height: 6,
    borderRadius: 3,
  },
  scrubKnob: {
    position: "absolute",
    top: -5,
    width: 16,
    height: 16,
    borderRadius: 8,
    marginLeft: -8,
    shadowColor: "#000",
    shadowOpacity: 0.18,
    shadowOffset: { width: 0, height: 1 },
    shadowRadius: 2,
    elevation: 2,
  },
  scrubLabels: {
    flexDirection: "row",
    justifyContent: "space-between",
  },
  scrubLabel: {
    fontSize: 11,
    fontFamily: "Inter_500Medium",
  },
  memoPlay: {
    width: 44,
    height: 44,
    borderRadius: 22,
    alignItems: "center",
    justifyContent: "center",
  },
  memoTitle: { fontSize: 14, fontFamily: "Inter_700Bold" },
  memoSub: {
    marginTop: 2,
    fontSize: 12,
    fontFamily: "Inter_400Regular",
    color: Colors.light.textMuted,
  },
  memoMute: {
    width: 36,
    height: 36,
    alignItems: "center",
    justifyContent: "center",
  },
});

// ----------- Thank-you bottom sheet -----------

function ThankYouSheet({
  visible,
  onClose,
  giftId,
  token,
  apiPost,
  onSent,
}: {
  visible: boolean;
  onClose: () => void;
  giftId: string;
  token: string | null;
  apiPost: (path: string, body: any) => Promise<any>;
  onSent: () => void;
}) {
  const insets = useSafeAreaInsets();
  const [mode, setMode] = useState<"choose" | "text">("choose");
  const [text, setText] = useState(DEFAULT_THANK_YOU);
  const [busy, setBusy] = useState(false);
  const [recorderOpen, setRecorderOpen] = useState(false);

  useEffect(() => {
    if (visible) {
      setMode("choose");
      setText(DEFAULT_THANK_YOU);
      setBusy(false);
      setRecorderOpen(false);
    }
  }, [visible]);

  const sendText = async () => {
    if (!text.trim()) return;
    setBusy(true);
    try {
      await apiPost(`/gifts/${giftId}/thank-you`, { text: text.trim() });
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      onSent();
    } catch (e: any) {
      Alert.alert("Could not send", e?.message || "Please try again.");
    } finally {
      setBusy(false);
    }
  };

  const uploadAndConfirm = async (
    uri: string,
    mediaType: "photo" | "video",
    mimeType?: string,
  ) => {
    // 1) Get presigned URL
    const upload = await apiPost(`/gifts/${giftId}/thank-you/upload`, {});
    const { uploadURL, objectPath } = upload as {
      uploadURL: string;
      objectPath: string;
    };

    // 2) Read the local file as a blob and PUT to GCS.
    const fileResp = await fetch(uri);
    const blob = await fileResp.blob();
    const contentType =
      mimeType || (mediaType === "photo" ? "image/jpeg" : "video/mp4");
    const putResp = await fetch(uploadURL, {
      method: "PUT",
      headers: { "Content-Type": contentType },
      body: blob,
    });
    if (!putResp.ok) {
      throw new Error(`Upload failed (${putResp.status})`);
    }

    // 3) Confirm
    await apiPost(`/gifts/${giftId}/thank-you`, {
      mediaUrl: objectPath,
      mediaType,
    });
  };

  const sendMedia = async (mediaType: "photo" | "video") => {
    setBusy(true);
    try {
      const perm = await ImagePicker.requestMediaLibraryPermissionsAsync();
      if (!perm.granted) {
        Alert.alert("Permission needed", "Please allow access to your photos.");
        setBusy(false);
        return;
      }
      const picked = await ImagePicker.launchImageLibraryAsync({
        mediaTypes:
          mediaType === "photo"
            ? ImagePicker.MediaTypeOptions.Images
            : ImagePicker.MediaTypeOptions.Videos,
        quality: 0.8,
        videoMaxDuration: 30,
      });
      if (picked.canceled || !picked.assets?.[0]) {
        setBusy(false);
        return;
      }
      const asset = picked.assets[0];
      await uploadAndConfirm(asset.uri, mediaType, asset.mimeType);
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      onSent();
    } catch (e: any) {
      Alert.alert("Could not send", e?.message || "Please try again.");
    } finally {
      setBusy(false);
    }
  };

  const handleRecordNow = () => {
    if (Platform.OS === "web") {
      // Web fallback: use the library picker since in-browser camera capture
      // isn't supported by expo-camera here.
      sendMedia("video");
      return;
    }
    setRecorderOpen(true);
  };

  const handleRecorded = async (uri: string) => {
    setRecorderOpen(false);
    setBusy(true);
    try {
      // iOS often produces .mov (quicktime); Android produces .mp4. Derive
      // the MIME type from the file extension so downstream playback gets
      // the right hint instead of a hardcoded video/mp4.
      const ext = uri.split("?")[0].split(".").pop()?.toLowerCase();
      const mime =
        ext === "mov"
          ? "video/quicktime"
          : ext === "webm"
            ? "video/webm"
            : "video/mp4";
      await uploadAndConfirm(uri, "video", mime);
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      onSent();
    } catch (e: any) {
      Alert.alert("Could not send", e?.message || "Please try again.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal
      visible={visible}
      transparent
      animationType="slide"
      onRequestClose={onClose}
    >
      <KeyboardAvoidingView
        behavior={Platform.OS === "ios" ? "padding" : undefined}
        style={styles.modalOverlay}
      >
        <TouchableOpacity
          style={{ flex: 1 }}
          activeOpacity={1}
          onPress={onClose}
        />
        <View style={[styles.sheet, { paddingBottom: insets.bottom + 16 }]}>
          <View style={styles.sheetHandle} />
          <Text style={styles.sheetTitle}>
            {mode === "text" ? "Write a thank-you" : "Say thanks 💌"}
          </Text>
          <Text style={styles.sheetSubtitle}>
            {mode === "text"
              ? "A short note goes a long way."
              : "Send a quick text, photo, or video back to the sender."}
          </Text>

          {mode === "choose" ? (
            <View style={{ gap: 10, marginTop: 16 }}>
              <SheetOption
                icon="chatbubble-ellipses"
                label="Send a text"
                description="A few words"
                onPress={() => setMode("text")}
                disabled={busy}
              />
              <SheetOption
                icon="image"
                label="Share a photo"
                description="Snap or pick from library"
                onPress={() => sendMedia("photo")}
                disabled={busy}
              />
              <SheetOption
                icon="videocam"
                label="Record now"
                description={
                  Platform.OS === "web"
                    ? "Pick a video from your library"
                    : "Open camera (up to 30s)"
                }
                onPress={handleRecordNow}
                disabled={busy}
              />
              <SheetOption
                icon="film"
                label="Pick a video"
                description="Choose from your library"
                onPress={() => sendMedia("video")}
                disabled={busy}
              />
              {busy && (
                <View style={styles.busyOverlay}>
                  <ActivityIndicator color={Colors.primary} />
                  <Text style={{ color: Colors.light.textMuted, marginTop: 8 }}>
                    Uploading…
                  </Text>
                </View>
              )}
              <TouchableOpacity
                style={styles.skipBtn}
                onPress={onClose}
                disabled={busy}
              >
                <Text style={styles.skipBtnText}>Maybe later</Text>
              </TouchableOpacity>
            </View>
          ) : (
            <View style={{ gap: 12, marginTop: 16 }}>
              <TextInput
                style={styles.textInput}
                value={text}
                onChangeText={setText}
                multiline
                maxLength={500}
                editable={!busy}
                placeholder="Say thanks…"
                placeholderTextColor={Colors.light.textMuted}
              />
              <View style={{ flexDirection: "row", gap: 10 }}>
                <TouchableOpacity
                  style={styles.secondaryBtn}
                  onPress={() => setMode("choose")}
                  disabled={busy}
                >
                  <Text style={styles.secondaryBtnText}>Back</Text>
                </TouchableOpacity>
                <TouchableOpacity
                  style={[styles.primaryBtn, (!text.trim() || busy) && { opacity: 0.6 }]}
                  onPress={sendText}
                  disabled={!text.trim() || busy}
                >
                  {busy ? (
                    <ActivityIndicator color="#fff" />
                  ) : (
                    <>
                      <Ionicons name="send" size={16} color="#fff" />
                      <Text style={styles.primaryBtnText}>Send</Text>
                    </>
                  )}
                </TouchableOpacity>
              </View>
            </View>
          )}
        </View>
      </KeyboardAvoidingView>
      <ThankYouVideoRecorder
        visible={recorderOpen}
        onClose={() => setRecorderOpen(false)}
        onRecorded={handleRecorded}
      />
    </Modal>
  );
}

function SheetOption({
  icon,
  label,
  description,
  onPress,
  disabled,
}: {
  icon: any;
  label: string;
  description: string;
  onPress: () => void;
  disabled?: boolean;
}) {
  return (
    <TouchableOpacity
      style={[styles.optionRow, disabled && { opacity: 0.6 }]}
      onPress={onPress}
      disabled={disabled}
      activeOpacity={0.85}
    >
      <View style={styles.optionIcon}>
        <Ionicons name={icon} size={22} color={Colors.primary} />
      </View>
      <View style={{ flex: 1 }}>
        <Text style={styles.optionLabel}>{label}</Text>
        <Text style={styles.optionDescription}>{description}</Text>
      </View>
      <Ionicons name="chevron-forward" size={18} color={Colors.light.textMuted} />
    </TouchableOpacity>
  );
}

// ----------- Thank-you full-screen playback -----------

function ThankYouPlayback({
  visible,
  onClose,
  gift,
  token,
}: {
  visible: boolean;
  onClose: () => void;
  gift: any;
  token: string | null;
}) {
  const insets = useSafeAreaInsets();
  const mediaUrl = useMemo(() => {
    if (!gift?.thankYouMediaUrl) return null;
    // Stream via the API (auth-protected).
    return `${API_BASE}/gifts/${gift.id}/thank-you/media${
      token ? `?token=${encodeURIComponent(token)}` : ""
    }`;
  }, [gift, token]);

  const player = useVideoPlayer(
    visible && gift?.thankYouMediaType === "video" && mediaUrl ? mediaUrl : "",
    (p) => {
      p.loop = true;
      if (visible && gift?.thankYouMediaType === "video") p.play();
    },
  );

  return (
    <Modal visible={visible} animationType="fade" onRequestClose={onClose}>
      <View style={styles.playbackOverlay}>
        <TouchableOpacity
          style={[styles.closeBtn, { top: insets.top + 12 }]}
          onPress={onClose}
        >
          <Ionicons name="close" size={28} color="#fff" />
        </TouchableOpacity>

        <View style={styles.playbackContent}>
          <Text style={{ fontSize: 40, marginBottom: 12 }}>💌</Text>
          <Text style={styles.playbackTitle}>
            {gift?.thankYouSentAt
              ? `Sent ${new Date(gift.thankYouSentAt).toLocaleString("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })}`
              : "Thank you"}
          </Text>

          {gift?.thankYouMediaType === "photo" && mediaUrl ? (
            <Image
              source={{ uri: mediaUrl, headers: token ? { Authorization: `Bearer ${token}` } : undefined }}
              style={styles.playbackPhoto}
              resizeMode="contain"
            />
          ) : gift?.thankYouMediaType === "video" && mediaUrl ? (
            <VideoView
              player={player}
              style={styles.playbackVideo}
              contentFit="contain"
            />
          ) : null}

          {gift?.thankYouText ? (
            <View style={styles.playbackTextBox}>
              <Text style={styles.playbackText}>"{gift.thankYouText}"</Text>
            </View>
          ) : null}
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: Colors.light.background },
  loading: { flex: 1, alignItems: "center", justifyContent: "center" },
  header: {
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 20,
    paddingBottom: 16,
    gap: 12,
  },
  backBtn: { padding: 4 },
  headerTitle: { fontSize: 20, fontFamily: "Inter_700Bold", color: Colors.light.text },
  statusBanner: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    paddingHorizontal: 20,
    paddingVertical: 12,
    marginBottom: 4,
  },
  statusText: { fontSize: 14, fontFamily: "Inter_600SemiBold" },
  giftCard: {
    margin: 20,
    backgroundColor: Colors.light.card,
    borderRadius: 24,
    padding: 24,
    borderWidth: 1.5,
    borderColor: Colors.light.border,
    shadowColor: "#000",
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.08,
    shadowRadius: 16,
    elevation: 6,
  },
  giftCardHeader: { alignItems: "center", marginBottom: 20 },
  fromText: {
    fontSize: 16,
    fontFamily: "Inter_500Medium",
    color: Colors.light.textSecondary,
    marginTop: 8,
  },
  messageBox: {
    backgroundColor: Colors.light.surface,
    borderRadius: 16,
    padding: 16,
    marginBottom: 20,
    borderLeftWidth: 3,
    borderLeftColor: Colors.primary,
  },
  messageLabel: {
    fontSize: 11,
    fontFamily: "Inter_600SemiBold",
    color: Colors.light.textMuted,
    textTransform: "uppercase",
    letterSpacing: 0.5,
    marginBottom: 8,
  },
  messageText: {
    fontSize: 16,
    fontFamily: "Inter_400Regular",
    color: Colors.light.text,
    lineHeight: 24,
    fontStyle: "italic",
  },
  giftDetails: {},
  restaurantName: {
    fontSize: 22,
    fontFamily: "Inter_700Bold",
    color: Colors.light.text,
    marginBottom: 8,
  },
  occasionBadge: {
    backgroundColor: Colors.primary + "18",
    paddingHorizontal: 12,
    paddingVertical: 4,
    borderRadius: 12,
    alignSelf: "flex-start",
    marginBottom: 16,
  },
  occasionText: { fontSize: 13, fontFamily: "Inter_600SemiBold", color: Colors.primary },
  itemsList: { gap: 8 },
  itemRow: { flexDirection: "row", alignItems: "center", gap: 8 },
  itemText: { flex: 1, fontSize: 15, fontFamily: "Inter_500Medium", color: Colors.light.text },
  itemPrice: { fontSize: 15, fontFamily: "Inter_600SemiBold", color: Colors.light.textSecondary },
  qrSection: { paddingHorizontal: 20, alignItems: "center", gap: 12 },
  qrTitle: { fontSize: 22, fontFamily: "Inter_700Bold", color: Colors.light.text, textAlign: "center" },
  qrSubtitle: {
    fontSize: 14,
    fontFamily: "Inter_400Regular",
    color: Colors.light.textSecondary,
    textAlign: "center",
    lineHeight: 20,
    maxWidth: 300,
  },
  revealBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    backgroundColor: Colors.primary,
    borderRadius: 16,
    paddingVertical: 16,
    paddingHorizontal: 28,
    marginTop: 8,
    shadowColor: Colors.primary,
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.3,
    shadowRadius: 12,
    elevation: 6,
  },
  revealBtnText: { fontSize: 17, fontFamily: "Inter_700Bold", color: "#fff" },
  qrContainer: { alignItems: "center", marginTop: 8 },
  qrWrapper: {
    backgroundColor: "#fff",
    borderRadius: 24,
    padding: 24,
    alignItems: "center",
    shadowColor: "#000",
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.1,
    shadowRadius: 16,
    elevation: 6,
    gap: 16,
    borderWidth: 1,
    borderColor: Colors.light.border,
  },
  qrNote: { fontSize: 12, fontFamily: "Inter_400Regular", color: Colors.light.textMuted, textAlign: "center" },
  qrPlaceholder: { alignItems: "center", gap: 12, padding: 40 },
  qrPlaceholderText: { fontSize: 14, fontFamily: "Inter_400Regular", color: Colors.light.textMuted },

  // Thank-you CTA
  thankCtaSection: { paddingHorizontal: 20, alignItems: "center", marginTop: 8, gap: 8 },
  thankCtaBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    backgroundColor: Colors.primary,
    borderRadius: 16,
    paddingVertical: 14,
    paddingHorizontal: 24,
    shadowColor: Colors.primary,
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.25,
    shadowRadius: 10,
    elevation: 5,
  },
  thankCtaText: { fontSize: 16, fontFamily: "Inter_700Bold", color: "#fff" },
  thankCtaSub: { fontSize: 13, fontFamily: "Inter_400Regular", color: Colors.light.textMuted },
  cancelSection: { paddingHorizontal: 20, alignItems: "center", marginTop: 8, gap: 8 },
  cancelBtn: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    backgroundColor: Colors.error,
    borderRadius: 16,
    paddingVertical: 14,
    paddingHorizontal: 24,
    alignSelf: "stretch",
  },
  cancelBtnText: { fontSize: 16, fontFamily: "Inter_700Bold", color: "#fff" },
  cancelSub: {
    fontSize: 13,
    fontFamily: "Inter_400Regular",
    color: Colors.light.textMuted,
    textAlign: "center",
    paddingHorizontal: 12,
    lineHeight: 18,
  },

  // Thank-you received card
  thankReceivedSection: { paddingHorizontal: 20, marginTop: 8 },
  thankReceivedCard: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    backgroundColor: Colors.primary + "10",
    borderRadius: 16,
    padding: 16,
    borderWidth: 1,
    borderColor: Colors.primary + "40",
  },
  thankBadgeIcon: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: "#fff",
    alignItems: "center",
    justifyContent: "center",
  },
  thankReceivedTitle: { fontSize: 15, fontFamily: "Inter_700Bold", color: Colors.light.text },
  thankReceivedSub: {
    fontSize: 13,
    fontFamily: "Inter_400Regular",
    color: Colors.light.textSecondary,
    marginTop: 2,
  },

  // Sheet
  modalOverlay: { flex: 1, backgroundColor: "rgba(0,0,0,0.45)" },
  sheet: {
    backgroundColor: "#fff",
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    paddingHorizontal: 20,
    paddingTop: 12,
  },
  sheetHandle: {
    width: 44,
    height: 5,
    borderRadius: 3,
    backgroundColor: Colors.light.border,
    alignSelf: "center",
    marginBottom: 16,
  },
  sheetTitle: { fontSize: 22, fontFamily: "Inter_700Bold", color: Colors.light.text },
  sheetSubtitle: {
    fontSize: 14,
    fontFamily: "Inter_400Regular",
    color: Colors.light.textSecondary,
    marginTop: 4,
  },
  optionRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 14,
    backgroundColor: Colors.light.surface,
    borderRadius: 16,
    padding: 14,
  },
  optionIcon: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: Colors.primary + "18",
    alignItems: "center",
    justifyContent: "center",
  },
  optionLabel: { fontSize: 15, fontFamily: "Inter_700Bold", color: Colors.light.text },
  optionDescription: {
    fontSize: 13,
    fontFamily: "Inter_400Regular",
    color: Colors.light.textMuted,
    marginTop: 2,
  },
  busyOverlay: {
    position: "absolute",
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    backgroundColor: "rgba(255,255,255,0.85)",
    alignItems: "center",
    justifyContent: "center",
    borderRadius: 16,
  },
  skipBtn: { alignItems: "center", padding: 12, marginTop: 4 },
  skipBtnText: { fontSize: 14, fontFamily: "Inter_500Medium", color: Colors.light.textMuted },
  textInput: {
    backgroundColor: Colors.light.surface,
    borderRadius: 16,
    padding: 14,
    minHeight: 100,
    fontSize: 15,
    fontFamily: "Inter_400Regular",
    color: Colors.light.text,
    textAlignVertical: "top",
    borderWidth: 1,
    borderColor: Colors.light.border,
  },
  primaryBtn: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    backgroundColor: Colors.primary,
    borderRadius: 14,
    paddingVertical: 14,
  },
  primaryBtnText: { fontSize: 15, fontFamily: "Inter_700Bold", color: "#fff" },
  secondaryBtn: {
    paddingHorizontal: 18,
    paddingVertical: 14,
    borderRadius: 14,
    backgroundColor: Colors.light.surface,
    alignItems: "center",
    justifyContent: "center",
  },
  secondaryBtnText: { fontSize: 15, fontFamily: "Inter_600SemiBold", color: Colors.light.textSecondary },

  // Playback
  playbackOverlay: { flex: 1, backgroundColor: "#000" },
  closeBtn: {
    position: "absolute",
    right: 16,
    zIndex: 10,
    width: 40,
    height: 40,
    borderRadius: 20,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "rgba(255,255,255,0.15)",
  },
  playbackContent: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 24,
  },
  playbackTitle: {
    fontSize: 14,
    fontFamily: "Inter_500Medium",
    color: "rgba(255,255,255,0.7)",
    marginBottom: 16,
  },
  playbackPhoto: { width: "100%", height: "60%", borderRadius: 16 },
  playbackVideo: { width: "100%", height: "60%", borderRadius: 16, backgroundColor: "#111" },
  playbackTextBox: {
    marginTop: 16,
    backgroundColor: "rgba(255,255,255,0.1)",
    borderRadius: 16,
    padding: 16,
    maxWidth: 360,
  },
  playbackText: {
    fontSize: 18,
    fontFamily: "Inter_500Medium",
    color: "#fff",
    textAlign: "center",
    fontStyle: "italic",
    lineHeight: 26,
  },
});
