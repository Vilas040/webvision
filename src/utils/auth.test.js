// Unit tests for auth.js. storage.js (the IndexedDB boundary) is mocked
// with a tiny in-memory Map here, so these tests exercise auth.js's own
// logic - hashing, validation, orchestration, cooldown - without needing
// a real IndexedDB implementation under Node. Web Crypto itself runs for
// real (see vitest.setup.js for the Node webcrypto polyfill), so the
// PBKDF2/constant-time-compare assertions are genuine, not mocked.
import { describe, it, expect, vi, beforeEach } from "vitest";

const db = { users: new Map(), sessions: new Map() };

function resetDb() {
  db.users.clear();
  db.sessions.clear();
}

function findBy(predicate) {
  return [...db.users.values()].find(predicate);
}

function hasCollision(user) {
  return findBy(
    (u) => u.id !== user.id && (u.usernameLower === user.usernameLower || u.emailLower === user.emailLower)
  );
}

vi.mock("./storage.js", () => ({
  generateId: () => `id-${Math.random().toString(16).slice(2)}-${db.users.size}`,
  createUserRecord: async (user) => {
    if (hasCollision({ ...user, id: null })) return { ok: false, error: "duplicate" };
    db.users.set(user.id, user);
    return { ok: true, user };
  },
  getUserById: async (id) => ({ ok: true, user: db.users.get(id) }),
  findUserByUsernameLower: async (usernameLower) => ({
    ok: true,
    user: findBy((u) => u.usernameLower === usernameLower),
  }),
  findUserByEmailLower: async (emailLower) => ({
    ok: true,
    user: findBy((u) => u.emailLower === emailLower),
  }),
  getUserByUsernameOrEmail: async (identifier) => {
    const lower = String(identifier).trim().toLowerCase();
    return { ok: true, user: findBy((u) => u.usernameLower === lower || u.emailLower === lower) };
  },
  updateUserRecord: async (user) => {
    if (hasCollision(user)) return { ok: false, error: "duplicate" };
    db.users.set(user.id, user);
    return { ok: true, user };
  },
  deleteUserRecord: async (id) => {
    db.users.delete(id);
    return { ok: true };
  },
  deleteSessionsByOwner: async (ownerId) => {
    for (const [id, session] of db.sessions) {
      if (session.ownerId === ownerId) db.sessions.delete(id);
    }
    return { ok: true };
  },
}));

const auth = await import("./auth.js");

function signupInput(overrides = {}) {
  return {
    fullName: "Ada Lovelace",
    username: "ada_lovelace",
    email: "ada@example.com",
    password: "correct-horse-battery",
    confirmPassword: "correct-horse-battery",
    ...overrides,
  };
}

beforeEach(() => {
  resetDb();
});

describe("password hashing", () => {
  it("gives a different hash for the same password with a different salt", async () => {
    const saltA = auth.generateSalt();
    const saltB = auth.generateSalt();
    expect(saltA).not.toBe(saltB);

    const hashA = await auth.hashPassword("same-password", saltA);
    const hashB = await auth.hashPassword("same-password", saltB);
    expect(hashA).not.toBe(hashB);
  });

  it("gives the same hash for the same password and salt", async () => {
    const salt = auth.generateSalt();
    const hashA = await auth.hashPassword("same-password", salt);
    const hashB = await auth.hashPassword("same-password", salt);
    expect(hashA).toBe(hashB);
  });
});

describe("constantTimeEqual", () => {
  it("matches equal strings and rejects unequal ones", () => {
    expect(auth.constantTimeEqual("abc123", "abc123")).toBe(true);
    expect(auth.constantTimeEqual("abc123", "abc124")).toBe(false);
    expect(auth.constantTimeEqual("abc", "abcd")).toBe(false);
  });
});

