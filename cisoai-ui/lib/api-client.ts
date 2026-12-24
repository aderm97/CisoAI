
import { getSession } from "next-auth/react";

/**
 * Wait for session to be available (handles race condition on page load)
 */
async function waitForSession(maxWaitMs = 3000, checkIntervalMs = 100): Promise<boolean> {
    const startTime = Date.now();

    while (Date.now() - startTime < maxWaitMs) {
        const session = await getSession();
        if (session) {
            return true;
        }
        await new Promise(resolve => setTimeout(resolve, checkIntervalMs));
    }

    return false;
}

/**
 * Authenticated fetch that routes through the Next.js proxy.
 * The proxy adds Authorization header with the JWT token.
 * 
 * Usage: authFetch('/api/assessments') or authFetch('/assessments')
 * Both work - the /api prefix is handled automatically.
 * 
 * Options:
 * - waitForSession: if true, will wait up to 3 seconds for session (default: true)
 */
export async function authFetch(
    url: string,
    options: RequestInit & { waitForSession?: boolean } = {}
): Promise<Response> {
    const { waitForSession: shouldWait = true, ...fetchOptions } = options;

    // Wait for session if requested (prevents race condition on page load)
    if (shouldWait) {
        const hasSession = await waitForSession();
        if (!hasSession) {
            // Return a 401 response if session never became available
            return new Response(JSON.stringify({ error: "Session not available" }), {
                status: 401,
                headers: { 'Content-Type': 'application/json' }
            });
        }
    }

    // Remove /api prefix if present since proxy already adds it
    let path = url;
    if (path.startsWith('/api/')) {
        path = path.slice(4); // Remove '/api' prefix
    }
    if (!path.startsWith('/')) {
        path = '/' + path;
    }

    const proxyUrl = `/api/proxy${path}`;

    return fetch(proxyUrl, {
        ...fetchOptions,
        credentials: 'include', // Ensure cookies are sent
        headers: {
            'Content-Type': 'application/json',
            ...fetchOptions.headers,
        }
    });
}

/**
 * API Client with typed HTTP methods
 * Wraps authFetch with JSON parsing and error handling
 */
export const apiClient = {
    async get<T = any>(url: string): Promise<T> {
        const response = await authFetch(url, { method: 'GET' });
        if (!response.ok) {
            const error = await response.json().catch(() => ({ error: 'Request failed' }));
            throw new Error(error.error || error.message || `HTTP ${response.status}`);
        }
        return response.json();
    },

    async post<T = any>(url: string, data?: any): Promise<T> {
        const response = await authFetch(url, {
            method: 'POST',
            body: data ? JSON.stringify(data) : undefined,
        });
        if (!response.ok) {
            const error = await response.json().catch(() => ({ error: 'Request failed' }));
            throw new Error(error.error || error.message || `HTTP ${response.status}`);
        }
        return response.json();
    },

    async put<T = any>(url: string, data?: any): Promise<T> {
        const response = await authFetch(url, {
            method: 'PUT',
            body: data ? JSON.stringify(data) : undefined,
        });
        if (!response.ok) {
            const error = await response.json().catch(() => ({ error: 'Request failed' }));
            throw new Error(error.error || error.message || `HTTP ${response.status}`);
        }
        return response.json();
    },

    async delete<T = any>(url: string): Promise<T> {
        const response = await authFetch(url, { method: 'DELETE' });
        if (!response.ok) {
            const error = await response.json().catch(() => ({ error: 'Request failed' }));
            throw new Error(error.error || error.message || `HTTP ${response.status}`);
        }
        return response.json();
    },
};

