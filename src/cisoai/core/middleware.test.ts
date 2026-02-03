/**
 * Unit Tests for CisoAI Middleware Pipeline
 * 
 * Tests middleware chaining, logging, metrics, and tool execution
 */

import { describe, it, expect, beforeEach, vi } from 'vitest';
import {
    MiddlewarePipeline,
    LoggingMiddleware,
    MetricsMiddleware,
    RateLimitMiddleware,
    ToolInterceptorMiddleware,
} from './middleware.js';
import type { StreamEvent, Middleware, MiddlewareContext } from './types.js';

// Helper to create async iterable from events
async function* createEventStream(events: StreamEvent[]): AsyncIterable<StreamEvent> {
    for (const event of events) {
        yield event;
    }
}

// Helper to collect all events from stream
async function collectEvents(stream: AsyncIterable<StreamEvent>): Promise<StreamEvent[]> {
    const events: StreamEvent[] = [];
    for await (const event of stream) {
        events.push(event);
    }
    return events;
}

describe('Middleware Pipeline', () => {
    let pipeline: MiddlewarePipeline;
    let baseContext: MiddlewareContext;

    beforeEach(() => {
        pipeline = new MiddlewarePipeline();
        baseContext = {
            requestId: 'req-123',
            sessionId: 'sess-456',
            model: 'claude-sonnet-4-20250514',
            messages: [{ role: 'user', content: 'Hello' }],
            metadata: {},
            startTime: Date.now(),
        };
    });

    describe('Pipeline Execution', () => {
        it('should execute handler when no middleware', async () => {
            const events: StreamEvent[] = [
                { type: 'text', data: { text: 'Hello' }, timestamp: Date.now() },
            ];

            const result = await pipeline.execute(
                baseContext,
                async () => createEventStream(events)
            );

            const collected = await collectEvents(result);
            expect(collected).toHaveLength(1);
        });

        it('should chain multiple middleware', async () => {
            const order: string[] = [];

            const middleware1: Middleware = {
                name: 'First',
                async process(_ctx, next) {
                    order.push('first-before');
                    const result = await next();
                    order.push('first-after');
                    return result;
                }
            };

            const middleware2: Middleware = {
                name: 'Second',
                async process(_ctx, next) {
                    order.push('second-before');
                    const result = await next();
                    order.push('second-after');
                    return result;
                }
            };

            pipeline.use(middleware1).use(middleware2);

            await pipeline.execute(
                baseContext,
                async () => createEventStream([])
            );

            expect(order).toEqual([
                'first-before',
                'second-before',
                'second-after',
                'first-after'
            ]);
        });
    });

    describe('Logging Middleware', () => {
        it('should log request and response', async () => {
            const logs: string[] = [];
            const mockLogger = {
                log: (msg: string) => logs.push(msg),
                info: (msg: string) => logs.push(`INFO: ${msg}`),
                debug: (msg: string) => logs.push(`DEBUG: ${msg}`),
                warn: (msg: string) => logs.push(`WARN: ${msg}`),
                error: (msg: string) => logs.push(`ERROR: ${msg}`),
            };

            const logging = new LoggingMiddleware(mockLogger as any);
            pipeline.use(logging);

            const events: StreamEvent[] = [
                { type: 'text', data: { text: 'Response' }, timestamp: Date.now() },
            ];

            const result = await pipeline.execute(
                baseContext,
                async () => createEventStream(events)
            );

            await collectEvents(result);
            expect(logs.length).toBeGreaterThan(0);
        });
    });

    describe('Metrics Middleware', () => {
        it('should track request metrics', async () => {
            let capturedMetrics: any = null;
            const callback = (metrics: any) => {
                capturedMetrics = metrics;
            };

            const metrics = new MetricsMiddleware(callback);
            pipeline.use(metrics);

            const events: StreamEvent[] = [
                { type: 'text', data: { text: 'Response' }, timestamp: Date.now() },
                { type: 'complete', data: { text: '', usage: { input_tokens: 10, output_tokens: 20 } }, timestamp: Date.now() } as StreamEvent,
            ];

            const result = await pipeline.execute(
                baseContext,
                async () => createEventStream(events)
            );

            await collectEvents(result);

            expect(capturedMetrics).toBeDefined();
            expect(capturedMetrics.sessionId).toBe('sess-456');
            expect(capturedMetrics.inputTokens).toBe(10);
            expect(capturedMetrics.outputTokens).toBe(20);
        });
    });

    describe('Rate Limit Middleware', () => {
        it('should block requests over limit', async () => {
            const rateLimiter = new RateLimitMiddleware({ maxRequestsPerMinute: 1 });
            pipeline.use(rateLimiter);

            // First request should pass
            await collectEvents(await pipeline.execute(
                baseContext,
                async () => createEventStream([])
            ));

            // Second request should be rate limited
            await expect(pipeline.execute(
                baseContext,
                async () => createEventStream([])
            )).rejects.toThrow('Rate limit exceeded');
        });
    });

    describe('Tool Interceptor Middleware', () => {
        it('should execute tools automatically', async () => {
            const executor = vi.fn().mockResolvedValue({ content: 'Result from tool' });
            const interceptor = new ToolInterceptorMiddleware(executor);
            pipeline.use(interceptor);

            const events: StreamEvent[] = [
                {
                    type: 'tool_use',
                    data: { id: 'tool-1', name: 'ls', input: { path: '.' } },
                    timestamp: Date.now()
                },
            ];

            const result = await pipeline.execute(
                baseContext,
                async () => createEventStream(events)
            );

            const collected = await collectEvents(result);

            // Should contain original tool_use AND the new tool_result
            expect(collected).toHaveLength(2);
            expect(collected[0].type).toBe('tool_use');
            expect(collected[1].type).toBe('tool_result');
            expect((collected[1].data as any).content).toBe('Result from tool');
            expect(executor).toHaveBeenCalledWith({ id: 'tool-1', name: 'ls', input: { path: '.' } });
        });

        it('should handle tool execution errors', async () => {
            const executor = vi.fn().mockRejectedValue(new Error('Tool failed'));
            const interceptor = new ToolInterceptorMiddleware(executor);
            pipeline.use(interceptor);

            const events: StreamEvent[] = [
                {
                    type: 'tool_use',
                    data: { id: 'tool-1', name: 'ls', input: {} },
                    timestamp: Date.now()
                },
            ];

            const result = await pipeline.execute(baseContext, async () => createEventStream(events));
            const collected = await collectEvents(result);

            expect(collected).toHaveLength(2);
            expect(collected[1].type).toBe('tool_result');
            expect((collected[1].data as any).isError).toBe(true);
            expect((collected[1].data as any).content).toContain('Tool failed');
        });
    });
});



