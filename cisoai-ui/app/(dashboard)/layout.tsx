import { Sidebar } from "@/components/layout/sidebar";
import { Header } from "@/components/layout/header";

export default function DashboardLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <div suppressHydrationWarning className="flex h-screen overflow-hidden bg-background">
      <Sidebar />
      <div suppressHydrationWarning className="flex flex-1 flex-col overflow-hidden">
        <Header />
        <main suppressHydrationWarning className="flex-1 overflow-y-auto p-6">
          {children}
        </main>
      </div>
    </div>
  );
}