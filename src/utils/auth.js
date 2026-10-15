// Local-account logic: validation, PBKDF2 password hashing (Web Crypto),
// and the create/verify/change/update/delete flows. No DOM access - this
// module can run equally in the browser or under Vitest's Node
// environment (see vitest.setup.js for the Node webcrypto polyfill).
//
// Passwords are never stored in plain text. Every user record keeps only
// a random per-user salt and the PBKDF2-SHA256 hash derived from it -
// never the password itself, not even transiently in a field name that
// could be confused for one.
import {
  createUserRecord,
  getUserById,
  findUserByUsernameLower,
  findUserByEmailLower,
  getUserByUsernameOrEmail,
  updateUserRecord,
  deleteUserRecord,
  deleteSessionsByOwner,
  generateId,
} from "./storage.js";

export const PBKDF2_ITERATIONS = 150000;
const PBKDF2_HASH = "SHA-256";
const SALT_BYTE_LENGTH = 16;

export const VALID_ROLES = ["student", "professional", "driver", "other"];

const USERNAME_RE = /^[A-Za-z0-9_]{3,20}$/;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

const MAX_LOGIN_ATTEMPTS = 5;
const LOGIN_COOLDOWN_MS = 30_000;

// --- Validation ---------------------------------------------------------

export function validateUsername(username) {
  if (typeof username !== "string" || !USERNAME_RE.test(username)) {
    return {
      valid: false,
      error: "Username must be 3-20 characters: letters, numbers and underscore only.",
    };
  }
  return { valid: true };
}

export function validateEmail(email) {
  if (typeof email !== "string" || !EMAIL_RE.test(email.trim())) {
    return { valid: false, error: "Enter a valid email address." };
  }
  return { valid: true };
}

export function validatePassword(password) {
  if (typeof password !== "string" || password.length < 8) {
    return { valid: false, error: "Password must be at least 8 characters." };
  }
  return { valid: true };
}

export function passwordsMatch(password, confirmPassword) {
  return password === confirmPassword;
}

// Advisory only - the only hard gate is validatePassword's 8-char minimum.
// Thresholds:
//   weak   - 8-9 chars, or >=10 chars with only one character class
//   ok     - >=10 chars with 2+ classes, or >=12 chars regardless of mix
//   strong - >=12 chars with 3+ of {lower, upper, digit, symbol}
export function scorePasswordStrength(password) {
  if (typeof password !== "string" || password.length < 8) return "weak";
  const length = password.length;
  const classes = [/[a-z]/, /[A-Z]/, /[0-9]/, /[^A-Za-z0-9]/].filter((re) => re.test(password)).length;

  if (length >= 12 && classes >= 3) return "strong";
  if (length >= 12) return "ok";
  if (length >= 10 && classes >= 2) return "ok";
  return "weak";
}

export function validateFullName(fullName) {
  if (typeof fullName !== "string" || !fullName.trim()) {
    return { valid: false, error: "Full name is required." };
  }
  return { valid: true };
}

export function validateRole(role) {
  if (role !== null && role !== undefined && !VALID_ROLES.includes(role)) {
    return { valid: false, error: "Not a valid role." };
  }
  return { valid: true };
}

// --- Password hashing (PBKDF2-SHA256 via Web Crypto) --------------------

export function generateSalt(byteLength = SALT_BYTE_LENGTH) {
  const bytes = new Uint8Array(byteLength);
  crypto.getRandomValues(bytes);
  return toHex(bytes);
}

export function toHex(bytes) {
  return Array.from(bytes)
    .map((byte) => byte.toString(16).padStart(2, "0"))
    .join("");
}

export function fromHex(hex) {
  const bytes = new Uint8Array(hex.length / 2);
  for (let i = 0; i < bytes.length; i += 1) {
    bytes[i] = parseInt(hex.substr(i * 2, 2), 16);
  }
  return bytes;
}

export async function hashPassword(password, saltHex, iterations = PBKDF2_ITERATIONS) {
  const saltBytes = fromHex(saltHex);
  const encoder = new TextEncoder();
  const keyMaterial = await crypto.subtle.importKey(
    "raw",
    encoder.encode(password),
    "PBKDF2",
    false,
    ["deriveBits"]
  );
  const derivedBits = await crypto.subtle.deriveBits(
    { name: "PBKDF2", salt: saltBytes, iterations, hash: PBKDF2_HASH },
    keyMaterial,
    256
  );
  return toHex(new Uint8Array(derivedBits));
}

