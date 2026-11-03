import { useEffect, useRef, useState } from "react";
import { useAuth } from "../../hooks/useAuth.js";
import PasswordField from "./PasswordField.jsx";

export default function SignInForm({ onSuccess }) {
  const { signIn } = useAuth();
  const [identifier, setIdentifier] = useState("");
  const [password, setPassword] = useState("");
  const [rememberMe, setRememberMe] = useState(true);
  const [formError, setFormError] = useState(null);
  const [submitting, setSubmitting] = useState(false);
  const [cooldownMs, setCooldownMs] = useState(0);
  const cooldownTimerRef = useRef(null);

  useEffect(() => {
    return () => clearInterval(cooldownTimerRef.current);
  }, []);

  function startCooldownCountdown(retryAfterMs) {
    setCooldownMs(retryAfterMs);
    clearInterval(cooldownTimerRef.current);
    cooldownTimerRef.current = setInterval(() => {
      setCooldownMs((prev) => {
        const next = prev - 1000;
        if (next <= 0) {
          clearInterval(cooldownTimerRef.current);
          return 0;
        }
        return next;
      });
    }, 1000);
  }

  async function handleSubmit(event) {
    event.preventDefault();
    if (cooldownMs > 0) return;

    setSubmitting(true);
    setFormError(null);
    const result = await signIn(identifier, password, rememberMe);
    setSubmitting(false);

    if (!result.ok) {
      if (result.error === "cooldown") {
        startCooldownCountdown(result.retryAfterMs);
        setFormError(`Too many attempts. Try again in ${Math.ceil(result.retryAfterMs / 1000)}s.`);
      } else {
        setFormError("Incorrect username/email or password.");
      }
      return;
    }

    onSuccess();
  }

  const cooldownSeconds = Math.ceil(cooldownMs / 1000);

  return (
    <form className="auth-form" onSubmit={handleSubmit}>
      {formError && <p className="auth-form-error">{formError}</p>}

      <div className="auth-field">
        <label className="auth-label" htmlFor="signin-identifier">
          Username or email
        </label>
        <div className="auth-input-wrapper">
          <span className="auth-input-icon" aria-hidden="true">
            <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="1.75">
              <path d="M19 21v-2a4 4 0 0 0-4-4H9a4 4 0 0 0-4 4v2" />
              <circle cx="12" cy="7" r="4" />
            </svg>
          </span>
          <input
            id="signin-identifier"
            type="text"
            className="auth-input auth-input-with-icon"
            placeholder="e.g. driver_alex or alex@example.com"
            value={identifier}
            onChange={(event) => setIdentifier(event.target.value)}
            autoComplete="username"
          />
        </div>
      </div>

      <PasswordField
        id="signin-password"
        label="Password"
        value={password}
        onChange={(event) => setPassword(event.target.value)}
        autoComplete="current-password"
      />

      <label className="auth-remember-row">
        <input
          type="checkbox"
          className="switch-input"
          checked={rememberMe}
          onChange={(event) => setRememberMe(event.target.checked)}
        />
        <span className="switch-track" aria-hidden="true">
          <span className="switch-thumb" />
        </span>
        Remember me on this device
      </label>

      {cooldownMs > 0 && (
        <p className="auth-cooldown-text">Too many failed attempts - try again in {cooldownSeconds}s.</p>
      )}

      <button type="submit" className="btn btn-primary" disabled={submitting || cooldownMs > 0}>
        {submitting && <span className="btn-spinner" aria-hidden="true" />}
        {submitting ? "Signing in..." : "Sign in"}
      </button>
    </form>
  );
}
