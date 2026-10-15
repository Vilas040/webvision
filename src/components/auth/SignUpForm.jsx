import { useState } from "react";
import { useAuth } from "../../hooks/useAuth.js";
import {
  validateFullName,
  validateUsername,
  validateEmail,
  validatePassword,
  passwordsMatch,
  VALID_ROLES,
} from "../../utils/auth.js";
import PasswordField from "./PasswordField.jsx";

const ROLE_LABELS = { student: "Student", professional: "Professional", driver: "Driver", other: "Other" };

const EMPTY_FORM = {
  fullName: "",
  username: "",
  email: "",
  password: "",
  confirmPassword: "",
  role: "",
  organisation: "",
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
      role: form.role || null,
      organisation: form.organisation || null,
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
        <input
          id="signup-fullname"
          type="text"
          className="auth-input"
          value={form.fullName}
          onChange={(event) => update("fullName", event.target.value)}
          autoComplete="name"
          aria-invalid={fieldErrors.fullName ? "true" : "false"}
        />
        {fieldErrors.fullName && <span className="auth-field-error">{fieldErrors.fullName}</span>}
      </div>

      <div className="auth-field">
        <label className="auth-label" htmlFor="signup-username">
          Username
        </label>
        <input
          id="signup-username"
          type="text"
          className="auth-input"
          value={form.username}
          onChange={(event) => update("username", event.target.value)}
          autoComplete="username"
          aria-invalid={fieldErrors.username ? "true" : "false"}
        />
        {fieldErrors.username && <span className="auth-field-error">{fieldErrors.username}</span>}
      </div>

      <div className="auth-field">
        <label className="auth-label" htmlFor="signup-email">
          Email
        </label>
        <input
          id="signup-email"
          type="email"
          className="auth-input"
          value={form.email}
          onChange={(event) => update("email", event.target.value)}
          autoComplete="email"
          aria-invalid={fieldErrors.email ? "true" : "false"}
        />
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

      <div className="auth-form-row">
        <div className="auth-field">
          <label className="auth-label" htmlFor="signup-role">
            Role (optional)
          </label>
          <select
            id="signup-role"
            className="auth-select"
            value={form.role}
            onChange={(event) => update("role", event.target.value)}
          >
            <option value="">Prefer not to say</option>
            {VALID_ROLES.map((role) => (
              <option key={role} value={role}>
                {ROLE_LABELS[role]}
              </option>
            ))}
          </select>
        </div>
        <div className="auth-field">
          <label className="auth-label" htmlFor="signup-organisation">
            Organisation (optional)
          </label>
          <input
            id="signup-organisation"
            type="text"
            className="auth-input"
            placeholder="College, company..."
            value={form.organisation}
            onChange={(event) => update("organisation", event.target.value)}
          />
        </div>
      </div>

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
