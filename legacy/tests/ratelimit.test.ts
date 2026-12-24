/**
 * Unit Tests for CisoAI Rate Limiting Middleware
 */

import { describe, it, expect, beforeEach, vi } from 'vitest';
import { rateLimit } from '../../middleware/ratelimit.js';

const { mockRedis } = vi.hoisted(() => ({
    mockRedis: {
        get: vi.fn(),
        ttl: vi.fn(),
        multi: vi.fn().mockReturnThis(),
        incr: vi.fn(),
        expire: vi.fn(),
        exec: vi.fn(),
        on: vi.fn(), // Add .on method for db.ts compat
        ping: vi.fn().mockResolvedValue("PONG")
    }
}));

vi.mock('ioredis', () => ({
    default: vi.fn().mockImplementation(function () {
        return mockRedis;
    })
}));

describe('Rate Limiting Middleware', () => {
    let mockContext: any;
    let next: any;

    beforeEach(() => {
        vi.clearAllMocks();
        mockContext = {
            get: vi.fn(),
            set: vi.fn(),
            req: {
                header: vi.fn(),
                path: '/api/test'
            },
            header: vi.fn(),
            json: vi.fn()
        };
        next = vi.fn();
    });

    it('should allow request if below limit', async () => {
        const middleware = rateLimit({ maxRequests: 5 });

        mockRedis.get.mockResolvedValue(null);
        mockRedis.exec.mockResolvedValue([[null, 1], [null, 1]]);

        await middleware(mockContext, next);

        expect(next).toHaveBeenCalled();
        expect(mockContext.json).not.toHaveBeenCalled();
    });

    it('should block request if over limit', async () => {
        const middleware = rateLimit({ maxRequests: 5 });

        // If count is 6, it's > maxRequests (5)
        mockRedis.get.mockResolvedValue('6');
        mockRedis.ttl.mockResolvedValue(30);

        await middleware(mockContext, next);

        expect(next).not.toHaveBeenCalled();
        expect(mockContext.json).toHaveBeenCalledWith(
            expect.objectContaining({
                success: false,
                error: expect.objectContaining({
                    code: 'RATE_LIMIT_EXCEEDED'
                })
            }),
            429
        );
        expect(mockContext.header).toHaveBeenCalledWith('X-RateLimit-Reset', '30');
    });

    it('should fail open if Redis fails', async () => {
        const middleware = rateLimit({ maxRequests: 5, failOpen: true });

        mockRedis.get.mockRejectedValue(new Error('Redis connection lost'));

        await middleware(mockContext, next);

        expect(next).toHaveBeenCalled(); // Should proceed anyway
    });
});
