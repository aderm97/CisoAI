/**
 * CisoAI Error Types
 * 
 * Centralized error hierarchy for consistent error handling across the platform.
 */

/**
 * Base error class for all CisoAI errors
 */
export class CisoAIError extends Error {
    constructor(
        message: string,
        public readonly code: string,
        public readonly statusCode: number = 500,
        public readonly details?: Record<string, unknown>
    ) {
        super(message);
        this.name = "CisoAIError";
        Error.captureStackTrace(this, this.constructor);
    }

    toJSON() {
        return {
            success: false,
            error: {
                code: this.code,
                message: this.message,
                details: this.details || null,
            },
        };
    }
}

/**
 * Authentication errors (401)
 */
export class AuthenticationError extends CisoAIError {
    constructor(message = "Authentication required", details?: Record<string, unknown>) {
        super(message, "AUTH_REQUIRED", 401, details);
        this.name = "AuthenticationError";
    }
}

/**
 * Invalid token/session errors (401)
 */
export class InvalidTokenError extends CisoAIError {
    constructor(message = "Invalid or expired token", details?: Record<string, unknown>) {
        super(message, "AUTH_INVALID", 401, details);
        this.name = "InvalidTokenError";
    }
}

/**
 * Authorization/permission errors (403)
 */
export class AuthorizationError extends CisoAIError {
    constructor(message = "Insufficient permissions", details?: Record<string, unknown>) {
        super(message, "FORBIDDEN", 403, details);
        this.name = "AuthorizationError";
    }
}

/**
 * Input validation errors (400)
 */
export class ValidationError extends CisoAIError {
    constructor(message = "Invalid input", details?: Record<string, unknown>) {
        super(message, "VALIDATION_ERROR", 400, details);
        this.name = "ValidationError";
    }
}

/**
 * Resource not found errors (404)
 */
export class NotFoundError extends CisoAIError {
    constructor(resource = "Resource", details?: Record<string, unknown>) {
        super(`${resource} not found`, "NOT_FOUND", 404, details);
        this.name = "NotFoundError";
    }
}

/**
 * Rate limit exceeded errors (429)
 */
export class RateLimitError extends CisoAIError {
    constructor(
        message = "Too many requests",
        public readonly retryAfter: number = 60,
        details?: Record<string, unknown>
    ) {
        super(message, "RATE_LIMIT_EXCEEDED", 429, { ...details, retryAfter });
        this.name = "RateLimitError";
    }
}

/**
 * Service unavailable errors (503)
 */
export class ServiceUnavailableError extends CisoAIError {
    constructor(message = "Service temporarily unavailable", details?: Record<string, unknown>) {
        super(message, "SERVICE_UNAVAILABLE", 503, details);
        this.name = "ServiceUnavailableError";
    }
}

/**
 * Database errors (500)
 */
export class DatabaseError extends CisoAIError {
    constructor(message = "Database operation failed", details?: Record<string, unknown>) {
        super(message, "DATABASE_ERROR", 500, details);
        this.name = "DatabaseError";
    }
}

/**
 * External service errors (502)
 */
export class ExternalServiceError extends CisoAIError {
    constructor(service: string, details?: Record<string, unknown>) {
        super(`External service error: ${service}`, "EXTERNAL_SERVICE_ERROR", 502, details);
        this.name = "ExternalServiceError";
    }
}

/**
 * Tool execution errors (500)
 */
export class ToolExecutionError extends CisoAIError {
    constructor(tool: string, message: string, details?: Record<string, unknown>) {
        super(`Tool execution failed: ${tool} - ${message}`, "TOOL_EXECUTION_ERROR", 500, details);
        this.name = "ToolExecutionError";
    }
}

/**
 * Timeout errors (408/504)
 */
export class TimeoutError extends CisoAIError {
    constructor(operation: string, timeoutMs: number, details?: Record<string, unknown>) {
        super(`Operation timed out: ${operation} (${timeoutMs}ms)`, "TIMEOUT", 408, details);
        this.name = "TimeoutError";
    }
}

/**
 * Type guard to check if error is a CisoAIError
 */
export function isCisoAIError(error: unknown): error is CisoAIError {
    return error instanceof CisoAIError;
}

/**
 * Convert unknown error to CisoAIError
 */
export function toCisoAIError(error: unknown): CisoAIError {
    if (isCisoAIError(error)) {
        return error;
    }

    if (error instanceof Error) {
        return new CisoAIError(error.message, "INTERNAL_ERROR", 500);
    }

    return new CisoAIError(String(error), "INTERNAL_ERROR", 500);
}




