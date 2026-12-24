import { MAX_RETRIES, RETRY_BASE_DELAY_MS } from "./executor-config.js";
import { logIntelligence } from "./executor-utils.js";

/**
 * Execute with timeout protection
 */
export async function executeWithTimeout<T>(
    fn: () => Promise<T>,
    timeoutMs: number,
    errorMsg = "Operation timed out"
): Promise<T> {
    return new Promise((resolve, reject) => {
        const timeout = setTimeout(() => {
            reject(new Error(errorMsg));
        }, timeoutMs);

        fn()
            .then(result => {
                clearTimeout(timeout);
                resolve(result);
            })
            .catch(err => {
                clearTimeout(timeout);
                reject(err);
            });
    });
}

/**
 * Retry with exponential backoff
 */
export async function callWithRetry<T>(
    fn: () => Promise<T>,
    sessionId: string,
    maxRetries = MAX_RETRIES
): Promise<T> {
    let lastError: Error | null = null;

    for (let attempt = 0; attempt < maxRetries; attempt++) {
        try {
            return await fn();
        } catch (err: any) {
            lastError = err;
            const isRetryable = err.status === 429 || err.status >= 500;

            if (!isRetryable || attempt >= maxRetries - 1) {
                throw err;
            }

            const delay = RETRY_BASE_DELAY_MS * Math.pow(2, attempt);
            await logIntelligence(
                sessionId,
                `⚠️ API error, retrying in ${delay / 1000}s (attempt ${attempt + 2}/${maxRetries})`,
                "info"
            );
            await new Promise(r => setTimeout(r, delay));
        }
    }

    throw lastError;
}
