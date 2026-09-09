import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";
import { Platform } from "react-native";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import Purchases, {
  LOG_LEVEL,
  type CustomerInfo,
  type PurchasesPackage,
} from "react-native-purchases";

import { queryKeys } from "@/api/queryKeys";
import {
  fetchSubscriptionStatus,
  syncSubscription,
  type SubscriptionStatus,
} from "@/api/fetchers";
import { useRelationship } from "@/context/RelationshipContext";

const PLUS_ENTITLEMENT = "plus";

type EntitlementContextValue = {
  /** Ready once RevenueCat is configured (or skipped on web) and server status resolved when paired. */
  isReady: boolean;
  hasAccess: boolean;
  serverStatus: SubscriptionStatus | null;
  customerInfo: CustomerInfo | null;
  refresh: () => Promise<void>;
  purchasePackage: (pkg: PurchasesPackage) => Promise<void>;
  restorePurchases: () => Promise<void>;
};

const EntitlementContext = createContext<EntitlementContextValue | null>(null);

function iosApiKey(): string | null {
  const key = process.env.EXPO_PUBLIC_REVENUECAT_IOS_API_KEY?.trim();
  return key || null;
}

function localHasPlus(info: CustomerInfo | null): boolean {
  return Boolean(info?.entitlements.active[PLUS_ENTITLEMENT]);
}

export function EntitlementProvider({ children }: { children: ReactNode }) {
  const { deviceId, isPaired, subscribe } = useRelationship();
  const queryClient = useQueryClient();
  const [configured, setConfigured] = useState(false);
  const [customerInfo, setCustomerInfo] = useState<CustomerInfo | null>(null);

  useEffect(() => {
    if (!deviceId || Platform.OS !== "ios") {
      setConfigured(true);
      return;
    }
    const apiKey = iosApiKey();
    if (!apiKey) {
      console.warn(
        "EXPO_PUBLIC_REVENUECAT_IOS_API_KEY is not set — purchases disabled.",
      );
      setConfigured(true);
      return;
    }

    let cancelled = false;
    (async () => {
      try {
        Purchases.setLogLevel(__DEV__ ? LOG_LEVEL.DEBUG : LOG_LEVEL.INFO);
        Purchases.configure({ apiKey, appUserID: deviceId });
        const info = await Purchases.getCustomerInfo();
        if (!cancelled) {
          setCustomerInfo(info);
          setConfigured(true);
        }
      } catch (err) {
        console.warn("RevenueCat configure failed:", err);
        if (!cancelled) setConfigured(true);
      }
    })();

    const listener = (info: CustomerInfo) => setCustomerInfo(info);
    Purchases.addCustomerInfoUpdateListener(listener);
    return () => {
      cancelled = true;
      Purchases.removeCustomerInfoUpdateListener(listener);
    };
  }, [deviceId]);

  const {
    data: serverStatus,
    isLoading: serverLoading,
    refetch: refetchServer,
  } = useQuery({
    queryKey: queryKeys.subscription,
    queryFn: () => fetchSubscriptionStatus(deviceId!),
    enabled: Boolean(deviceId) && isPaired,
  });

  useEffect(() => {
    return subscribe((msg) => {
      if (msg.action === "SYNC_ENTITLEMENT") {
        void queryClient.invalidateQueries({ queryKey: queryKeys.subscription });
      }
    });
  }, [subscribe, queryClient]);

  const refresh = useCallback(async () => {
    if (deviceId && Platform.OS === "ios" && iosApiKey()) {
      try {
        const info = await Purchases.getCustomerInfo();
        setCustomerInfo(info);
      } catch {
        // ignore
      }
    }
    if (deviceId && isPaired) {
      await refetchServer();
    }
  }, [deviceId, isPaired, refetchServer]);

  const purchasePackage = useCallback(
    async (pkg: PurchasesPackage) => {
      if (Platform.OS !== "ios" || !iosApiKey()) {
        throw new Error("Purchases are only available on iOS.");
      }
      const { customerInfo: info } = await Purchases.purchasePackage(pkg);
      setCustomerInfo(info);
      if (deviceId) {
        try {
          await syncSubscription(deviceId);
        } catch {
          // Webhook may still land; local entitlement covers the buyer.
        }
        await queryClient.invalidateQueries({
          queryKey: queryKeys.subscription,
        });
      }
    },
    [deviceId, queryClient],
  );

  const restorePurchases = useCallback(async () => {
    if (Platform.OS !== "ios" || !iosApiKey()) {
      throw new Error("Purchases are only available on iOS.");
    }
    const info = await Purchases.restorePurchases();
    setCustomerInfo(info);
    if (deviceId) {
      try {
        await syncSubscription(deviceId);
      } catch {
        // ignore
      }
      await queryClient.invalidateQueries({ queryKey: queryKeys.subscription });
    }
  }, [deviceId, queryClient]);

  const serverEntitled = serverStatus?.entitled ?? false;
  const localEntitled = localHasPlus(customerInfo);
  const hasAccess = serverEntitled || localEntitled;

  const isReady =
    configured && (!isPaired || !serverLoading || serverStatus != null);

  const value = useMemo<EntitlementContextValue>(
    () => ({
      isReady,
      hasAccess,
      serverStatus: serverStatus ?? null,
      customerInfo,
      refresh,
      purchasePackage,
      restorePurchases,
    }),
    [
      isReady,
      hasAccess,
      serverStatus,
      customerInfo,
      refresh,
      purchasePackage,
      restorePurchases,
    ],
  );

  return (
    <EntitlementContext.Provider value={value}>
      {children}
    </EntitlementContext.Provider>
  );
}

export function useEntitlement() {
  const ctx = useContext(EntitlementContext);
  if (!ctx) {
    throw new Error("useEntitlement must be used within EntitlementProvider");
  }
  return ctx;
}
