// All IndexedDB access lives here, using the tiny "idb" package (a
// promise-based wrapper) instead of raw IndexedDB's callback API - this
// keeps every function below a short, readable async function.
//
// Every exported function returns a plain result object -
// { ok: true, ...data } or { ok: false, error: "<message>" } - instead of
// throwing. That way callers (App.jsx, HistoryTab.jsx) never need their own
// try/catch: a full private-browsing mode (which blocks IndexedDB in some
// browsers) just shows up as a friendly error message instead of crashing
// the page.
import { openDB } from "idb";

export const DB_NAME = "webvision";
export const DB_VERSION = 2;
export const SESSIONS_STORE = "sessions";
export const USERS_STORE = "users";

// Only ever open the database once and reuse the same connection.
let dbPromise = null;

function getDb() {
  if (!dbPromise) {
    dbPromise = openDB(DB_NAME, DB_VERSION, {
      upgrade(db, oldVersion, newVersion, transaction) {
        if (!db.objectStoreNames.contains(SESSIONS_STORE)) {
          const store = db.createObjectStore(SESSIONS_STORE, { keyPath: "id" });
          store.createIndex("startTime", "startTime");
        }
        // v1 -> v2: local accounts. The sessions store already exists by
        // the time this branch runs on a real upgrade, so the new index is
        // added through the in-flight transaction rather than
        // createObjectStore. Existing session records are left untouched -
        // they simply have no ownerId until the one-time legacy-import
        // flow (see auth.js/AuthContext) backfills it.
        if (oldVersion < 2) {
          const sessionsStore = transaction.objectStore(SESSIONS_STORE);
          if (!sessionsStore.indexNames.contains("ownerId")) {
            sessionsStore.createIndex("ownerId", "ownerId");
          }
          if (!db.objectStoreNames.contains(USERS_STORE)) {
            const usersStore = db.createObjectStore(USERS_STORE, { keyPath: "id" });
            usersStore.createIndex("usernameLower", "usernameLower", { unique: true });
            usersStore.createIndex("emailLower", "emailLower", { unique: true });
          }
        }
      },
    });
  }
  return dbPromise;
}

// Turns whatever IndexedDB threw into a short, human-readable message.
// Private browsing in Safari/Firefox is the most common real-world cause.
function describeStorageError(err) {
  if (err && (err.name === "QuotaExceededError" || err.name === "QuotaExceededErrorNS")) {
    return "Storage is full - try deleting some old sessions.";
  }
  if (err && err.name === "ConstraintError") {
    return "That value is already taken.";
  }
  return "Could not access local storage (private browsing may block this).";
}

// Generates an id for a new session. crypto.randomUUID() is available in
// every modern browser over HTTPS/localhost; the fallback covers the rare
// case where it isn't.
export function generateSessionId() {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  return `session-${Date.now()}-${Math.random().toString(16).slice(2)}`;
}

// Same id generation, used for user records too - kept as a separate
// export (rather than reusing generateSessionId's name at call sites) so
// auth.js reads clearly.
export function generateId() {
  return generateSessionId();
}

// Saves (or overwrites, if the id already exists) one session record.
// Called both on autosave and when the user stops a session.
export async function saveSession(session) {
  try {
    const db = await getDb();
    await db.put(SESSIONS_STORE, session);
    return { ok: true };
  } catch (err) {
    return { ok: false, error: describeStorageError(err) };
  }
}

// All saved sessions, newest first.
export async function getAllSessions() {
  try {
    const db = await getDb();
    const sessions = await db.getAllFromIndex(SESSIONS_STORE, "startTime");
    sessions.reverse(); // the index reads oldest-first; flip to newest-first
    return { ok: true, sessions };
  } catch (err) {
    return { ok: false, error: describeStorageError(err) };
  }
}

// One session by id, for opening its detail view.
export async function getSession(id) {
  try {
    const db = await getDb();
    const session = await db.get(SESSIONS_STORE, id);
    return { ok: true, session };
  } catch (err) {
    return { ok: false, error: describeStorageError(err) };
  }
}

export async function deleteSession(id) {
  try {
    const db = await getDb();
    await db.delete(SESSIONS_STORE, id);
    return { ok: true };
  } catch (err) {
    return { ok: false, error: describeStorageError(err) };
  }
}

// "Delete all data" - clears every saved session. Not exposed anywhere in
// the UI once sessions are owner-scoped (see getSessionsByOwner /
// deleteSessionsByOwner below) - a global wipe would silently delete other
// local accounts' history. Left in place in case a future "factory reset"
// needs it.
export async function deleteAllSessions() {
  try {
    const db = await getDb();
    await db.clear(SESSIONS_STORE);
    return { ok: true };
  } catch (err) {
    return { ok: false, error: describeStorageError(err) };
  }
}

