export type LiveEventName =
  | "ride.updated"
  | "capacity.updated"
  | "hold.expiring"
  | "leaderboard.updated";

export interface LiveRide {
  id: string;
  slug: string;
  name: string;
  category: string;
  minimum_height_cm: number | null;
  status: string;
  estimated_wait_mins: number;
  updated_at: string;
}

export interface CapacityTicketType {
  id: string;
  remainingAdmissions: number;
  available: boolean;
}

export interface LeaderboardEntry {
  rank: number;
  displayName: string;
  score: number;
  achievedAt: string;
}

export interface LiveEventData {
  "ride.updated": { ride: LiveRide };
  "capacity.updated": { date: string; ticketTypes: CapacityTicketType[] };
  "hold.expiring": { bookingId: string; expiresAt: string };
  "leaderboard.updated": {
    gameId: string;
    period: "daily" | "weekly" | "all-time";
    entries: LeaderboardEntry[];
  };
}

export type LiveEvent<K extends LiveEventName = LiveEventName> = {
  [Name in K]: { id: string; event: Name; data: LiveEventData[Name] }
}[K];
