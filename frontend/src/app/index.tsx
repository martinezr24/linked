import { type Href, Redirect } from "expo-router";

import { useEntitlement } from "@/context/EntitlementProvider";
import { useRelationship } from "@/context/RelationshipContext";

export default function Index() {
  const { isReady, isPaired } = useRelationship();
  const { isReady: entitlementReady, hasAccess } = useEntitlement();

  if (!isReady || !entitlementReady) {
    return null;
  }

  if (!isPaired) {
    return <Redirect href="/pair" />;
  }

  if (!hasAccess) {
    return <Redirect href={"/paywall" as Href} />;
  }

  return <Redirect href={"/(tabs)" as Href} />;
}
