import { useEffect, useState } from "react";
import {
  Alert,
  Linking,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  View,
} from "react-native";
import { useQueryClient } from "@tanstack/react-query";
import { SafeAreaView } from "react-native-safe-area-context";
import { router } from "expo-router";
import Constants from "expo-constants";

import { AppText } from "@/components/ui/AppText";
import { ArtifactCard } from "@/components/ui/ArtifactCard";
import { PrimaryButton } from "@/components/ui/PrimaryButton";
import { ChevronLeftIcon } from "@/components/ui/icons";
import { ProfileSettingsCard } from "@/components/profile/ProfileSettingsCard";
import { SettingsGroup, SettingsRow } from "@/components/ui/SettingsRow";
import { WidgetShowcase } from "@/components/widgets/WidgetShowcase";
import { ScreenBackground } from "@/components/ui/ScreenBackground";
import { queryKeys } from "@/api/queryKeys";
import { useRelationship } from "@/context/RelationshipContext";
import { syncMyPresence } from "@/utils/presenceSync";
import { getWeatherCity, setWeatherCity } from "@/utils/weatherCity";
import { apiFetch } from "@/utils/api";
import { AppTextInput } from "@/components/AppTextInput";
import { getPrivacyUrl, getSupportUrl, getTermsUrl } from "@/constants/legal";
import { showMutationError } from "@/utils/errors";
import { useTheme } from "@/theme/useTheme";

function confirmUnlink(): Promise<boolean> {
  const title = "Unlink partner?";
  const message =
    "This will disconnect you from your partner and permanently delete all shared data — shared plans, countdown, goals, and events. If either of you pays for Orbit Plus, the subscription stays with the Apple ID that bought it — the other partner loses access. This cannot be undone.";

  if (Platform.OS === "web") {
    return Promise.resolve(window.confirm(`${title}\n\n${message}`));
  }

  return new Promise((resolve) => {
    Alert.alert(title, message, [
      { text: "Cancel", style: "cancel", onPress: () => resolve(false) },
      {
        text: "Unlink",
        style: "destructive",
        onPress: () => resolve(true),
      },
    ]);
  });
}

function confirmDeleteAccount(): Promise<boolean> {
  const title = "Delete your account?";
  const message =
    "This permanently deletes your account and all of your data — your profile, photos, and any shared history with your partner. If you're paired, your partner is unlinked too. This cannot be undone.";

  if (Platform.OS === "web") {
    return Promise.resolve(window.confirm(`${title}\n\n${message}`));
  }

  return new Promise((resolve) => {
    Alert.alert(title, message, [
      { text: "Cancel", style: "cancel", onPress: () => resolve(false) },
      {
        text: "Delete account",
        style: "destructive",
        onPress: () => resolve(true),
      },
    ]);
  });
}

