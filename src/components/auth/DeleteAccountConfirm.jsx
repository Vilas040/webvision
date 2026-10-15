import { useEffect } from "react";
import { createPortal } from "react-dom";
import "../../styles/auth.css";

// Centered confirmation modal - see auth.css's note on why this (and
// LegacyImportPrompt) sit at z-index 310/311, above SettingsDrawer's
// 300/301, rather than reusing that side-drawer's own tier.
export default function DeleteAccountConfirm({ sessionCount, onConfirm, onCancel }) {
  useEffect(() => {
    function handleKeyDown(event) {
      if (event.key === "Escape") onCancel();
    }
    document.addEventListener("keydown", handleKeyDown);
    return () => document.removeEventListener("keydown", handleKeyDown);
  }, [onCancel]);

  return createPortal(
    <>
      <button
        type="button"
        className="auth-modal-backdrop"
        aria-label="Cancel delete account"
        tabIndex={-1}
        onClick={onCancel}
      />
      <div className="auth-modal" role="dialog" aria-label="Delete account" aria-modal="true">
        <h2 className="auth-modal-title">Delete your account?</h2>
        <p className="auth-modal-body">
          This permanently deletes your account and the {sessionCount} saved session
          {sessionCount === 1 ? "" : "s"} tied to it. Nothing else on this device is touched. This
          can't be undone - there's no way to recover a deleted local account.
        </p>
        <div className="auth-modal-actions">
          <button type="button" className="btn btn-secondary" onClick={onCancel}>
            Cancel
          </button>
          <button type="button" className="btn btn-danger" onClick={onConfirm}>
            Delete account
          </button>
        </div>
      </div>
    </>,
    document.body
  );
}
