"use client";

import { PieChart, Pie, Cell, ResponsiveContainer, Legend, Tooltip } from "recharts";

const data = [
  { name: "Critical", value: 8, color: "#dc2626" },
  { name: "High", value: 24, color: "#ea580c" },
  { name: "Medium", value: 67, color: "#f59e0b" },
  { name: "Low", value: 98, color: "#3b82f6" },
  { name: "Info", value: 50, color: "#06b6d4" },
];

export function SeverityChart() {
  return (
    <div className="rounded-lg border border-border bg-card p-6">
      <div className="mb-6">
        <h2 className="text-heading-3 text-foreground">Findings by Severity</h2>
        <p className="text-sm text-muted-foreground">
          Distribution across all assessments
        </p>
      </div>

      <ResponsiveContainer width="100%" height={300}>
        <PieChart>
          <Pie
            data={data}
            cx="50%"
            cy="50%"
            labelLine={false}
            label={({ name, percent }) =>
              `${name}: ${((percent ?? 0) * 100).toFixed(0)}%`
            }
            outerRadius={100}
            fill="#8884d8"
            dataKey="value"
          >
            {data.map((entry, index) => (
              <Cell key={`cell-${index}`} fill={entry.color} />
            ))}
          </Pie>
          <Tooltip />
          <Legend />
        </PieChart>
      </ResponsiveContainer>

      <div className="mt-6 grid grid-cols-5 gap-4">
        {data.map((item) => (
          <div key={item.name} className="text-center">
            <div
              className="mx-auto mb-2 h-3 w-3 rounded-full"
              style={{ backgroundColor: item.color }}
            />
            <p className="text-2xl font-bold text-foreground">{item.value}</p>
            <p className="text-xs text-muted-foreground">{item.name}</p>
          </div>
        ))}
      </div>
    </div>
  );
}