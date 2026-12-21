import { useState, type FormEvent } from "react";
import { apiRequest } from "../api";
import type { AuthResponse } from "./AuthModal";

interface AcceptInviteViewProps {
  initialToken: string;
  onAccepted: (result: AuthResponse) => void;
  onCancel: () => void;
}

export function AcceptInviteView({ initialToken, onAccepted, onCancel }: AcceptInviteViewProps) {
  const [inviteToken, setInviteToken] = useState(initialToken);
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [error, setError] = useState("");
  const [submitting, setSubmitting] = useState(false);

  async function handleSubmit(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    if (submitting) return;
    const trimmedToken = inviteToken.trim();
    if (trimmedToken.length < 32) {
      setError("Enter a valid operator invitation token.");
      return;
    }
    if (password.length < 10 || password.length > 72) {
      setError("Password must be between 10 and 72 characters.");
      return;
    }
    if (password !== confirmPassword) {
      setError("Passwords do not match.");
      return;
    }

    setSubmitting(true);
    setError("");
    try {
      const result = await apiRequest<AuthResponse>("/auth/operator/invitations/accept", {
        method: "POST",
        body: JSON.stringify({ inviteToken: trimmedToken, password })
      });
      setPassword("");
      setConfirmPassword("");
      onAccepted(result);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not accept this operator invitation.");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <section className="section invite-accept-section" aria-labelledby="accept-invite-title">
      <div className="cd-card invite-accept-card">
        <p className="eyebrow">PARK TEAM ONBOARDING</p>
        <h1 id="accept-invite-title">Accept operator invitation</h1>
        <p className="invite-accept-subtitle">
          Set your operator password to activate gate check-in and ride operations access. Invitation tokens expire after 24 hours and can only be used once.
        </p>
        <form className="auth-form" onSubmit={(event) => void handleSubmit(event)}>
          <label>
            <span>Invitation token</span>
            <input
              name="inviteToken"
              type="text"
              value={inviteToken}
              onChange={(event) => setInviteToken(event.target.value)}
              placeholder="Paste your one-time invitation token"
              required
            />
          </label>
          <label>
            <span>Choose password (10–72 characters)</span>
            <input
              name="password"
              type="password"
              autoComplete="new-password"
              minLength={10}
              maxLength={72}
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              required
            />
          </label>
          <label>
            <span>Confirm password</span>
            <input
              name="confirmPassword"
              type="password"
              autoComplete="new-password"
              minLength={10}
              maxLength={72}
              value={confirmPassword}
              onChange={(event) => setConfirmPassword(event.target.value)}
              required
            />
          </label>
          {error && <p className="form-message" role="alert">{error}</p>}
          <div className="invite-accept-actions">
            <button type="submit" className="button button-coral" disabled={submitting}>
              {submitting ? "Activating account…" : "Activate operator account →"}
            </button>
            <button type="button" className="button button-outline-dark" onClick={onCancel} disabled={submitting}>
              Return to WonderPark
            </button>
          </div>
        </form>
      </div>
    </section>
  );
}
