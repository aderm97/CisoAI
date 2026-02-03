/**
 * Auth Routes
 * 
 * Handles user authentication for the CisoAI platform.
 */

import { Hono } from "hono";
import { prisma } from "../../core/db.js";
import bcrypt from "bcryptjs";

const auth = new Hono();

interface VerifyRequest {
    email: string;
    password: string;
}

/**
 * POST /api/auth/verify
 * 
 * Verifies user credentials and returns user info if valid.
 * Used by the NextAuth frontend for production authentication.
 */
auth.post("/auth/verify", async (c) => {
    try {
        const body = await c.req.json<VerifyRequest>();
        const { email, password } = body;

        if (!email || !password) {
            return c.json({ error: "Email and password are required" }, 400);
        }

        // Find user by email
        const user = await prisma.user.findUnique({
            where: { email: email.toLowerCase() },
            include: { organization: true }
        });

        if (!user) {
            console.log(`[AUTH] User not found: ${email}`);
            return c.json({ error: "Invalid credentials" }, 401);
        }

        // Check if user has a password set
        if (!user.passwordHash) {
            console.log(`[AUTH] User ${email} has no password set`);
            return c.json({ error: "Account not configured for password login" }, 401);
        }

        // Verify password
        const isValidPassword = await bcrypt.compare(password, user.passwordHash);
        if (!isValidPassword) {
            console.log(`[AUTH] Invalid password for: ${email}`);
            return c.json({ error: "Invalid credentials" }, 401);
        }

        console.log(`[AUTH] Successful login: ${email}`);

        // Return user data (without password hash)
        return c.json({
            user: {
                id: user.id,
                email: user.email,
                name: user.name,
                role: user.role,
                organizationId: user.organizationId,
            }
        });
    } catch (err) {
        console.error("[AUTH] Verification error:", err);
        return c.json({ error: "Authentication failed" }, 500);
    }
});

export default auth;
