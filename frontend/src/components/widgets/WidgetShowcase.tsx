import { ActivityIndicator, ScrollView, StyleSheet, View } from "react-native";
import { useQuery } from "@tanstack/react-query";

import { queryKeys } from "@/api/queryKeys";
import { fetchWidgetSummary } from "@/api/fetchers";
import { AppText } from "@/components/ui/AppText";
import { ArtifactCard } from "@/components/ui/ArtifactCard";
import { FlameIcon } from "@/components/ui/FlameIcon";
import { useRelationship } from "@/context/RelationshipContext";
import { formatCountdown } from "@/utils/widgetFormat";
import type { WidgetSummary } from "@/types";
import { useTheme } from "@/theme/useTheme";

/** Names as they appear in the iOS widget gallery (widgets.swift). */
const WIDGET_NAMES = [
  "Streak & visit",
  "Daily Photo",
  "Distance Apart",
  "Their World",
  "Weekly Goals",
  "Drawings",
];

const HOW_TO = [
  "Touch and hold an empty spot on your Home Screen.",
  "Tap the + button in the top corner.",
  "Search for Orbit, then pick a widget and size.",
  "Tap Add Widget, then Done.",
];

/** Mimics OrbitSummary.photoStatusCompact in widgets.swift. */
function photoStatusCompact(s: WidgetSummary): string {
  if (s.mineCheckedIn && s.partnerCheckedIn) return "Both in";
  if (s.mineCheckedIn) return "Waiting on them";
  if (s.partnerCheckedIn) return "Your turn";
  return "Send today's photo";
}

/** One small-size widget plate, matching the real widget canvas and type. */
function WidgetTile({
  label,
  children,
}: {
  label: string;
  children: React.ReactNode;
}) {
  const theme = useTheme();
  return (
    <View style={[styles.tile, { backgroundColor: theme.colors.bg.canvas }]}>
      <AppText variant="label" color="secondary" style={styles.tileLabel}>
        {label}
      </AppText>
      {children}
    </View>
  );
}

export function WidgetShowcase() {
  const theme = useTheme();
  const { deviceId } = useRelationship();

  const { data, isLoading } = useQuery({
    queryKey: queryKeys.widgetSummary,
    queryFn: () => fetchWidgetSummary(deviceId!),
    enabled: Boolean(deviceId),
  });

  // The widget plate uses a serif for numerals; Fraunces is the app's serif.
  const serif = { fontFamily: theme.fonts.display, color: theme.colors.text.primary };

  const countdown =
    data?.nextVisitAt != null
      ? formatCountdown(data.nextVisitAt)
      : data?.nextEventAt != null
        ? formatCountdown(data.nextEventAt)
        : null;

  const hasTheirWorld = Boolean(
    data && (data.localTime || data.temperatureF != null || data.batteryPercent != null),
  );

  return (
    <ArtifactCard category="Widgets" title="Home screen widgets">
      {isLoading ? (
        <View style={styles.loader}>
          <ActivityIndicator color={theme.colors.accent.primary} />
        </View>
      ) : data ? (
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.tileRow}
          style={styles.tileScroll}
        >
          <WidgetTile label="STREAK & VISIT">
            <FlameIcon
              size={18}
              outer={theme.colors.accent.flame}
              inner={theme.colors.accent.flameInner}
            />
            <View style={styles.tileBody}>
              <AppText style={[styles.tileNumber, serif]}>
                {data.currentStreak}
              </AppText>
              <AppText variant="caption" color="secondary" style={styles.tileCaption}>
                day photo streak
              </AppText>
            </View>
            <AppText
              variant="caption"
              // Green only reads as "streak secured", so it can't follow a countdown.
              color={
                countdown
                  ? "secondary"
                  : data.mineCheckedIn && data.partnerCheckedIn
                    ? "success"
                    : "secondary"
              }
              style={styles.tileFoot}
              numberOfLines={1}
            >
              {countdown ?? photoStatusCompact(data)}
            </AppText>
          </WidgetTile>

          {data.distanceMiles != null ? (
            <WidgetTile label="DISTANCE APART">
              <View style={styles.tileBody}>
                <AppText style={[styles.tileNumber, serif]} numberOfLines={1}>
                  {Math.round(data.distanceMiles).toLocaleString()}
                </AppText>
                <AppText variant="caption" color="secondary" style={styles.tileCaption}>
                  mi apart
                </AppText>
              </View>
              <AppText
                variant="caption"
                color="secondary"
                style={styles.tileFoot}
                numberOfLines={1}
              >
                {[data.myCity, data.partnerCity].filter(Boolean).join(" · ") || "—"}
              </AppText>
            </WidgetTile>
          ) : null}

          {hasTheirWorld ? (
            <WidgetTile label="THEIR WORLD">
              <View style={styles.tileBody}>
                <AppText variant="bodySemibold" numberOfLines={1}>
                  {data.partnerName ?? "Partner"}
                </AppText>
                <AppText style={[styles.tileTime, serif]} numberOfLines={1}>
                  {data.localTime ?? "—"}
                </AppText>
              </View>
              <AppText
                variant="caption"
                color="secondary"
                style={styles.tileFoot}
                numberOfLines={1}
              >
                {[
                  data.temperatureF != null
                    ? `${data.weatherSummary ?? "Weather"} · ${data.temperatureF}°F`
                    : data.weatherSummary,
                  data.batteryPercent != null ? `${data.batteryPercent}%` : null,
                ]
                  .filter(Boolean)
                  .join(" · ") || "—"}
              </AppText>
            </WidgetTile>
          ) : null}
        </ScrollView>
      ) : null}

      <AppText variant="bodySemibold" style={styles.howToTitle}>
        How to add one
      </AppText>
      {HOW_TO.map((step, i) => (
        <View key={step} style={styles.step}>
          <AppText variant="caption" color="muted" style={styles.stepNum}>
            {i + 1}
          </AppText>
          <AppText variant="body" color="secondary" style={styles.stepText}>
            {step}
          </AppText>
        </View>
      ))}

      <AppText variant="caption" color="muted" style={styles.available}>
        Available: {WIDGET_NAMES.join(", ")}.
      </AppText>
    </ArtifactCard>
  );
}

const styles = StyleSheet.create({
  loader: { paddingVertical: 32, alignItems: "center" },
  tileScroll: { marginHorizontal: -4 },
  tileRow: { gap: 12, paddingHorizontal: 4, paddingBottom: 4 },
  tile: {
    width: 138,
    height: 138,
    borderRadius: 20,
    padding: 12,
    justifyContent: "space-between",
  },
  tileLabel: { letterSpacing: 1.2 },
  tileBody: { flex: 1, justifyContent: "center" },
  tileNumber: { fontSize: 34, lineHeight: 40 },
  tileTime: { fontSize: 24, lineHeight: 30 },
  tileCaption: { letterSpacing: 0, marginTop: 2 },
  tileFoot: { letterSpacing: 0 },
  howToTitle: { marginTop: 18, marginBottom: 10 },
  step: { flexDirection: "row", gap: 10, marginBottom: 8 },
  stepNum: { width: 14, letterSpacing: 0, marginTop: 3 },
  stepText: { flex: 1, lineHeight: 22 },
  available: { marginTop: 8, letterSpacing: 0, lineHeight: 18 },
});
