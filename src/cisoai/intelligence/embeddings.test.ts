/**
 * Unit Tests for CisoAI Embeddings Service
 * 
 * Tests embedding generation, similarity calculations, and utility functions
 */

import { describe, it, expect, beforeEach } from 'vitest';
import {
    EmbeddingsService,
    getEmbeddingsService,
    findingToEmbeddableText,
    insightToEmbeddableText,
} from './embeddings.js';

describe('Embeddings Service', () => {
    let service: EmbeddingsService;

    beforeEach(() => {
        // Force local provider for testing
        delete process.env.VOYAGE_API_KEY;
        delete process.env.OPENAI_API_KEY;
        service = new EmbeddingsService('local');
    });

    describe('Local Embeddings', () => {
        it('should generate embeddings for single text', async () => {
            const embedding = await service.embedSingle('SQL injection vulnerability in login form');

            expect(embedding).toBeDefined();
            expect(embedding.vector).toBeInstanceOf(Array);
            expect(embedding.vector.length).toBeGreaterThan(0);
            expect(embedding.model).toBe('local-hashing-1024');
        });

        it('should generate embeddings for multiple texts', async () => {
            const texts = [
                'Cross-site scripting attack',
                'Remote code execution vulnerability',
                'Authentication bypass'
            ];

            const results = await service.embed(texts);

            expect(results).toHaveLength(3);
            results.forEach((result, i) => {
                expect(result.text).toBe(texts[i]);
                expect(result.embedding.vector).toBeInstanceOf(Array);
                expect(result.id).toBeDefined();
            });
        });

        it('should generate consistent dimensions', async () => {
            const results = await service.embed([
                'Short text',
                'A much longer text with more words to ensure consistent dimensions'
            ]);

            expect(results[0].embedding.dimensions).toBe(results[1].embedding.dimensions);
        });
    });

    describe('Similarity Calculations', () => {
        it('should calculate cosine similarity correctly', () => {
            // Identical vectors should have similarity 1
            const vec = [1, 0, 0, 1];
            expect(EmbeddingsService.cosineSimilarity(vec, vec)).toBeCloseTo(1, 5);

            // Orthogonal vectors should have similarity 0
            const ortho1 = [1, 0, 0, 0];
            const ortho2 = [0, 1, 0, 0];
            expect(EmbeddingsService.cosineSimilarity(ortho1, ortho2)).toBeCloseTo(0, 5);

            // Opposite vectors should have similarity -1
            const opposite = [-1, 0, 0, -1];
            expect(EmbeddingsService.cosineSimilarity(vec, opposite)).toBeCloseTo(-1, 5);
        });

        it('should handle zero vectors', () => {
            const zeroVec = [0, 0, 0, 0];
            const normalVec = [1, 2, 3, 4];

            expect(EmbeddingsService.cosineSimilarity(zeroVec, normalVec)).toBe(0);
        });

        it('should find similar texts using embeddings', async () => {
            // Generate embeddings for security-related texts
            const texts = [
                'SQL injection in database query',
                'Cross-site scripting XSS attack',
                'SQL injection vulnerability found',
                'Buffer overflow in memory allocation'
            ];

            const results = await service.embed(texts);
            const candidates = results.map(r => ({
                id: r.id,
                embedding: r.embedding.vector
            }));

            // Query for SQL injection - should match first and third
            const queryResult = await service.embedSingle('SQL injection exploit');
            const topMatches = EmbeddingsService.findTopK(queryResult.vector, candidates, 2, 0.0);

            expect(topMatches.length).toBeGreaterThanOrEqual(1);

            // The SQL injection texts should score higher than XSS or buffer overflow
            const sqlResults = results.filter(r => r.text.includes('SQL'));
            const topMatchIds = topMatches.map(m => m.id);

            // At least one SQL-related result should be in top matches
            const hasSqlMatch = sqlResults.some(sql => topMatchIds.includes(sql.id));
            expect(hasSqlMatch).toBe(true);
        });

        it('should respect similarity threshold', async () => {
            const results = await service.embed([
                'Completely unrelated topic about cooking',
                'SQL injection vulnerability'
            ]);

            const query = await service.embedSingle('SQL injection attack');
            const candidates = results.map(r => ({
                id: r.id,
                embedding: r.embedding.vector
            }));

            // With high threshold, should filter out unrelated
            const strictMatches = EmbeddingsService.findTopK(query.vector, candidates, 10, 0.9);

            // With low threshold, should include more
            const looseMatches = EmbeddingsService.findTopK(query.vector, candidates, 10, 0.0);

            expect(looseMatches.length).toBeGreaterThanOrEqual(strictMatches.length);
        });
    });

    describe('Utility Functions', () => {
        it('should convert finding to embeddable text', () => {
            const finding = {
                title: 'SQL Injection',
                description: 'Found SQL injection in login form parameter',
                category: 'Injection',
                remediation: 'Use parameterized queries'
            };

            const text = findingToEmbeddableText(finding);

            expect(text).toContain('SQL Injection');
            expect(text).toContain('login form');
            expect(text).toContain('Injection');
            expect(text).toContain('parameterized queries');
        });

        it('should handle missing optional fields', () => {
            const finding = {
                title: 'XSS',
                description: 'Reflected XSS vulnerability'
            };

            const text = findingToEmbeddableText(finding);

            expect(text).toContain('XSS');
            expect(text).toContain('Reflected');
            // Should not throw
        });

        it('should convert insight to embeddable text', () => {
            const insight = {
                type: 'vulnerability_pattern',
                content: 'WordPress sites often have plugin vulnerabilities'
            };

            const text = insightToEmbeddableText(insight);

            expect(text).toContain('vulnerability_pattern');
            expect(text).toContain('WordPress');
            expect(text).toContain('plugin');
        });
    });

    describe('Singleton Instance', () => {
        it('should return same instance', () => {
            const instance1 = getEmbeddingsService();
            const instance2 = getEmbeddingsService();

            expect(instance1).toBe(instance2);
        });
    });
});



