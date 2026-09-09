# Orbit — Subscription store setup checklist

Complete these steps outside the codebase before enabling `ENFORCE_ENTITLEMENT=true` in production. Code in this PR assumes the product IDs and entitlement IDs below.

## App Store Connect

1. Accept the **Paid Apps** agreement and complete banking + tax (nothing works until this clears).
2. Create one **Subscription Group** named `Orbit Plus`.
3. Add two auto-renewable subscriptions:
   - Monthly: product ID `orbit_plus_monthly`
   - Yearly: product ID `orbit_plus_yearly` (price ≈ 10× monthly for a slight discount)
4. Attach a **7-day free trial** introductory offer to both products (same subscription group so Apple enforces one trial per Apple ID).
5. Create a **Sandbox Tester** Apple ID for TestFlight / sandbox purchases.
6. Generate an **In-App Purchase Key** (App Store Connect → Users and Access → Integrations → In-App Purchase) and download the `.p8` for RevenueCat.

## RevenueCat

1. Create a project and an iOS app with bundle ID `com.martinez.orbit`.
2. Upload the In-App Purchase key from App Store Connect.
3. Create entitlement ID: `plus`
4. Attach both products to the `plus` entitlement.
5. Create a default **Offering** with packages:
   - `$rc_monthly` → `orbit_plus_monthly`
   - `$rc_annual` → `orbit_plus_yearly`
6. Copy the **public Apple API key** (`appl_…`) into EAS as `EXPO_PUBLIC_REVENUECAT_IOS_API_KEY`.
7. Copy the **secret API key** (`sk_…`) into Fly as `REVENUECAT_SECRET_KEY`.
8. Add a webhook:
   - URL: `https://linked.fly.dev/api/webhooks/revenuecat`
   - Authorization header: a long random secret → Fly `REVENUECAT_WEBHOOK_SECRET`
   - Optionally enable HMAC signing → Fly `REVENUECAT_WEBHOOK_SIGNING_SECRET`
   - Send both production and sandbox events while testing

## Fly / EAS secrets

```bash
# Backend (Fly)
fly secrets set \
  REVENUECAT_SECRET_KEY=sk_... \
  REVENUECAT_WEBHOOK_SECRET='Bearer <random>' \
  REVENUECAT_WEBHOOK_SIGNING_SECRET=... \
  ENFORCE_ENTITLEMENT=false   # flip to true after sandbox verification

# Frontend (EAS / app config)
# EXPO_PUBLIC_REVENUECAT_IOS_API_KEY=appl_...
```

## After code ships

1. Build a new iOS **dev client** (native module — Expo Go will not work).
2. Pair two devices, purchase the trial on one, confirm the other unlocks via webhook.
3. Set `ENFORCE_ENTITLEMENT=true` and re-test that unpaid paired devices hit the paywall / 402.
