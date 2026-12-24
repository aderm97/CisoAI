'use client';

import { useSession } from 'next-auth/react';
import { useRouter, usePathname } from 'next/navigation';
import { useEffect, ReactNode } from 'react';

// Define role permissions
export const ROLE_PERMISSIONS = {
    ADMIN: {
        canAccessDashboard: true,
        canAccessConsole: true,
        canAccessAssessments: true,
        canAccessFindings: true,
        canAccessAssets: true,
        canCreateAssessments: true,
        canManageUsers: true,
        canAccessSettings: true,
        canApproveActions: true,
    },
    ANALYST: {
        canAccessDashboard: false, // Analysts cannot view main dashboard
        canAccessConsole: true,    // Can use console
        canAccessAssessments: true, // CAN conduct assessments
        canAccessFindings: true,   // Can triage findings
        canAccessAssets: false,    // Cannot manage assets (ADMIN only)
        canCreateAssessments: true, // CAN create assessments
        canManageUsers: false,
        canAccessSettings: false,
        canApproveActions: false,
    },
    VIEWER: {
        canAccessDashboard: true,
        canAccessConsole: false,
        canAccessAssessments: true,
        canAccessFindings: true,
        canAccessAssets: false,
        canCreateAssessments: false,
        canManageUsers: false,
        canAccessSettings: false,
        canApproveActions: false,
    }
} as const;

export type UserRole = keyof typeof ROLE_PERMISSIONS;

// Route to permission mapping
const ROUTE_PERMISSIONS: Record<string, keyof typeof ROLE_PERMISSIONS.ADMIN> = {
    '/': 'canAccessDashboard',
    '/dashboard': 'canAccessDashboard',
    '/console': 'canAccessConsole',
    '/assessments': 'canAccessAssessments',
    '/findings': 'canAccessFindings',
    '/assets': 'canAccessAssets',
    '/settings': 'canAccessSettings',
};

// Helper to check if user has permission
export function hasPermission(role: string | undefined, permission: keyof typeof ROLE_PERMISSIONS.ADMIN): boolean {
    if (!role) return false;
    const rolePerms = ROLE_PERMISSIONS[role as UserRole];
    if (!rolePerms) return false;
    return rolePerms[permission] ?? false;
}

// Hook to get user permissions
export function usePermissions() {
    const { data: session, status } = useSession();
    const role = session?.user?.role as UserRole | undefined;

    return {
        role,
        isLoading: status === 'loading',
        isAuthenticated: status === 'authenticated',
        permissions: role ? ROLE_PERMISSIONS[role] : null,
        hasPermission: (perm: keyof typeof ROLE_PERMISSIONS.ADMIN) => hasPermission(role, perm),
    };
}

// Protected route component
interface ProtectedRouteProps {
    children: ReactNode;
    requiredPermission?: keyof typeof ROLE_PERMISSIONS.ADMIN;
    fallbackUrl?: string;
}

export function ProtectedRoute({
    children,
    requiredPermission,
    fallbackUrl = '/assessments'
}: ProtectedRouteProps) {
    const router = useRouter();
    const pathname = usePathname();
    const { role, isLoading, isAuthenticated, hasPermission } = usePermissions();

    useEffect(() => {
        if (isLoading) return;

        if (!isAuthenticated) {
            router.replace('/login');
            return;
        }

        // Only check permission if explicitly required (not automatic route-based)
        if (requiredPermission && !hasPermission(requiredPermission)) {
            console.log(`[RBAC] Role ${role} denied access to ${pathname} (requires ${requiredPermission})`);
            router.replace(fallbackUrl);
        }
    }, [isLoading, isAuthenticated, role, pathname, requiredPermission, router, fallbackUrl, hasPermission]);

    if (isLoading) {
        return (
            <div className="flex items-center justify-center h-64">
                <div className="animate-spin w-8 h-8 border-4 border-primary border-t-transparent rounded-full" />
            </div>
        );
    }

    if (!isAuthenticated) {
        return null;
    }

    return <>{children}</>;
}

// Component to conditionally render based on permission
interface RequirePermissionProps {
    permission: keyof typeof ROLE_PERMISSIONS.ADMIN;
    children: ReactNode;
    fallback?: ReactNode;
}

export function RequirePermission({ permission, children, fallback = null }: RequirePermissionProps) {
    const { hasPermission, isLoading } = usePermissions();

    if (isLoading) return null;

    if (hasPermission(permission)) {
        return <>{children}</>;
    }

    return <>{fallback}</>;
}
