import { createPortal } from "react-dom";
import "../../styles/auth.css";

// Shown at most once per browser, right after the very first account is
// ever created here (see AuthContext's signUp) - offers to attach
// sessions that were saved before this feature existed to the new
// account, instead of leaving them permanently unreachable.
export default function LegacyImportPrompt({ count, onImport, onKeepAsGuest }) {
  return createPortal(
    <>
      <button
        type="button"
        className="auth-modal-backdrop"
        aria-label="Keep sessions as guest"
        tabIndex={-1}
        onClick={onKeepAsGuest}
      />
      <div className="auth-modal" role="dialog" aria-label="Import earlier sessions" aria-modal="true">
        <h2 className="auth-modal-title">Import your earlier sessions?</h2>
        <p className="auth-modal-body">
          This browser has {count} saved session{count === 1 ? "" : "s"} from before accounts
          existed. Import {count === 1 ? "it" : "them"} into your new account, or keep{" "}
          {count === 1 ? "it" : "them"} visible under the Guest identity instead.
        </p>
        <div className="auth-modal-actions">
          <button type="button" className="btn btn-secondary" onClick={onKeepAsGuest}>
            Keep as guest
          </button>
          <button type="button" className="btn btn-primary" onClick={onImport}>
            Yes, import
          </button>
        </div>
      </div>
    </>,
    document.body
  );
}
