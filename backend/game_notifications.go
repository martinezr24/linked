package main

import (
	"database/sql"
	"encoding/json"
	"fmt"
	"net/http"
	"strings"

	"github.com/martinezr24/linked-backend/internal/games"
)

// Game titles used in push copy. Keep in sync with the frontend catalog
// (frontend/src/games/catalog.ts).
var gameTitles = map[string]string{
	games.Connect4Type:   "Connect 4",
	games.TicTacToeType:  "Tic-Tac-Toe",
	games.WordGuessType:  "Word Guess",
	games.DotsBoxesType:  "Dots & Boxes",
	games.BattleshipType: "Battleship",
	triviaGameType:       "Trivia",
}

const triviaGameType = "trivia"

// gameTurnNotifyEnabled reports whether the user wants turn pushes for this
// game. Absent rows mean enabled: the feature is opt-out.
func gameTurnNotifyEnabled(userID, gameType string) bool {
	var enabled bool
	err := db.QueryRow(
		`SELECT enabled FROM game_notification_prefs
         WHERE user_id = $1::uuid AND game_type = $2`,
		userID, gameType,
	).Scan(&enabled)
	if err != nil {
		// Missing row (or an unreadable pref) falls back to the opt-out default.
		return true
	}
	return enabled
}

// sendTurnAlert pushes a turn alert, skipping recipients who muted the game or
// already have the app open — those get the live websocket update instead.
// bodyFmt takes the actor's display name as its single verb.
func sendTurnAlert(relationshipID, gameID, gameType, actorID, recipientID, heading, bodyFmt string) {
	if recipientID == "" || recipientID == actorID {
		return
	}
	if !gameTurnNotifyEnabled(recipientID, gameType) {
		return
	}
	if hub.IsUserConnected(relationshipID, recipientID) {
		return
	}

	var actorName sql.NullString
	_ = db.QueryRow(`SELECT display_name FROM users WHERE id = $1`, actorID).Scan(&actorName)
	name := strings.TrimSpace(actorName.String)
	if name == "" {
		name = "Your partner"
	}

	notifyPartnerPush(recipientID, heading, fmt.Sprintf(bodyFmt, name), map[string]any{
		"kind":     "game_turn",
		"gameType": gameType,
		"gameId":   gameID,
	})
}

// notifyGameTurn alerts recipientID that the grid game has passed to them.
func notifyGameTurn(relationshipID, gameID, gameType, actorID, recipientID string) {
	title, ok := gameTitles[gameType]
	if !ok {
		title = "your game"
	}

	heading := "🎮 Your turn in " + title
	bodyFmt := "%s just played. Your move."
	if gameType == games.WordGuessType {
		// Collaborative rather than competitive — don't frame it as a duel.
		heading = "🔤 Your guess in " + title
		bodyFmt = "%s took a guess. Your turn to crack it."
	}

	sendTurnAlert(relationshipID, gameID, gameType, actorID, recipientID, heading, bodyFmt)
}

// notifyTriviaTurn alerts the partner in the separate trivia system, where the
// prompt differs depending on whether a question was asked or answered.
func notifyTriviaTurn(relationshipID, gameID, actorID, recipientID, bodyFmt string) {
	sendTurnAlert(relationshipID, gameID, triviaGameType, actorID, recipientID, "❓ Trivia", bodyFmt)
}

// handleGameNotificationPrefs reads and writes the per-game turn-alert toggles
// for the calling user.
func handleGameNotificationPrefs(w http.ResponseWriter, r *http.Request) {
	if applyCORS(w, r) {
		return
	}
	deviceID, ok := requireDeviceID(w, r)
	if !ok {
		return
	}
	user, err := getOrCreateUser(deviceID)
	if err != nil {
		http.Error(w, "user error", http.StatusInternalServerError)
		return
	}

	switch r.Method {
	case http.MethodGet:
		prefs := make(map[string]bool, len(gameTitles))
		for gameType := range gameTitles {
			prefs[gameType] = true
		}
		rows, err := db.Query(
			`SELECT game_type, enabled FROM game_notification_prefs WHERE user_id = $1::uuid`,
			user.ID,
		)
		if err != nil {
			http.Error(w, "db error", http.StatusInternalServerError)
			return
		}
		defer rows.Close()
		for rows.Next() {
			var gameType string
			var enabled bool
			if rows.Scan(&gameType, &enabled) == nil {
				if _, known := gameTitles[gameType]; known {
					prefs[gameType] = enabled
				}
			}
		}
		json.NewEncoder(w).Encode(prefs)

	case http.MethodPut:
		var body struct {
			GameType string `json:"gameType"`
			Enabled  *bool  `json:"enabled"`
		}
		if err := json.NewDecoder(r.Body).Decode(&body); err != nil || body.Enabled == nil {
			http.Error(w, "invalid body", http.StatusBadRequest)
			return
		}
		if _, known := gameTitles[body.GameType]; !known {
			http.Error(w, "unknown game type", http.StatusBadRequest)
			return
		}
		_, err := db.Exec(
			`INSERT INTO game_notification_prefs (user_id, game_type, enabled)
             VALUES ($1::uuid, $2, $3)
             ON CONFLICT (user_id, game_type)
             DO UPDATE SET enabled = EXCLUDED.enabled, updated_at = NOW()`,
			user.ID, body.GameType, *body.Enabled,
		)
		if err != nil {
			http.Error(w, "db error", http.StatusInternalServerError)
			return
		}
		json.NewEncoder(w).Encode(map[string]any{
			"gameType": body.GameType,
			"enabled":  *body.Enabled,
		})

	default:
		http.Error(w, "method not allowed", http.StatusMethodNotAllowed)
	}
}
