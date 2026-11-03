import { useState } from "react";
import { EyeIcon, EyeOffIcon, LockIcon } from "../icons/Icons.jsx";
import { scorePasswordStrength } from "../../utils/auth.js";

const STRENGTH_LABEL = { weak: "Weak", ok: "Ok", strong: "Strong" };
const STRENGTH_SEGMENTS = { weak: 1, ok: 2, strong: 3 };

// Shared by SignUpForm (with the strength meter) and SignInForm (without
// it) - a show/hide toggle using the existing EyeIcon/EyeOffIcon pair, and
// an optional 3-segment strength bar when `showStrength` is passed.
export default function PasswordField({
  id,
  label,
  value,
  onChange,
  autoComplete,
  showStrength = false,
  error,
}) {
  const [visible, setVisible] = useState(false);
  const strength = showStrength && value ? scorePasswordStrength(value) : null;

  return (
    <div className="auth-field">
      <label className="auth-label" htmlFor={id}>
        {label}
      </label>
      <div className="auth-password-row">
        <span className="auth-input-icon" aria-hidden="true">
          <LockIcon />
        </span>
        <input
          id={id}
          type={visible ? "text" : "password"}
          className="auth-input auth-input-with-icon"
          value={value}
          onChange={onChange}
          autoComplete={autoComplete}
          aria-invalid={error ? "true" : "false"}
        />
        <button
          type="button"
          className="auth-password-toggle"
          onClick={() => setVisible((prev) => !prev)}
          aria-label={visible ? "Hide password" : "Show password"}
          title={visible ? "Hide password" : "Show password"}
        >
          {visible ? <EyeOffIcon /> : <EyeIcon />}
        </button>
      </div>
      {showStrength && strength && (
        <div className="auth-strength">
          <div className="auth-strength-bar">
            {[1, 2, 3].map((segment) => (
              <span
                key={segment}
                className={
                  segment <= STRENGTH_SEGMENTS[strength]
                    ? `auth-strength-segment auth-strength-segment-filled auth-strength-${strength}`
                    : "auth-strength-segment"
                }
              />
            ))}
          </div>
          <span className="auth-strength-label">{STRENGTH_LABEL[strength]}</span>
        </div>
      )}
      {error && <span className="auth-field-error">{error}</span>}
    </div>
  );
}