// A single user's saved sessions, newest first. The ownerId index isn't
// sorted by startTime, so sort client-side after the lookup.
export async function getSessionsByOwner(ownerId) {
  try {
    const db = await getDb();
    const sessions = await db.getAllFromIndex(SESSIONS_STORE, "ownerId", ownerId);
    sessions.sort((a, b) => b.startTime - a.startTime);
    return { ok: true, sessions };
  } catch (err) {
    return { ok: false, error: describeStorageError(err) };
  }
}

// Sessions saved before this feature existed have no ownerId property at
// all, so they can't be looked up through the ownerId index (IndexedDB
// can't index an absent key) - fetch everything and filter in JS instead.
export async function getUnownedSessions() {
  try {
    const db = await getDb();
    const all = await db.getAll(SESSIONS_STORE);
    const sessions = all.filter((session) => session.ownerId === undefined);
    return { ok: true, sessions };
  } catch (err) {
    return { ok: false, error: describeStorageError(err) };
  }
}

export async function countUnownedSessions() {
  const result = await getUnownedSessions();
  if (!result.ok) return result;
  return { ok: true, count: result.sessions.length };
}

// Used by the one-time "import your earlier sessions" prompt - assigns a
// new ownerId to a known set of legacy session ids (either the new
// account's id, if the user says yes, or "guest" to keep them visible
// under the guest identity).
export async function reassignSessionsOwner(sessionIds, newOwnerId) {
  try {
    const db = await getDb();
    const tx = db.transaction(SESSIONS_STORE, "readwrite");
    for (const id of sessionIds) {
      const session = await tx.store.get(id);
      if (session) {
        await tx.store.put({ ...session, ownerId: newOwnerId });
      }
    }
    await tx.done;
    return { ok: true };
  } catch (err) {
    return { ok: false, error: describeStorageError(err) };
  }
}

// Cascade delete for account deletion - removes only the given owner's
// sessions, never anyone else's.
export async function deleteSessionsByOwner(ownerId) {
  try {
    const db = await getDb();
    const tx = db.transaction(SESSIONS_STORE, "readwrite");
    const index = tx.store.index("ownerId");
    let cursor = await index.openCursor(ownerId);
    while (cursor) {
      await cursor.delete();
      cursor = await cursor.continue();
    }
    await tx.done;
    return { ok: true };
  } catch (err) {
    return { ok: false, error: describeStorageError(err) };
  }
}

// --- Users ------------------------------------------------------------
// Same never-throws { ok, ... } / { ok: false, error } convention as the
// session functions above. Password fields (passwordSalt/passwordHash/
// passwordIterations) are opaque here - all hashing/validation lives in
// auth.js, which is the only caller of these.

export async function createUserRecord(user) {
  try {
    const db = await getDb();
    await db.add(USERS_STORE, user);
    return { ok: true, user };
  } catch (err) {
    if (err && err.name === "ConstraintError") {
      return { ok: false, error: "duplicate" };
    }
    return { ok: false, error: describeStorageError(err) };
  }
}

export async function getUserById(id) {
  try {
    const db = await getDb();
    const user = await db.get(USERS_STORE, id);
    return { ok: true, user };
  } catch (err) {
    return { ok: false, error: describeStorageError(err) };
  }
}

// Looks up by username first, then email, both case-insensitively via
// their dedicated lowercase indexes.
export async function getUserByUsernameOrEmail(identifier) {
  try {
    const db = await getDb();
    const lower = identifier.trim().toLowerCase();
    const byUsername = await db.getFromIndex(USERS_STORE, "usernameLower", lower);
    if (byUsername) return { ok: true, user: byUsername };
    const byEmail = await db.getFromIndex(USERS_STORE, "emailLower", lower);
    return { ok: true, user: byEmail };
  } catch (err) {
    return { ok: false, error: describeStorageError(err) };
  }
}

export async function findUserByUsernameLower(usernameLower) {
  try {
    const db = await getDb();
    const user = await db.getFromIndex(USERS_STORE, "usernameLower", usernameLower);
    return { ok: true, user };
  } catch (err) {
    return { ok: false, error: describeStorageError(err) };
  }
}

export async function findUserByEmailLower(emailLower) {
  try {
    const db = await getDb();
    const user = await db.getFromIndex(USERS_STORE, "emailLower", emailLower);
    return { ok: true, user };
  } catch (err) {
    return { ok: false, error: describeStorageError(err) };
  }
}

export async function updateUserRecord(user) {
  try {
    const db = await getDb();
    await db.put(USERS_STORE, user);
    return { ok: true, user };
  } catch (err) {
    if (err && err.name === "ConstraintError") {
      return { ok: false, error: "duplicate" };
    }
    return { ok: false, error: describeStorageError(err) };
  }
}

export async function deleteUserRecord(id) {
  try {
    const db = await getDb();
    await db.delete(USERS_STORE, id);
    return { ok: true };
  } catch (err) {
    return { ok: false, error: describeStorageError(err) };
  }
}
