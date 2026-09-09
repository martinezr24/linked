export const queryKeys = {
  relationship: ["relationship"] as const,
  goals: ["goals"] as const,
  events: ["events"] as const,
  eventsRange: (start: string, end: string) =>
    ["events", start, end] as const,
  checkIns: ["checkIns"] as const,
  asyncNotes: ["asyncNotes"] as const,
  widgetSummary: ["widgetSummary"] as const,
  photoToday: ["photoToday"] as const,
  photoHistory: (cursor?: string) => ["photoHistory", cursor ?? ""] as const,
  partnerPresence: ["partnerPresence"] as const,
  coupleDistance: ["coupleDistance"] as const,
  profile: ["profile"] as const,
  drawings: ["drawings"] as const,
  triviaGame: ["triviaGame"] as const,
  gridGame: (gameType: string) => ["gridGame", gameType] as const,
  gridStats: (gameType: string) => ["gridStats", gameType] as const,
  gameNotifications: ["gameNotifications"] as const,
  list: (listType: string, eventId?: string) =>
    ["list", listType, eventId ?? ""] as const,
  googleStatus: ["googleStatus"] as const,
  subscription: ["subscription"] as const,
};
