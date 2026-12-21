<<<<<<< HEAD
import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState, type FormEvent, type PointerEvent as ReactPointerEvent } from "react";
=======
import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from "react";
>>>>>>> caf36c496d84f9fe8fb364bcc90c430b5fe11d84
import { gsap } from "gsap";
import { ScrollTrigger } from "gsap/ScrollTrigger";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { GoogleLogin } from "@react-oauth/google";
import { QRCodeSVG } from "qrcode.react";
import { apiRequest, ApiError } from "./api";
<<<<<<< HEAD
import Tilt3D from "./components/Tilt3D";
=======
>>>>>>> caf36c496d84f9fe8fb364bcc90c430b5fe11d84
import type { AdminSummary, Booking, Ride, TicketType, User } from "./types";

const ParkMap3D = lazy(() => import("./ParkMap3D"));
const ParkDayPlanner = lazy(() => import("./ParkDayPlanner"));
const TicketLottie = lazy(() => import("./TicketLottie"));

interface AuthResponse {
  token: string;
  user: User;
}

interface AdminChallengeResponse {
  challengeToken: string;
  stage: "enroll" | "verify";
}

interface AdminMfaSetupResponse {
  secret: string;
  qrCodeDataUrl: string;
}

const currency = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" });
const googleClientId = import.meta.env.VITE_GOOGLE_CLIENT_ID ?? "";
const rideImages = [
  { src: "/images/swing-ride.jpg", alt: "A glowing swing ride at a summer fair" },
  { src: "/images/coastal-wheel.jpg", alt: "A Ferris wheel above the coast" },
  { src: "/images/carousel-night.jpg", alt: "A carousel illuminated after dark" }
];
<<<<<<< HEAD
=======
const rideMapPositions = [
  { left: 23, top: 31 },
  { left: 49, top: 22 },
  { left: 76, top: 38 },
  { left: 63, top: 71 },
  { left: 35, top: 70 },
  { left: 16, top: 59 }
];

>>>>>>> caf36c496d84f9fe8fb364bcc90c430b5fe11d84
function localDateString(date: Date): string {
  const offset = date.getTimezoneOffset() * 60_000;
  return new Date(date.getTime() - offset).toISOString().slice(0, 10);
}

function useNearViewport() {
  const ref = useRef<HTMLDivElement>(null);
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    const element = ref.current;
    if (!element) return;
    if (!("IntersectionObserver" in window)) {
      setVisible(true);
      return;
    }

    const observer = new IntersectionObserver((entries) => {
      if (entries.some((entry) => entry.isIntersecting)) {
        setVisible(true);
        observer.disconnect();
      }
    }, { rootMargin: "220px" });
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  return { ref, visible };
}

function loadStoredUser(): User | null {
  const stored = sessionStorage.getItem("wonderpark-user");
  const token = sessionStorage.getItem("wonderpark-token");
  if (!stored || !token) {
    sessionStorage.removeItem("wonderpark-user");
    sessionStorage.removeItem("wonderpark-token");
    return null;
  }
  try {
    const parsed: unknown = JSON.parse(stored);
    if (isUser(parsed)) return parsed;
  } catch {
    sessionStorage.removeItem("wonderpark-user");
    sessionStorage.removeItem("wonderpark-token");
    return null;
  }
  sessionStorage.removeItem("wonderpark-user");
  sessionStorage.removeItem("wonderpark-token");
  return null;
}

