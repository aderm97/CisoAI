import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";

export function middleware(request: NextRequest) {
    // Check for NextAuth session cookie (v5 uses 'authjs' prefix)
    const sessionToken =
        request.cookies.get("authjs.session-token")?.value ||
        request.cookies.get("__Secure-authjs.session-token")?.value;

    const { pathname } = request.nextUrl;

    // Public routes that don't require authentication
    const isPublicRoute =
        pathname === "/" ||
        pathname.startsWith("/login") ||
        pathname.startsWith("/logout") ||
        pathname.startsWith("/api/auth") ||
        pathname.startsWith("/api/") || // Allow API access for now
        pathname === "/favicon.ico";

    // If no session and trying to access protected route, redirect to login
    if (!sessionToken && !isPublicRoute) {
        const loginUrl = new URL("/login", request.url);
        loginUrl.searchParams.set("callbackUrl", pathname);
        return NextResponse.redirect(loginUrl);
    }

    // If has session and trying to access login page, redirect to dashboard
    if (sessionToken && pathname === "/login") {
        return NextResponse.redirect(new URL("/dashboard", request.url));
    }

    return NextResponse.next();
}

export const config = {
    matcher: ["/((?!_next/static|_next/image|.*\\.png$|.*\\.ico$|.*\\.svg$).*)"],
};
