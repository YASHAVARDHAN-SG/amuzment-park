import { useEffect, useRef, useState, type FormEvent } from "react";
import { AnimatePresence, motion } from "motion/react";
import { GoogleLogin } from "@react-oauth/google";
import { apiRequest } from "../api";
import type { User } from "../types";

export interface AuthResponse {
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

interface AuthModalProps {
  open: boolean;
  mode: "register" | "login";
  initialMessage?: string;
  bookingIntentActive?: boolean;
  prefersReducedMotion: boolean;
  googleClientId: string;
  onModeChange: (mode: "register" | "login") => void;
  onAuthenticated: (result: AuthResponse) => void;
  onClose: () => void;
}

export function AuthModal({
  open,
  mode,
  initialMessage = "",
  bookingIntentActive = false,
  prefersReducedMotion,
  googleClientId,
  onModeChange,
  onAuthenticated,
  onClose
}: AuthModalProps) {
  const modalRef = useRef<HTMLElement>(null);
  const titleRef = useRef<HTMLHeadingElement>(null);
  const previousFocusRef = useRef<HTMLElement | null>(null);

  const [adminAuthStep, setAdminAuthStep] = useState<"google" | "enroll" | "verify" | null>(null);
  const [adminChallengeToken, setAdminChallengeToken] = useState("");
  const [totpSetup, setTotpSetup] = useState<AdminMfaSetupResponse | null>(null);
  const [mfaCode, setMfaCode] = useState("");
  const [authMessage, setAuthMessage] = useState(initialMessage);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    setAuthMessage(initialMessage);
  }, [initialMessage, open]);

  useEffect(() => {
    if (!open) {
      setAdminAuthStep(null);
      setAdminChallengeToken("");
      setTotpSetup(null);
      setMfaCode("");
      setSubmitting(false);
      return;
    }

    previousFocusRef.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";

    const focusTimer = window.setTimeout(() => {
      titleRef.current?.focus();
    }, 20);

    function handleKeyDown(event: KeyboardEvent): void {
      if (event.key === "Escape") {
        event.preventDefault();
        onClose();
        return;
      }
      if (event.key !== "Tab" || !modalRef.current) return;
      const focusable = Array.from(
        modalRef.current.querySelectorAll<HTMLElement>(
          'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'
        )
      ).filter((el) => el.offsetParent !== null);
      if (focusable.length === 0) return;
      const first = focusable[0]!;
      const last = focusable[focusable.length - 1]!;
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    }

    document.addEventListener("keydown", handleKeyDown);
    return () => {
      window.clearTimeout(focusTimer);
      document.removeEventListener("keydown", handleKeyDown);
      document.body.style.overflow = prevOverflow;
      previousFocusRef.current?.focus();
    };
  }, [open, onClose]);

  async function submitAuth(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    if (submitting) return;
    setSubmitting(true);
    setAuthMessage("");

    const form = new FormData(event.currentTarget);
    const name = String(form.get("name") ?? "").trim();
    const email = String(form.get("email") ?? "").trim();
    const password = String(form.get("password") ?? "");

    if (mode === "register" && (name.length < 2 || name.length > 100)) {
      setAuthMessage("Enter a name between 2 and 100 characters.");
      setSubmitting(false);
      return;
    }
    if (mode === "register" && (password.length < 10 || password.length > 72)) {
      setAuthMessage("Choose a password between 10 and 72 characters.");
      setSubmitting(false);
      return;
    }

    try {
      const payload = mode === "register" ? { name, email, password } : { email, password };
      const result = await apiRequest<AuthResponse>(
        `/auth/${mode}`,
        { method: "POST", body: JSON.stringify(payload) }
      );
      onAuthenticated(result);
    } catch (error) {
      setAuthMessage(error instanceof Error ? error.message : "Unable to sign in. Please try again.");
    } finally {
      setSubmitting(false);
    }
  }

  async function submitGoogleAdminCredential(credential: string): Promise<void> {
    if (submitting) return;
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
        setAdminAuthStep("enroll");
        const setup = await apiRequest<AdminMfaSetupResponse>(
          "/auth/admin/mfa/setup",
          { method: "POST" },
          challenge.challengeToken
        );
        setTotpSetup(setup);
      } else {
        setTotpSetup(null);
        setAdminAuthStep(challenge.stage);
      }
    } catch (error) {
      setAdminAuthStep("google");
      setAuthMessage(error instanceof Error ? error.message : "Google admin sign-in failed.");
    } finally {
      setSubmitting(false);
    }
  }

  async function submitAdminMfa(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    if (submitting || !adminAuthStep || adminAuthStep === "google" || !adminChallengeToken) return;
    if (!/^\d{6}$/.test(mfaCode)) {
      setAuthMessage("Enter the six-digit code from your authenticator app.");
      return;
    }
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
      setAdminChallengeToken("");
      setTotpSetup(null);
      setMfaCode("");
      onAuthenticated(result);
    } catch (error) {
      setAuthMessage(error instanceof Error ? error.message : "Authenticator verification failed.");
    } finally {
      setSubmitting(false);
    }
  }

  function openAdminSignIn(): void {
    onModeChange("login");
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

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          className="modal-backdrop"
          role="presentation"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: prefersReducedMotion ? 0 : 0.18 }}
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) onClose();
          }}
        >
          <motion.section
            ref={modalRef}
            className="auth-modal cd-card"
            role="dialog"
            aria-modal="true"
            aria-labelledby="auth-title"
            initial={prefersReducedMotion ? false : { opacity: 0, y: 18, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 10, scale: 0.98 }}
            transition={{ duration: prefersReducedMotion ? 0 : 0.22 }}
          >
            <button type="button" className="modal-close" aria-label="Close sign-in dialog" onClick={onClose}>×</button>
            <span className="modal-sparkle" aria-hidden="true">✦</span>
            <p className="eyebrow">YOUR NEXT GREAT DAY</p>
            <h2 id="auth-title" ref={titleRef} tabIndex={-1}>
              {adminAuthStep === "google"
                ? "Admin sign-in."
                : adminAuthStep === "enroll"
                  ? "Secure your account."
                  : adminAuthStep === "verify"
                    ? "Welcome back."
                    : mode === "register"
                      ? "Let's make it happen."
                      : "Welcome back."}
            </h2>
            <p className="auth-subtitle">
              {adminAuthStep === "google"
                ? "Use the Google account assigned admin access. You’ll verify with an authenticator app next."
                : adminAuthStep === "enroll"
                  ? "Scan this QR with your authenticator app, then enter its six-digit code."
                  : adminAuthStep === "verify"
                    ? "Enter the current six-digit code from your authenticator app."
                    : bookingIntentActive
                      ? "A visitor account is needed to continue with your ticket booking."
                      : mode === "register"
                        ? "Create a visitor account to book tickets and keep your passes close."
                        : "Sign in to find your tickets, rewards, and park plans."}
            </p>

            {!adminAuthStep ? (
              <>
                <form onSubmit={(event) => void submitAuth(event)} className="auth-form">
                  {mode === "register" && (
                    <label>
                      <span>Your name</span>
                      <input name="name" autoComplete="name" minLength={2} maxLength={100} required />
                    </label>
                  )}
                  <label>
                    <span>Email address</span>
                    <input name="email" type="email" autoComplete="email" maxLength={254} required />
                  </label>
                  <label>
                    <span>Password</span>
                    <input
                      name="password"
                      type="password"
                      autoComplete={mode === "register" ? "new-password" : "current-password"}
                      minLength={mode === "register" ? 10 : 1}
                      maxLength={72}
                      required
                    />
                  </label>
                  {authMessage && <p className="form-message" role="alert">{authMessage}</p>}
                  <button type="submit" className="button button-coral auth-submit" disabled={submitting}>
                    {submitting ? "One moment…" : mode === "register" ? "Create your account →" : "Sign in →"}
                  </button>
                </form>

                {mode === "login" && (
                  <div className="admin-login-prompt">
                    <p>Park administrator?</p>
                    <span>Use Google sign-in with authenticator MFA.</span>
                    <button className="admin-login-link" type="button" onClick={openAdminSignIn}>
                      Secure admin sign-in <span aria-hidden="true">→</span>
                    </button>
                  </div>
                )}

                <p className="auth-switch">
                  {mode === "register" ? "Already have an account?" : "New to WonderPark?"}{" "}
                  <button
                    type="button"
                    onClick={() => {
                      onModeChange(mode === "register" ? "login" : "register");
                      setAuthMessage("");
                    }}
                  >
                    {mode === "register" ? "Log in" : "Create account"}
                  </button>
                </p>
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
                      <p className="form-message" role="alert">
                        Admin sign-in isn’t configured yet. Add the Google client ID to the project’s root .env file.
                      </p>
                    )}
                    {authMessage && <p className="form-message" role="alert">{authMessage}</p>}
                    <p className="admin-auth-note">Only an account explicitly promoted for admin access can continue.</p>
                  </>
                )}

                {adminAuthStep === "enroll" && totpSetup && (
                  <>
                    <div className="mfa-setup-card">
                      <img src={totpSetup.qrCodeDataUrl} alt="Authenticator enrollment QR code" />
                      <div>
                        <strong>Authenticator setup key</strong>
                        <code>{totpSetup.secret}</code>
                        <small>Keep this key private. Use it if your authenticator cannot scan the QR.</small>
                      </div>
                    </div>
                    <form onSubmit={(event) => void submitAdminMfa(event)} className="auth-form">
                      <label>
                        <span>Six-digit authenticator code</span>
                        <input
                          name="code"
                          type="text"
                          inputMode="numeric"
                          autoComplete="one-time-code"
                          pattern="[0-9]{6}"
                          maxLength={6}
                          value={mfaCode}
                          onChange={(event) => setMfaCode(event.currentTarget.value.replace(/\D/g, "").slice(0, 6))}
                          required
                        />
                      </label>
                      {authMessage && <p className="form-message" role="alert">{authMessage}</p>}
                      <button type="submit" className="button button-coral auth-submit" disabled={submitting || mfaCode.length !== 6}>
                        {submitting ? "Verifying…" : "Enable MFA and sign in →"}
                      </button>
                    </form>
                  </>
                )}

                {adminAuthStep === "verify" && (
                  <form onSubmit={(event) => void submitAdminMfa(event)} className="auth-form">
                    <label>
                      <span>Six-digit authenticator code</span>
                      <input
                        name="code"
                        type="text"
                        inputMode="numeric"
                        autoComplete="one-time-code"
                        pattern="[0-9]{6}"
                        maxLength={6}
                        value={mfaCode}
                        onChange={(event) => setMfaCode(event.currentTarget.value.replace(/\D/g, "").slice(0, 6))}
                        required
                      />
                    </label>
                    {authMessage && <p className="form-message" role="alert">{authMessage}</p>}
                    <button type="submit" className="button button-coral auth-submit" disabled={submitting || mfaCode.length !== 6}>
                      {submitting ? "Verifying…" : "Verify and sign in →"}
                    </button>
                  </form>
                )}

                {adminAuthStep === "enroll" && !totpSetup && !authMessage && (
                  <p className="form-message" role="status">Preparing authenticator setup…</p>
                )}

                {adminAuthStep === "enroll" && !totpSetup && authMessage && (
                  <p className="form-message" role="alert">{authMessage}</p>
                )}

                <button className="admin-back-link" type="button" onClick={returnToVisitorSignIn}>
                  ← Back to visitor sign-in
                </button>
              </div>
            )}
          </motion.section>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
