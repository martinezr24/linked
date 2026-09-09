package main

import (
	"crypto/hmac"
	"crypto/sha256"
	"database/sql"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"log"
	"math"
	"net/http"
	"net/url"
	"os"
	"strconv"
	"strings"
	"time"
)

const (
	plusEntitlementID     = "plus"
	revenueCatAPIBase     = "https://api.revenuecat.com/v1"
	maxWebhookBodyBytes   = 1 << 20 // 1 MiB
	webhookHMACToleranceS = int64(300)
)

// relationshipHasAccess is true when either partner holds an active,
// trialing, or grace-period subscription that has not expired.
func relationshipHasAccess(relationshipID string) (bool, error) {
	var ok bool
	err := db.QueryRow(
		`SELECT EXISTS (
            SELECT 1 FROM subscriptions s
            JOIN users u ON u.id = s.user_id
            WHERE u.relationship_id = $1::uuid
              AND s.status IN ('active', 'trialing', 'grace')
              AND (s.expires_at IS NULL OR s.expires_at > NOW())
         )`,
		relationshipID,
	).Scan(&ok)
	return ok, err
}

func entitlementEnforced() bool {
	return strings.EqualFold(strings.TrimSpace(os.Getenv("ENFORCE_ENTITLEMENT")), "true")
}

type subscriptionStatusDTO struct {
	Entitled  bool    `json:"entitled"`
	IsTrial   bool    `json:"isTrial"`
	ExpiresAt *string `json:"expiresAt,omitempty"`
	PaidByMe  bool    `json:"paidByMe"`
	ProductID *string `json:"productId,omitempty"`
}

func loadSubscriptionStatus(userID, relationshipID string) (subscriptionStatusDTO, error) {
	dto := subscriptionStatusDTO{}
	// When enforcement is off (local/dev), treat everyone as entitled so the
	// client paywall does not block pairing flows before store setup is ready.
	if !entitlementEnforced() {
		dto.Entitled = true
		return dto, nil
	}
	entitled, err := relationshipHasAccess(relationshipID)
	if err != nil {
		return dto, err
	}
	dto.Entitled = entitled
	if !entitled {
		return dto, nil
	}

	var (
		ownerID   string
		isTrial   bool
		expiresAt sql.NullTime
		productID sql.NullString
	)
	err = db.QueryRow(
		`SELECT u.id::text, s.is_trial, s.expires_at, s.product_id
         FROM subscriptions s
         JOIN users u ON u.id = s.user_id
         WHERE u.relationship_id = $1::uuid
           AND s.status IN ('active', 'trialing', 'grace')
           AND (s.expires_at IS NULL OR s.expires_at > NOW())
         ORDER BY s.expires_at DESC NULLS LAST
         LIMIT 1`,
		relationshipID,
	).Scan(&ownerID, &isTrial, &expiresAt, &productID)
	if err == sql.ErrNoRows {
		return dto, nil
	}
	if err != nil {
		return dto, err
	}
	dto.IsTrial = isTrial
	dto.PaidByMe = ownerID == userID
	if expiresAt.Valid {
		iso := expiresAt.Time.UTC().Format(time.RFC3339)
		dto.ExpiresAt = &iso
	}
	if productID.Valid && productID.String != "" {
		p := productID.String
		dto.ProductID = &p
	}
	return dto, nil
}

func handleSubscriptionStatus(w http.ResponseWriter, r *http.Request) {
	if applyCORS(w, r) || r.Method != http.MethodGet {
		if r.Method != http.MethodGet && r.Method != http.MethodOptions {
			http.Error(w, "method not allowed", http.StatusMethodNotAllowed)
		}
		return
	}
	deviceID, ok := requireDeviceID(w, r)
	if !ok {
		return
	}
	user, err := getOrCreateUser(deviceID)
	if err != nil || user.RelationshipID == nil {
		http.Error(w, "not paired", http.StatusForbidden)
		return
	}
	dto, err := loadSubscriptionStatus(user.ID, *user.RelationshipID)
	if err != nil {
		http.Error(w, "db error", http.StatusInternalServerError)
		return
	}
	json.NewEncoder(w).Encode(dto)
}

