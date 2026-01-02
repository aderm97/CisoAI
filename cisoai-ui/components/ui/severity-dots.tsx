import { cn } from "@/lib/utils";

interface SeverityDotsProps {
  score: number; // 0-5
  className?: string;
}

const getSeverityColor = (index: number, score: number) => {
  if (index >= score) return "bg-gray-700";

  if (score >= 4) return "bg-[#FF8B8B]"; // Critical - Coral
  if (score >= 3) return "bg-[#f59e0b]"; // High - Amber
  if (score >= 2) return "bg-[#C3C4FF]"; // Medium - Lilac
  return "bg-[#B7E4C7]"; // Low - Mint
};

export function SeverityDots({ score, className }: SeverityDotsProps) {
  return (
    <div className={cn("flex items-center gap-1", className)}>
      {[0, 1, 2, 3, 4].map((index) => (
        <div
          key={index}
          className={cn(
            "w-2 h-2 rounded-full transition-all duration-300",
            getSeverityColor(index, score)
          )}
        />
      ))}
    </div>
  );
}