export default function App() {
  const appRef = useRef<HTMLDivElement>(null);
<<<<<<< HEAD
  const heroRef = useRef<HTMLElement>(null);
=======
>>>>>>> caf36c496d84f9fe8fb364bcc90c430b5fe11d84
  const mapViewport = useNearViewport();
  const plannerViewport = useNearViewport();
  const prefersReducedMotion = useReducedMotion();
  const [ticketTypes, setTicketTypes] = useState<TicketType[]>([]);
  const [rides, setRides] = useState<Ride[]>([]);
  const [activeRideId, setActiveRideId] = useState<string | null>(null);
  const [bookings, setBookings] = useState<Booking[]>([]);
  const [summary, setSummary] = useState<AdminSummary | null>(null);
  const [user, setUser] = useState<User | null>(loadStoredUser);
  const [token, setToken] = useState(() => user ? sessionStorage.getItem("wonderpark-token") ?? "" : "");
  const [authOpen, setAuthOpen] = useState(false);
  const [authMode, setAuthMode] = useState<"register" | "login">("register");
  const [adminAuthStep, setAdminAuthStep] = useState<"google" | "enroll" | "verify" | null>(null);
  const [adminChallengeToken, setAdminChallengeToken] = useState("");
  const [totpSetup, setTotpSetup] = useState<AdminMfaSetupResponse | null>(null);
  const [mfaCode, setMfaCode] = useState("");
  const [selectedTicket, setSelectedTicket] = useState<TicketType | null>(null);
  const [visitDate, setVisitDate] = useState(localDateString(new Date()));
  const [quantity, setQuantity] = useState(1);
  const [authMessage, setAuthMessage] = useState("");
  const [pageMessage, setPageMessage] = useState("");
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);

  const checkoutSucceeded = useMemo(
    () => new URLSearchParams(window.location.search).has("session_id"),
    []
  );
  const checkoutCancelled = useMemo(
    () => new URLSearchParams(window.location.search).get("checkout") === "cancelled",
    []
  );

  const loadBookings = useCallback(async () => {
    if (!token) {
      setBookings([]);
      return;
    }
    const result = await apiRequest<{ bookings: Booking[] }>("/me/bookings", {}, token);
    setBookings(result.bookings);
  }, [token]);

  const loadData = useCallback(async () => {
    setLoading(true);
    setPageMessage("");
    try {
      const [ticketResult, rideResult] = await Promise.all([
        apiRequest<{ ticketTypes: TicketType[] }>("/ticket-types"),
        apiRequest<{ rides: Ride[] }>("/rides")
      ]);
      setTicketTypes(ticketResult.ticketTypes);
      setRides(rideResult.rides);
      if (token) {
        await loadBookings();
        if (user?.role === "admin") {
          setSummary(await apiRequest<AdminSummary>("/admin/summary", {}, token));
        } else {
          setSummary(null);
        }
      } else {
        setBookings([]);
        setSummary(null);
      }
    } catch (error) {
      setPageMessage(errorMessage(error));
    } finally {
      setLoading(false);
    }
  }, [loadBookings, token, user?.role]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  useEffect(() => {
    if (checkoutSucceeded && token) {
      const timer = window.setTimeout(() => {
        void loadBookings().catch((error: unknown) => setPageMessage(errorMessage(error)));
      }, 1200);
      return () => window.clearTimeout(timer);
    }
    return undefined;
  }, [checkoutSucceeded, loadBookings, token]);

  useEffect(() => {
    if (token && selectedTicket) {
      const ticket = selectedTicket;
      setSelectedTicket(null);
      void bookTicket(ticket);
    }
  }, [selectedTicket, token]);

  function signOut(): void {
    sessionStorage.removeItem("wonderpark-token");
    sessionStorage.removeItem("wonderpark-user");
    setToken("");
    setUser(null);
    setPageMessage("You have signed out.");
  }

  function finishAuth(result: AuthResponse): void {
    sessionStorage.setItem("wonderpark-token", result.token);
    sessionStorage.setItem("wonderpark-user", JSON.stringify(result.user));
    setToken(result.token);
    setUser(result.user);
    setAuthOpen(false);
    setAuthMessage("");
    setAdminAuthStep(null);
    setAdminChallengeToken("");
    setTotpSetup(null);
    setMfaCode("");
    setPageMessage(`Welcome${result.user.name ? `, ${result.user.name}` : ""}!`);
  }

  function closeAuth(): void {
    setAuthOpen(false);
    setSelectedTicket(null);
  }

<<<<<<< HEAD
  function handleHeroPointer(event: ReactPointerEvent<HTMLElement>): void {
    if (prefersReducedMotion || event.pointerType === "touch" || !heroRef.current) return;
    const rect = heroRef.current.getBoundingClientRect();
    if (rect.width === 0 || rect.height === 0) return;
    const x = (event.clientX - rect.left) / rect.width - 0.5;
    const y = (event.clientY - rect.top) / rect.height - 0.5;
    heroRef.current.style.setProperty("--hero-x", x.toFixed(3));
    heroRef.current.style.setProperty("--hero-y", y.toFixed(3));
  }

  function resetHeroPointer(): void {
    heroRef.current?.style.setProperty("--hero-x", "0");
    heroRef.current?.style.setProperty("--hero-y", "0");
  }

=======
>>>>>>> caf36c496d84f9fe8fb364bcc90c430b5fe11d84
  function focusRideOnMap(rideId: string): void {
    setActiveRideId(rideId);
    document.getElementById("park-map")?.scrollIntoView({
      behavior: prefersReducedMotion ? "auto" : "smooth"
    });
  }

  async function submitAuth(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    setSubmitting(true);
    setAuthMessage("");
    const form = new FormData(event.currentTarget);
    const payload = {
      name: String(form.get("name") ?? ""),
      email: String(form.get("email") ?? ""),
      password: String(form.get("password") ?? "")
    };
    try {
      const result = await apiRequest<AuthResponse>(
        `/auth/${authMode}`,
        { method: "POST", body: JSON.stringify(payload) }
      );
      finishAuth(result);
    } catch (error) {
      setAuthMessage(errorMessage(error));
    } finally {
      setSubmitting(false);
    }
  }

  async function submitGoogleAdminCredential(credential: string): Promise<void> {
    setSubmitting(true);
    setAuthMessage("");
    setAdminChallengeToken("");
    setTotpSetup(null);
    setMfaCode("");
    try {
      const challenge = await apiRequest<AdminChallengeResponse>("/auth/admin/google", {
        method: "POST",
        body: JSON.stringify({ credential })
      });
      setAdminChallengeToken(challenge.challengeToken);
      if (challenge.stage === "enroll") {
        setTotpSetup(await apiRequest<AdminMfaSetupResponse>(
          "/auth/admin/mfa/setup",
          { method: "POST" },
          challenge.challengeToken
        ));
      } else setTotpSetup(null);
      setAdminAuthStep(challenge.stage);
    } catch (error) {
      setAuthMessage(errorMessage(error));
    } finally {
      setSubmitting(false);
    }
  }

  async function submitAdminMfa(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    if (!adminAuthStep || adminAuthStep === "google" || !adminChallengeToken) return;
    setSubmitting(true);
    setAuthMessage("");
    const endpoint = adminAuthStep === "enroll"
      ? "/auth/admin/mfa/confirm"
      : "/auth/admin/mfa/verify";
    try {
      const result = await apiRequest<AuthResponse>(
        endpoint,
        { method: "POST", body: JSON.stringify({ code: mfaCode }) },
        adminChallengeToken
      );
      finishAuth(result);
    } catch (error) {
      setAuthMessage(errorMessage(error));
    } finally {
      setSubmitting(false);
    }
  }

  function openAdminSignIn(): void {
    setAuthMode("login");
    setAdminAuthStep("google");
    setAdminChallengeToken("");
    setTotpSetup(null);
    setMfaCode("");
    setAuthMessage("");
  }

  function returnToVisitorSignIn(): void {
    setAdminAuthStep(null);
    setAdminChallengeToken("");
    setTotpSetup(null);
    setMfaCode("");
    setAuthMessage("");
  }

  async function bookTicket(ticketType: TicketType): Promise<void> {
    if (!token) {
      setSelectedTicket(ticketType);
      setAuthMode("register");
      setAuthOpen(true);
      setAuthMessage("Create an account or sign in to continue with your booking.");
      return;
    }
    setSubmitting(true);
    setPageMessage("");
    try {
      const { booking } = await apiRequest<{ booking: { id: string } }>(
        "/bookings",
        {
          method: "POST",
          body: JSON.stringify({
            ticketTypeId: ticketType.id,
            visitDate,
            quantity
          })
        },
        token
      );
      await loadBookings();
      const checkout = await apiRequest<{ checkoutUrl: string }>(
        `/bookings/${booking.id}/checkout`,
        { method: "POST" },
        token
      );
      window.location.assign(checkout.checkoutUrl);
    } catch (error) {
      setPageMessage(errorMessage(error));
      if (error instanceof ApiError && error.status === 401) signOut();
      try {
        await loadBookings();
      } catch (bookingError) {
        setPageMessage(`${errorMessage(error)} ${errorMessage(bookingError)}`);
      }
    } finally {
      setSubmitting(false);
    }
  }

  async function updateRide(ride: Ride, status: Ride["status"], wait: number): Promise<void> {
    if (!token) return;
    try {
      await apiRequest(
        `/admin/rides/${ride.id}`,
        { method: "PATCH", body: JSON.stringify({ status, estimatedWaitMins: wait }) },
        token
      );
      await loadData();
    } catch (error) {
      setPageMessage(errorMessage(error));
    }
  }

  async function resumeCheckout(bookingId: string): Promise<void> {
    setSubmitting(true);
    setPageMessage("");
    try {
      const checkout = await apiRequest<{ checkoutUrl: string }>(
        `/bookings/${bookingId}/checkout`,
        { method: "POST" },
        token
      );
      window.location.assign(checkout.checkoutUrl);
    } catch (error) {
      setPageMessage(errorMessage(error));
    } finally {
      setSubmitting(false);
    }
  }

  const shownRides = summary?.rides ?? rides;
  const isStaff = user?.role === "admin" || user?.role === "operator";
  const activeRide = rides.find((ride) => ride.id === activeRideId) ?? rides[0] ?? null;
  const openRides = rides.filter((ride) => ride.status === "open");
  const averageWait = openRides.length
    ? Math.round(openRides.reduce((total, ride) => total + ride.estimated_wait_mins, 0) / openRides.length)
    : null;
  const heroCopyVariants = {
    hidden: { opacity: 0 },
    visible: {
      opacity: 1,
      transition: { staggerChildren: prefersReducedMotion ? 0 : 0.12, delayChildren: 0.1 }
    }
  };
  const heroPieceVariants = {
    hidden: { opacity: 0, y: prefersReducedMotion ? 0 : 18 },
    visible: { opacity: 1, y: 0, transition: { duration: prefersReducedMotion ? 0 : 0.55, ease: "easeOut" as const } }
  };

  useEffect(() => {
    if (!appRef.current || prefersReducedMotion) return;
    gsap.registerPlugin(ScrollTrigger);
    const context = gsap.context(() => {
      gsap.to(".hero-image", {
        yPercent: 12,
<<<<<<< HEAD
        scale: 1.06,
=======
>>>>>>> caf36c496d84f9fe8fb364bcc90c430b5fe11d84
        ease: "none",
        scrollTrigger: { trigger: ".hero", start: "top top", end: "bottom top", scrub: true }
      });
      gsap.utils.toArray<HTMLElement>(".reveal-section").forEach((section) => {
        gsap.fromTo(section, { autoAlpha: 0, y: 28 }, {
          autoAlpha: 1,
          y: 0,
          duration: 0.8,
          ease: "power3.out",
          scrollTrigger: { trigger: section, start: "top 88%", once: true }
        });
      });
    }, appRef);
    return () => context.revert();
  }, [prefersReducedMotion]);

  return (
    <div className="app-shell" ref={appRef}>
      <header className="topbar">
        <a className="brand" href="#" aria-label="WonderPark home">
          <span className="brand-mark">W</span>
          <span>Wonder<span className="brand-light">Park</span></span>
        </a>
        <nav className="main-nav" aria-label="Main navigation">
          <a href="#tickets">Tickets</a>
          <a href="#park-map">Park map</a>
          <a href="#rides">Rides</a>
          {user && <a href="#my-bookings">My bookings</a>}
          {isStaff && <a href="#operations">Operations</a>}
        </nav>
        <div className="topbar-actions">
          {user ? (
            <>
              <span className="welcome-label">Hi, {user.name.split(" ")[0]}</span>
              <button className="button button-outline button-small" onClick={signOut}>Sign out</button>
            </>
          ) : (
            <>
              <button className="text-button" onClick={() => { setAuthMode("login"); returnToVisitorSignIn(); setAuthOpen(true); }}>Log in</button>
              <button className="button button-dark button-small" onClick={() => { setAuthMode("register"); returnToVisitorSignIn(); setAuthOpen(true); }}>Create account</button>
            </>
          )}
        </div>
      </header>

      <main>
        {pageMessage && (
          <motion.div className="notice" role="status" initial={{ opacity: 0, y: -8 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -8 }}>
            <span>{pageMessage}</span>
            <button aria-label="Dismiss message" onClick={() => setPageMessage("")}>×</button>
          </motion.div>
        )}
        {checkoutCancelled && (
          <motion.div className="notice" role="status" initial={{ opacity: 0, y: -8 }} animate={{ opacity: 1, y: 0 }}>
            <span>Checkout was cancelled. Your reservation is held for 32 minutes; continue payment from My bookings.</span>
          </motion.div>
        )}

<<<<<<< HEAD
        <section className="hero" ref={heroRef} onPointerMove={handleHeroPointer} onPointerLeave={resetHeroPointer}>
          <div className="hero-background" aria-hidden="true">
            <img className="hero-image" src="/images/swing-ride.jpg" alt="" />
            <div className="hero-shade" />
            <div className="hero-orbs">
              <span />
              <span />
              <span />
            </div>
          </div>
          <div className="hero-wheel" aria-hidden="true">
            <div className="hero-wheel-tilt">
              <div className="hero-wheel-ring">
                {Array.from({ length: 8 }).map((_, index) => (
                  <span className="hero-wheel-spoke" key={index} style={{ transform: `rotate(${index * 22.5}deg)` }} />
                ))}
                {Array.from({ length: 10 }).map((_, index) => (
                  <i className="hero-wheel-pod" key={index} style={{ transform: `rotate(${index * 36}deg) translateY(calc(var(--wheel-r) * -1))` }} />
                ))}
                <span className="hero-wheel-hub" />
              </div>
            </div>
          </div>
          <div className="hero-copy-stage">
=======
        <section className="hero">
          <div className="hero-background" aria-hidden="true">
            <img className="hero-image" src="/images/swing-ride.jpg" alt="" />
            <div className="hero-shade" />
          </div>
>>>>>>> caf36c496d84f9fe8fb364bcc90c430b5fe11d84
          <motion.div className="hero-copy" variants={heroCopyVariants} initial="hidden" animate="visible">
            <motion.p className="eyebrow" variants={heroPieceVariants}><span className="sparkle">✦</span> A PLACE TO FEEL WONDER AGAIN</motion.p>
            <motion.h1 variants={heroPieceVariants}>Come for the thrills.<br /><em>Stay for the wonder.</em></motion.h1>
            <motion.p className="hero-description" variants={heroPieceVariants}>A little more laughter. A little less ordinary. Make room for the kind of day you’ll talk about long after the lights go out.</motion.p>
            <motion.div className="hero-actions" variants={heroPieceVariants}>
              <a className="button button-coral" href="#tickets">Plan your visit <span aria-hidden="true">→</span></a>
              <a className="hero-secondary-link" href="#rides">Discover the park <span aria-hidden="true">↓</span></a>
            </motion.div>
          </motion.div>
<<<<<<< HEAD
          </div>
=======
>>>>>>> caf36c496d84f9fe8fb364bcc90c430b5fe11d84
          <div className="hero-caption">
            <span className="hero-caption-line" />
            <span>One park. A thousand little stories.</span>
          </div>
          <a className="hero-scroll" href="#park-highlights"><span /> Scroll to explore</a>
        </section>

        <section className="quick-stats" id="park-highlights" aria-label="Park highlights">
          <div><span className="stat-icon">✦</span><span><strong>{loading ? "—" : ticketTypes.length}</strong><small>Ticket options</small></span></div>
          <div><span className="stat-icon">◉</span><span><strong>{loading ? "—" : openRides.length}</strong><small>Rides open now</small></span></div>
          <div><span className="stat-icon">◷</span><span><strong>{averageWait === null ? "—" : `${averageWait} min`}</strong><small>Average live wait</small></span></div>
          <div className="weather"><span className="weather-sun">⌖</span><span><strong>{loading ? "—" : rides.length}</strong><small>Mapped attractions</small></span></div>
        </section>

        <section className="section tickets-section reveal-section" id="tickets">
          <div className="section-heading">
            <div><p className="eyebrow">PICK YOUR PERFECT DAY</p><h2>Tickets to <em>the good stuff.</em></h2></div>
            <p>Every ticket opens the door to a day<br />full of your kind of fun.</p>
          </div>
          <div className="booking-controls">
            <label>
              <span>Visit date</span>
              <input aria-label="Visit date" type="date" min={localDateString(new Date())} value={visitDate} onChange={(event) => setVisitDate(event.target.value)} />
            </label>
            <label>
              <span>Pass quantity</span>
              <select aria-label="Number of passes" value={quantity} onChange={(event) => setQuantity(Number(event.target.value))}>
                {[1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map((number) => <option key={number} value={number}>{number} {number === 1 ? "pass" : "passes"}</option>)}
              </select>
            </label>
            <span className="test-payment-note">Secure checkout · Stripe test mode</span>
          </div>
          {loading ? (
            <motion.div className="ticket-loading-grid" role="status" initial={{ opacity: 0 }} animate={{ opacity: 1 }}>
              <span className="ticket-loading-orbit" aria-hidden="true">✦</span>
              <span className="loading-caption">Getting the park ready…</span>
            </motion.div>
          ) : (
            <div className="ticket-grid">
              {ticketTypes.map((ticket, index) => (
<<<<<<< HEAD
                <Tilt3D
                  className={`ticket-card ticket-card-${index + 1}`}
                  key={ticket.id}
                  delay={index * 0.08}
=======
                <motion.article
                  className={`ticket-card ticket-card-${index + 1}`}
                  key={ticket.id}
                  initial={prefersReducedMotion ? false : { opacity: 0, y: 18 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ duration: 0.45, delay: index * 0.08 }}
                  whileHover={prefersReducedMotion ? undefined : { y: -5 }}
>>>>>>> caf36c496d84f9fe8fb364bcc90c430b5fe11d84
                >
                  <div className="ticket-card-top">
                    <span className="ticket-icon">{index === 0 ? "☼" : index === 1 ? "✿" : "☾"}</span>
                    <span className="ticket-tag">{index === 1 ? "BEST VALUE" : index === 2 ? "LATE DAY" : "ALL DAY FUN"}</span>
                  </div>
                  <h3>{ticket.name}</h3>
                  <p>{ticket.description}</p>
                  <div className="ticket-price">{currency.format(ticket.price_cents / 100)}<small> / pass</small></div>
                  {ticket.admissions_per_pass > 1 && <div className="ticket-footnote">Includes {ticket.admissions_per_pass} guest QR passes</div>}
                  <button className={`button ${index === 1 ? "button-dark" : "button-white"}`} disabled={submitting} onClick={() => void bookTicket(ticket)}>
                    {submitting && selectedTicket?.id === ticket.id ? "Starting checkout…" : "Choose this ticket"} <span aria-hidden="true">→</span>
                  </button>
                  <div className="ticket-footnote">Capacity-limited · Select a date above</div>
<<<<<<< HEAD
                </Tilt3D>
=======
                </motion.article>
>>>>>>> caf36c496d84f9fe8fb364bcc90c430b5fe11d84
              ))}
              {ticketTypes.length === 0 && <div className="empty-state">Ticket options will appear here once the API is connected.</div>}
            </div>
          )}
          <div className="day-planner-slot" ref={plannerViewport.ref}>
            {plannerViewport.visible ? (
              <Suspense fallback={<div className="day-planner day-planner-loading">Loading your ride planner…</div>}>
                <ParkDayPlanner rides={rides} loading={loading} onSelectRide={focusRideOnMap} />
              </Suspense>
            ) : <div className="day-planner day-planner-loading">Your ride planner is just around the bend…</div>}
          </div>
        </section>

        <section className="section map-section reveal-section" id="park-map">
          <div className="section-heading">
            <div><p className="eyebrow">YOUR DAY, YOUR WAY</p><h2>Find your way to <em>the fun.</em></h2></div>
            <p>Pick a ride on the map<br />to see what’s waiting.</p>
          </div>
          <div className="map-layout">
            <div className="park-map" role="group" aria-label="Interactive park map">
              <div className="park-map-viewport" ref={mapViewport.ref}>
                {mapViewport.visible ? (
                  <Suspense fallback={<div className="park-map-fallback">Building your park map…</div>}>
                    <ParkMap3D
                      rides={rides}
                      activeRideId={activeRide?.id ?? null}
                      reducedMotion={Boolean(prefersReducedMotion)}
                      onSelectRide={setActiveRideId}
                    />
                  </Suspense>
                ) : <div className="park-map-fallback">Your map is ready to explore.</div>}
              </div>
<<<<<<< HEAD
              <span className="map-compass" aria-hidden="true">N <b>↑</b></span>
              <span className="map-legend"><i /> Open <i className="legend-closed" /> Closed</span>
              <span className="map-interaction-hint">Drag to rotate · Scroll to zoom · Click a ride</span>
=======
              <span className="map-landmark map-gate"><i>⌂</i><small>MAIN GATE</small></span>
              <span className="map-landmark map-gardens"><i>✿</i><small>GARDENS</small></span>
              <span className="map-landmark map-food"><i>♨</i><small>THE BOARDWALK</small></span>
              {rides.map((ride, index) => {
                const position = rideMapPositions[index % rideMapPositions.length];
                return (
                  <button
                    className={`map-pin ${activeRide?.id === ride.id ? "active" : ""} ${ride.status}`}
                    key={ride.id}
                    style={{ left: `${position.left}%`, top: `${position.top}%` }}
                    onClick={() => setActiveRideId(ride.id)}
                    aria-label={`${ride.name}, ${ride.status}, ${ride.status === "open" ? `${ride.estimated_wait_mins} minute wait` : "not operating"}`}
                    aria-pressed={activeRide?.id === ride.id}
                  >
                    <span>{String(index + 1).padStart(2, "0")}</span>
                  </button>
                );
              })}
              <span className="map-compass" aria-hidden="true">N <b>↑</b></span>
              <span className="map-legend"><i /> Open <i className="legend-closed" /> Closed</span>
              <span className="map-interaction-hint">Tap a ride to explore</span>
>>>>>>> caf36c496d84f9fe8fb364bcc90c430b5fe11d84
            </div>
            <aside className="map-detail" aria-live="polite">
              {activeRide ? (
                <>
                  <div className="map-detail-image">
                    <img src={rideImages[Math.max(0, rides.findIndex((ride) => ride.id === activeRide.id)) % rideImages.length].src} alt={rideImages[Math.max(0, rides.findIndex((ride) => ride.id === activeRide.id)) % rideImages.length].alt} />
                    <span className={`ride-status ${activeRide.status}`}><i />{activeRide.status === "open" ? "Open now" : activeRide.status === "maintenance" ? "In maintenance" : "Closed"}</span>
                  </div>
                  <p className="eyebrow">UP NEXT AT WONDERPARK</p>
                  <h3>{activeRide.name}</h3>
                  <p className="map-detail-category">{activeRide.category}{activeRide.minimum_height_cm ? ` · ${activeRide.minimum_height_cm}+ cm` : ""}</p>
                  <div className="map-wait"><span>Estimated wait</span><strong>{activeRide.status === "open" ? `${activeRide.estimated_wait_mins} min` : "Unavailable"}</strong></div>
                  <div className="map-ride-list" aria-label="Select a ride">
                    {rides.map((ride, index) => (
                      <button className={activeRide.id === ride.id ? "selected" : ""} key={ride.id} onClick={() => setActiveRideId(ride.id)} aria-pressed={activeRide.id === ride.id}>
                        <span className="map-ride-number">{String(index + 1).padStart(2, "0")}</span>
                        <span>{ride.name}</span>
                        <span className="map-ride-wait">{ride.status === "open" ? `${ride.estimated_wait_mins}m` : "—"}</span>
                      </button>
                    ))}
                    {!loading && rides.length === 0 && <p className="map-empty">Ride locations will appear when park information is available.</p>}
                  </div>
                </>
              ) : (
                <div className="map-empty-detail"><span>✦</span><h3>Pick your first adventure.</h3><p>Live ride information will appear here.</p></div>
              )}
            </aside>
          </div>
        </section>

        <section className="section rides-section reveal-section" id="rides">
          <div className="section-heading">
            <div><p className="eyebrow">THE PARK IS YOURS</p><h2>Find your <em>next thrill.</em></h2></div>
            <a className="text-link" href="#rides">See all attractions <span aria-hidden="true">↗</span></a>
          </div>
          <div className="ride-grid">
            {rides.map((ride, index) => (
<<<<<<< HEAD
              <Tilt3D
                className={`ride-card ride-card-${index + 1}`}
                key={ride.id}
                delay={(index % 4) * 0.06}
                revealOnScroll
=======
              <motion.article
                className={`ride-card ride-card-${index + 1}`}
                key={ride.id}
                initial={prefersReducedMotion ? false : { opacity: 0, y: 20 }}
                whileInView={{ opacity: 1, y: 0 }}
                viewport={{ once: true, amount: 0.2 }}
                transition={{ duration: 0.45, delay: (index % 4) * 0.06 }}
                whileHover={prefersReducedMotion ? undefined : { y: -6, rotateX: 1 }}
>>>>>>> caf36c496d84f9fe8fb364bcc90c430b5fe11d84
              >
                <div className="ride-art">
                  <img src={rideImages[index % rideImages.length].src} alt={rideImages[index % rideImages.length].alt} loading="lazy" />
                  <span className="ride-number">0{index + 1}</span>
                  <span className={`ride-status ${ride.status}`}><i />{ride.status === "open" ? "Open" : ride.status === "maintenance" ? "In maintenance" : "Closed"}</span>
                </div>
                <div className="ride-info">
                  <div><span className="ride-category">{ride.category}{ride.minimum_height_cm ? ` · ${ride.minimum_height_cm}+ cm` : ""}</span><h3>{ride.name}</h3></div>
                  <div className="wait-time"><strong>{ride.status === "open" ? `${ride.estimated_wait_mins}` : "—"}</strong><small>{ride.status === "open" ? "min wait" : "wait"}</small></div>
                </div>
<<<<<<< HEAD
              </Tilt3D>
=======
              </motion.article>
>>>>>>> caf36c496d84f9fe8fb364bcc90c430b5fe11d84
            ))}
            {!loading && rides.length === 0 && <div className="empty-state">Ride information is temporarily unavailable.</div>}
          </div>
        </section>

        {user && (
          <section className="section bookings-section reveal-section" id="my-bookings">
            <div className="section-heading">
              <div><p className="eyebrow">YOUR ADVENTURES</p><h2>My <em>bookings.</em></h2></div>
              <button
                className="text-link"
                onClick={() => { void loadBookings().catch((error: unknown) => setPageMessage(errorMessage(error))); }}
              >
                Refresh bookings <span aria-hidden="true">↻</span>
              </button>
            </div>
            {checkoutSucceeded && (
              <motion.div className="inline-success" role="status" initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }}>
                <Suspense fallback={<span className="ticket-confirmation-fallback" aria-hidden="true">✓</span>}>
                  <TicketLottie reducedMotion={Boolean(prefersReducedMotion)} />
                </Suspense>
                <span>You returned from checkout. Tickets appear here only after payment confirmation.</span>
              </motion.div>
            )}
            {bookings.length === 0 ? (
              <div className="empty-bookings"><span>✦</span><p>Your next park day is waiting.</p><a href="#tickets">Explore tickets →</a></div>
            ) : (
              <div className="booking-list">
                {bookings.map((booking) => (
                  <motion.article className="booking-card" key={booking.id} initial={prefersReducedMotion ? false : { opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.35 }}>
                    <div className="booking-summary">
                      <span className="booking-pass">{booking.guest_count} {booking.guest_count === 1 ? "GUEST" : "GUESTS"}</span>
                      <div><h3>{booking.ticket_name}</h3><p>{new Date(`${booking.visit_date}T12:00:00`).toLocaleDateString(undefined, { weekday: "long", month: "long", day: "numeric", year: "numeric" })}</p></div>
                      <strong>{currency.format(booking.total_cents / 100)}</strong>
                      <span className={`booking-status ${booking.status}`}>{booking.status}</span>
                    </div>
                    {booking.status === "pending" && (
                      <button
                        className="button button-dark button-small resume-checkout"
                        disabled={submitting}
                        onClick={() => void resumeCheckout(booking.id)}
                      >
                        Continue checkout →
                      </button>
                    )}
                    {booking.tickets.length > 0 && (
                      <div className="qr-list">
                        {booking.tickets.map((ticket, ticketIndex) => (
                          <div className={`qr-ticket ${ticket.usedAt ? "used" : ""}`} key={ticket.id}>
                            <QRCodeSVG value={ticket.token} size={92} level="M" />
                            <div><strong>Guest {ticketIndex + 1}</strong><small>{ticket.usedAt ? "Already scanned" : "Show this QR at the gate"}</small></div>
                          </div>
                        ))}
                      </div>
                    )}
                  </motion.article>
                ))}
              </div>
            )}
          </section>
        )}

        {isStaff && (
          <section className="section operations-section reveal-section" id="operations">
            <div className="section-heading">
              <div><p className="eyebrow">PARK TEAM</p><h2>Operations <em>today.</em></h2></div>
              <span className="admin-pill">{user.role}</span>
            </div>
            {user.role === "admin" && summary && (
              <div className="metrics-grid">
                <div className="metric-card"><small>Tickets sold</small><strong>{summary.ticketsSold.toLocaleString()}</strong><span>confirmed bookings</span></div>
                <div className="metric-card"><small>Ticket revenue</small><strong>{currency.format(summary.revenueCents / 100)}</strong><span>test-mode payments</span></div>
                <div className="metric-card"><small>Guests admitted today</small><strong>{summary.visitorsToday.toLocaleString()}</strong><span>validated entries</span></div>
              </div>
            )}
            <div className="operations-list">
              {shownRides.map((ride) => <RideEditor key={ride.id} ride={ride} onSave={updateRide} />)}
            </div>
            <EntryValidator token={token} onValidated={() => void loadData()} />
            {user.role === "admin" && <p className="admin-help">Admin access is protected by Google sign-in and authenticator MFA.</p>}
          </section>
        )}
      </main>

      <footer className="footer">
        <a className="brand footer-brand" href="#"><span className="brand-mark">W</span><span>Wonder<span className="brand-light">Park</span></span></a>
        <span>Good days, made together. © {new Date().getFullYear()} WonderPark</span>
        <a href="https://unsplash.com" target="_blank" rel="noreferrer">Photography via Unsplash</a>
        <a href="#tickets">Plan your day ↑</a>
      </footer>

      <AnimatePresence>
      {authOpen && (
        <motion.div className="modal-backdrop" role="presentation" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: prefersReducedMotion ? 0 : 0.18 }} onMouseDown={(event) => { if (event.target === event.currentTarget) closeAuth(); }}>
          <motion.section className="auth-modal" role="dialog" aria-modal="true" aria-labelledby="auth-title" initial={prefersReducedMotion ? false : { opacity: 0, y: 18, scale: 0.98 }} animate={{ opacity: 1, y: 0, scale: 1 }} exit={{ opacity: 0, y: 10, scale: 0.98 }} transition={{ duration: prefersReducedMotion ? 0 : 0.24 }}>
            <button className="modal-close" aria-label="Close" onClick={closeAuth}>×</button>
            <span className="modal-sparkle">✦</span>
            <p className="eyebrow">YOUR NEXT GREAT DAY</p>
            <h2 id="auth-title">
              {adminAuthStep === "google" ? "Admin sign-in." :
                adminAuthStep === "enroll" ? "Secure your account." :
                  adminAuthStep === "verify" ? "Welcome back." :
                    authMode === "register" ? "Let's make it happen." : "Welcome back."}
            </h2>
            <p className="auth-subtitle">
              {adminAuthStep === "google" ? "Use the Google account assigned admin access. You’ll verify with an authenticator app next." :
                adminAuthStep === "enroll" ? "Scan this QR with your authenticator app, then enter its six-digit code." :
                  adminAuthStep === "verify" ? "Enter the current six-digit code from your authenticator app." :
                    authMode === "register" ? "Create an account to book tickets and keep your passes close." : "Sign in to find your tickets and park plans."}
            </p>
            {!adminAuthStep ? (
              <>
                <form onSubmit={(event) => void submitAuth(event)} className="auth-form">
                  {authMode === "register" && <label>Your name<input name="name" autoComplete="name" minLength={2} maxLength={100} required /></label>}
                  <label>Email address<input name="email" type="email" autoComplete="email" required /></label>
                  <label>Password<input name="password" type="password" autoComplete={authMode === "register" ? "new-password" : "current-password"} minLength={authMode === "register" ? 10 : 1} required /></label>
                  {authMessage && <p className="form-message" role="alert">{authMessage}</p>}
                  <button className="button button-coral auth-submit" disabled={submitting}>{submitting ? "One moment…" : authMode === "register" ? "Create your account →" : "Sign in →"}</button>
                </form>
                {authMode === "login" && (
                  <div className="admin-login-prompt">
                    <p>Park administrator?</p>
                    <span>Use Google sign-in with authenticator MFA.</span>
                    <button className="admin-login-link" type="button" onClick={openAdminSignIn}>Secure admin sign-in <span aria-hidden="true">→</span></button>
                  </div>
                )}
                <p className="auth-switch">{authMode === "register" ? "Already have an account?" : "New to WonderPark?"} <button onClick={() => { setAuthMode(authMode === "register" ? "login" : "register"); setAuthMessage(""); }}>{authMode === "register" ? "Log in" : "Create account"}</button></p>
              </>
            ) : (
              <div className="admin-auth-flow" aria-live="polite">
                {adminAuthStep === "google" && (
                  <>
                    {googleClientId ? (
                      <div className="google-login-button" aria-busy={submitting}>
                        <GoogleLogin
                          onSuccess={(credentialResponse) => {
                            if (credentialResponse.credential) {
                              void submitGoogleAdminCredential(credentialResponse.credential);
                            } else {
                              setAuthMessage("Google did not return a sign-in credential. Please try again.");
                            }
                          }}
                          onError={() => setAuthMessage("Google sign-in failed. Please try again.")}
                          text="signin_with"
                          shape="rectangular"
                          width={280}
                        />
                      </div>
                    ) : (
                      <p className="form-message" role="alert">Admin sign-in isn’t configured yet. Add the Google client ID to the project’s root .env file.</p>
                    )}
                    {authMessage && <p className="form-message" role="alert">{authMessage}</p>}
                    <p className="admin-auth-note">Only an account explicitly promoted for admin access can continue.</p>
                  </>
                )}
                {adminAuthStep === "enroll" && totpSetup && (
                  <>
                    <div className="mfa-setup-card">
                      <img src={totpSetup.qrCodeDataUrl} alt="QR code for enrolling WonderPark admin MFA" />
                      <div>
                        <strong>Authenticator setup key</strong>
                        <code>{totpSetup.secret}</code>
                        <small>Keep this key private. You can use it if your authenticator cannot scan the QR.</small>
                      </div>
                    </div>
                    <form onSubmit={(event) => void submitAdminMfa(event)} className="auth-form">
                      <label>Six-digit authenticator code<input name="code" type="text" inputMode="numeric" autoComplete="one-time-code" pattern="[0-9]{6}" maxLength={6} value={mfaCode} onChange={(event) => setMfaCode(event.currentTarget.value.replace(/\D/g, "").slice(0, 6))} required /></label>
                      {authMessage && <p className="form-message" role="alert">{authMessage}</p>}
                      <button className="button button-coral auth-submit" disabled={submitting || mfaCode.length !== 6}>{submitting ? "Verifying…" : "Enable MFA and sign in →"}</button>
                    </form>
                  </>
                )}
                {adminAuthStep === "verify" && (
                  <form onSubmit={(event) => void submitAdminMfa(event)} className="auth-form">
                    <label>Six-digit authenticator code<input name="code" type="text" inputMode="numeric" autoComplete="one-time-code" pattern="[0-9]{6}" maxLength={6} value={mfaCode} onChange={(event) => setMfaCode(event.currentTarget.value.replace(/\D/g, "").slice(0, 6))} required /></label>
                    {authMessage && <p className="form-message" role="alert">{authMessage}</p>}
                    <button className="button button-coral auth-submit" disabled={submitting || mfaCode.length !== 6}>{submitting ? "Verifying…" : "Verify and sign in →"}</button>
                  </form>
                )}
                {adminAuthStep === "enroll" && !totpSetup && (
                  <p className="form-message" role="status">Preparing authenticator setup…</p>
                )}
                <button className="admin-back-link" type="button" onClick={returnToVisitorSignIn}>← Back to visitor sign-in</button>
              </div>
            )}
          </motion.section>
        </motion.div>
      )}
      </AnimatePresence>
    </div>
  );
}

