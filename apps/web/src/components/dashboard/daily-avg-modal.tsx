import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from "@/components/ui/dialog";
import { AreaChart, Area, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer } from "recharts";
import { format } from "date-fns";
import { useMemo } from "react";

interface DailyAvgModalProps {
  isOpen: boolean;
  onClose: () => void;
  transactions: any[];
  fixedCategories: string[];
  currentUserId: string | null;
  selectedMonth: string;
  currentDay: number;
  viewMode: "individual" | "household";
}

export function DailyAvgModal({
  isOpen,
  onClose,
  transactions,
  fixedCategories,
  currentUserId,
  selectedMonth,
  currentDay,
  viewMode,
}: DailyAvgModalProps) {
  const chartData = useMemo(() => {
    if (!isOpen) return [];

    const expenseTxs = transactions.filter(
      (t) => t.transactionType !== "INCOME" && !fixedCategories.includes(t.category)
    );

    const dailyMap: Record<string, number> = {};
    expenseTxs.forEach((tx) => {
      const dateStr = format(new Date(tx.date || tx.createdAt), "yyyy-MM-dd");
      const share =
        viewMode === "household"
          ? tx.amount || 0
          : tx.isShared
            ? tx.splits?.[currentUserId || ""] || 0
            : tx.paidBy === currentUserId
              ? tx.amount
              : 0;
      dailyMap[dateStr] = (dailyMap[dateStr] || 0) + share;
    });

    const [year, month] = selectedMonth.split("-").map(Number);
    const data = [];

    for (let d = 1; d <= currentDay; d++) {
      const dateObj = new Date(year, month - 1, d);
      const dateStr = format(dateObj, "yyyy-MM-dd");
      const displayDate = format(dateObj, "dd MMM");

      data.push({
        date: displayDate,
        amount: dailyMap[dateStr] || 0,
      });
    }

    return data;
  }, [transactions, fixedCategories, currentUserId, selectedMonth, currentDay, isOpen, viewMode]);

  return (
    <Dialog open={isOpen} onOpenChange={onClose}>
      <DialogContent className="max-w-3xl sm:max-w-3xl w-[95vw] !ring-0 border border-white/14 bg-[#111329]/95 backdrop-blur-2xl shadow-[0_24px_80px_rgba(0,0,0,0.75)] rounded-[24px]">
        <DialogHeader>
          <DialogTitle className="text-white text-xl">
            {viewMode === "individual" ? "Your Daily Spend Trend" : "Household Daily Spend Trend"}
          </DialogTitle>
          <DialogDescription className="text-white/60">
            Daily breakdown of {viewMode === "individual" ? "your" : "household"} variable expenses for this month.
          </DialogDescription>
        </DialogHeader>

        <div className="h-[340px] w-full mt-4">
          <ResponsiveContainer width="100%" height="100%">
            <AreaChart data={chartData} margin={{ top: 10, right: 10, left: -16, bottom: 20 }}>
              <defs>
                <linearGradient id="dailyAvgFill" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor="#60a5fa" stopOpacity={0.4} />
                  <stop offset="100%" stopColor="#60a5fa" stopOpacity={0} />
                </linearGradient>
              </defs>
              <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="rgba(255,255,255,0.08)" />
              <XAxis
                dataKey="date"
                tickLine={false}
                axisLine={false}
                tick={{ fontSize: 11, fill: "rgba(255,255,255,0.55)" }}
                angle={-45}
                textAnchor="end"
                height={50}
              />
              <YAxis
                tickLine={false}
                axisLine={false}
                tick={{ fontSize: 11, fill: "rgba(255,255,255,0.55)" }}
                tickFormatter={(val) => `₹${val >= 1000 ? (val / 1000).toFixed(0) + "k" : val}`}
              />
              <Tooltip
                contentStyle={{
                  backgroundColor: "rgba(15, 18, 40, 0.94)",
                  borderColor: "rgba(255,255,255,0.16)",
                  borderRadius: "12px",
                  fontSize: "12px",
                  color: "#fff",
                  boxShadow: "0 12px 30px rgba(0,0,0,0.45)",
                }}
                formatter={(value: any) => [`₹${Math.round(Number(value || 0)).toLocaleString("en-IN")}`, "Spent"]}
                labelStyle={{ fontWeight: "bold", color: "#fff", marginBottom: "4px" }}
              />
              <Area
                type="monotone"
                dataKey="amount"
                stroke="#60a5fa"
                strokeWidth={3}
                fill="url(#dailyAvgFill)"
                dot={{ r: 3.5, fill: "#0f172a", stroke: "#60a5fa", strokeWidth: 2 }}
                activeDot={{ r: 6, fill: "#ffffff", stroke: "#60a5fa", strokeWidth: 3 }}
                animationDuration={1200}
              />
            </AreaChart>
          </ResponsiveContainer>
        </div>
      </DialogContent>
    </Dialog>
  );
}
