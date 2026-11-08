import { useEffect } from "react";
import { createPortal } from "react-dom";
import HistoryTab from "../HistoryTab.jsx";
import { ClockIcon } from "../icons/Icons.jsx";
import { useBodyScrollLock } from "../../hooks/useBodyScrollLock.js";
import "../../styles/feature-modals.css";

export default function HistoryModal({ open, onClose, ownerId }) {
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
        aria-label="Close history"
        tabIndex={-1}
        onClick={onClose}
      />
      <div
        className="feature-modal-dialog feature-modal-history"
        role="dialog"
        aria-labelledby="history-modal-title"
        aria-modal="true"
      >
        <div className="feature-modal-header">
          <div className="feature-modal-header-content">
            <div className="feature-modal-header-text">
              <div className="feature-modal-title-row">
                <ClockIcon className="feature-modal-icon" />
                <h2 id="history-modal-title" className="feature-modal-title">
                  History
                </h2>
              </div>
              <p className="feature-modal-subtitle">
                Past detection sessions, score trajectories, and exported telemetry logs.
              </p>
            </div>
          </div>
          <button
            type="button"
            className="feature-modal-close-btn"
            aria-label="Close history"
            onClick={onClose}
          >
            &times;
          </button>
        </div>

        <div className="feature-modal-body">
          <HistoryTab ownerId={ownerId || "guest"} />
        </div>
      </div>
    </>,
    document.body
  );
}