function RideEditor({ ride, onSave }: { ride: Ride; onSave: (ride: Ride, status: Ride["status"], wait: number) => Promise<void> }) {
  const [status, setStatus] = useState<Ride["status"]>(ride.status);
  const [wait, setWait] = useState(ride.estimated_wait_mins);
  const [saving, setSaving] = useState(false);
  return (
    <form className="ride-editor" onSubmit={(event) => { event.preventDefault(); setSaving(true); void onSave(ride, status, wait).finally(() => setSaving(false)); }}>
      <div><strong>{ride.name}</strong><small>{ride.category}</small></div>
      <label>Status<select value={status} onChange={(event) => setStatus(event.target.value as Ride["status"])}><option value="open">Open</option><option value="maintenance">Maintenance</option><option value="closed">Closed</option></select></label>
      <label>Wait (min)<input type="number" min="0" max="240" value={wait} onChange={(event) => setWait(Number(event.target.value))} /></label>
      <button className="button button-dark button-small" disabled={saving}>{saving ? "Saving…" : "Save"}</button>
    </form>
  );
}

function EntryValidator({ token, onValidated }: { token: string; onValidated: () => void }) {
  const [ticketToken, setTicketToken] = useState("");
  const [message, setMessage] = useState("");
  const [valid, setValid] = useState<boolean | null>(null);
  const [checking, setChecking] = useState(false);

  async function validate(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    setChecking(true);
    setMessage("");
    try {
      const result = await apiRequest<{ message: string }>(
        "/entries/validate",
        { method: "POST", body: JSON.stringify({ token: ticketToken.trim() }) },
        token
      );
      setMessage(result.message);
      setValid(true);
      setTicketToken("");
      onValidated();
    } catch (error) {
      setMessage(errorMessage(error));
      setValid(false);
    } finally {
      setChecking(false);
    }
  }

  return (
    <div className="validator">
      <div><p className="eyebrow">GATE CHECK-IN</p><h3>Validate a ticket</h3><p>Scan the QR code with a reader or enter its code below.</p></div>
      <form onSubmit={(event) => void validate(event)}>
        <input aria-label="Ticket QR code value" placeholder="Paste scanned ticket code" value={ticketToken} onChange={(event) => setTicketToken(event.target.value)} required />
        <button className="button button-coral" disabled={checking}>{checking ? "Checking…" : "Validate entry"}</button>
      </form>
      {message && <p className={`validation-message ${valid ? "success" : "error"}`} role="status">{message}</p>}
    </div>
  );
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : "Something went wrong. Please try again.";
}

function isUser(value: unknown): value is User {
  if (typeof value !== "object" || value === null) return false;
  const candidate = value as Partial<User>;
  return typeof candidate.name === "string" &&
    typeof candidate.email === "string" &&
    (candidate.role === "visitor" || candidate.role === "operator" || candidate.role === "admin");
}
