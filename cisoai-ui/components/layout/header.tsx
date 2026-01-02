"use client";

import { Bell, Search, User, Globe, Command } from "lucide-react";

export function Header() {
  return (
    <header className="flex h-16 items-center justify-between border-b border-border glass px-6 z-30">
      {/* Search Bar - Futuirstic with Command Palette icon */}
      <div className="flex flex-1 items-center gap-4">
        <div className="relative group w-full max-w-md">
          <div className="absolute inset-y-0 left-0 flex items-center pl-3 pointer-events-none">
            <Search className="h-4 w-4 text-muted-foreground group-focus-within:text-primary transition-colors" />
          </div>
          <input
            type="search"
            placeholder="Search Global Assets or Vulnerabilities..."
            className="block w-full h-10 pl-10 pr-12 text-sm bg-muted/30 border border-border/50 rounded-xl focus:outline-none focus:ring-2 focus:ring-primary/50 focus:bg-muted/50 transition-all"
          />
          <div className="absolute inset-y-0 right-0 flex items-center pr-3 pointer-events-none">
            <kbd className="hidden sm:flex items-center gap-1 rounded border border-muted-foreground/30 px-1.5 font-mono text-[10px] text-muted-foreground">
              <Command className="h-2.5 w-2.5" />
              <span>K</span>
            </kbd>
          </div>
        </div>
      </div>

      {/* Global Status & Actions */}
      <div className="flex items-center gap-6">
        <div className="hidden lg:flex items-center gap-2 px-3 py-1 rounded-full bg-emerald/10 border border-emerald/20">
          <Globe className="h-3.5 w-3.5 text-emerald animate-pulse-slow" />
          <span className="text-[10px] font-bold text-emerald uppercase tracking-wider">Scanner Online: US-EAST-1</span>
        </div>

        {/* Notifications */}
        <button className="relative rounded-xl p-2 bg-muted/20 border border-border/50 hover:bg-muted/40 transition-colors">
          <Bell className="h-5 w-5 text-muted-foreground" />
          <span className="absolute top-2 right-2 h-2 w-2 rounded-full bg-crimson ring-2 ring-background ring-offset-background" />
        </button>

        {/* User Profile */}
        <button className="flex items-center gap-3 pl-2 pr-1 py-1 rounded-full border border-border/50 hover:bg-muted/20 transition-all">
          <div className="text-right hidden sm:block">
            <p className="text-xs font-bold text-foreground">Principal Engineer</p>
            <p className="text-[10px] text-muted-foreground uppercase font-medium">SecOps Team</p>
          </div>
          <div className="flex h-8 w-8 items-center justify-center rounded-full bg-gradient-to-br from-primary to-blue-600 shadow-lg shadow-primary/20">
            <User className="h-4 w-4 text-white" />
          </div>
        </button>
      </div>
    </header>
  );
}