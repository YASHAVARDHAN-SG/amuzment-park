export type UserRole = "visitor" | "operator" | "admin";

export interface User {
  name: string;
  email: string;
  role: UserRole;
}

export interface TicketType {
  id: string;
  slug: string;
  name: string;
  description: string;
  price_cents: number;
  daily_capacity: number;
  admissions_per_pass: number;
}

export interface Ride {
  id: string;
  slug: string;
  name: string;
  category: string;
  minimum_height_cm: number | null;
  status: "open" | "maintenance" | "closed";
  estimated_wait_mins: number;
}

export interface Ticket {
  id: string;
  token: string;
  usedAt: string | null;
}

export interface Booking {
  id: string;
  visit_date: string;
  quantity: number;
  guest_count: number;
  total_cents: number;
  status: "pending" | "confirmed" | "expired";
  created_at: string;
  ticket_name: string;
  tickets: Ticket[];
}

export interface AdminSummary {
  ticketsSold: number;
  revenueCents: number;
  visitorsToday: number;
  rides: Ride[];
}
