import { useCallback, useEffect, useMemo, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  Linking,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { Redirect, router } from "expo-router";
import Purchases, {
  PACKAGE_TYPE,
  type PurchasesOffering,
  type PurchasesPackage,
} from "react-native-purchases";

import { AppText } from "@/components/ui/AppText";
import { AppMark } from "@/components/ui/AppMark";
import { PrimaryButton } from "@/components/ui/PrimaryButton";
import { ScreenBackground } from "@/components/ui/ScreenBackground";
import { useEntitlement } from "@/context/EntitlementProvider";
import { useRelationship } from "@/context/RelationshipContext";
import {
  getPrivacyUrl,
  getSupportUrl,
  getTermsUrl,
} from "@/constants/legal";
import { showMutationError } from "@/utils/errors";
import { useTheme } from "@/theme/useTheme";

function packageKind(pkg: PurchasesPackage): "monthly" | "yearly" | "other" {
  if (
    pkg.packageType === PACKAGE_TYPE.MONTHLY ||
    pkg.identifier === "$rc_monthly"
  ) {
    return "monthly";
  }
  if (
    pkg.packageType === PACKAGE_TYPE.ANNUAL ||
    pkg.identifier === "$rc_annual"
  ) {
    return "yearly";
  }
  return "other";
}

function yearlySavingsPercent(
  monthly: PurchasesPackage | null,
  yearly: PurchasesPackage | null,
): number | null {
  if (!monthly || !yearly) return null;
  const m = monthly.product.price;
  const y = yearly.product.price;
  if (!(m > 0) || !(y > 0)) return null;
  const fullYear = m * 12;
  if (fullYear <= y) return null;
  return Math.round(((fullYear - y) / fullYear) * 100);
}

function isUserCancelled(err: unknown): boolean {
  const code = (err as { code?: number | string })?.code;
  return (
    code === Purchases.PURCHASES_ERROR_CODE.PURCHASE_CANCELLED_ERROR ||
    code === "1" ||
    code === 1
  );
}

export default function PaywallScreen() {
  const theme = useTheme();
  const { isReady: relReady, isPaired } = useRelationship();
  const { isReady, hasAccess, purchasePackage, restorePurchases } =
    useEntitlement();
  const [offering, setOffering] = useState<PurchasesOffering | null>(null);
  const [loadingOfferings, setLoadingOfferings] = useState(true);
  const [selected, setSelected] = useState<"monthly" | "yearly">("yearly");
  const [busy, setBusy] = useState(false);

  const loadOfferings = useCallback(async () => {
    if (Platform.OS !== "ios") {
      setLoadingOfferings(false);
      return;
    }
    setLoadingOfferings(true);
    try {
      const offerings = await Purchases.getOfferings();
      setOffering(offerings.current);
    } catch (err) {
      console.warn("Failed to load offerings:", err);
      setOffering(null);
    } finally {
      setLoadingOfferings(false);
    }
  }, []);

  useEffect(() => {
    void loadOfferings();
  }, [loadOfferings]);

  const monthly = useMemo(
    () =>
      offering?.availablePackages.find((p) => packageKind(p) === "monthly") ??
      null,
    [offering],
  );
  const yearly = useMemo(
    () =>
      offering?.availablePackages.find((p) => packageKind(p) === "yearly") ??
      null,
    [offering],
  );
  const savings = yearlySavingsPercent(monthly, yearly);
  const selectedPkg = selected === "yearly" ? yearly : monthly;

  if (!relReady || !isReady) {
    return (
      <ScreenBackground>
        <View style={styles.centered}>
          <ActivityIndicator color={theme.colors.accent.primary} />
        </View>
      </ScreenBackground>
    );
  }

  if (!isPaired) {
    return <Redirect href="/pair" />;
  }

  if (hasAccess) {
    return <Redirect href={"/(tabs)" as never} />;
  }

  const openUrl = async (url: string) => {
    const can = await Linking.canOpenURL(url);
    if (can) await Linking.openURL(url);
  };

  const onPurchase = async () => {
    if (!selectedPkg || busy) return;
    setBusy(true);
    try {
      await purchasePackage(selectedPkg);
      router.replace("/(tabs)" as never);
    } catch (err) {
      if (!isUserCancelled(err)) {
        showMutationError(
          err instanceof Error ? err.message : "Purchase failed. Try again.",
        );
      }
    } finally {
      setBusy(false);
    }
  };

  const onRestore = async () => {
    if (busy) return;
    setBusy(true);
    try {
      await restorePurchases();
      Alert.alert(
        "Restored",
        "If a subscription is linked to this Apple ID, access should unlock shortly.",
      );
    } catch (err) {
      showMutationError(
        err instanceof Error ? err.message : "Could not restore purchases.",
      );
    } finally {
      setBusy(false);
    }
  };

  const trialEligible = selectedPkg?.product.introPrice != null;

  return (
    <ScreenBackground>
      <SafeAreaView style={styles.safe} edges={["top", "bottom"]}>
        <ScrollView contentContainerStyle={styles.scroll}>
          <View style={styles.header}>
            <AppMark size={36} />
            <AppText variant="h1" style={styles.title}>
              Orbit Plus
            </AppText>
            <AppText variant="body" color="secondary" style={styles.subtitle}>
              One partner pays — you both get the full app. Start with a 7-day
              free trial, then continue monthly or yearly.
            </AppText>
          </View>

          {loadingOfferings ? (
            <ActivityIndicator
              color={theme.colors.accent.primary}
              style={styles.loader}
            />
          ) : (
            <View style={styles.plans}>
              {yearly ? (
                <Pressable
                  onPress={() => setSelected("yearly")}
                  style={[
                    styles.plan,
                    {
                      backgroundColor: theme.colors.surface.card,
                      borderColor:
                        selected === "yearly"
                          ? theme.colors.accent.primary
                          : theme.colors.border.subtle,
                    },
                  ]}
                >
                  {savings != null ? (
                    <View
                      style={[
                        styles.badge,
                        { backgroundColor: theme.colors.accent.primary },
                      ]}
                    >
                      <AppText
                        variant="caption"
                        style={{ color: theme.colors.text.onAccent }}
                      >
                        SAVE {savings}%
                      </AppText>
                    </View>
                  ) : null}
                  <AppText variant="bodySemibold">Yearly</AppText>
                  <AppText variant="h2" style={styles.price}>
                    {yearly.product.priceString}
                  </AppText>
                  <AppText variant="caption" color="secondary">
                    per year · billed annually
                  </AppText>
                </Pressable>
              ) : null}

              {monthly ? (
                <Pressable
                  onPress={() => setSelected("monthly")}
                  style={[
                    styles.plan,
                    {
                      backgroundColor: theme.colors.surface.card,
                      borderColor:
                        selected === "monthly"
                          ? theme.colors.accent.primary
                          : theme.colors.border.subtle,
                    },
                  ]}
                >
                  <AppText variant="bodySemibold">Monthly</AppText>
                  <AppText variant="h2" style={styles.price}>
                    {monthly.product.priceString}
                  </AppText>
                  <AppText variant="caption" color="secondary">
                    per month · cancel anytime
                  </AppText>
                </Pressable>
              ) : null}

              {!yearly && !monthly ? (
                <AppText variant="body" color="secondary" style={styles.empty}>
                  Subscriptions aren&apos;t available yet. Check back soon, or
                  email support if this persists.
                </AppText>
              ) : null}
            </View>
          )}

          <PrimaryButton
            label={
              busy
                ? "Working…"
                : trialEligible
                  ? "Start 7-day free trial"
                  : "Subscribe"
            }
            loading={busy}
            disabled={!selectedPkg || busy || loadingOfferings}
            onPress={() => void onPurchase()}
            style={styles.cta}
          />

          <AppText variant="caption" color="muted" style={styles.finePrint}>
            Payment is charged to your Apple ID. The subscription renews
            automatically unless cancelled at least 24 hours before the end of
            the period. Manage or cancel in Settings → Apple ID → Subscriptions.
            One partner&apos;s subscription unlocks Orbit for both of you.
          </AppText>

          <PrimaryButton
            label="Restore Purchases"
            variant="ghost"
            disabled={busy}
            onPress={() => void onRestore()}
            style={styles.restore}
          />

          <View style={styles.legalRow}>
            <Pressable onPress={() => void openUrl(getPrivacyUrl())}>
              <AppText variant="caption" color="secondary">
                Privacy Policy
              </AppText>
            </Pressable>
            <AppText variant="caption" color="muted">
              ·
            </AppText>
            <Pressable onPress={() => void openUrl(getTermsUrl())}>
              <AppText variant="caption" color="secondary">
                Terms of Use
              </AppText>
            </Pressable>
            <AppText variant="caption" color="muted">
              ·
            </AppText>
            <Pressable onPress={() => void openUrl(getSupportUrl())}>
              <AppText variant="caption" color="secondary">
                Support
              </AppText>
            </Pressable>
          </View>
        </ScrollView>
      </SafeAreaView>
    </ScreenBackground>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1 },
  centered: { flex: 1, alignItems: "center", justifyContent: "center" },
  scroll: { padding: 24, paddingBottom: 40, gap: 16 },
  header: { alignItems: "center", gap: 10, marginBottom: 8 },
  title: { textAlign: "center" },
  subtitle: { textAlign: "center", lineHeight: 22 },
  loader: { marginVertical: 32 },
  plans: { gap: 12 },
  plan: {
    borderWidth: 2,
    borderRadius: 18,
    padding: 18,
    gap: 4,
  },
  badge: {
    alignSelf: "flex-start",
    borderRadius: 999,
    paddingHorizontal: 10,
    paddingVertical: 4,
    marginBottom: 6,
  },
  price: { marginTop: 4 },
  empty: { textAlign: "center", marginVertical: 24 },
  cta: { marginTop: 8 },
  finePrint: { textAlign: "center", lineHeight: 18, letterSpacing: 0 },
  restore: { marginTop: 4 },
  legalRow: {
    flexDirection: "row",
    justifyContent: "center",
    alignItems: "center",
    gap: 10,
    marginTop: 8,
    flexWrap: "wrap",
  },
});
