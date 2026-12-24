/**
 * Credential Storage Service
 * 
 * Secure encrypted storage for sensitive credentials:
 * - SSH keys, VPN configs, API tokens
 * - Uses AES-256-GCM for encryption at rest
 * - Keys are rotated periodically (configurable)
 * 
 * IMPORTANT: In production, use a proper secrets vault (HashiCorp Vault, AWS Secrets Manager, etc.)
 * This implementation provides a baseline for development/staging environments.
 */

import { randomBytes, createCipheriv, createDecipheriv, scryptSync } from "crypto";
import { prisma } from "../core/db.js";
import { logger } from "../lib/logger.js";

// Encryption algorithm
const ALGORITHM = "aes-256-gcm";
const IV_LENGTH = 16;
const SALT_LENGTH = 32;
const TAG_LENGTH = 16;
const KEY_LENGTH = 32;

// Get encryption key from environment or generate one
function getEncryptionKey(): Buffer {
    const keyEnv = process.env.CREDENTIAL_ENCRYPTION_KEY;
    if (keyEnv) {
        // Parse hex key from environment
        return Buffer.from(keyEnv, "hex");
    }
    // Generate a warning in logs - production should always have a key set
    logger.warn("CREDENTIAL_ENCRYPTION_KEY not set - using derived key (not for production!)");
    const fallbackPassword = process.env.DATABASE_URL || "cisoai-dev-key";
    return scryptSync(fallbackPassword, "cisoai-salt", KEY_LENGTH);
}

export interface CredentialMetadata {
    id: string;
    type: CredentialType;
    name: string;
    organizationId: string;
    assessmentId?: string;
    createdAt: Date;
    expiresAt?: Date;
    usedAt?: Date;
}

export type CredentialType =
    | "ssh_key"
    | "ssh_password"
    | "vpn_config"
    | "api_token"
    | "basic_auth"
    | "oauth_token";

export interface StoredCredential extends CredentialMetadata {
    encryptedData: string; // Base64-encoded encrypted data
}

export namespace CredentialStore {
    /**
     * Encrypt and store a credential
     */
    export async function store(
        organizationId: string,
        name: string,
        type: CredentialType,
        plaintext: string,
        options?: {
            assessmentId?: string;
            expiresIn?: number; // seconds
        }
    ): Promise<string> {
        const key = getEncryptionKey();
        const iv = randomBytes(IV_LENGTH);
        const salt = randomBytes(SALT_LENGTH);

        // Derive a unique key for this credential using salt
        const derivedKey = scryptSync(key, salt, KEY_LENGTH);

        const cipher = createCipheriv(ALGORITHM, derivedKey, iv);
        const encrypted = Buffer.concat([
            cipher.update(plaintext, "utf8"),
            cipher.final(),
        ]);
        const tag = cipher.getAuthTag();

        // Combine: salt + iv + tag + encrypted
        const combined = Buffer.concat([salt, iv, tag, encrypted]);
        const encryptedData = combined.toString("base64");

        // Calculate expiration
        const expiresAt = options?.expiresIn
            ? new Date(Date.now() + options.expiresIn * 1000)
            : undefined;

        // Store in database
        const credential = await prisma.credential.create({
            data: {
                name,
                type,
                encryptedData,
                organizationId,
                assessmentId: options?.assessmentId,
                expiresAt,
            },
        });

        logger.info({
            credentialId: credential.id,
            type,
            organizationId,
            expiresAt
        }, "Credential stored securely");

        return credential.id;
    }

    /**
     * Retrieve and decrypt a credential
     */
    export async function retrieve(
        credentialId: string,
        organizationId: string
    ): Promise<string | null> {
        const credential = await prisma.credential.findFirst({
            where: {
                id: credentialId,
                organizationId,
                OR: [
                    { expiresAt: null },
                    { expiresAt: { gt: new Date() } },
                ],
            },
        });

        if (!credential) {
            logger.warn({ credentialId, organizationId }, "Credential not found or expired");
            return null;
        }

        try {
            const key = getEncryptionKey();
            const combined = Buffer.from(credential.encryptedData, "base64");

            // Extract components
            const salt = combined.subarray(0, SALT_LENGTH);
            const iv = combined.subarray(SALT_LENGTH, SALT_LENGTH + IV_LENGTH);
            const tag = combined.subarray(SALT_LENGTH + IV_LENGTH, SALT_LENGTH + IV_LENGTH + TAG_LENGTH);
            const encrypted = combined.subarray(SALT_LENGTH + IV_LENGTH + TAG_LENGTH);

            // Derive key with salt
            const derivedKey = scryptSync(key, salt, KEY_LENGTH);

            const decipher = createDecipheriv(ALGORITHM, derivedKey, iv);
            decipher.setAuthTag(tag);

            const decrypted = Buffer.concat([
                decipher.update(encrypted),
                decipher.final(),
            ]);

            // Update last used timestamp
            await prisma.credential.update({
                where: { id: credentialId },
                data: { usedAt: new Date() },
            });

            return decrypted.toString("utf8");
        } catch (error) {
            logger.error({ error, credentialId }, "Failed to decrypt credential");
            return null;
        }
    }

