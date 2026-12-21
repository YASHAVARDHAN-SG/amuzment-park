export type UserRole = "visitor" | "operator" | "admin";

export interface User {
  id?: string;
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

export interface AddOn {
  id: string;
  slug: string;
  name: string;
  description: string;
  price_cents: number;
  per_admission: boolean;
}

export interface TicketAvailability {
  id: string;
  remainingAdmissions: number;
  available: boolean;
}

export interface AvailabilityResponse {
  date: string;
  ticketTypes: TicketAvailability[];
}

export interface Ride {
  id: string;
  slug: string;
  name: string;
  category: string;
  minimum_height_cm: number | null;
  status: "open" | "maintenance" | "closed";
  estimated_wait_mins: number;
  updated_at?: string;
}

export interface Ticket {
  id: string;
  token: string;
  usedAt: string | null;
}

export type BookingStatus = "pending" | "confirmed" | "expired" | "cancelled";

export interface Booking {
  id: string;
  visit_date: string;
  quantity: number;
  guest_count: number;
  total_cents: number;
  status: BookingStatus;
  expires_at?: string;
  created_at?: string;
  ticket_name: string;
  tickets: Ticket[];
}

export interface BookingGuestInput {
  name: string;
  email: string;
}

export interface BookingGuestDetail extends BookingGuestInput {
  guest_number: number;
}

export interface BookingAddOnDetail {
  id: string;
  slug: string;
  name: string;
  description: string;
  quantity: number;
  unit_price_cents: number;
  line_total_cents: number;
  per_admission: boolean;
}

export interface BookingDetailResponse {
  booking: Booking;
  guests: BookingGuestDetail[];
  addOns: BookingAddOnDetail[];
  promo: { code: string; discountCents: number } | null;
  tickets: Ticket[];
}

export interface PromoValidationResponse {
  code: string;
  discountCents: number;
  eligible: boolean;
}

export interface AdminSummary {
  ticketsSold: number;
  revenueCents: number;
  visitorsToday: number;
  gamePlaysToday?: number;
  gamePointsToday?: number;
  rides: Ride[];
}

export interface StaffOperationsCapacity {
  date: string;
  soldAdmissions: number;
  remainingAdmissions: number;
}

export interface StaffOperations {
  capacity: StaffOperationsCapacity[];
  entriesToday: number;
  rides: Ride[];
}

export interface OperatorInvitation {
  invitationId: string;
  name: string;
  email: string;
  inviteToken: string;
  expiresAt: string;
}

export interface EntryValidationResponse {
  message: string;
  entryId: string;
  enteredAt: string;
}