func handleSubscriptionSync(w http.ResponseWriter, r *http.Request) {
	if applyCORS(w, r) || r.Method != http.MethodPost {
		if r.Method != http.MethodPost && r.Method != http.MethodOptions {
			http.Error(w, "method not allowed", http.StatusMethodNotAllowed)
		}
		return
	}
	deviceID, ok := requireDeviceID(w, r)
	if !ok {
		return
	}
	user, err := getOrCreateUser(deviceID)
	if err != nil {
		http.Error(w, "db error", http.StatusInternalServerError)
		return
	}
	if err := syncSubscriberFromRevenueCat(deviceID); err != nil {
		log.Printf("subscription sync failed for %s: %v", deviceID, err)
		http.Error(w, "sync failed", http.StatusBadGateway)
		return
	}
	if user.RelationshipID != nil {
		broadcastServerEvent(*user.RelationshipID, "SYNC_ENTITLEMENT", map[string]any{})
		dto, err := loadSubscriptionStatus(user.ID, *user.RelationshipID)
		if err != nil {
			http.Error(w, "db error", http.StatusInternalServerError)
			return
		}
		json.NewEncoder(w).Encode(dto)
		return
	}
	json.NewEncoder(w).Encode(subscriptionStatusDTO{Entitled: false})
}

// --- RevenueCat REST ---

type rcSubscriberResponse struct {
	Subscriber struct {
		Entitlements map[string]struct {
			ExpiresDate            *string `json:"expires_date"`
			ProductIdentifier      string  `json:"product_identifier"`
			PurchaseDate           *string `json:"purchase_date"`
			GracePeriodExpiresDate *string `json:"grace_period_expires_date"`
		} `json:"entitlements"`
		Subscriptions map[string]struct {
			ExpiresDate             *string `json:"expires_date"`
			PeriodType              string  `json:"period_type"`
			Store                   string  `json:"store"`
			UnsubscribeDetectedAt   *string `json:"unsubscribe_detected_at"`
			BillingIssuesDetectedAt *string `json:"billing_issues_detected_at"`
			IsSandbox               bool    `json:"is_sandbox"`
			OriginalPurchaseDate    *string `json:"original_purchase_date"`
			StoreTransactionID      string  `json:"store_transaction_id"`
		} `json:"subscriptions"`
		OriginalAppUserID string `json:"original_app_user_id"`
	} `json:"subscriber"`
}

func fetchRevenueCatSubscriber(appUserID string) (*rcSubscriberResponse, error) {
	secret := strings.TrimSpace(os.Getenv("REVENUECAT_SECRET_KEY"))
	if secret == "" {
		return nil, errors.New("REVENUECAT_SECRET_KEY not set")
	}
	req, err := http.NewRequest(
		http.MethodGet,
		fmt.Sprintf("%s/subscribers/%s", revenueCatAPIBase, url.PathEscape(appUserID)),
		nil,
	)
	if err != nil {
		return nil, err
	}
	req.Header.Set("Authorization", "Bearer "+secret)
	req.Header.Set("Accept", "application/json")
	client := &http.Client{Timeout: 12 * time.Second}
	resp, err := client.Do(req)
	if err != nil {
		return nil, err
	}
	defer resp.Body.Close()
	body, _ := io.ReadAll(io.LimitReader(resp.Body, maxWebhookBodyBytes))
	if resp.StatusCode != http.StatusOK {
		return nil, fmt.Errorf("revenuecat HTTP %d: %s", resp.StatusCode, string(body))
	}
	var parsed rcSubscriberResponse
	if err := json.Unmarshal(body, &parsed); err != nil {
		return nil, err
	}
	return &parsed, nil
}

func parseRCTime(s *string) *time.Time {
	if s == nil || strings.TrimSpace(*s) == "" {
		return nil
	}
	t, err := time.Parse(time.RFC3339, strings.TrimSpace(*s))
	if err != nil {
		t, err = time.Parse(time.RFC3339Nano, strings.TrimSpace(*s))
		if err != nil {
			return nil
		}
	}
	utc := t.UTC()
	return &utc
}