describe("validation helpers", () => {
  it("validates usernames", () => {
    expect(auth.validateUsername("abc").valid).toBe(true);
    expect(auth.validateUsername("valid_user_20chars0").valid).toBe(true);
    expect(auth.validateUsername("ab").valid).toBe(false); // too short
    expect(auth.validateUsername("a".repeat(21)).valid).toBe(false); // too long
    expect(auth.validateUsername("bad name").valid).toBe(false); // space
    expect(auth.validateUsername("bad-name").valid).toBe(false); // hyphen
  });

  it("validates emails", () => {
    expect(auth.validateEmail("a@b.com").valid).toBe(true);
    expect(auth.validateEmail("not-an-email").valid).toBe(false);
    expect(auth.validateEmail("missing@domain").valid).toBe(false);
    expect(auth.validateEmail("@no-local.com").valid).toBe(false);
  });

  it("validates password length", () => {
    expect(auth.validatePassword("short1").valid).toBe(false);
    expect(auth.validatePassword("1234567").valid).toBe(false);
    expect(auth.validatePassword("12345678").valid).toBe(true);
  });

  it("checks passwords match", () => {
    expect(auth.passwordsMatch("abc", "abc")).toBe(true);
    expect(auth.passwordsMatch("abc", "abd")).toBe(false);
  });

  it("scores password strength at the documented boundaries", () => {
    expect(auth.scorePasswordStrength("short1")).toBe("weak"); // < 8
    expect(auth.scorePasswordStrength("alllower1")).toBe("weak"); // 9 chars
    expect(auth.scorePasswordStrength("alllowercase")).toBe("ok"); // 12 chars, 1 class -> ok regardless of mix
    expect(auth.scorePasswordStrength("alllowercas1")).toBe("ok"); // 12 chars, 2 classes -> still ok
    expect(auth.scorePasswordStrength("abcdefghi1")).toBe("ok"); // 10 chars, 2 classes
    expect(auth.scorePasswordStrength("abcdefghij")).toBe("weak"); // 10 chars, 1 class
    expect(auth.scorePasswordStrength("Abcdefghij12!")).toBe("strong"); // 13 chars, 4 classes
  });
});

describe("createUser", () => {
  it("creates a user with a hashed password (never the plain password)", async () => {
    const result = await auth.createUser(signupInput());
    expect(result.ok).toBe(true);
    expect(result.user.passwordHash).toBeUndefined();
    expect(result.user.passwordSalt).toBeUndefined();
    expect(JSON.stringify(result.user)).not.toContain("correct-horse-battery");

    const stored = db.users.get(result.user.id);
    expect(stored.passwordHash).toBeTruthy();
    expect(stored.passwordSalt).toBeTruthy();
    expect(stored).not.toHaveProperty("password");
  });

  it("rejects a duplicate username case-insensitively", async () => {
    await auth.createUser(signupInput({ username: "DupeUser", email: "first@example.com" }));
    const second = await auth.createUser(signupInput({ username: "dupeuser", email: "second@example.com" }));
    expect(second.ok).toBe(false);
    expect(second.field).toBe("username");
  });

  it("rejects a duplicate email case-insensitively", async () => {
    await auth.createUser(signupInput({ username: "userone", email: "Shared@Example.com" }));
    const second = await auth.createUser(signupInput({ username: "usertwo", email: "shared@example.com" }));
    expect(second.ok).toBe(false);
    expect(second.field).toBe("email");
  });

  it("rejects mismatched confirm-password", async () => {
    const result = await auth.createUser(signupInput({ confirmPassword: "something-else" }));
    expect(result.ok).toBe(false);
    expect(result.field).toBe("confirmPassword");
  });

  it("rejects an invalid role", async () => {
    const result = await auth.createUser(signupInput({ role: "wizard" }));
    expect(result.ok).toBe(false);
    expect(result.field).toBe("role");
  });
});

describe("verifyLogin", () => {
  it("succeeds with the correct password", async () => {
    await auth.createUser(signupInput({ username: "login_ok_user", email: "loginok@example.com" }));
    const result = await auth.verifyLogin("login_ok_user", "correct-horse-battery");
    expect(result.ok).toBe(true);
    expect(result.user.username).toBe("login_ok_user");
  });

  it("succeeds when signing in with email instead of username", async () => {
    await auth.createUser(signupInput({ username: "login_email_user", email: "loginemail@example.com" }));
    const result = await auth.verifyLogin("loginemail@example.com", "correct-horse-battery");
    expect(result.ok).toBe(true);
  });

  it("fails with the wrong password", async () => {
    await auth.createUser(signupInput({ username: "login_bad_user", email: "loginbad@example.com" }));
    const result = await auth.verifyLogin("login_bad_user", "wrong-password");
    expect(result.ok).toBe(false);
    expect(result.error).toBe("invalid-credentials");
  });

  it("fails for an unknown identifier", async () => {
    const result = await auth.verifyLogin("nobody-here", "whatever123");
    expect(result.ok).toBe(false);
    expect(result.error).toBe("invalid-credentials");
  });
});

