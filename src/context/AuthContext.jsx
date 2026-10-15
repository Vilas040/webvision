// Local-account identity, held in one place so the landing page, the
// routing gate in App.jsx, and the sidebar/profile UI inside AppView can
// all independently ask "who's signed in?" without prop-drilling through
// every layer in between. No network calls - signUp/signIn/signOut just
// orchestrate auth.js (hashing/validation) and storage.js (IndexedDB).
import { useCallback, useEffect, useMemo, useState } from "react";
import {
  createUser as createUserAccount,
  verifyLogin,
  sanitizeUser,
} from "../utils/auth.js";
import { getUserById, countUnownedSessions, getUnownedSessions, reassignSessionsOwner } from "../utils/storage.js";
import { AuthContext } from "./authContextObject.js";

const CURRENT_USER_ID_KEY = "webvision.currentUserId";
const LEGACY_IMPORT_PROMPTED_KEY = "webvision.legacyImportPrompted";
const GUEST_ACTIVE_KEY = "webvision.guestActive";

// Same try/catch-wrapped convention AppView.jsx already uses for its
// newer settings keys - a thrown read/write (private browsing, storage
// disabled) just means this value won't persist, not a crash.
function readStringSafe(storage, key) {
  try {
    return storage.getItem(key);
  } catch {
    return null;
  }
}
function writeStringSafe(storage, key, value) {
  try {
    storage.setItem(key, value);
  } catch {
    // Ignore - this won't persist this time.
  }
}
function removeStringSafe(storage, key) {
  try {
    storage.removeItem(key);
  } catch {
    // Ignore.
  }
}

export function AuthProvider({ children }) {
  const [currentUser, setCurrentUser] = useState(null);
  const [isGuest, setIsGuest] = useState(false);
  const [loading, setLoading] = useState(true);
  // { count, newUserId } while the one-time "import your earlier
  // sessions?" prompt should be showing, else null.
  const [legacyImportCandidate, setLegacyImportCandidate] = useState(null);

  useEffect(() => {
    let active = true;
    async function restore() {
      const storedId =
        readStringSafe(localStorage, CURRENT_USER_ID_KEY) ?? readStringSafe(sessionStorage, CURRENT_USER_ID_KEY);
      if (storedId) {
        const result = await getUserById(storedId);
        if (!active) return;
        if (result.ok && result.user) {
          setCurrentUser(sanitizeUser(result.user));
        } else {
          // The account no longer exists (deleted on this device) -
          // clear the stale pointer silently.
          removeStringSafe(localStorage, CURRENT_USER_ID_KEY);
          removeStringSafe(sessionStorage, CURRENT_USER_ID_KEY);
        }
      }
      if (active) {
        setIsGuest(readStringSafe(sessionStorage, GUEST_ACTIVE_KEY) === "true");
        setLoading(false);
      }
    }
    restore();
    return () => {
      active = false;
    };
  }, []);

  function persistSignedInUser(user, rememberMe) {
    setCurrentUser(user);
    setIsGuest(false);
    removeStringSafe(sessionStorage, GUEST_ACTIVE_KEY);
    if (rememberMe) {
      writeStringSafe(localStorage, CURRENT_USER_ID_KEY, user.id);
      removeStringSafe(sessionStorage, CURRENT_USER_ID_KEY);
    } else {
      writeStringSafe(sessionStorage, CURRENT_USER_ID_KEY, user.id);
      removeStringSafe(localStorage, CURRENT_USER_ID_KEY);
    }
  }

  const signUp = useCallback(async (input) => {
    const result = await createUserAccount(input);
    if (!result.ok) return result;

    // "Remember me" isn't offered on the sign-up form itself - a brand
    // new account stays signed in (localStorage) the same way most sites
    // treat a just-completed sign-up.
    persistSignedInUser(result.user, true);

    const alreadyPrompted = readStringSafe(localStorage, LEGACY_IMPORT_PROMPTED_KEY) === "true";
    if (!alreadyPrompted) {
      writeStringSafe(localStorage, LEGACY_IMPORT_PROMPTED_KEY, "true");
      const unowned = await countUnownedSessions();
      if (unowned.ok && unowned.count > 0) {
        setLegacyImportCandidate({ count: unowned.count, newUserId: result.user.id });
      }
    }

    return result;
  }, []);

  const signIn = useCallback(async (identifier, password, rememberMe = false) => {
    const result = await verifyLogin(identifier, password);
    if (!result.ok) return result;
    persistSignedInUser(result.user, rememberMe);
    return result;
  }, []);

  const continueAsGuest = useCallback(() => {
    setCurrentUser(null);
    setIsGuest(true);
    writeStringSafe(sessionStorage, GUEST_ACTIVE_KEY, "true");
  }, []);

  // Clears identity only. Stopping any in-progress session cleanly is a
  // separate concern that belongs to AppView.jsx (it owns the recorder) -
  // see AppView's handleSignOut, which calls this after handleStopSession.
  const signOut = useCallback(() => {
    setCurrentUser(null);
    setIsGuest(false);
    removeStringSafe(localStorage, CURRENT_USER_ID_KEY);
    removeStringSafe(sessionStorage, CURRENT_USER_ID_KEY);
    removeStringSafe(sessionStorage, GUEST_ACTIVE_KEY);
  }, []);

  const refreshCurrentUser = useCallback(async (userId) => {
    const id = userId ?? currentUser?.id;
    if (!id) return;
    const result = await getUserById(id);
    if (result.ok && result.user) {
      setCurrentUser(sanitizeUser(result.user));
    }
  }, [currentUser]);

  // choice: "account" assigns every unowned legacy session to the new
  // account; "guest" keeps them visible under the Guest identity instead
  // of leaving them permanently orphaned.
  const resolveLegacyImport = useCallback(async (choice) => {
    if (!legacyImportCandidate) return;
    const targetOwnerId = choice === "account" ? legacyImportCandidate.newUserId : "guest";
    const unowned = await getUnownedSessions();
    if (unowned.ok && unowned.sessions.length > 0) {
      await reassignSessionsOwner(unowned.sessions.map((session) => session.id), targetOwnerId);
    }
    setLegacyImportCandidate(null);
  }, [legacyImportCandidate]);

  const value = useMemo(
    () => ({
      currentUser,
      currentUserId: currentUser?.id ?? null,
      isGuest,
      isSignedInOrGuest: Boolean(currentUser) || isGuest,
      loading,
      legacyImportCandidate,
      signUp,
      signIn,
      continueAsGuest,
      signOut,
      refreshCurrentUser,
      resolveLegacyImport,
    }),
    [currentUser, isGuest, loading, legacyImportCandidate, signUp, signIn, continueAsGuest, signOut, refreshCurrentUser, resolveLegacyImport]
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}
