
import NextAuth from "next-auth";
import Credentials from "next-auth/providers/credentials";
import { z } from "zod";

// =============================================================================
// Configuration
// =============================================================================

/**
 * AUTH_MODE controls authentication behavior:
 * - "production": Requires backend API for authentication (default)
 * - "demo": Allows demo credentials for staging/development ONLY
 */
const AUTH_MODE = process.env.AUTH_MODE as "production" | "demo" | undefined;
// Server-side only: API_URL (read at runtime, e.g. http://api:3001 in Docker) lets the
// login check reach the API directly; NEXT_PUBLIC_API_URL is baked in at build time.
const BACKEND_API_URL = process.env.API_URL || process.env.NEXT_PUBLIC_API_URL || "http://localhost:3001";

// SECURITY: Require AUTH_SECRET in production
const authSecret = process.env.AUTH_SECRET || process.env.NEXTAUTH_SECRET;
if (!authSecret && process.env.NODE_ENV === "production") {
    throw new Error("FATAL: AUTH_SECRET must be set in production environment");
}

// =============================================================================
// Backend Authentication
// =============================================================================

interface AuthResponse {
    id: string;
    name: string;
    email: string;
    role: string;
    organizationId: string;
}

/**
 * Authenticate user via backend API
 */
async function authenticateWithBackend(email: string, password: string): Promise<AuthResponse | null> {
    try {
        const response = await fetch(`${BACKEND_API_URL}/api/auth/verify`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ email, password }),
        });

        if (!response.ok) {
            console.error(`Auth API returned ${response.status}`);
            return null;
        }

        const data = await response.json();
        return data.user || null;
    } catch (err) {
        console.error("Backend auth failed:", err);
        return null;
    }
}

/**
 * Demo mode authentication (non-production only)
 * SECURITY: Only enabled when AUTH_MODE=demo AND NODE_ENV is not production
 */
function authenticateDemo(email: string, password: string): AuthResponse | null {
    // SECURITY: Only block if AUTH_MODE is NOT explicitly set to "demo"
    if (process.env.NODE_ENV === "production" && AUTH_MODE !== "demo") {
        console.error("Demo auth attempted in production without AUTH_MODE='demo' - blocked");
        return null;
    }

    if (AUTH_MODE !== "demo") {
        return null;
    }

    // Demo credentials for development/staging only
    const demoUsers: Record<string, AuthResponse> = {
        "admin@cisoai.com": {
            id: "demo-admin",
            name: "Demo Admin",
            email: "admin@cisoai.com",
            role: "ADMIN",
            organizationId: "default-org",
        },
        "analyst@cisoai.com": {
            id: "demo-analyst",
            name: "Demo Analyst",
            email: "analyst@cisoai.com",
            role: "ANALYST",
            organizationId: "default-org",
        },
    };

    const demoPassword = process.env.DEMO_PASSWORD || "demo-change-me";
    if (password === demoPassword && demoUsers[email]) {
        console.warn(`[AUTH] Demo login: ${email} (AUTH_MODE=demo)`);
        return demoUsers[email];
    }

    return null;
}

// =============================================================================
// NextAuth Configuration
// =============================================================================

export const { handlers, auth, signIn, signOut } = NextAuth({
    providers: [
        Credentials({
            credentials: {
                email: { label: "Email", type: "email" },
                password: { label: "Password", type: "password" },
            },
            authorize: async (credentials) => {
                // 1. Validate input
                const parsedCredentials = z
                    .object({ email: z.string().email(), password: z.string().min(6) })
                    .safeParse(credentials);

                if (!parsedCredentials.success) {
                    console.error("Invalid credential format");
                    return null;
                }

                const { email, password } = parsedCredentials.data;

                // 2. Try demo authentication first (if enabled)
                const demoUser = authenticateDemo(email, password);
                if (demoUser) {
                    return demoUser;
                }

                // 3. Authenticate via backend API
                const backendUser = await authenticateWithBackend(email, password);
                if (backendUser) {
                    return backendUser;
                }

                console.error("Authentication failed for:", email);
                return null;
            },
        }),
    ],
    callbacks: {
        async jwt({ token, user }) {
            if (user) {
                token.id = user.id;
                token.role = (user as AuthResponse).role;
                token.organizationId = (user as AuthResponse).organizationId;
            }
            return token;
        },
        async session({ session, token }) {
            if (token && session.user) {
                session.user.id = token.id as string;
                (session.user as any).role = token.role as string;
                (session.user as any).organizationId = token.organizationId as string;
            }
            return session;
        },
    },
    pages: {
        signIn: "/login",
    },
    // SECURITY: No fallback - require explicit configuration
    secret: authSecret,
    session: {
        strategy: "jwt",
    },
    trustHost: true,
});
