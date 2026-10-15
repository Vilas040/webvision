import { useState } from "react";
import Header from "../Header.jsx";
import SignInForm from "./SignInForm.jsx";
import SignUpForm from "./SignUpForm.jsx";
import { useAuth } from "../../hooks/useAuth.js";
import "../../styles/auth.css";

// The full-page gate Slide-to-enter/Driver-mode redirect to when nobody
// is signed in or guest yet, and the direct destination for the landing
// header's "Sign in"/"Create account" entry points. onSuccess resumes
// whatever App.jsx was originally navigating to (see App.jsx's
// resumePendingRoute); onCancel (the header's back button) just returns
// to the landing page with nothing changed.
export default function AuthScreen({ initialTab = "signin", onSuccess, onCancel }) {
  const [tab, setTab] = useState(initialTab);
  const { continueAsGuest } = useAuth();

  function handleGuest() {
    continueAsGuest();
    onSuccess();
  }

  return (
    <div>
      <Header onLogoClick={onCancel} />
      <div className="auth-screen-body">
        <div className="auth-card">
          <div className="auth-tabs" role="tablist">
            <button
              type="button"
              role="tab"
              className={tab === "signin" ? "auth-tab auth-tab-active" : "auth-tab"}
              aria-selected={tab === "signin"}
              onClick={() => setTab("signin")}
            >
              Sign in
            </button>
            <button
              type="button"
              role="tab"
              className={tab === "signup" ? "auth-tab auth-tab-active" : "auth-tab"}
              aria-selected={tab === "signup"}
              onClick={() => setTab("signup")}
            >
              Sign up
            </button>
          </div>

          {tab === "signin" ? <SignInForm onSuccess={onSuccess} /> : <SignUpForm onSuccess={onSuccess} />}

          <div className="auth-guest-row">
            <p>Just trying it out?</p>
            <button type="button" className="btn btn-ghost" onClick={handleGuest}>
              Continue as guest
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