export default function SettingsDetailScreen() {
  const theme = useTheme();
  const { deviceId, clearPaired } = useRelationship();
  const queryClient = useQueryClient();
  const [myCity, setMyCity] = useState("");
  const [savingPresence, setSavingPresence] = useState(false);
  const appVersion = Constants.expoConfig?.version ?? "1.0.0";
  const buildNumber =
    Constants.expoConfig?.ios?.buildNumber ??
    Constants.nativeBuildVersion ??
    "1";

  const openUrl = async (url: string) => {
    const can = await Linking.canOpenURL(url);
    if (can) await Linking.openURL(url);
  };

  useEffect(() => {
    getWeatherCity().then((city) => setMyCity(city ?? ""));
  }, []);

  const inputStyle = [
    styles.input,
    {
      backgroundColor: theme.colors.surface.input,
      borderColor: theme.colors.border.subtle,
      color: theme.colors.text.primary,
    },
  ];

  const handleUnlink = async () => {
    const confirmed = await confirmUnlink();
    if (!confirmed || !deviceId) return;

    try {
      const res = await apiFetch("/api/pairing/unlink", deviceId, {
        method: "POST",
      });
      if (!res.ok) {
        const text = await res.text();
        showMutationError(text || "Failed to unlink.");
        return;
      }
      await clearPaired();
      router.replace("/pair");
    } catch (error) {
      console.error("Failed to unlink:", error);
      showMutationError("Failed to unlink.");
    }
  };

  const handleDeleteAccount = async () => {
    const confirmed = await confirmDeleteAccount();
    if (!confirmed || !deviceId) return;

    try {
      const res = await apiFetch("/api/account/delete", deviceId, {
        method: "POST",
      });
      if (!res.ok) {
        const text = await res.text();
        showMutationError(text || "Failed to delete account.");
        return;
      }
      queryClient.clear();
      await clearPaired();
      router.replace("/pair");
    } catch (error) {
      console.error("Failed to delete account:", error);
      showMutationError("Failed to delete account.");
    }
  };

  return (
    <ScreenBackground>
      <SafeAreaView style={styles.safe} edges={["top"]}>
        <View style={styles.topRow}>
          <Pressable
            onPress={() => router.back()}
            hitSlop={12}
            style={styles.back}
            accessibilityRole="button"
            accessibilityLabel="Back"
          >
            <ChevronLeftIcon size={30} color={theme.colors.text.primary} />
          </Pressable>
          <AppText variant="h2">Settings</AppText>
          <View style={styles.back} />
        </View>
        <ScrollView contentContainerStyle={styles.scroll}>
          <ProfileSettingsCard />

          <ArtifactCard category="Their world" title="Weather for your partner">
            <AppText variant="body" color="secondary" style={styles.hint}>
              We use your location when allowed, or this city, so your partner
              sees weather in your area on Home.
            </AppText>
            <AppText variant="caption" color="secondary" style={styles.fieldLabel}>
              YOUR CITY (OPTIONAL)
            </AppText>
            <AppTextInput
              style={inputStyle}
              value={myCity}
              onChangeText={setMyCity}
              placeholder="e.g. Austin, TX"
              placeholderTextColor={theme.colors.text.muted}
              autoCapitalize="words"
            />
            <PrimaryButton
              label={savingPresence ? "Saving…" : "Save location"}
              disabled={savingPresence || !deviceId}
              onPress={async () => {
                if (!deviceId) return;
                setSavingPresence(true);
                try {
                  await setWeatherCity(myCity);
                  await syncMyPresence(deviceId);
                  void queryClient.invalidateQueries({
                    queryKey: queryKeys.partnerPresence,
                  });
                  if (Platform.OS === "web") {
                    window.alert("Location saved. Your partner will see your weather.");
                  } else {
                    Alert.alert(
                      "Saved",
                      "Your partner will see weather in your area on Home.",
                    );
                  }
                } catch {
                  showMutationError("Could not save your location.");
                } finally {
                  setSavingPresence(false);
                }
              }}
            />
          </ArtifactCard>

          <WidgetShowcase />

          <SettingsGroup title="Account">
            <SettingsRow
              label="Unlink partner"
              sublabel="Removes all shared history for both of you"
              destructive
              onPress={handleUnlink}
            />
            <SettingsRow
              label="Delete account"
              sublabel="Erases your data and unlinks your partner"
              destructive
              onPress={handleDeleteAccount}
            />
          </SettingsGroup>

          <SettingsGroup title="About">
            <SettingsRow
              label="Privacy Policy"
              sublabel="How we handle your data"
              onPress={() => void openUrl(getPrivacyUrl())}
            />
            <SettingsRow
              label="Terms of Use"
              sublabel="Subscriptions and acceptable use"
              onPress={() => void openUrl(getTermsUrl())}
            />
            <SettingsRow
              label="Support"
              sublabel="Help, contact, and FAQs"
              onPress={() => void openUrl(getSupportUrl())}
            />
            <SettingsRow label="Version" value={`${appVersion} (${buildNumber})`} />
          </SettingsGroup>
        </ScrollView>
      </SafeAreaView>
    </ScreenBackground>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1 },
  topRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 16,
    paddingTop: 4,
    paddingBottom: 8,
  },
  back: { width: 40 },
  scroll: { padding: 20, paddingBottom: 100 },
  hint: { marginBottom: 12, lineHeight: 22 },
  fieldLabel: { marginBottom: 6, marginTop: 8 },
  input: {
    borderWidth: 1,
    borderRadius: 10,
    padding: 12,
    marginBottom: 8,
    fontSize: 16,
  },
});
