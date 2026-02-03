/**
 * CisoAI Crypto Utilities
 * 
 * Provides AES-256-GCM encryption for sensitive data stored in the database.
 */

import crypto from "crypto";

const ALGORITHM = "aes-256-gcm";
const IV_LENGTH = 12;
const KEY_LENGTH = 32;

const getSecret = () => process.env.ENCRYPTION_SECRET || process.env.AUTH_SECRET;

/**
 * Derives a consistent 32-byte key from the secret
 */
function deriveKey(secret: string): Buffer {
    return crypto.scryptSync(secret, "cisoai-salt", KEY_LENGTH);
}

/**
 * Encrypts a string into a base64-encoded bundle: iv:authTag:encrypted
 */
export function encrypt(text: string): string {
    const secret = getSecret();
    if (!secret) {
        console.warn("🔴 WARNING: Neither ENCRYPTION_SECRET nor AUTH_SECRET is set. Encryption is DISABLED.");
        return text;
    }

    try {
        const key = deriveKey(secret);
        const iv = crypto.randomBytes(IV_LENGTH);
        const cipher = crypto.createCipheriv(ALGORITHM, key, iv);

        let encrypted = cipher.update(text, "utf8", "base64");
        encrypted += cipher.final("base64");

        const authTag = cipher.getAuthTag().toString("base64");

        return `${iv.toString("base64")}:${authTag}:${encrypted}`;
    } catch (err) {
        console.error("Encryption failed:", err);
        throw new Error("Encryption failed");
    }
}

/**
 * Decrypts a base64-encoded bundle
 */
export function decrypt(bundle: string): string {
    const secret = getSecret();
    if (!secret) return bundle;

    try {
        const parts = bundle.split(":");
        if (parts.length !== 3) {
            // Probably not encrypted or legacy data
            return bundle;
        }

        const [ivBase64, authTagBase64, encryptedBase64] = parts;
        const key = deriveKey(secret);

        const iv = Buffer.from(ivBase64, "base64");
        const authTag = Buffer.from(authTagBase64, "base64");
        const decipher = crypto.createDecipheriv(ALGORITHM, key, iv);

        decipher.setAuthTag(authTag);

        let decrypted = decipher.update(encryptedBase64, "base64", "utf8");
        decrypted += decipher.final("utf8");

        return decrypted;
    } catch (err) {
        console.error("Decryption failed:", err);
        // If decryption fails, it might be due to incorrect key or corrupted data.
        // Return original bundle as fallback for legacy data if appropriate, 
        // but here we throw to meet security requirements of new data.
        throw new Error("Decryption failed");
    }
}

/**
 * Helper to encrypt a JSON object
 */
export function encryptJson(obj: any): any {
    if (!getSecret()) return obj;
    const text = JSON.stringify(obj);
    return {
        _encrypted: encrypt(text)
    };
}

/**
 * Helper to decrypt a JSON object
 */
export function decryptJson(obj: any): any {
    if (!getSecret() || !obj || typeof obj !== "object") return obj;

    if (obj._encrypted) {
        const decryptedText = decrypt(obj._encrypted);
        return JSON.parse(decryptedText);
    }

    return obj;
}