func upsertSubscriptionFromRC(appUserID string, sub *rcSubscriberResponse) error {
	user, err := getOrCreateUser(appUserID)
	if err != nil {
		return err
	}

	ent, hasPlus := sub.Subscriber.Entitlements[plusEntitlementID]
	status := "inactive"
	isTrial := false
	var expiresAt *time.Time
	var productID string
	var originalTxn string
	environment := "PRODUCTION"

	if hasPlus {
		productID = ent.ProductIdentifier
		expiresAt = parseRCTime(ent.ExpiresDate)
		grace := parseRCTime(ent.GracePeriodExpiresDate)
		now := time.Now().UTC()

		if grace != nil && grace.After(now) {
			status = "grace"
			expiresAt = grace
		} else if expiresAt == nil || expiresAt.After(now) {
			status = "active"
		} else {
			status = "expired"
		}

		if storeSub, ok := sub.Subscriber.Subscriptions[productID]; ok {
			if strings.EqualFold(storeSub.PeriodType, "trial") {
				isTrial = true
				if status == "active" {
					status = "trialing"
				}
			}
			if storeSub.IsSandbox {
				environment = "SANDBOX"
			}
			if storeSub.StoreTransactionID != "" {
				originalTxn = storeSub.StoreTransactionID
			}
			if storeSub.BillingIssuesDetectedAt != nil && status == "active" {
				status = "grace"
			}
		}
	} else {
		// No plus entitlement — keep a row so we can show cancelled/expired state.
		status = "inactive"
	}

	_, err = db.Exec(
		`INSERT INTO subscriptions (
            user_id, app_user_id, original_transaction_id, product_id,
            status, is_trial, expires_at, environment, updated_at
         ) VALUES ($1::uuid, $2, NULLIF($3,''), NULLIF($4,''), $5, $6, $7, $8, NOW())
         ON CONFLICT (app_user_id) DO UPDATE SET
            user_id = EXCLUDED.user_id,
            original_transaction_id = COALESCE(NULLIF(EXCLUDED.original_transaction_id,''), subscriptions.original_transaction_id),
            product_id = COALESCE(NULLIF(EXCLUDED.product_id,''), subscriptions.product_id),
            status = EXCLUDED.status,
            is_trial = EXCLUDED.is_trial,
            expires_at = EXCLUDED.expires_at,
            environment = EXCLUDED.environment,
            updated_at = NOW()`,
		user.ID, appUserID, originalTxn, productID, status, isTrial, expiresAt, environment,
	)
	return err
}

func syncSubscriberFromRevenueCat(appUserID string) error {
	sub, err := fetchRevenueCatSubscriber(appUserID)
	if err != nil {
		return err
	}
	return upsertSubscriptionFromRC(appUserID, sub)
}

// --- Webhook ---

type rcWebhookEnvelope struct {
	APIVersion string `json:"api_version"`
	Event      struct {
		ID        string `json:"id"`
		Type      string `json:"type"`
		AppUserID string `json:"app_user_id"`
	} `json:"event"`
}

func verifyWebhookAuthorization(header string) bool {
	secret := strings.TrimSpace(os.Getenv("REVENUECAT_WEBHOOK_SECRET"))
	if secret == "" {
		// Misconfigured — reject rather than accept open webhooks.
		return false
	}
	return hmac.Equal([]byte(strings.TrimSpace(header)), []byte(secret))
}

func verifyWebhookHMAC(payload []byte, header, secret string) bool {
	if secret == "" || header == "" {
		return false
	}
	parts := map[string]string{}
	for _, p := range strings.Split(header, ",") {
		kv := strings.SplitN(p, "=", 2)
		if len(kv) == 2 {
			parts[kv[0]] = kv[1]
		}
	}
	timestamp := parts["t"]
	expected := parts["v1"]
	if timestamp == "" || expected == "" {
		return false
	}
	mac := hmac.New(sha256.New, []byte(secret))
	mac.Write([]byte(fmt.Sprintf("%s.%s", timestamp, string(payload))))
	computed := hex.EncodeToString(mac.Sum(nil))
	if !hmac.Equal([]byte(computed), []byte(expected)) {
		return false
	}
	ts, err := strconv.ParseInt(timestamp, 10, 64)
	if err != nil {
		return false
	}
	return math.Abs(float64(time.Now().Unix()-ts)) <= float64(webhookHMACToleranceS)
}