describe("sign-in cooldown", () => {
  it("locks out after 5 failed attempts for 30 seconds, using an injected clock", async () => {
    await auth.createUser(signupInput({ username: "cooldown_user", email: "cooldown@example.com" }));

    let now = 1_000_000;
    for (let i = 0; i < 5; i += 1) {
      const result = await auth.verifyLogin("cooldown_user", "wrong-password", { now });
      expect(result.error).toBe("invalid-credentials");
      now += 1000;
    }

    // 6th attempt, still within the cooldown window - rejected without
    // even checking the (correct!) password this time.
    const locked = await auth.verifyLogin("cooldown_user", "correct-horse-battery", { now });
    expect(locked.ok).toBe(false);
    expect(locked.error).toBe("cooldown");
    expect(locked.retryAfterMs).toBeGreaterThan(0);

    // After the 30s window has passed, the correct password works again.
    const afterCooldown = await auth.verifyLogin("cooldown_user", "correct-horse-battery", {
      now: now + 30_000,
    });
    expect(afterCooldown.ok).toBe(true);
  });
});

describe("changePassword", () => {
  it("rejects the wrong current password", async () => {
    const created = await auth.createUser(signupInput({ username: "changepw_user", email: "changepw@example.com" }));
    const result = await auth.changePassword(created.user.id, "wrong-current", "new-password-123");
    expect(result.ok).toBe(false);
    expect(result.field).toBe("currentPassword");
  });

  it("accepts the correct current password and the old password stops working", async () => {
    const created = await auth.createUser(
      signupInput({ username: "changepw_user2", email: "changepw2@example.com" })
    );
    const result = await auth.changePassword(created.user.id, "correct-horse-battery", "brand-new-password-1");
    expect(result.ok).toBe(true);

    const oldStillWorks = await auth.verifyLogin("changepw_user2", "correct-horse-battery");
    expect(oldStillWorks.ok).toBe(false);

    const newWorks = await auth.verifyLogin("changepw_user2", "brand-new-password-1");
    expect(newWorks.ok).toBe(true);
  });
});

describe("deleteUser", () => {
  it("removes the user and cascades to delete their sessions", async () => {
    const created = await auth.createUser(signupInput({ username: "delete_user", email: "delete@example.com" }));
    const userId = created.user.id;

    db.sessions.set("session-1", { id: "session-1", ownerId: userId });
    db.sessions.set("session-2", { id: "session-2", ownerId: userId });
    db.sessions.set("session-3", { id: "session-3", ownerId: "someone-else" });

    const result = await auth.deleteUser(userId);
    expect(result.ok).toBe(true);
    expect(db.users.has(userId)).toBe(false);
    expect(db.sessions.has("session-1")).toBe(false);
    expect(db.sessions.has("session-2")).toBe(false);
    expect(db.sessions.has("session-3")).toBe(true); // untouched - different owner
  });
});

describe("updateProfile", () => {
  it("updates editable fields and rejects an email already in use", async () => {
    const created = await auth.createUser(signupInput({ username: "profile_user", email: "profile@example.com" }));
    await auth.createUser(signupInput({ username: "other_user", email: "taken@example.com" }));

    const ok = await auth.updateProfile(created.user.id, { fullName: "Grace Hopper", organisation: "Navy" });
    expect(ok.ok).toBe(true);
    expect(ok.user.fullName).toBe("Grace Hopper");
    expect(ok.user.organisation).toBe("Navy");

    const clash = await auth.updateProfile(created.user.id, { email: "taken@example.com" });
    expect(clash.ok).toBe(false);
    expect(clash.field).toBe("email");
  });
});
