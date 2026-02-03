"use client";

import { useState, useRef } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { motion, AnimatePresence } from "framer-motion";
import {
  PanelLeftClose,
  PanelLeftOpen,
  ChevronRight,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { useUIStore } from "@/lib/stores/ui-store";
import { usePermissions, ROLE_PERMISSIONS } from "@/lib/rbac";
import { AssessmentNavPane } from "./assessment-nav-pane";

// Animated Icons
import LayoutDashboardIcon from "@/components/ui/animated-icons/layout-dashboard-icon";
import ChartLineIcon from "@/components/ui/animated-icons/chart-line-icon";
import RouterIcon from "@/components/ui/animated-icons/router-icon";
import FileDescriptionIcon from "@/components/ui/animated-icons/file-description-icon";
import TerminalIcon from "@/components/ui/animated-icons/terminal-icon";
import RefreshIcon from "@/components/ui/animated-icons/refresh-icon";
import ClockIcon from "@/components/ui/animated-icons/clock-icon";
import UsersIcon from "@/components/ui/animated-icons/users-icon";
import FilledBellIcon from "@/components/ui/animated-icons/filled-bell-icon";
import GearIcon from "@/components/ui/animated-icons/gear-icon";
import { AnimatedIconHandle } from "@/components/ui/animated-icons/types";

// Nav items with permission requirements
interface NavItem {
  name: string;
  icon: React.ElementType;
  href: string;
  permission?: keyof typeof ROLE_PERMISSIONS.ADMIN;
}

const navItems: NavItem[] = [
  { name: "War Room", icon: LayoutDashboardIcon, href: "/dashboard", permission: "canAccessDashboard" },
  { name: "Assessments", icon: ChartLineIcon, href: "/assessments", permission: "canAccessAssessments" },
  { name: "Assets", icon: RouterIcon, href: "/assets", permission: "canAccessAssets" },
  { name: "Findings", icon: FileDescriptionIcon, href: "/findings" },
  { name: "Console", icon: TerminalIcon, href: "/console" },
  { name: "Revalidation", icon: RefreshIcon, href: "/revalidation" },
  { name: "Schedule", icon: ClockIcon, href: "/schedule" },
  { name: "Team", icon: UsersIcon, href: "/team", permission: "canManageUsers" },
];

interface SidebarItemProps {
  item: NavItem;
  isActive: boolean;
  isSidebarCollapsed: boolean;
  setHoveredItem: (name: string | null) => void;
  hoveredItem: string | null;
}

const SidebarItem = ({ item, isActive, isSidebarCollapsed, setHoveredItem, hoveredItem }: SidebarItemProps) => {
  const iconRef = useRef<AnimatedIconHandle>(null);
  const isAssessments = item.name === "Assessments";

  const handleMouseEnter = () => {
    iconRef.current?.startAnimation();
    if (isAssessments) {
      setHoveredItem("Assessments");
    }
  };

  const handleMouseLeave = () => {
    iconRef.current?.stopAnimation();
  };

  return (
    <div
      className="relative"
      onMouseEnter={handleMouseEnter}
      onMouseLeave={handleMouseLeave}
    >
      <Link
        href={item.href}
        className={cn(
          "group relative flex items-center gap-3 rounded-sm px-3 py-2.5 text-sm font-medium transition-all",
          isActive
            ? "text-primary bg-primary/5"
            : "text-muted-foreground hover:text-foreground hover:bg-muted/30",
          isSidebarCollapsed && "justify-center px-0 h-10 w-10 mx-auto"
        )}
        title={isSidebarCollapsed ? item.name : ""}
      >
        {/* Active Light-Bar Indicator */}
        {isActive && (
          <motion.div
            layoutId="active-indicator"
            className="absolute left-0 top-1 bottom-1 w-[2px] bg-primary indigo-glow"
          />
        )}

        <item.icon
          ref={iconRef}
          size={20}
          className={cn(
            "z-10 shrink-0 transition-colors",
            isActive ? "text-primary" : "text-muted-foreground group-hover:text-foreground"
          )}
        />

        {!isSidebarCollapsed && (
          <span className="z-10 font-mono">{item.name}</span>
        )}

        {isActive && !isSidebarCollapsed && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            className="ml-auto"
          >
            <ChevronRight className="h-3 w-3 text-primary/50" />
          </motion.div>
        )}
      </Link>

      {/* Extended Pane for Assessments */}
      {isAssessments && hoveredItem === "Assessments" && (
        <AnimatePresence>
          <AssessmentNavPane
            onClose={() => setHoveredItem(null)}
            collapsed={isSidebarCollapsed}
          />
        </AnimatePresence>
      )}
    </div>
  );
};

