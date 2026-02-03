"use client";

import { Bell, Search, Globe, Command, Menu } from "lucide-react";
import { UserProfile } from "./user-profile";
import { ThemeToggle } from "@/components/ui/theme-toggle";
import { SearchCommand } from "./search-command";
import { MobileSidebar } from "./mobile-sidebar";

export function Header() {
  return (
    <header className="flex h-16 items-center justify-between px-6 z-30">
      {/* Mobile Menu & Search - High Precision Utility */}
      <div className="flex flex-1 items-center gap-4">
        <MobileSidebar />
        <SearchCommand />
      </div>

      {/* Global Status & Actions */}
      <div className="flex items-center gap-4">

        {/* Theme Toggle */}
        <ThemeToggle />

        {/* Notifications - Control Plate */}
        <button
          className="relative rounded-sm p-2 bg-card-surface border border-card-border hover:border-primary/50 transition-all"
          aria-label="View notifications"
        >
          <Bell className="h-4 w-4 text-muted-foreground" />
          <span className="absolute top-1.5 right-1.5 h-1.5 w-1.5 rounded-full bg-siren siren-glow" />
        </button>

        <div className="w-[1px] h-6 bg-card-border mx-2" />

        {/* User Profile - Integrated */}
        <UserProfile />
      </div>
    </header>
  );
}
