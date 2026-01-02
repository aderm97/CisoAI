"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  Shield,
  LayoutDashboard,
  Activity,
  Search,
  Settings,
  Bell,
  Terminal,
  ChevronRight,
  Database,
  Users,
  PanelLeftClose,
  PanelLeftOpen
} from "lucide-react";
import { cn } from "@/lib/utils";
import { motion } from "framer-motion";
import { useUIStore } from "@/lib/stores/ui-store";

const navItems = [
  { name: "War Room", icon: LayoutDashboard, href: "/dashboard" },
  { name: "Assessments", icon: Activity, href: "/assessments" },
  { name: "Assets", icon: Database, href: "/assets" },
  { name: "Intelligence", icon: Search, href: "/intelligence" },
  { name: "Team", icon: Users, href: "/team" },
  { name: "Console", icon: Terminal, href: "/console" },
];

export function Sidebar() {
  const pathname = usePathname();
  const { isSidebarCollapsed, toggleSidebar } = useUIStore();

  return (
    <aside
      className={cn(
        "fixed left-0 top-0 z-40 h-screen border-r border-border glass transition-all duration-300 ease-in-out",
        isSidebarCollapsed ? "w-20" : "w-64"
      )}
    >
      <div className="flex h-full flex-col gap-8 p-4">
        {/* Logo & Toggle */}
        <div className="flex items-center justify-between px-2 h-10">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-primary shadow-[0_0_15px_rgba(59,130,246,0.5)]">
              <Shield className="h-6 w-6 text-white" />
            </div>
            {!isSidebarCollapsed && (
              <motion.span
                initial={{ opacity: 0, x: -10 }}
                animate={{ opacity: 1, x: 0 }}
                className="text-xl font-bold tracking-tight text-foreground whitespace-nowrap"
              >
                TYGR Security <span className="text-xs font-normal text-muted-foreground uppercase tracking-widest block">Enterprise</span>
              </motion.span>
            )}
          </div>

          <button
            onClick={toggleSidebar}
            className="p-1.5 rounded-lg hover:bg-muted/50 text-muted-foreground hover:text-foreground transition-colors"
          >
            {isSidebarCollapsed ? <PanelLeftOpen className="h-5 w-5" /> : <PanelLeftClose className="h-5 w-5" />}
          </button>
        </div>

        {/* Navigation */}
        <nav className="flex-1 space-y-1">
          {navItems.map((item) => {
            const isActive = pathname === item.href;
            return (
              <Link
                key={item.name}
                href={item.href}
                className={cn(
                  "group relative flex items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium transition-all hover:bg-muted/50",
                  isActive ? "text-primary bg-muted/80" : "text-muted-foreground hover:text-foreground",
                  isSidebarCollapsed && "justify-center px-0 h-10 w-10 mx-auto"
                )}
                title={isSidebarCollapsed ? item.name : ""}
              >
                {isActive && !isSidebarCollapsed && (
                  <motion.div
                    layoutId="active-nav"
                    className="absolute inset-0 rounded-lg border border-primary/50 bg-primary/10"
                    transition={{ type: "spring", bounce: 0.2, duration: 0.6 }}
                  />
                )}
                <item.icon className={cn("h-5 w-5 z-10 shrink-0", isActive ? "text-primary" : "group-hover:text-foreground")} />
                {!isSidebarCollapsed && <span className="z-10">{item.name}</span>}
                {isActive && !isSidebarCollapsed && <ChevronRight className="ml-auto h-4 w-4 z-10" />}

                {isActive && isSidebarCollapsed && (
                  <motion.div
                    layoutId="active-nav-collapsed"
                    className="absolute inset-0 rounded-lg border border-primary/50 bg-primary/10"
                  />
                )}
              </Link>
            );
          })}
        </nav>

        {/* Bottom Actions */}
        <div className="mt-auto space-y-1 pt-4 border-t border-border">
          <button className={cn(
            "flex w-full items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium text-muted-foreground transition-all hover:bg-muted/50 hover:text-foreground",
            isSidebarCollapsed && "justify-center px-0 h-10 w-10 mx-auto"
          )}>
            <Bell className="h-5 w-5 shrink-0" />
            {!isSidebarCollapsed && <span>Alerts</span>}
            {!isSidebarCollapsed && <span className="ml-auto flex h-5 w-5 items-center justify-center rounded-full bg-crimson text-[10px] text-white font-bold">3</span>}
            {isSidebarCollapsed && (
              <div className="absolute top-1 right-1 h-2 w-2 rounded-full bg-crimson ring-2 ring-background ring-offset-background" />
            )}
          </button>
          <button className={cn(
            "flex w-full items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium text-muted-foreground transition-all hover:bg-muted/50 hover:text-foreground",
            isSidebarCollapsed && "justify-center px-0 h-10 w-10 mx-auto"
          )}>
            <Settings className="h-5 w-5 shrink-0" />
            {!isSidebarCollapsed && <span>Settings</span>}
          </button>
        </div>
      </div>
    </aside>
  );
}