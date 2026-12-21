import { useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { motion } from "motion/react";
import { apiRequest, ApiError } from "../api";
import type {
  AddOn,
  AvailabilityResponse,
  BookingGuestInput,
  PromoValidationResponse,
  TicketType,
  User
} from "../types";

const currency = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" });

interface BookingWizardProps {
  ticketTypes: TicketType[];
  loadingTickets: boolean;
  visitDate: string;
  minDate: string;
  onVisitDateChange: (date: string) => void;
  availability: AvailabilityResponse | null;
  availabilityLoading: boolean;
  availabilityError: string;
  onRefreshAvailability: (date: string) => Promise<void>;
  token: string;
  user: User | null;
  prefersReducedMotion: boolean;
  issuedPromoCode?: string;
  onRequireAuth: (pendingTicket: TicketType) => void;
  onAuthExpired: () => void;
  onBookingCreated: () => Promise<void>;
  onNotice: (message: string) => void;
}

type StepNumber = 1 | 2 | 3 | 4;

const stepTitles: Record<StepNumber, string> = {
  1: "Choose date & tickets",
  2: "Guest details",
  3: "Add-ons & promo code",
  4: "Review & checkout"
};

export function BookingWizard({
  ticketTypes,
  loadingTickets,
  visitDate,
  minDate,
  onVisitDateChange,
  availability,
  availabilityLoading,
  availabilityError,
  onRefreshAvailability,
  token,
  user,
  prefersReducedMotion,
  issuedPromoCode,
  onRequireAuth,
  onAuthExpired,
  onBookingCreated,
  onNotice
}: BookingWizardProps) {
  const [step, setStep] = useState<StepNumber>(1);
  const [quantity, setQuantity] = useState(1);
  const [selectedTicket, setSelectedTicket] = useState<TicketType | null>(null);
  const [pendingAuthTicket, setPendingAuthTicket] = useState<TicketType | null>(null);
  const [guests, setGuests] = useState<BookingGuestInput[]>([]);
  const [guestErrors, setGuestErrors] = useState<Record<string, string>>({});
  const [addOns, setAddOns] = useState<AddOn[]>([]);
  const [addOnsLoading, setAddOnsLoading] = useState(false);
  const [addOnsError, setAddOnsError] = useState("");
  const [selectedAddOns, setSelectedAddOns] = useState<Record<string, number>>({});
  const [promoInput, setPromoInput] = useState("");
  const [promoValidating, setPromoValidating] = useState(false);
  const [promoError, setPromoError] = useState("");
  const [validatedPromo, setValidatedPromo] = useState<PromoValidationResponse | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [submitStatus, setSubmitStatus] = useState("");
  const [submitError, setSubmitError] = useState("");
  const [holdLimitReached, setHoldLimitReached] = useState(false);
  const [createdHold, setCreatedHold] = useState<{
    id: string;
    totalCents: number;
    expiresAt: string;
  } | null>(null);

  const stepHeadingRef = useRef<HTMLHeadingElement>(null);
  const previousStepRef = useRef<StepNumber>(1);

  const availabilityMap = useMemo(() => {
    const map = new Map<string, { remainingAdmissions: number; available: boolean }>();
    if (availability && availability.date === visitDate) {
      for (const item of availability.ticketTypes) {
        map.set(item.id, {
          remainingAdmissions: item.remainingAdmissions,
          available: item.available
        });
      }
    }
    return map;
  }, [availability, visitDate]);

  const admissionsCount = selectedTicket ? quantity * selectedTicket.admissions_per_pass : 0;

  useEffect(() => {
    if (token && pendingAuthTicket) {
      const ticket = pendingAuthTicket;
      setPendingAuthTicket(null);
      startStep2(ticket);
    }
  }, [token, pendingAuthTicket]);

  useEffect(() => {
    if (issuedPromoCode && !promoInput) {
      setPromoInput(issuedPromoCode);
    }
  }, [issuedPromoCode, promoInput]);

  useEffect(() => {
    if (previousStepRef.current !== step) {
      previousStepRef.current = step;
      stepHeadingRef.current?.focus();
    }
  }, [step]);

  useEffect(() => {
    let active = true;
    setAddOnsLoading(true);
    setAddOnsError("");
    apiRequest<{ addOns: AddOn[] }>("/add-ons")
      .then((res) => {
        if (active) setAddOns(res.addOns);
      })
      .catch((error: unknown) => {
        if (active) setAddOnsError(error instanceof Error ? error.message : "Could not load add-ons.");
      })
      .finally(() => {
        if (active) setAddOnsLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  function syncGuestSlots(targetCount: number): BookingGuestInput[] {
    const next: BookingGuestInput[] = [];
    for (let index = 0; index < targetCount; index += 1) {
      const existing = guests[index];
      if (existing) {
        next.push(existing);
      } else if (index === 0 && user) {
        next.push({ name: user.name, email: user.email });
      } else {
        next.push({ name: "", email: "" });
      }
    }
    return next;
  }

  function startStep2(ticket: TicketType): void {
    const count = quantity * ticket.admissions_per_pass;
    setSelectedTicket(ticket);
    setGuests(syncGuestSlots(count));
    setGuestErrors({});
    setSubmitError("");
    setHoldLimitReached(false);
    setCreatedHold(null);
    setStep(2);
  }

  function handleChooseTicket(ticket: TicketType): void {
    if (visitDate < minDate) {
      setSubmitError("Choose a visit date from today onward.");
      return;
    }
    const avail = availabilityMap.get(ticket.id);
    const needed = quantity * ticket.admissions_per_pass;
    if (avail && (!avail.available || avail.remainingAdmissions < needed)) {
      setSubmitError(`Not enough admissions remain for ${ticket.name} on ${visitDate}.`);
      return;
    }
    if (!token) {
      setPendingAuthTicket(ticket);
      onRequireAuth(ticket);
      return;
    }
    startStep2(ticket);
  }

  function validateGuestsAndProceed(event: FormEvent<HTMLFormElement>): void {
    event.preventDefault();
    const nextErrors: Record<string, string> = {};
    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

    guests.forEach((guest, index) => {
      const trimmedName = guest.name.trim();
      const trimmedEmail = guest.email.trim();
      if (trimmedName.length < 1 || trimmedName.length > 100) {
        nextErrors[`name-${index}`] = `Enter Guest ${index + 1}'s full name (1–100 characters).`;
      }
      if (!emailRegex.test(trimmedEmail) || trimmedEmail.length > 254) {
        nextErrors[`email-${index}`] = `Enter a valid email address for Guest ${index + 1}.`;
      }
    });

    setGuestErrors(nextErrors);
    if (Object.keys(nextErrors).length > 0) return;

    setValidatedPromo(null);
    setPromoError("");
    setStep(3);
  }

  function updateAddOnQuantity(addOn: AddOn, delta: number): void {
    const current = selectedAddOns[addOn.id] ?? 0;
    const maxForAddOn = addOn.per_admission
      ? Math.max(1, Math.floor(100 / Math.max(1, admissionsCount)))
      : 20;
    const next = Math.max(0, Math.min(maxForAddOn, current + delta));
    setSelectedAddOns((prev) => {
      const copy = { ...prev };
      if (next === 0) {
        delete copy[addOn.id];
      } else {
        copy[addOn.id] = next;
      }
      return copy;
    });
  }

  async function handleValidatePromo(): Promise<void> {
    if (!selectedTicket || promoValidating) return;
    const code = promoInput.trim();
    if (!code) {
      setPromoError("Enter a promotion code to validate.");
      setValidatedPromo(null);
      return;
    }
    if (!token) {
      onAuthExpired();
      return;
    }
    setPromoValidating(true);
    setPromoError("");
    try {
      const result = await apiRequest<PromoValidationResponse>(
        "/promotions/validate",
        {
          method: "POST",
          body: JSON.stringify({
            code,
            ticketTypeId: selectedTicket.id,
            visitDate,
            quantity
          })
        },
        token
      );
      setValidatedPromo(result);
    } catch (error) {
      setValidatedPromo(null);
      if (error instanceof ApiError && error.status === 401) {
        onAuthExpired();
        return;
      }
      setPromoError(error instanceof Error ? error.message : "Could not validate promotion code.");
    } finally {
      setPromoValidating(false);
    }
  }

  async function handleConfirmAndCheckout(): Promise<void> {
    if (!selectedTicket || submitting) return;
    if (!token) {
      onAuthExpired();
      return;
    }
    setSubmitting(true);
    setSubmitError("");
    setHoldLimitReached(false);
    setSubmitStatus("Preparing your family’s park day…");

    const addOnPayload = Object.entries(selectedAddOns)
      .filter(([, qty]) => qty > 0)
      .map(([addOnId, qty]) => ({ addOnId, quantity: qty }));

    const trimmedGuests = guests.map((guest) => ({
      name: guest.name.trim(),
      email: guest.email.trim()
    }));

    try {
      const { booking } = await apiRequest<{
        booking: {
          id: string;
          status: "pending";
          totalCents: number;
          currency: string;
          expiresAt: string;
        };
      }>(
        "/bookings",
        {
          method: "POST",
          body: JSON.stringify({
            ticketTypeId: selectedTicket.id,
            visitDate,
            quantity,
            guests: trimmedGuests,
            addOns: addOnPayload,
            ...(validatedPromo?.eligible ? { promoCode: validatedPromo.code } : {})
          })
        },
        token
      );

      setCreatedHold({
        id: booking.id,
        totalCents: booking.totalCents,
        expiresAt: booking.expiresAt
      });
      setSubmitStatus("Starting checkout…");
      await onBookingCreated();

      const checkout = await apiRequest<{ checkoutUrl: string; expiresAt?: string }>(
        `/bookings/${booking.id}/checkout`,
        { method: "POST" },
        token
      );
      window.location.assign(checkout.checkoutUrl);
    } catch (error) {
      setSubmitStatus("");
      if (error instanceof ApiError) {
        if (error.status === 401) {
          onAuthExpired();
          return;
        }
        if (error.status === 429) {
          setHoldLimitReached(true);
          setSubmitError(error.message);
          return;
        }
        if (error.status === 409) {
          void onRefreshAvailability(visitDate);
          void onBookingCreated();
        }
      }
      const message = error instanceof Error ? error.message : "Could not complete booking.";
      setSubmitError(message);
      onNotice(message);
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="booking-wizard">
      <div className="wizard-steps" aria-label="Booking progress">
        {([1, 2, 3, 4] as StepNumber[]).map((num) => (
          <div
            key={num}
            className={`wizard-step-pill ${step === num ? "active" : ""} ${step > num ? "completed" : ""}`}
            aria-current={step === num ? "step" : undefined}
          >
            <span className="wizard-step-num" aria-hidden="true">{step > num ? "✓" : num}</span>
            <span>{stepTitles[num]}</span>
          </div>
        ))}
      </div>

      {step > 1 && selectedTicket && (
        <h3
          ref={stepHeadingRef}
          tabIndex={-1}
          className="wizard-step-heading"
        >
          Step {step} of 4: {stepTitles[step]}
        </h3>
      )}

      {step === 1 && (
        <>
          <div className="booking-controls">
            <label>
              <span>Visit date</span>
              <input
                aria-label="Visit date"
                type="date"
                min={minDate}
                value={visitDate}
                onChange={(event) => {
                  const nextDate = event.target.value;
                  onVisitDateChange(nextDate);
                  setSubmitError("");
                }}
              />
            </label>
            <label>
              <span>Pass quantity</span>
              <select
                aria-label="Number of passes"
                value={quantity}
                onChange={(event) => setQuantity(Number(event.target.value))}
              >
                {[1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map((number) => (
                  <option key={number} value={number}>
                    {number} {number === 1 ? "pass" : "passes"}
                  </option>
                ))}
              </select>
            </label>
            <div className="availability-meta" role="status">
              {availabilityLoading
                ? "Checking date availability…"
                : availabilityError
                  ? availabilityError
                  : availability?.date === visitDate
                    ? `Live availability shown for ${visitDate}`
                    : "Select a visit date"}
            </div>
            <span className="test-payment-note">Secure checkout · Stripe test mode</span>
          </div>

          {submitError && (
            <p className="form-message wizard-alert" role="alert">{submitError}</p>
          )}

          {loadingTickets ? (
            <motion.div className="ticket-loading-grid" role="status" initial={{ opacity: 0 }} animate={{ opacity: 1 }}>
              <span className="ticket-loading-orbit" aria-hidden="true">✦</span>
              <span className="loading-caption">Getting the park ready…</span>
            </motion.div>
          ) : (
            <div className="ticket-grid">
              {ticketTypes.map((ticket, index) => {
                const avail = availabilityMap.get(ticket.id);
                const neededAdmissions = quantity * ticket.admissions_per_pass;
                const isUnavailable = Boolean(
                  avail && (!avail.available || avail.remainingAdmissions < neededAdmissions)
                );
                const isPastDate = visitDate < minDate;
                return (
                  <motion.article
                    className={`ticket-card ticket-card-${index + 1}`}
                    key={ticket.id}
                    initial={prefersReducedMotion ? false : { opacity: 0, y: 18 }}
                    animate={{ opacity: 1, y: 0 }}
                    transition={{ duration: prefersReducedMotion ? 0 : 0.35, delay: prefersReducedMotion ? 0 : index * 0.06 }}
                    whileHover={prefersReducedMotion ? undefined : { y: -4 }}
                  >
                    <div className="ticket-card-top">
                      <span className="ticket-icon" aria-hidden="true">{index === 0 ? "☼" : index === 1 ? "✿" : "☾"}</span>
                      <span className="ticket-tag">{index === 1 ? "BEST VALUE" : index === 2 ? "LATE DAY" : "ALL DAY FUN"}</span>
                    </div>
                    <h3>{ticket.name}</h3>
                    <p>{ticket.description}</p>
                    <div className="ticket-price">
                      {currency.format(ticket.price_cents / 100)}
                      <small> / pass</small>
                    </div>
                    {ticket.admissions_per_pass > 1 && (
                      <div className="ticket-footnote">
                        Includes {ticket.admissions_per_pass} guest QR passes ({neededAdmissions} total guests)
                      </div>
                    )}
                    {avail && (
                      <div className="ticket-availability-line">
                        {avail.available
                          ? `${avail.remainingAdmissions} admissions remaining`
                          : "Sold out for this date"}
                      </div>
                    )}
                    <button
                      type="button"
                      className={`button ${index === 1 ? "button-dark" : "button-white"}`}
                      disabled={submitting || availabilityLoading || isUnavailable || isPastDate}
                      onClick={() => handleChooseTicket(ticket)}
                    >
                      {isUnavailable
                        ? "Unavailable for selection"
                        : "Choose this ticket"} <span aria-hidden="true">→</span>
                    </button>
                    <div className="ticket-footnote">
                      {isUnavailable ? "Try another date or smaller quantity" : "Capacity-limited · Next: Guest details"}
                    </div>
                  </motion.article>
                );
              })}
              {ticketTypes.length === 0 && (
                <div className="empty-state">
                  Ticket options are not ready yet. Please wait for ticket options or refresh the page.
                </div>
              )}
            </div>
          )}
        </>
      )}

      {step === 2 && selectedTicket && (
        <form className="cd-card wizard-panel" onSubmit={validateGuestsAndProceed} noValidate>
          <p className="wizard-summary-line">
            Selected: <strong>{selectedTicket.name}</strong> · {visitDate} · {quantity} {quantity === 1 ? "pass" : "passes"} ({admissionsCount}{" "}
            {admissionsCount === 1 ? "guest admission" : "guest admissions"})
          </p>
          <div className="guest-grid">
            {guests.map((guest, index) => {
              const nameErr = guestErrors[`name-${index}`];
              const emailErr = guestErrors[`email-${index}`];
              const nameErrId = `guest-name-err-${index}`;
              const emailErrId = `guest-email-err-${index}`;
              return (
                <fieldset className="guest-fieldset" key={index}>
                  <legend>Guest {index + 1}</legend>
                  <label>
                    <span>Guest {index + 1} full name</span>
                    <input
                      type="text"
                      value={guest.name}
                      maxLength={100}
                      aria-invalid={Boolean(nameErr)}
                      aria-describedby={nameErr ? nameErrId : undefined}
                      onChange={(event) => {
                        const val = event.target.value;
                        setGuests((prev) => prev.map((g, idx) => (idx === index ? { ...g, name: val } : g)));
                      }}
                      required
                    />
                    {nameErr && <span id={nameErrId} className="field-error" role="alert">{nameErr}</span>}
                  </label>
                  <label>
                    <span>Guest {index + 1} email</span>
                    <input
                      type="email"
                      value={guest.email}
                      maxLength={254}
                      aria-invalid={Boolean(emailErr)}
                      aria-describedby={emailErr ? emailErrId : undefined}
                      onChange={(event) => {
                        const val = event.target.value;
                        setGuests((prev) => prev.map((g, idx) => (idx === index ? { ...g, email: val } : g)));
                      }}
                      required
                    />
                    {emailErr && <span id={emailErrId} className="field-error" role="alert">{emailErr}</span>}
                  </label>
                </fieldset>
              );
            })}
          </div>
          <div className="wizard-actions">
            <button type="button" className="button button-outline-dark" onClick={() => setStep(1)}>
              ← Back to tickets
            </button>
            <button type="submit" className="button button-coral">
              Continue to add-ons →
            </button>
          </div>
        </form>
      )}

      {step === 3 && selectedTicket && (
        <div className="cd-card wizard-panel">
          {addOnsLoading && <p role="status">Loading optional add-ons…</p>}
          {addOnsError && <p className="form-message" role="alert">{addOnsError}</p>}

          {!addOnsLoading && addOns.length > 0 && (
            <div className="addons-section">
              <h4>Optional park add-ons</h4>
              <div className="addons-grid">
                {addOns.map((addOn) => {
                  const qty = selectedAddOns[addOn.id] ?? 0;
                  return (
                    <div className="addon-card" key={addOn.id}>
                      <div>
                        <strong>{addOn.name}</strong>
                        <p>{addOn.description}</p>
                        <small>
                          {currency.format(addOn.price_cents / 100)} {addOn.per_admission ? `per guest (${admissionsCount} guests)` : "per booking"}
                        </small>
                      </div>
                      <div className="addon-qty-controls">
                        <button
                          type="button"
                          className="qty-btn"
                          aria-label={`Decrease ${addOn.name} quantity`}
                          disabled={qty === 0}
                          onClick={() => updateAddOnQuantity(addOn, -1)}
                        >
                          −
                        </button>
                        <span aria-live="polite" className="qty-value">{qty}</span>
                        <button
                          type="button"
                          className="qty-btn"
                          aria-label={`Increase ${addOn.name} quantity`}
                          onClick={() => updateAddOnQuantity(addOn, 1)}
                        >
                          +
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          <div className="promo-section">
            <h4>Promotion or reward code</h4>
            {issuedPromoCode && (
              <p className="promo-reward-hint">
                Reward code ready: <code>{issuedPromoCode}</code>{" "}
                <button
                  type="button"
                  className="text-link"
                  onClick={() => setPromoInput(issuedPromoCode)}
                >
                  Fill code
                </button>
              </p>
            )}
            <div className="promo-input-row">
              <label className="promo-label">
                <span>Promo code</span>
                <input
                  type="text"
                  value={promoInput}
                  maxLength={100}
                  placeholder="Enter promo code"
                  aria-describedby={promoError ? "promo-error" : undefined}
                  onChange={(event) => {
                    setPromoInput(event.target.value);
                    setValidatedPromo(null);
                    setPromoError("");
                  }}
                />
              </label>
              <button
                type="button"
                className="button button-dark"
                disabled={promoValidating}
                onClick={() => void handleValidatePromo()}
              >
                {promoValidating ? "Validating…" : "Apply promo"}
              </button>
            </div>
            {promoError && <p id="promo-error" className="field-error" role="alert">{promoError}</p>}
            {validatedPromo?.eligible && (
              <p className="promo-success" role="status">
                Code <strong>{validatedPromo.code}</strong> applied: {currency.format(validatedPromo.discountCents / 100)} ticket discount.
              </p>
            )}
          </div>

          <div className="wizard-actions">
            <button type="button" className="button button-outline-dark" onClick={() => setStep(2)}>
              ← Back to guests
            </button>
            <button type="button" className="button button-coral" onClick={() => setStep(4)}>
              Review booking →
            </button>
          </div>
        </div>
      )}

      {step === 4 && selectedTicket && (
        <div className="cd-card wizard-panel">
          <div className="review-grid">
            <div>
              <h4>Visit summary</h4>
              <p><strong>Ticket:</strong> {selectedTicket.name}</p>
              <p><strong>Date:</strong> {visitDate}</p>
              <p><strong>Quantity:</strong> {quantity} {quantity === 1 ? "pass" : "passes"} ({admissionsCount} admissions)</p>
              <p>
                <strong>Promo:</strong>{" "}
                {validatedPromo?.eligible
                  ? `${validatedPromo.code} (−${currency.format(validatedPromo.discountCents / 100)} off tickets)`
                  : "None"}
              </p>
            </div>
            <div>
              <h4>Guests ({guests.length})</h4>
              <ul className="review-list">
                {guests.map((guest, idx) => (
                  <li key={idx}>{guest.name} ({guest.email})</li>
                ))}
              </ul>
              {Object.keys(selectedAddOns).length > 0 && (
                <>
                  <h4>Selected add-ons</h4>
                  <ul className="review-list">
                    {Object.entries(selectedAddOns).map(([id, qty]) => {
                      const item = addOns.find((a) => a.id === id);
                      if (!item) return null;
                      return (
                        <li key={id}>
                          {item.name} × {qty} {item.per_admission ? "(per guest)" : ""}
                        </li>
                      );
                    })}
                  </ul>
                </>
              )}
            </div>
          </div>

          {!createdHold ? (
            <p className="review-server-note">
              Your exact total (including server-verified add-ons and promo discounts) is calculated and locked when you reserve your hold.
            </p>
          ) : (
            <div className="hold-created-box" role="status">
              <p>
                <strong>Server-calculated total:</strong> {currency.format(createdHold.totalCents / 100)} USD
              </p>
              <p>
                <strong>Hold expires at:</strong> {new Date(createdHold.expiresAt).toLocaleString()}
              </p>
            </div>
          )}

          {submitStatus && <p className="promo-success" role="status">{submitStatus}</p>}
          {submitError && (
            <div className="wizard-alert" role="alert">
              <p className="field-error">{submitError}</p>
              {holdLimitReached && (
                <a className="text-link" href="#my-bookings">
                  Go to My bookings to continue or cancel an active hold →
                </a>
              )}
            </div>
          )}

          <div className="wizard-actions">
            <button type="button" className="button button-outline-dark" disabled={submitting} onClick={() => setStep(3)}>
              ← Back to add-ons
            </button>
            <button
              type="button"
              className="button button-coral"
              disabled={submitting}
              onClick={() => void handleConfirmAndCheckout()}
            >
              {submitting ? "Starting checkout…" : "Reserve hold & pay with Stripe →"}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
