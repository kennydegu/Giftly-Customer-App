import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";
import { logger } from "./logger";

// App-level envelope encryption for secrets stored in the DB (currently each
// restaurant's POS API key). Goal: a database dump must not leak usable POS
// credentials. Uses AES-256-GCM (authenticated) with a key from the
// POS_ENCRYPTION_KEY env var.
//
// Stored format:  enc:v1:<ivB64>:<tagB64>:<ciphertextB64>
// The "enc:v1:" prefix lets reads transparently pass through legacy plaintext
// rows written before encryption existed, so rollout needs no data migration —
// rows get encrypted the next time they're saved.

const PREFIX = "enc:v1:";
const ALGO = "aes-256-gcm";
const IV_BYTES = 12; // GCM standard nonce size

let cachedKey: Buffer | null = null;
let keyResolved = false;
let warnedMissing = false;

function getKey(): Buffer | null {
  if (keyResolved) return cachedKey;
  keyResolved = true;
  const raw = process.env.POS_ENCRYPTION_KEY;
  if (!raw) {
    cachedKey = null;
    return null;
  }
  // Accept 64-char hex or base64; both must decode to exactly 32 bytes.
  let key: Buffer;
  if (/^[0-9a-fA-F]{64}$/.test(raw)) {
    key = Buffer.from(raw, "hex");
  } else {
    key = Buffer.from(raw, "base64");
  }
  if (key.length !== 32) {
    throw new Error(
      "POS_ENCRYPTION_KEY must be 32 bytes (64 hex chars or base64). " +
        `Got ${key.length} bytes.`,
    );
  }
  cachedKey = key;
  return key;
}

export function isEncryptionConfigured(): boolean {
  return getKey() !== null;
}

export function isEncrypted(value: string): boolean {
  return value.startsWith(PREFIX);
}

/**
 * Encrypt a secret for storage. If no key is configured the value is returned
 * unchanged (with a one-time warning) so the POS feature still works in dev —
 * production must set POS_ENCRYPTION_KEY to actually protect these secrets.
 * Already-encrypted input is returned as-is (idempotent).
 */
export function encryptSecret(plaintext: string): string {
  if (!plaintext) return plaintext;
  if (isEncrypted(plaintext)) return plaintext;
  const key = getKey();
  if (!key) {
    if (!warnedMissing) {
      warnedMissing = true;
      logger.warn(
        "POS_ENCRYPTION_KEY not set — POS API keys are being stored UNENCRYPTED. " +
          "Set POS_ENCRYPTION_KEY in production if POS integration is used.",
      );
    }
    return plaintext;
  }
  const iv = randomBytes(IV_BYTES);
  const cipher = createCipheriv(ALGO, key, iv);
  const ciphertext = Buffer.concat([cipher.update(plaintext, "utf8"), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `${PREFIX}${iv.toString("base64")}:${tag.toString("base64")}:${ciphertext.toString("base64")}`;
}

/**
 * Decrypt a stored secret. Legacy plaintext (no prefix) is returned unchanged so
 * not-yet-migrated rows keep working. Throws if a value is encrypted but the key
 * is missing/wrong or the ciphertext has been tampered with (GCM auth failure).
 */
export function decryptSecret(stored: string): string {
  if (!stored || !isEncrypted(stored)) return stored;
  const key = getKey();
  if (!key) {
    throw new Error("Encountered an encrypted secret but POS_ENCRYPTION_KEY is not configured");
  }
  const parts = stored.slice(PREFIX.length).split(":");
  if (parts.length !== 3) {
    throw new Error("Malformed encrypted secret");
  }
  const [ivB64, tagB64, dataB64] = parts;
  const decipher = createDecipheriv(ALGO, key, Buffer.from(ivB64, "base64"));
  decipher.setAuthTag(Buffer.from(tagB64, "base64"));
  return Buffer.concat([decipher.update(Buffer.from(dataB64, "base64")), decipher.final()]).toString("utf8");
}