    /**
     * Delete a credential
     */
    export async function remove(
        credentialId: string,
        organizationId: string
    ): Promise<boolean> {
        try {
            await prisma.credential.deleteMany({
                where: {
                    id: credentialId,
                    organizationId,
                },
            });
            logger.info({ credentialId, organizationId }, "Credential deleted");
            return true;
        } catch (error) {
            logger.error({ error, credentialId }, "Failed to delete credential");
            return false;
        }
    }

    /**
     * List credentials for an organization (metadata only)
     */
    export async function list(
        organizationId: string,
        options?: { assessmentId?: string }
    ): Promise<CredentialMetadata[]> {
        const credentials = await prisma.credential.findMany({
            where: {
                organizationId,
                assessmentId: options?.assessmentId,
            },
            select: {
                id: true,
                name: true,
                type: true,
                organizationId: true,
                assessmentId: true,
                createdAt: true,
                expiresAt: true,
                usedAt: true,
            },
            orderBy: { createdAt: "desc" },
        });

        return credentials as CredentialMetadata[];
    }

    /**
     * Purge expired credentials
     */
    export async function purgeExpired(): Promise<number> {
        const result = await prisma.credential.deleteMany({
            where: {
                expiresAt: {
                    lt: new Date(),
                },
            },
        });

        if (result.count > 0) {
            logger.info({ count: result.count }, "Purged expired credentials");
        }

        return result.count;
    }

    /**
     * Rotate encryption key (re-encrypt all credentials)
     * Should be called when CREDENTIAL_ENCRYPTION_KEY changes
     */
    export async function rotateKey(
        oldKey: Buffer,
        newKey: Buffer,
        organizationId?: string
    ): Promise<{ success: number; failed: number }> {
        const where = organizationId ? { organizationId } : {};
        const credentials = await prisma.credential.findMany({ where });

        let success = 0;
        let failed = 0;

        for (const credential of credentials) {
            try {
                // Decrypt with old key
                const combined = Buffer.from(credential.encryptedData, "base64");
                const salt = combined.subarray(0, SALT_LENGTH);
                const iv = combined.subarray(SALT_LENGTH, SALT_LENGTH + IV_LENGTH);
                const tag = combined.subarray(SALT_LENGTH + IV_LENGTH, SALT_LENGTH + IV_LENGTH + TAG_LENGTH);
                const encrypted = combined.subarray(SALT_LENGTH + IV_LENGTH + TAG_LENGTH);

                const oldDerivedKey = scryptSync(oldKey, salt, KEY_LENGTH);
                const decipher = createDecipheriv(ALGORITHM, oldDerivedKey, iv);
                decipher.setAuthTag(tag);
                const plaintext = Buffer.concat([decipher.update(encrypted), decipher.final()]).toString("utf8");

                // Re-encrypt with new key
                const newIv = randomBytes(IV_LENGTH);
                const newSalt = randomBytes(SALT_LENGTH);
                const newDerivedKey = scryptSync(newKey, newSalt, KEY_LENGTH);
                const cipher = createCipheriv(ALGORITHM, newDerivedKey, newIv);
                const newEncrypted = Buffer.concat([cipher.update(plaintext, "utf8"), cipher.final()]);
                const newTag = cipher.getAuthTag();
                const newCombined = Buffer.concat([newSalt, newIv, newTag, newEncrypted]);

                await prisma.credential.update({
                    where: { id: credential.id },
                    data: { encryptedData: newCombined.toString("base64") },
                });

                success++;
            } catch (error) {
                logger.error({ error, credentialId: credential.id }, "Failed to rotate credential");
                failed++;
            }
        }

        logger.info({ success, failed }, "Credential key rotation complete");
        return { success, failed };
    }
}

export default CredentialStore;
