/**
 * Unit Tests for CisoAI Crypto Utilities
 */

import { describe, it, expect, beforeEach } from 'vitest';
import { encrypt, decrypt, encryptJson, decryptJson } from './crypto.js';

describe('Crypto Utilities', () => {
    beforeEach(() => {
        process.env.ENCRYPTION_SECRET = 'test-secret-key-32-chars-long-12345';
    });

    describe('Text Encryption', () => {
        it('should encrypt and decrypt text correctly', () => {
            const originalText = 'Sensitive database password';
            const encrypted = encrypt(originalText);

            expect(encrypted).not.toBe(originalText);
            expect(encrypted.split(':')).toHaveLength(3);

            const decrypted = decrypt(encrypted);
            expect(decrypted).toBe(originalText);
        });

        it('should return original text if no secret is set', () => {
            const secret = process.env.ENCRYPTION_SECRET;
            const authSecret = process.env.AUTH_SECRET;

            delete process.env.ENCRYPTION_SECRET;
            delete process.env.AUTH_SECRET;

            const text = 'plain text';
            expect(encrypt(text)).toBe(text);

            process.env.ENCRYPTION_SECRET = secret;
            process.env.AUTH_SECRET = authSecret;
        });

        it('should handle legacy plain-text in decrypt', () => {
            const plainText = 'not encrypted';
            expect(decrypt(plainText)).toBe(plainText);
        });
    });

    describe('JSON Encryption', () => {
        it('should encrypt and decrypt JSON objects', () => {
            const config = {
                url: 'https://jira.example.com',
                apiToken: 'secret-token-123'
            };

            const encrypted = encryptJson(config);
            expect(encrypted._encrypted).toBeDefined();
            expect(typeof encrypted._encrypted).toBe('string');

            const decrypted = decryptJson(encrypted);
            expect(decrypted).toEqual(config);
        });

        it('should pass through non-encrypted objects', () => {
            const plain = { key: 'value' };
            expect(decryptJson(plain)).toEqual(plain);
        });
    });
});



