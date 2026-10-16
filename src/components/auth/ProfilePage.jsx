import { useState } from "react";
import { useAuth } from "../../hooks/useAuth.js";
import { updateProfile, changePassword, deleteUser, validatePassword, VALID_ROLES } from "../../utils/auth.js";
import { getSessionsByOwner } from "../../utils/storage.js";
import { downloadTextFile } from "../../utils/downloadFile.js";
import { initialsFor } from "./avatarInitials.js";
import DeleteAccountConfirm from "./DeleteAccountConfirm.jsx";
import "../../styles/auth.css";

const ROLE_LABELS = { student: "Student", professional: "Professional", driver: "Driver", other: "Other" };

const EMPTY_PASSWORD_FORM = { current: "", next: "", confirm: "" };

// Reached only via the sidebar/header AccountMenu's "Profile" item (see
// AppShell.jsx/AppView.jsx) - a 4th tab-panel alongside Live/Analytics/
// History, never a NAV_ITEMS entry of its own.
export default function ProfilePage({ onAccountDeleted }) {
  const { currentUser, refreshCurrentUser, signOut } = useAuth();

  const [form, setForm] = useState({
    fullName: currentUser.fullName,
    email: currentUser.email,
    role: currentUser.role || "",
    organisation: currentUser.organisation || "",
  });
  const [profileError, setProfileError] = useState(null);
  const [profileSaved, setProfileSaved] = useState(false);
  const [savingProfile, setSavingProfile] = useState(false);

  const [passwordForm, setPasswordForm] = useState(EMPTY_PASSWORD_FORM);
  const [passwordError, setPasswordError] = useState(null);
  const [passwordSaved, setPasswordSaved] = useState(false);
  const [savingPassword, setSavingPassword] = useState(false);

  const [deleteOpen, setDeleteOpen] = useState(false);
  const [deleteSessionCount, setDeleteSessionCount] = useState(0);

  function updateField(field, value) {
    setForm((prev) => ({ ...prev, [field]: value }));
    setProfileSaved(false);
  }

  async function handleProfileSubmit(event) {
    event.preventDefault();
    setSavingProfile(true);
    setProfileError(null);
    setProfileSaved(false);
    const result = await updateProfile(currentUser.id, {
      fullName: form.fullName,
      email: form.email,
      role: form.role || null,
      organisation: form.organisation || null,
    });
    setSavingProfile(false);
    if (!result.ok) {
      setProfileError(result.error);
      return;
    }
    await refreshCurrentUser();
    setProfileSaved(true);
  }

  async function handlePasswordSubmit(event) {
    event.preventDefault();
    setPasswordError(null);
    setPasswordSaved(false);

    const strengthCheck = validatePassword(passwordForm.next);
    if (!strengthCheck.valid) {
      setPasswordError(strengthCheck.error);
      return;
    }
    if (passwordForm.next !== passwordForm.confirm) {
      setPasswordError("New passwords do not match.");
      return;
    }

    setSavingPassword(true);
    const result = await changePassword(currentUser.id, passwordForm.current, passwordForm.next);
    setSavingPassword(false);
    if (!result.ok) {
      setPasswordError(result.error);
      return;
    }
    setPasswordForm(EMPTY_PASSWORD_FORM);
    setPasswordSaved(true);
  }

  async function handleExportData() {
    const sessionsResult = await getSessionsByOwner(currentUser.id);
    const data = {
      profile: currentUser, // already stripped of passwordSalt/passwordHash by AuthContext
      sessions: sessionsResult.ok ? sessionsResult.sessions : [],
      exportedAt: new Date().toISOString(),
    };
    downloadTextFile(
      `webvision-account-${currentUser.username}.json`,
      JSON.stringify(data, null, 2),
      "application/json"
    );
  }

  async function handleOpenDelete() {
    const result = await getSessionsByOwner(currentUser.id);
    setDeleteSessionCount(result.ok ? result.sessions.length : 0);
    setDeleteOpen(true);
  }

  async function handleConfirmDelete() {
    await deleteUser(currentUser.id);
    setDeleteOpen(false);
    signOut();
    onAccountDeleted();
  }

  return (
    <div className="profile-page">
      <div className="profile-identity-row">
        <span className="auth-avatar" aria-hidden="true">
          {initialsFor(currentUser.fullName)}
        </span>
        <div>
          <h2 className="profile-identity-name">{currentUser.fullName}</h2>
          <p className="profile-identity-username">@{currentUser.username}</p>
        </div>
      </div>

      <section className="card">
        <h3 className="profile-section-title">Profile</h3>
        <form className="auth-form" onSubmit={handleProfileSubmit}>
          {profileError && <p className="auth-form-error">{profileError}</p>}

          <div className="auth-field">
            <label className="auth-label" htmlFor="profile-fullname">
              Full name
            </label>
            <input
              id="profile-fullname"
              type="text"
              className="auth-input"
              value={form.fullName}
              onChange={(event) => updateField("fullName", event.target.value)}
            />
          </div>

          <div className="auth-field">
            <label className="auth-label" htmlFor="profile-email">
              Email
            </label>
            <input
              id="profile-email"
              type="email"
              className="auth-input"
              value={form.email}
              onChange={(event) => updateField("email", event.target.value)}
            />
          </div>

          <div className="auth-form-row">
            <div className="auth-field">
              <label className="auth-label" htmlFor="profile-role">
                Role
              </label>
              <select
                id="profile-role"
                className="auth-select"
                value={form.role}
                onChange={(event) => updateField("role", event.target.value)}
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
              <label className="auth-label" htmlFor="profile-organisation">
                Organisation
              </label>
              <input
                id="profile-organisation"
                type="text"
                className="auth-input"
                value={form.organisation}
                onChange={(event) => updateField("organisation", event.target.value)}
              />
            </div>
          </div>

          {profileSaved && <p className="profile-success-text">Saved.</p>}

          <button type="submit" className="btn btn-primary" disabled={savingProfile}>
            {savingProfile && <span className="btn-spinner" aria-hidden="true" />}
            {savingProfile ? "Saving..." : "Save changes"}
          </button>
        </form>
      </section>

      <section className="card">
        <h3 className="profile-section-title">Change password</h3>
        <form className="auth-form" onSubmit={handlePasswordSubmit}>
          {passwordError && <p className="auth-form-error">{passwordError}</p>}

          <div className="auth-field">
            <label className="auth-label" htmlFor="profile-current-password">
              Current password
            </label>
            <input
              id="profile-current-password"
              type="password"
              className="auth-input"
              value={passwordForm.current}
              onChange={(event) => setPasswordForm((prev) => ({ ...prev, current: event.target.value }))}
              autoComplete="current-password"
            />
          </div>

          <div className="auth-field">
            <label className="auth-label" htmlFor="profile-new-password">
              New password
            </label>
            <input
              id="profile-new-password"
              type="password"
              className="auth-input"
              value={passwordForm.next}
              onChange={(event) => setPasswordForm((prev) => ({ ...prev, next: event.target.value }))}
              autoComplete="new-password"
            />
          </div>

          <div className="auth-field">
            <label className="auth-label" htmlFor="profile-confirm-password">
              Confirm new password
            </label>
            <input
              id="profile-confirm-password"
              type="password"
              className="auth-input"
              value={passwordForm.confirm}
              onChange={(event) => setPasswordForm((prev) => ({ ...prev, confirm: event.target.value }))}
              autoComplete="new-password"
            />
          </div>

          {passwordSaved && <p className="profile-success-text">Password changed.</p>}

          <button type="submit" className="btn btn-primary" disabled={savingPassword}>
            {savingPassword && <span className="btn-spinner" aria-hidden="true" />}
            {savingPassword ? "Changing..." : "Change password"}
          </button>
        </form>
      </section>

      <section className="card">
        <h3 className="profile-section-title">Your data</h3>
        <div className="profile-danger-zone">
          <span>Download a JSON copy of your profile and saved sessions.</span>
          <button type="button" className="btn btn-secondary" onClick={handleExportData}>
            Export my data
          </button>
        </div>
      </section>

      <section className="card profile-danger-zone-section">
        <h3 className="profile-section-title profile-danger-zone-title">Danger zone</h3>
        <h4 className="profile-subsection-title">Delete account</h4>
        <div className="profile-danger-zone">
          <span>Permanently deletes your account and every session saved under it.</span>
          <button type="button" className="btn btn-danger" onClick={handleOpenDelete}>
            Delete account
          </button>
        </div>
      </section>

      {deleteOpen && (
        <DeleteAccountConfirm
          sessionCount={deleteSessionCount}
          onConfirm={handleConfirmDelete}
          onCancel={() => setDeleteOpen(false)}
        />
      )}
    </div>
  );
}