const SidebarAction = ({
  icon: Icon,
  label,
  isSidebarCollapsed,
  onClick,
  badge
}: {
  icon: React.ElementType,
  label: string,
  isSidebarCollapsed: boolean,
  onClick?: () => void,
  badge?: string
}) => {
  const iconRef = useRef<AnimatedIconHandle>(null);

  return (
    <button
      onClick={onClick}
      className={cn(
        "flex w-full items-center gap-3 rounded-sm px-3 py-2 text-sm font-medium text-muted-foreground transition-all hover:bg-muted/50 hover:text-foreground cursor-pointer group",
        isSidebarCollapsed && "justify-center px-0 h-10 w-10 mx-auto"
      )}
      aria-label={label}
      onMouseEnter={() => iconRef.current?.startAnimation()}
      onMouseLeave={() => iconRef.current?.stopAnimation()}
    >
      <div className="relative">
        <Icon ref={iconRef} size={20} className="shrink-0" />
        {badge && <div className="absolute -top-1 -right-1 h-1.5 w-1.5 rounded-full bg-siren siren-glow" />}
      </div>
      {!isSidebarCollapsed && <span>{label}</span>}
      {!isSidebarCollapsed && badge && <span className="ml-auto text-[10px] text-siren font-mono">{badge}</span>}
    </button>
  );
};

export function Sidebar() {
  const pathname = usePathname();
  const { isSidebarCollapsed, toggleSidebar } = useUIStore();
  const { hasPermission, role } = usePermissions();
  const [hoveredItem, setHoveredItem] = useState<string | null>(null);

  const visibleNavItems = navItems.filter(item =>
    !item.permission || hasPermission(item.permission)
  );

  return (
    <aside
      className={cn(
        "fixed left-0 top-0 z-40 h-screen border-r border-card-border bg-card-surface transition-all duration-300 ease-in-out",
        "hidden lg:flex", // Hide on mobile/tablets by default
        isSidebarCollapsed ? "w-20" : "w-64"
      )}
    >
      <div className="flex h-full flex-col gap-4 py-6">
        {/* Logo & Toggle - Industrial Block */}
        <div className="flex items-center justify-between px-6 h-[140px]">
          <div className="flex items-center gap-3">
            <img
              src="/logo.svg"
              alt="CisoAI Logo"
              className="h-[120px] w-auto object-contain brightness-110 contrast-125"
              style={{ filter: 'drop-shadow(0 2px 8px rgba(0, 0, 0, 0.15))' }}
            />
          </div>

          <button
            onClick={toggleSidebar}
            className="p-1.5 rounded-sm hover:bg-muted/50 text-muted-foreground hover:text-primary transition-all"
            aria-label={isSidebarCollapsed ? "Expand sidebar" : "Collapse sidebar"}
          >
            {isSidebarCollapsed ? <PanelLeftOpen className="h-4 w-4" /> : <PanelLeftClose className="h-4 w-4" />}
          </button>
        </div>

        {/* Role Badge - Industrial Plate */}
        {!isSidebarCollapsed && role && (
          <div className="px-6">
            <div className={cn(
              "px-3 py-1 rounded-sm text-xs font-bold text-center border",
              role === "ADMIN" ? "bg-siren/10 text-siren border-siren/20" :
                role === "ANALYST" ? "bg-neon/10 text-neon border-neon/20" :
                  "bg-muted text-muted-foreground border-card-border"
            )}>
              Role: {role === 'ADMIN' ? 'Admin' : role === 'ANALYST' ? 'Analyst' : role}
            </div>
          </div>
        )}

        <nav className="flex-1 space-y-0.5 px-3 relative" onMouseLeave={() => setHoveredItem(null)}>
          {visibleNavItems.map((item) => {
            const isActive = pathname === item.href || pathname.startsWith(item.href + '/');
            return (
              <SidebarItem
                key={item.name}
                item={item}
                isActive={isActive}
                isSidebarCollapsed={isSidebarCollapsed}
                setHoveredItem={setHoveredItem}
                hoveredItem={hoveredItem}
              />
            );
          })}
        </nav>

        {/* Bottom Actions - Industrial Utility Block */}
        <div className="mt-auto px-3 space-y-1 pt-4 border-t border-card-border">
          <SidebarAction
            icon={FilledBellIcon}
            label="Notifications"
            isSidebarCollapsed={isSidebarCollapsed}
            badge="3"
          />
          <SidebarAction
            icon={GearIcon}
            label="Settings"
            isSidebarCollapsed={isSidebarCollapsed}
          />
        </div>
      </div>
    </aside>
  );
}
