// Node 20+ exposes globalThis.crypto natively, but polyfill defensively
// from node:crypto's webcrypto so the suite doesn't depend on exactly
// which Node version runs it - the user explicitly asked for "Node's
// webcrypto" in tests.
import { webcrypto } from "node:crypto";

if (!globalThis.crypto) {
  globalThis.crypto = webcrypto;
}
