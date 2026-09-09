package main

import (
	"crypto/hmac"
	"crypto/sha256"
	"encoding/hex"
	"fmt"
	"testing"
	"time"
)

func TestVerifyWebhookHMAC(t *testing.T) {
	secret := "test-signing-secret"
	body := []byte(`{"api_version":"1.0","event":{"id":"evt_1"}}`)
	ts := fmt.Sprintf("%d", time.Now().Unix())
	mac := hmac.New(sha256.New, []byte(secret))
	mac.Write([]byte(fmt.Sprintf("%s.%s", ts, string(body))))
	sig := hex.EncodeToString(mac.Sum(nil))
	header := fmt.Sprintf("t=%s,v1=%s", ts, sig)

	if !verifyWebhookHMAC(body, header, secret) {
		t.Fatal("expected valid signature to pass")
	}
	if verifyWebhookHMAC(body, header, "wrong-secret") {
		t.Fatal("expected wrong secret to fail")
	}
	if verifyWebhookHMAC([]byte(`{}`), header, secret) {
		t.Fatal("expected mutated body to fail")
	}
}

func TestVerifyWebhookAuthorization(t *testing.T) {
	t.Setenv("REVENUECAT_WEBHOOK_SECRET", "Bearer secret-token")
	if !verifyWebhookAuthorization("Bearer secret-token") {
		t.Fatal("expected matching auth header")
	}
	if verifyWebhookAuthorization("Bearer other") {
		t.Fatal("expected mismatch to fail")
	}
	t.Setenv("REVENUECAT_WEBHOOK_SECRET", "")
	if verifyWebhookAuthorization("Bearer secret-token") {
		t.Fatal("empty secret must reject")
	}
}

func TestEntitlementPathAllowed(t *testing.T) {
	cases := map[string]bool{
		"/health":                     true,
		"/privacy":                    true,
		"/terms":                      true,
		"/support":                    true,
		"/ws":                         true,
		"/i/123456":                   true,
		"/api/pairing/generate":       true,
		"/api/account/delete":         true,
		"/api/profile":                true,
		"/api/profile/push-token":     true,
		"/api/subscription/status":    true,
		"/api/webhooks/revenuecat":    true,
		"/api/google/callback":        true,
		"/api/dev/pair-solo":          true,
		"/api/photos":                 false,
		"/api/games/grid":             false,
		"/api/widget/summary":         false,
	}
	for path, want := range cases {
		if got := entitlementPathAllowed(path); got != want {
			t.Errorf("entitlementPathAllowed(%q)=%v want %v", path, got, want)
		}
	}
}
