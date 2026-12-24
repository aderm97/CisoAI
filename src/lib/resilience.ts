import {
    retry,
    handleAll,
    ExponentialBackoff,
    circuitBreaker,
    timeout,
    wrap,
    TimeoutStrategy,
    ConsecutiveBreaker,
} from "cockatiel";
import { logger } from "./logger.js";

/**
 * Default retry policy: 3 attempts with exponential backoff
 */
export const defaultRetry = retry(handleAll, {
    maxAttempts: 3,
    backoff: new ExponentialBackoff({
        initialDelay: 1000,
        maxDelay: 10000,
    }),
});

/**
 * Circuit breaker for external API calls (e.g., Anthropic)
 */
export const externalApiBreaker = circuitBreaker(handleAll, {
    halfOpenAfter: 10000,
    breaker: new ConsecutiveBreaker(5), // Break after 5 consecutive failures
});

/**
 * Timeout policy: 30 seconds for standard operations
 */
export const standardTimeout = timeout(30000, { strategy: TimeoutStrategy.Aggressive, abortOnReturn: true });

/**
 * Combined policy for LLM calls: Retry -> Circuit Breaker -> Timeout
 */
export const llmPolicy = wrap(defaultRetry, externalApiBreaker, standardTimeout);

/**
 * Helper to execute an async function with a resilience policy
 */
export async function withResilience<T>(
    policy: any,
    fn: () => Promise<T>,
    context: string = "unspecified"
): Promise<T> {
    try {
        return await policy.execute(fn);
    } catch (error) {
        logger.error({ error, context }, `[Resilience] Operation failed after policy exhaustion`);
        throw error;
    }
}
