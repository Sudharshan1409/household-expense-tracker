import { useMemo } from "react";
import {
  ComposedChart,
  Area,
  Bar,
  Line,
  XAxis,
  YAxis,
  Tooltip,
  ResponsiveContainer,
} from "recharts";

interface PacingChartProps {
  transactions: any[];
  prevTransactions: any[];
  budget?: number;
  overallBudget?: number;
  currentUserId?: string | null;
  selectedMonth: string; // "YYYY-MM" format
  fixedCategories?: string[];
  viewMode: "individual" | "household";
}

const formatCompactINR = (val: number) => {
  if (val >= 100000) return `₹${(val / 100000).toFixed(1)}L`;
  if (val >= 1000) return `₹${(val / 1000).toFixed(val % 1000 === 0 ? 0 : 1)}k`;
  return `₹${Math.round(val)}`;
};

export function PacingChart({
  transactions,
  prevTransactions,
  budget,
  overallBudget,
  currentUserId,
  selectedMonth,
  fixedCategories = [],
  viewMode,
}: PacingChartProps) {
  const { chartData, maxDaily, actualCurrentDay, lastSpend, daysInMonth, hasIdeal, hasPrev, isLosing, idealToday, prevToday } =
    useMemo(() => {
      const [yearStr, monthStr] = selectedMonth.split("-");
      const year = Number(yearStr);
      const month = Number(monthStr);
      const daysInMonth = new Date(year, month, 0).getDate();

      const now = new Date();
      now.setHours(now.getHours() + 5);
      now.setMinutes(now.getMinutes() + 30);

      const isCurrentMonth = year === now.getUTCFullYear() && month === now.getUTCMonth() + 1;
      const actualCurrentDay = isCurrentMonth ? now.getUTCDate() : daysInMonth;
      const displayDays = isCurrentMonth && actualCurrentDay < 7 ? 7 : actualCurrentDay;

      const expenseTxs = transactions.filter(
        (t) => t.transactionType !== "INCOME" && !fixedCategories.includes(t.category)
      );
      const prevExpenseTxs = prevTransactions.filter(
        (t) => t.transactionType !== "INCOME" && !fixedCategories.includes(t.category)
      );

      const hasPrev = prevExpenseTxs.length > 0;
      const getSpendForTx = (t: any) => {
        if (viewMode === "household") return t.amount || 0;
        return t.isShared
          ? t.splits?.[currentUserId || ""] || 0
          : t.paidBy === currentUserId
            ? t.amount
            : 0;
      };

      const activeBudget = viewMode === "household" ? overallBudget : budget;
      const hasIdeal = Boolean(activeBudget && activeBudget > 0);

      let cumulativeSpend = 0;
      let prevCumulativeSpend = 0;
      let maxDaily = 0;

      const data: {
        day: number;
        currentSpend: number | null;
        idealSpend: number | null;
        prevSpend: number | null;
        dailySpend: number;
      }[] = [
        {
          day: 0,
          currentSpend: 0,
          idealSpend: hasIdeal ? 0 : null,
          prevSpend: hasPrev ? 0 : null,
          dailySpend: 0,
        },
      ];

      for (let day = 1; day <= displayDays; day++) {
        const daySpend = expenseTxs
          .filter((t) => new Date(t.date || t.createdAt).getDate() === day)
          .reduce((sum, t) => sum + getSpendForTx(t), 0);

        const prevDaySpend = prevExpenseTxs
          .filter((t) => new Date(t.date || t.createdAt).getDate() === day)
          .reduce((sum, t) => sum + getSpendForTx(t), 0);

        cumulativeSpend += daySpend;
        prevCumulativeSpend += prevDaySpend;
        if (day <= actualCurrentDay && daySpend > maxDaily) maxDaily = daySpend;

        data.push({
          day,
          currentSpend: day <= actualCurrentDay ? cumulativeSpend : null,
          idealSpend: hasIdeal ? ((activeBudget as number) / daysInMonth) * day : null,
          prevSpend: hasPrev ? prevCumulativeSpend : null,
          dailySpend: day <= actualCurrentDay ? daySpend : 0,
        });
      }

      const lastValid = data.filter((d) => d.currentSpend !== null).pop();
      const lastSpend = lastValid?.currentSpend ?? 0;
      const idealToday = lastValid?.idealSpend ?? null;
      const prevToday = lastValid?.prevSpend ?? null;

      let isLosing = false;
      if (idealToday !== null) isLosing = lastSpend > idealToday;
      else if (prevToday !== null) isLosing = lastSpend > prevToday;

      return {
        chartData: data,
        maxDaily,
        actualCurrentDay,
        lastSpend,
        daysInMonth,
        hasIdeal,
        hasPrev,
        isLosing,
        idealToday,
        prevToday,
      };
    }, [transactions, prevTransactions, budget, overallBudget, currentUserId, selectedMonth, fixedCategories, viewMode]);

  if (chartData.length === 0) return null;

  const hasGhost = hasIdeal || hasPrev;
  const maxCumulative = Math.max(
    ...chartData.map((d) => Math.max(d.currentSpend ?? 0, d.idealSpend ?? 0, d.prevSpend ?? 0)),
    100
  );

  // Scale daily bars to sit subtly in the lower 45% of the chart
  const scaledData = chartData.map((d) => ({
    ...d,
    scaledBar: maxDaily > 0 ? (d.dailySpend / maxDaily) * (maxCumulative * 0.42) : 0,
  }));

  return (
    <div className="hero-plum rounded-[28px] p-5 sm:p-6 text-white transition-all duration-300">
      <div className="relative z-10">
        <div className="flex flex-wrap items-start justify-between gap-3 mb-2">
          <div>
            <h2 className="text-lg sm:text-xl font-semibold tracking-tight text-white">
              Spending pace
            </h2>
            <p className="text-xs sm:text-sm text-white/65 mt-0.5">
              {hasGhost
                ? `${viewMode === "individual" ? "Your" : "Household"} cumulative spend vs ${
                    hasIdeal && hasPrev ? "ideal pace & last month" : hasIdeal ? "ideal pace" : "last month"
                  }`
                : `${viewMode === "individual" ? "Your" : "Household"} cumulative spend this month`}
            </p>
          </div>

          {hasGhost && (
            <span
              className={`inline-flex items-center rounded-full px-3 py-1 text-xs font-semibold ${
                isLosing ? "status-rose" : "status-lime"
              }`}
            >
              {isLosing ? "Over pace" : "On track"}
            </span>
          )}
        </div>

        {/* Highlight Callout Pill */}
        <div className="flex flex-wrap items-center gap-2 mt-3 mb-4">
          <div className="inline-flex items-center gap-1.5 rounded-full bg-white text-[#2d1239] px-3.5 py-1 text-xs font-bold shadow-lg tabular-nums">
            Day {actualCurrentDay}: {formatCompactINR(lastSpend)}
          </div>
          {idealToday !== null && (
            <div className="inline-flex items-center gap-1.5 rounded-full bg-white/12 border border-white/16 px-3 py-1 text-xs text-white/85 tabular-nums">
              <span className="h-1.5 w-1.5 rounded-full bg-white/70" />
              Ideal {formatCompactINR(idealToday)}
            </div>
          )}
          {prevToday !== null && (
            <div className="inline-flex items-center gap-1.5 rounded-full bg-white/12 border border-white/16 px-3 py-1 text-xs text-white/85 tabular-nums">
              <span className="h-1.5 w-1.5 rounded-full bg-pink-300" />
              Last mo. {formatCompactINR(prevToday)}
            </div>
          )}
        </div>

        <div className="h-[220px] sm:h-[250px] w-full">
          <ResponsiveContainer width="100%" height="100%">
            <ComposedChart data={scaledData} margin={{ top: 10, right: 8, left: -24, bottom: 0 }}>
              <defs>
                <linearGradient id="plumAreaFill" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor="#ffffff" stopOpacity={0.28} />
                  <stop offset="100%" stopColor="#ffffff" stopOpacity={0.01} />
                </linearGradient>
              </defs>

              <XAxis
                dataKey="day"
                tickLine={false}
                axisLine={false}
                tick={{ fontSize: 11, fill: "rgba(255,255,255,0.6)" }}
                tickFormatter={(val) =>
                  val === 1 ? "Day 1" : val === actualCurrentDay ? "Today" : val === daysInMonth ? `${daysInMonth}` : ""
                }
                interval={0}
              />
              <YAxis
                tickLine={false}
                axisLine={false}
                tick={{ fontSize: 11, fill: "rgba(255,255,255,0.5)" }}
                tickFormatter={(val) => (val === 0 ? "" : formatCompactINR(val))}
              />
              <Tooltip
                cursor={{ stroke: "rgba(255,255,255,0.22)", strokeDasharray: "3 3" }}
                contentStyle={{
                  backgroundColor: "rgba(20, 14, 34, 0.92)",
                  borderColor: "rgba(255, 255, 255, 0.16)",
                  borderRadius: "14px",
                  fontSize: "12px",
                  color: "#fff",
                  backdropFilter: "blur(12px)",
                  boxShadow: "0 12px 30px rgba(0,0,0,0.45)",
                }}
                formatter={(value: any, name: any) => {
                  if (name === "scaledBar") return null;
                  const label =
                    name === "currentSpend"
                      ? "Current Spend"
                      : name === "idealSpend"
                        ? "Ideal Pace"
                        : "Last Month";
                  return [`₹${Math.round(Number(value || 0)).toLocaleString("en-IN")}`, label];
                }}
                labelFormatter={(label) => (label === 0 ? "Start of month" : `Day ${label}`)}
              />

              <Bar
                dataKey="scaledBar"
                barSize={6}
                radius={[4, 4, 4, 4]}
                fill="rgba(255,255,255,0.22)"
                isAnimationActive={true}
                animationDuration={1000}
              />

              {hasPrev && (
                <Line
                  type="monotone"
                  dataKey="prevSpend"
                  stroke="rgba(249, 168, 212, 0.72)"
                  strokeWidth={2}
                  strokeDasharray="3 5"
                  dot={false}
                  activeDot={false}
                />
              )}

              {hasIdeal && (
                <Line
                  type="monotone"
                  dataKey="idealSpend"
                  stroke="rgba(255, 255, 255, 0.55)"
                  strokeWidth={2}
                  strokeDasharray="5 5"
                  dot={false}
                  activeDot={false}
                />
              )}

              <Area
                type="monotone"
                dataKey="currentSpend"
                stroke="#ffffff"
                strokeWidth={3}
                fill="url(#plumAreaFill)"
                dot={false}
                activeDot={{
                  r: 6,
                  fill: "#ffffff",
                  stroke: "rgba(244, 114, 182, 0.75)",
                  strokeWidth: 4,
                }}
                animationDuration={1200}
              />
            </ComposedChart>
          </ResponsiveContainer>
        </div>

        <div className="flex items-center justify-between text-[11px] text-white/55 mt-2 pt-2 border-t border-white/10">
          <span>
            {fixedCategories.length > 0
              ? "Variable expenses only (fixed excluded)"
              : "All expenses included"}
          </span>
          <span>Bars show daily spikes</span>
        </div>
      </div>
    </div>
  );
}
