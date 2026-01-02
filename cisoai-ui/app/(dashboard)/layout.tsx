"use client";

import { Sidebar } from "@/components/layout/sidebar";
import { Header } from "@/components/layout/header";
import { useUIStore } from "@/lib/stores/ui-store";
import { cn } from "@/lib/utils";

export default function DashboardLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const { isSidebarCollapsed } = useUIStore();

  return (
    <div suppressHydrationWarning className="flex h-screen overflow-hidden bg-background">
      <Sidebar />
      <div
        suppressHydrationWarning
        className={cn(
          "flex flex-1 flex-col overflow-hidden transition-all duration-300",
          isSidebarCollapsed ? "ml-20" : "ml-64"
        )}
      >
        <Header />
        <main suppressHydrationWarning className="flex-1 overflow-y-auto p-6">
          {children}
        </main>
      </div>
    </div>
  );
}