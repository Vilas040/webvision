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
export const DB_VERSION = 1;
export const SESSIONS_STORE = "sessions";

// Only ever open the database once and reuse the same connection.
let dbPromise = null;

function getDb() {
  if (!dbPromise) {
    dbPromise = openDB(DB_NAME, DB_VERSION, {
      upgrade(db) {
        if (!db.objectStoreNames.contains(SESSIONS_STORE)) {
          const store = db.createObjectStore(SESSIONS_STORE, { keyPath: "id" });
          store.createIndex("startTime", "startTime");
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

// "Delete all data" - clears every saved session.
export async function deleteAllSessions() {
  try {
    const db = await getDb();
    await db.clear(SESSIONS_STORE);
    return { ok: true };
  } catch (err) {
    return { ok: false, error: describeStorageError(err) };
  }
}