// Constant-time string comparison - every byte is visited regardless of
// where (or whether) a mismatch occurs, so verification time can't leak
// how much of the hash matched.
export function constantTimeEqual(a, b) {
  if (typeof a !== "string" || typeof b !== "string") return false;
  const length = Math.max(a.length, b.length);
  let diff = a.length === b.length ? 0 : 1;
  for (let i = 0; i < length; i += 1) {
    diff |= (a.charCodeAt(i) || 0) ^ (b.charCodeAt(i) || 0);
  }
  return diff === 0;
}

function sanitizeUser(user) {
  if (!user) return user;
  // eslint-disable-next-line no-unused-vars
  const { passwordSalt, passwordHash, passwordIterations, ...safe } = user;
  return safe;
}

// --- Sign-in cooldown (ephemeral - not persisted to IndexedDB) ---------
// Tracked per normalized identifier in memory only. This resets on page
// reload, which is fine: it's UX friction against fat-fingering a
// password, not a security boundary (there's no network attacker in a
// fully local app).
const failedAttempts = new Map(); // identifierLower -> { count, lockUntil }

function attemptsKey(identifier) {
  return String(identifier || "").trim().toLowerCase();
}

export function getLoginCooldownMs(identifier, now = Date.now()) {
  const entry = failedAttempts.get(attemptsKey(identifier));
  if (!entry || !entry.lockUntil || entry.lockUntil <= now) return 0;
  return entry.lockUntil - now;
}

function recordFailedAttempt(identifier, now) {
  const key = attemptsKey(identifier);
  const entry = failedAttempts.get(key) || { count: 0, lockUntil: 0 };
  entry.count += 1;
  if (entry.count >= MAX_LOGIN_ATTEMPTS) {
    entry.lockUntil = now + LOGIN_COOLDOWN_MS;
    entry.count = 0;
  }
  failedAttempts.set(key, entry);
}

function clearFailedAttempts(identifier) {
  failedAttempts.delete(attemptsKey(identifier));
}

// --- Account flows -------------------------------------------------------

export async function createUser(input) {
  const { fullName, username, email, password, confirmPassword, role = null, organisation = null } = input;

  const nameCheck = validateFullName(fullName);
  if (!nameCheck.valid) return { ok: false, error: nameCheck.error, field: "fullName" };

  const usernameCheck = validateUsername(username);
  if (!usernameCheck.valid) return { ok: false, error: usernameCheck.error, field: "username" };

  const emailCheck = validateEmail(email);
  if (!emailCheck.valid) return { ok: false, error: emailCheck.error, field: "email" };

  const passwordCheck = validatePassword(password);
  if (!passwordCheck.valid) return { ok: false, error: passwordCheck.error, field: "password" };

  if (!passwordsMatch(password, confirmPassword)) {
    return { ok: false, error: "Passwords do not match.", field: "confirmPassword" };
  }

  const roleCheck = validateRole(role);
  if (!roleCheck.valid) return { ok: false, error: roleCheck.error, field: "role" };

  const usernameLower = username.trim().toLowerCase();
  const emailLower = email.trim().toLowerCase();

  const existingUsername = await findUserByUsernameLower(usernameLower);
  if (!existingUsername.ok) return existingUsername;
  if (existingUsername.user) {
    return { ok: false, error: "That username is already taken.", field: "username" };
  }

  const existingEmail = await findUserByEmailLower(emailLower);
  if (!existingEmail.ok) return existingEmail;
  if (existingEmail.user) {
    return { ok: false, error: "That email is already in use.", field: "email" };
  }

  const passwordSalt = generateSalt();
  const passwordHash = await hashPassword(password, passwordSalt, PBKDF2_ITERATIONS);
  const now = Date.now();
  const user = {
    id: generateId(),
    username: username.trim(),
    usernameLower,
    email: email.trim(),
    emailLower,
    fullName: fullName.trim(),
    role,
    organisation: organisation ? organisation.trim() : null,
    passwordSalt,
    passwordHash,
    passwordIterations: PBKDF2_ITERATIONS,
    createdAt: now,
    updatedAt: now,
  };

  const created = await createUserRecord(user);
  if (!created.ok) {
    if (created.error === "duplicate") {
      return { ok: false, error: "That username or email is already taken." };
    }
    return created;
  }
  return { ok: true, user: sanitizeUser(user) };
}