func handleRevenueCatWebhook(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodPost {
		http.Error(w, "method not allowed", http.StatusMethodNotAllowed)
		return
	}

	raw, err := io.ReadAll(io.LimitReader(r.Body, maxWebhookBodyBytes))
	if err != nil {
		http.Error(w, "read error", http.StatusBadRequest)
		return
	}

	if !verifyWebhookAuthorization(r.Header.Get("Authorization")) {
		http.Error(w, "unauthorized", http.StatusUnauthorized)
		return
	}
	if signing := strings.TrimSpace(os.Getenv("REVENUECAT_WEBHOOK_SIGNING_SECRET")); signing != "" {
		if !verifyWebhookHMAC(raw, r.Header.Get("X-RevenueCat-Webhook-Signature"), signing) {
			http.Error(w, "unauthorized", http.StatusUnauthorized)
			return
		}
	}

	var envelope rcWebhookEnvelope
	if err := json.Unmarshal(raw, &envelope); err != nil || envelope.Event.ID == "" {
		// Malformed — acknowledge so RC stops retrying; log for a human.
		log.Printf("revenuecat webhook: malformed payload: %v", err)
		w.WriteHeader(http.StatusOK)
		return
	}

	var already bool
	_ = db.QueryRow(
		`SELECT EXISTS (SELECT 1 FROM subscription_events WHERE event_id = $1)`,
		envelope.Event.ID,
	).Scan(&already)
	if already {
		w.WriteHeader(http.StatusOK)
		return
	}

	appUserID := strings.TrimSpace(envelope.Event.AppUserID)
	if appUserID == "" {
		log.Printf("revenuecat webhook %s: missing app_user_id", envelope.Event.ID)
		w.WriteHeader(http.StatusOK)
		return
	}

	if err := syncSubscriberFromRevenueCat(appUserID); err != nil {
		log.Printf("revenuecat webhook %s sync failed: %v", envelope.Event.ID, err)
		// Transient — ask RC to retry.
		http.Error(w, "sync failed", http.StatusBadGateway)
		return
	}

	_, _ = db.Exec(
		`INSERT INTO subscription_events (event_id) VALUES ($1) ON CONFLICT DO NOTHING`,
		envelope.Event.ID,
	)

	user, err := getOrCreateUser(appUserID)
	if err == nil && user.RelationshipID != nil {
		broadcastServerEvent(*user.RelationshipID, "SYNC_ENTITLEMENT", map[string]any{
			"eventType": envelope.Event.Type,
		})
	}

	w.WriteHeader(http.StatusOK)
}

// --- Entitlement middleware ---

func entitlementPathAllowed(path string) bool {
	if path == "/health" || path == "/privacy" || path == "/support" || path == "/terms" || path == "/ws" {
		return true
	}
	prefixes := []string{
		"/i/",
		"/api/pairing/",
		"/api/account/",
		"/api/profile",
		"/api/subscription/",
		"/api/webhooks/",
		"/api/google/callback",
		"/api/dev/",
	}
	for _, p := range prefixes {
		if strings.HasPrefix(path, p) {
			return true
		}
	}
	return false
}

func writePaymentRequired(w http.ResponseWriter) {
	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(http.StatusPaymentRequired)
	_ = json.NewEncoder(w).Encode(map[string]any{
		"error":   "payment_required",
		"message": "Orbit Plus is required to continue.",
	})
}

func requireEntitlement(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if !entitlementEnforced() || entitlementPathAllowed(r.URL.Path) {
			next.ServeHTTP(w, r)
			return
		}

		deviceID := r.Header.Get("X-Device-Id")
		if deviceID == "" {
			// Let the handler reject missing device IDs as usual.
			next.ServeHTTP(w, r)
			return
		}

		relationshipID, err := getRelationshipIDForDevice(deviceID)
		if err != nil {
			if errors.Is(err, errNotPaired) {
				// Pairing gate is client-side; unpaired callers of protected
				// routes still get 403 from handlers. Don't 402 them.
				next.ServeHTTP(w, r)
				return
			}
			http.Error(w, "db error", http.StatusInternalServerError)
			return
		}

		ok, err := relationshipHasAccess(relationshipID)
		if err != nil {
			http.Error(w, "db error", http.StatusInternalServerError)
			return
		}
		if !ok {
			writePaymentRequired(w)
			return
		}
		next.ServeHTTP(w, r)
	})
}

func registerSubscriptionRoutes() {
	http.HandleFunc("/api/subscription/status", handleSubscriptionStatus)
	http.HandleFunc("/api/subscription/sync", handleSubscriptionSync)
	http.HandleFunc("/api/webhooks/revenuecat", handleRevenueCatWebhook)
}
