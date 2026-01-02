import { cn } from "@/lib/utils";

export type StatusType = "completed" | "running" | "failed" | "pending";

interface StatusPillProps {
  status: StatusType;
  className?: string;
}

const statusConfig: Record<
  StatusType,
  { label: string; bg: string; text: string; border: string }
> = {
  completed: {
    label: "Completed",
    bg: "bg-[#B7E4C7]/10",
    text: "text-[#B7E4C7]",
    border: "border-[#B7E4C7]/30",
  },
  running: {
    label: "Running",
    bg: "bg-[#C3C4FF]/10",
    text: "text-[#C3C4FF]",
    border: "border-[#C3C4FF]/30",
  },
  failed: {
    label: "Failed",
    bg: "bg-[#FF8B8B]/10",
    text: "text-[#FF8B8B]",
    border: "border-[#FF8B8B]/30",
  },
  pending: {
    label: "Pending",
    bg: "bg-gray-500/10",
    text: "text-gray-400",
    border: "border-gray-500/30",
  },
};

export function StatusPill({ status, className }: StatusPillProps) {
  const config = statusConfig[status];

  return (
    <div
      className={cn(
        "inline-flex items-center gap-1.5 px-3 py-1 rounded-full border text-xs font-medium",
        config.bg,
        config.text,
        config.border,
        className
      )}
    >
      <div
        className={cn(
          "w-1.5 h-1.5 rounded-full",
          status === "running" && "animate-pulse",
          config.text.replace("text-", "bg-")
        )}
      />
      {config.label}
    </div>
  );
}