export async function verifyLogin(identifier, password, options = {}) {
  const now = options.now ?? Date.now();

  const cooldownMs = getLoginCooldownMs(identifier, now);
  if (cooldownMs > 0) {
    return { ok: false, error: "cooldown", retryAfterMs: cooldownMs };
  }

  const lookup = await getUserByUsernameOrEmail(identifier);
  if (!lookup.ok) return lookup;

  const user = lookup.user;
  if (!user) {
    recordFailedAttempt(identifier, now);
    return { ok: false, error: "invalid-credentials" };
  }

  const candidateHash = await hashPassword(password, user.passwordSalt, user.passwordIterations);
  if (!constantTimeEqual(candidateHash, user.passwordHash)) {
    recordFailedAttempt(identifier, now);
    return { ok: false, error: "invalid-credentials" };
  }

  clearFailedAttempts(identifier);
  return { ok: true, user: sanitizeUser(user) };
}

export async function changePassword(userId, currentPassword, newPassword) {
  const lookup = await getUserById(userId);
  if (!lookup.ok) return lookup;
  const user = lookup.user;
  if (!user) return { ok: false, error: "Account not found." };

  const candidateHash = await hashPassword(currentPassword, user.passwordSalt, user.passwordIterations);
  if (!constantTimeEqual(candidateHash, user.passwordHash)) {
    return { ok: false, error: "Current password is incorrect.", field: "currentPassword" };
  }

  const passwordCheck = validatePassword(newPassword);
  if (!passwordCheck.valid) return { ok: false, error: passwordCheck.error, field: "newPassword" };

  const passwordSalt = generateSalt();
  const passwordHash = await hashPassword(newPassword, passwordSalt, PBKDF2_ITERATIONS);
  const updated = {
    ...user,
    passwordSalt,
    passwordHash,
    passwordIterations: PBKDF2_ITERATIONS,
    updatedAt: Date.now(),
  };

  const result = await updateUserRecord(updated);
  if (!result.ok) return result;
  return { ok: true, user: sanitizeUser(updated) };
}

export async function updateProfile(userId, patch) {
  const lookup = await getUserById(userId);
  if (!lookup.ok) return lookup;
  const user = lookup.user;
  if (!user) return { ok: false, error: "Account not found." };

  const next = { ...user };

  if (patch.fullName !== undefined) {
    const nameCheck = validateFullName(patch.fullName);
    if (!nameCheck.valid) return { ok: false, error: nameCheck.error, field: "fullName" };
    next.fullName = patch.fullName.trim();
  }

  if (patch.email !== undefined) {
    const emailCheck = validateEmail(patch.email);
    if (!emailCheck.valid) return { ok: false, error: emailCheck.error, field: "email" };
    const emailLower = patch.email.trim().toLowerCase();
    if (emailLower !== user.emailLower) {
      const existing = await findUserByEmailLower(emailLower);
      if (!existing.ok) return existing;
      if (existing.user) return { ok: false, error: "That email is already in use.", field: "email" };
    }
    next.email = patch.email.trim();
    next.emailLower = emailLower;
  }

  if (patch.role !== undefined) {
    const roleCheck = validateRole(patch.role);
    if (!roleCheck.valid) return { ok: false, error: roleCheck.error, field: "role" };
    next.role = patch.role;
  }

  if (patch.organisation !== undefined) {
    next.organisation = patch.organisation ? patch.organisation.trim() : null;
  }

  next.updatedAt = Date.now();
  const result = await updateUserRecord(next);
  if (!result.ok) return result;
  return { ok: true, user: sanitizeUser(next) };
}

// Deletes the account and cascades to every session it owns. Nothing
// else is touched - other local accounts' data is unaffected.
export async function deleteUser(userId) {
  const deleted = await deleteUserRecord(userId);
  if (!deleted.ok) return deleted;
  return deleteSessionsByOwner(userId);
}

export { sanitizeUser };
