import { useEffect } from "react";
import { createPortal } from "react-dom";
import ProfilePage from "../auth/ProfilePage.jsx";
import { UserIcon } from "../icons/Icons.jsx";
import { useBodyScrollLock } from "../../hooks/useBodyScrollLock.js";
import "../../styles/feature-modals.css";

export default function ProfileModal({ open, onClose, onAccountDeleted }) {
  useBodyScrollLock(open);

  useEffect(() => {
    if (!open) return undefined;
    function handleKeyDown(e) {
      if (e.key === "Escape") onClose();
    }
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  return createPortal(
    <>
      <button
        type="button"
        className="feature-modal-backdrop"
        aria-label="Close profile"
        tabIndex={-1}
        onClick={onClose}
      />
      <div
        className="feature-modal-dialog feature-modal-profile"
        role="dialog"
        aria-labelledby="profile-modal-title"
        aria-modal="true"
      >
        <div className="feature-modal-header">
          <div className="feature-modal-header-content">
            <div className="feature-modal-header-text">
              <div className="feature-modal-title-row">
                <UserIcon className="feature-modal-icon" />
                <h2 id="profile-modal-title" className="feature-modal-title">
                  Account profile
                </h2>
              </div>
              <p className="feature-modal-subtitle">
                Manage personal details, password security, and account preferences.
              </p>
            </div>
          </div>
          <button
            type="button"
            className="feature-modal-close-btn"
            aria-label="Close profile"
            onClick={onClose}
          >
            &times;
          </button>
        </div>

        <div className="feature-modal-body">
          <ProfilePage
            onAccountDeleted={() => {
              onClose();
              onAccountDeleted?.();
            }}
          />
        </div>
      </div>
    </>,
    document.body
  );
}
