import { useState } from "react";
import { useAuth } from "../../hooks/useAuth.js";
import {
  validateFullName,
  validateUsername,
  validateEmail,
  validatePassword,
  passwordsMatch,
} from "../../utils/auth.js";
import PasswordField from "./PasswordField.jsx";

const EMPTY_FORM = {
  fullName: "",
  username: "",
  email: "",
  password: "",
  confirmPassword: "",
};

export default function SignUpForm({ onSuccess }) {
  const { signUp } = useAuth();
  const [form, setForm] = useState(EMPTY_FORM);
  const [fieldErrors, setFieldErrors] = useState({});
  const [formError, setFormError] = useState(null);
  const [submitting, setSubmitting] = useState(false);

  function update(field, value) {
    setForm((prev) => ({ ...prev, [field]: value }));
    setFieldErrors((prev) => ({ ...prev, [field]: undefined }));
    setFormError(null);
  }

  function validate() {
    const errors = {};
    const nameCheck = validateFullName(form.fullName);
    if (!nameCheck.valid) errors.fullName = nameCheck.error;

    const usernameCheck = validateUsername(form.username);
    if (!usernameCheck.valid) errors.username = usernameCheck.error;

    const emailCheck = validateEmail(form.email);
    if (!emailCheck.valid) errors.email = emailCheck.error;

    const passwordCheck = validatePassword(form.password);
    if (!passwordCheck.valid) errors.password = passwordCheck.error;

    if (!passwordsMatch(form.password, form.confirmPassword)) {
      errors.confirmPassword = "Passwords do not match.";
    }

    return errors;
  }

  async function handleSubmit(event) {
    event.preventDefault();
    const errors = validate();
    if (Object.keys(errors).length > 0) {
      setFieldErrors(errors);
      return;
    }

    setSubmitting(true);
    setFormError(null);
    const result = await signUp({
      fullName: form.fullName,
      username: form.username,
      email: form.email,
      password: form.password,
      confirmPassword: form.confirmPassword,
      role: null,
      organisation: null,
    });
    setSubmitting(false);

    if (!result.ok) {
      if (result.field) {
        setFieldErrors({ [result.field]: result.error });
      } else {
        setFormError(result.error);
      }
      return;
    }

    onSuccess();
  }

  return (
    <form className="auth-form" onSubmit={handleSubmit}>
      {formError && <p className="auth-form-error">{formError}</p>}

      <div className="auth-field">
        <label className="auth-label" htmlFor="signup-fullname">
          Full name
        </label>
        <div className="auth-input-wrapper">
          <span className="auth-input-icon" aria-hidden="true">
            <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="1.75">
              <path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2" />
              <circle cx="12" cy="7" r="4" />
            </svg>
          </span>
          <input
            id="signup-fullname"
            type="text"
            className="auth-input auth-input-with-icon"
            placeholder="Ada Lovelace"
            value={form.fullName}
            onChange={(event) => update("fullName", event.target.value)}
            autoComplete="name"
            aria-invalid={fieldErrors.fullName ? "true" : "false"}
          />
        </div>
        {fieldErrors.fullName && <span className="auth-field-error">{fieldErrors.fullName}</span>}
      </div>

      <div className="auth-field">
        <label className="auth-label" htmlFor="signup-username">
          Username
        </label>
        <div className="auth-input-wrapper">
          <span className="auth-input-icon" aria-hidden="true">
            <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="1.75">
              <circle cx="12" cy="12" r="4" />
              <path d="M16 8v5a3 3 0 0 0 6 0v-1a10 10 0 1 0-4 8" />
            </svg>
          </span>
          <input
            id="signup-username"
            type="text"
            className="auth-input auth-input-with-icon"
            placeholder="ada_vision"
            value={form.username}
            onChange={(event) => update("username", event.target.value)}
            autoComplete="username"
            aria-invalid={fieldErrors.username ? "true" : "false"}
          />
        </div>
        {fieldErrors.username && <span className="auth-field-error">{fieldErrors.username}</span>}
      </div>

      <div className="auth-field">
        <label className="auth-label" htmlFor="signup-email">
          Email
        </label>
        <div className="auth-input-wrapper">
          <span className="auth-input-icon" aria-hidden="true">
            <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="1.75">
              <rect width="20" height="16" x="2" y="4" rx="2" />
              <path d="m22 7-8.97 5.7a1.94 1.94 0 0 1-2.06 0L2 7" />
            </svg>
          </span>
          <input
            id="signup-email"
            type="email"
            className="auth-input auth-input-with-icon"
            placeholder="ada@example.com"
            value={form.email}
            onChange={(event) => update("email", event.target.value)}
            autoComplete="email"
            aria-invalid={fieldErrors.email ? "true" : "false"}
          />
        </div>
        {fieldErrors.email && <span className="auth-field-error">{fieldErrors.email}</span>}
      </div>

      <PasswordField
        id="signup-password"
        label="Password"
        value={form.password}
        onChange={(event) => update("password", event.target.value)}
        autoComplete="new-password"
        showStrength
        error={fieldErrors.password}
      />

      <PasswordField
        id="signup-confirm-password"
        label="Confirm password"
        value={form.confirmPassword}
        onChange={(event) => update("confirmPassword", event.target.value)}
        autoComplete="new-password"
        error={fieldErrors.confirmPassword}
      />

      <p className="auth-device-note">
        Your account lives only on this device. We can't recover a forgotten password.
      </p>

      <button type="submit" className="btn btn-primary" disabled={submitting}>
        {submitting && <span className="btn-spinner" aria-hidden="true" />}
        {submitting ? "Creating account..." : "Create account"}
      </button>
    </form>
  );
}
