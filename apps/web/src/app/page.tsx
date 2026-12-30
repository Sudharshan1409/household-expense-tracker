"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { motion, AnimatePresence } from "framer-motion";
import { PieChart, Pie, Cell, ResponsiveContainer, Tooltip as RechartsTooltip } from "recharts";
import { MonthPicker } from "@/components/ui/month-picker";
import { EmptyState } from "@/components/ui/empty-state";
import { Button } from "@/components/ui/button";
import {
  ArrowRight,
  IndianRupee,
  ShieldCheck,
  PieChart as PieChartIcon,
  ReceiptText,
  Sparkles,
  TrendingUp,
  Settings as SettingsIcon,
  UserPlus,
  Clock,
  Wallet,
  Bell,
} from "lucide-react";
import { useAuthSWR } from "@/hooks/use-auth-swr";
import { useAppAlerts } from "@/components/providers/app-bridge";
import { getRecentTransactions, createTransaction } from "@/actions/transaction";
import { getEvents } from "@/actions/event";
import { getTemplates } from "@/actions/recurring";
import { getUpcomingBills, getOverdueBills } from "@/lib/finance";
import { AddExpenseModal, ScannedReceiptData } from "@/components/transactions/add-expense-modal";
import { TransactionDetailsModal } from "@/components/transactions/transaction-details-modal";
import { useHousehold } from "@/components/providers/household-provider";
import { HouseholdSwitcher } from "@/components/household/household-switcher";
import { StaggerContainer, StaggerItem } from "@/components/ui/stagger-animation";
import { AnimatedNumber } from "@/components/ui/animated-number";
import { ManageHouseholdModal } from "@/components/household/manage-household-modal";
import { PacingChart } from "@/components/dashboard/pacing-chart";
import { DailyAvgModal } from "@/components/dashboard/daily-avg-modal";
import { PageLoader } from "@/components/ui/page-loader";
import { getCategoryStyle } from "@/lib/category-style";
import { formatINR, formatINRPrecise, getISTNow, getISTMonthString, getISTDayKey } from "@/lib/format";
import { fetchAuthSession } from "aws-amplify/auth";
import { format } from "date-fns";
import { toast } from "sonner";
import { Loader2 } from "lucide-react";

function ProgressRing({ progress, size = 108, strokeWidth = 10 }: { progress: number; size?: number; strokeWidth?: number }) {
  const clamped = Math.max(0, Math.min(progress, 100));
  const radius = (size - strokeWidth) / 2;
  const circumference = 2 * Math.PI * radius;
  const dashOffset = circumference - (clamped / 100) * circumference;
  const isOver = progress > 100;

  return (
    <div className="relative shrink-0" style={{ width: size, height: size }}>
      <svg width={size} height={size} className="-rotate-90">
        <circle
          cx={size / 2}
          cy={size / 2}
          r={radius}
          fill="none"
          stroke="rgba(255,255,255,0.16)"
          strokeWidth={strokeWidth}
        />
        <motion.circle
          cx={size / 2}
          cy={size / 2}
          r={radius}
          fill="none"
          stroke={isOver ? "#fda4af" : "#ffffff"}
          strokeWidth={strokeWidth}
          strokeLinecap="round"
          strokeDasharray={circumference}
          initial={{ strokeDashoffset: circumference }}
          animate={{ strokeDashoffset: dashOffset }}
          transition={{ duration: 1.05, ease: "easeOut" }}
        />
      </svg>
      <div className="absolute inset-0 flex flex-col items-center justify-center text-center">
        <span className="text-xl font-bold text-white tabular-nums leading-none">
          {Math.round(progress)}%
        </span>
        <span className="text-[11px] text-white/70 mt-1 leading-none">used</span>
      </div>
    </div>
  );
}

export default function Dashboard() {
  const { activeHousehold, isLoading: isHouseholdLoading, currentUserId } = useHousehold();
  const { unreadCount } = useAppAlerts();
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [scannedData, setScannedData] = useState<ScannedReceiptData | null>(null);
  const [isManageModalOpen, setIsManageModalOpen] = useState(false);
  const [isDailyAvgModalOpen, setIsDailyAvgModalOpen] = useState(false);
  const [selectedTx, setSelectedTx] = useState<any>(null);
  const [viewMode, setViewMode] = useState<"individual" | "household">("individual");
  const [selectedMonth, setSelectedMonth] = useState<string>(getISTMonthString());
  const [clockLabel, setClockLabel] = useState<{ date: string; time: string } | null>(null);
  const [quickInput, setQuickInput] = useState("");
  const [isParsingQuick, setIsParsingQuick] = useState(false);
  const [tickerIndex, setTickerIndex] = useState(0);

  useEffect(() => {
    const id = setInterval(() => {
      setTickerIndex((i) => i + 1);
    }, 4500);
    return () => clearInterval(id);
  }, []);

  const parseQuickText = async (text: string) => {
    const session = await fetchAuthSession();
    const token = session.tokens?.idToken?.toString();
    if (!token) throw new Error("Please sign in first");

    const res = await fetch("/api/ai/parse-text", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({
        text,
        categories: activeHousehold?.categories || [],
        tags: activeHousehold?.metadata?.tags || [],
      }),
    });
    const json = await res.json();
    if (!res.ok || !json.ok) throw new Error(json.error || "Could not parse expense");
    return { token, data: json.data };
  };

  const handleQuickAdd = async (e?: React.FormEvent) => {
    e?.preventDefault();
    const text = quickInput.trim();
    if (!text) {
      setScannedData(null);
      setIsModalOpen(true);
      return;
    }

    setIsParsingQuick(true);
    try {
      const { data } = await parseQuickText(text);
      setScannedData(data);
      setQuickInput("");
      setIsModalOpen(true);
    } catch (err: any) {
      toast.error(err.message || "Could not parse text — opening empty form");
      setScannedData({ description: text });
      setIsModalOpen(true);
    } finally {
      setIsParsingQuick(false);
    }
  };

  const handleQuickPersonalSave = async () => {
    const text = quickInput.trim();
    if (!text || !activeHousehold?.householdId) return;
    setIsParsingQuick(true);
    try {
      const { token, data } = await parseQuickText(text);
      const amt = Number(data?.amount || 0);
      if (!amt || amt <= 0) {
        setScannedData(data);
        setQuickInput("");
        setIsModalOpen(true);
        toast("Couldn't detect amount — please confirm in the form.");
        return;
      }
      await createTransaction(token, activeHousehold.householdId, {
        amount: amt,
        description: data.description || text,
        category: data.category || "Other",
        isShared: false,
        splitType: "NONE",
        splits: {},
        date:
          data.date && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(data.date)
            ? new Date(`${data.date}:00+05:30`).toISOString()
            : data.date && /^\d{4}-\d{2}-\d{2}$/.test(data.date)
              ? new Date(`${data.date}T12:00:00+05:30`).toISOString()
              : new Date().toISOString(),
        transactionType: "EXPENSE",
        paidBy: currentUserId || undefined,
        tags: Array.isArray(data.tags) ? data.tags.slice(0, 3) : [],
      });
      setQuickInput("");
      handleTransactionSuccess();
      toast.success(`Saved ${formatINR(amt)} to ${data.category || "Other"}`);
    } catch (err: any) {
      toast.error(err.message || "Quick save failed");
    } finally {
      setIsParsingQuick(false);
    }
  };

  useEffect(() => {
    const updateClock = () => {
      const now = new Date();
      setClockLabel({
        date: format(now, "EEEE, MMMM d"),
        time: format(now, "h:mm a").toLowerCase(),
      });
    };
    updateClock();
    const timer = setInterval(updateClock, 30000);
    return () => clearInterval(timer);
  }, []);

  const [year, month] = selectedMonth.split("-").map(Number);
  const prevMonth = month === 1 ? 12 : month - 1;
  const prevYear = month === 1 ? year - 1 : year;
  const prevMonthString = `${prevYear}-${String(prevMonth).padStart(2, "0")}`;

  const { data: transactions = [], isLoading: isTxLoading, mutate: mutateTx } = useAuthSWR(
    getRecentTransactions,
    activeHousehold?.householdId,
    [1000, selectedMonth]
  );

  const { data: prevTransactions = [], isLoading: isPrevTxLoading, mutate: mutatePrevTx } = useAuthSWR(
    getRecentTransactions,
    activeHousehold?.householdId,
    [1000, prevMonthString]
  );

  const { data: events = [], isLoading: isEventsLoading } = useAuthSWR(getEvents, activeHousehold?.householdId);
  const { data: recurringTemplates = [] } = useAuthSWR(getTemplates, activeHousehold?.householdId);

  const isLoadingTx = isTxLoading || isPrevTxLoading || isEventsLoading;

  const handleTransactionSuccess = () => {
    mutateTx();
    mutatePrevTx();
  };

  if (isHouseholdLoading || isLoadingTx) {
    return <PageLoader title="Loading overview..." />;
  }

  const isIndividual = viewMode === "individual";
  const fixedCategories = activeHousehold?.fixedCategories || [];
  const excludedEventIds = events
    .filter((e: any) => e.excludeFromMonthlyBudget)
    .map((e: any) => e.id);
  const excludedEventSet = new Set(excludedEventIds);
  const isExcludedFromBudget = (tx: any) =>
    fixedCategories.includes(tx.category) ||
    (tx.eventId && excludedEventSet.has(tx.eventId));

  const getExpenseShare = (tx: any) =>
    isIndividual
      ? tx.isShared
        ? tx.splits?.[currentUserId || ""] || 0
        : tx.paidBy === currentUserId
          ? tx.amount
          : 0
      : tx.amount || 0;

  const getIncomeShare = (tx: any) =>
    isIndividual
      ? tx.splits?.[currentUserId || ""] ?? (tx.paidBy === currentUserId ? tx.amount : 0)
      : tx.amount || 0;

  const getTxShare = (tx: any) => (tx.transactionType === "INCOME" ? getIncomeShare(tx) : getExpenseShare(tx));

  // Budgets strictly scoped to active view
  const myBudgetBase = activeHousehold?.monthlyBudget ?? 0;
  const myBudgetIncrease = activeHousehold?.budgetIncreases?.[selectedMonth] ?? 0;
  const myBudget = myBudgetBase + myBudgetIncrease;

  const overallBudgetBase = activeHousehold?.overallBudget ?? 0;
  const overallBudgetIncrease = activeHousehold?.overallBudgetIncreases?.[selectedMonth] ?? 0;
  const overallBudget = overallBudgetBase + overallBudgetIncrease;

  const activeBudget = isIndividual ? myBudget : overallBudget;

  // Transactions strictly scoped to viewMode
  const visibleTransactions = isIndividual
    ? transactions.filter((tx) => getTxShare(tx) > 0)
    : transactions;

  const expenseTxs = transactions.filter((tx) => tx.transactionType !== "INCOME");
  const incomeTxs = transactions.filter((tx) => tx.transactionType === "INCOME");

  const activeSpend = expenseTxs.reduce((sum, tx) => sum + getExpenseShare(tx), 0);
  const activeFixedSpend = expenseTxs
    .filter((tx) => fixedCategories.includes(tx.category))
    .reduce((sum, tx) => sum + getExpenseShare(tx), 0);
  const activeVariableSpend = expenseTxs
    .filter((tx) => !isExcludedFromBudget(tx))
    .reduce((sum, tx) => sum + getExpenseShare(tx), 0);

  const activeIncome = incomeTxs.reduce((sum, tx) => sum + getIncomeShare(tx), 0);
  const activeNet = activeIncome - activeSpend;
  const savingsRate = activeIncome > 0 ? (activeNet / activeIncome) * 100 : 0;

  const budgetRemaining = (activeBudget || 0) - activeVariableSpend;
  const budgetProgressRaw = activeBudget > 0 ? (activeVariableSpend / activeBudget) * 100 : 0;

  // Date and daily calculations (aligned with IST)
  const istNow = getISTNow();
  const daysInMonth = new Date(year, month, 0).getDate();
  const isCurrentMonth = selectedMonth === getISTMonthString();
  const currentDay = isCurrentMonth ? istNow.getUTCDate() : daysInMonth;
  const daysLeft = Math.max(daysInMonth - currentDay + 1, 1);
  const avgDailySpend = currentDay > 0 ? activeVariableSpend / currentDay : 0;
  const dailySpendLimit = activeBudget > 0 && budgetRemaining > 0 && isCurrentMonth ? budgetRemaining / daysLeft : 0;

  // Spent today
  const todayKey = getISTDayKey(new Date());
  const spentToday = isCurrentMonth
    ? expenseTxs
        .filter((tx) => getISTDayKey(tx.date || tx.createdAt) === todayKey)
        .reduce((sum, tx) => sum + getExpenseShare(tx), 0)
    : 0;

  // Previous month metrics strictly scoped to viewMode
  const prevExpenseTxs = prevTransactions.filter((tx) => tx.transactionType !== "INCOME");
  const prevActiveSpend = prevExpenseTxs.reduce((sum, tx) => sum + getExpenseShare(tx), 0);
  const spendDiff = prevActiveSpend > 0 ? ((activeSpend - prevActiveSpend) / prevActiveSpend) * 100 : 0;

  // Next-to-usual: compare variable spend through the same day-of-month
  const prevVariableToSameDay = prevExpenseTxs
    .filter((tx) => !isExcludedFromBudget(tx))
    .filter((tx) => getISTNow(tx.date || tx.createdAt).getUTCDate() <= currentDay)
    .reduce((sum, tx) => sum + getExpenseShare(tx), 0);
  const usualDelta = activeVariableSpend - prevVariableToSameDay;

  // Category breakdown (variable first, or all if no fixed categories set)
  const categoryTotalsMap: Record<string, number> = {};
  expenseTxs.forEach((tx) => {
    const share = getExpenseShare(tx);
    if (share <= 0) return;
    const cat = tx.category || "Other";
    categoryTotalsMap[cat] = (categoryTotalsMap[cat] || 0) + share;
  });

  const categoryRows = Object.entries(categoryTotalsMap)
    .map(([name, value]) => ({
      name,
      value,
      style: getCategoryStyle(name),
      pct: activeSpend > 0 ? (value / activeSpend) * 100 : 0,
      isFixed: fixedCategories.includes(name),
    }))
    .sort((a, b) => b.value - a.value);

  const topVariableCategory = categoryRows.find((c) => !c.isFixed) || categoryRows[0];

  // Top 10 Expenses strictly scoped to viewMode
  const topExpenses = expenseTxs
    .map((tx) => ({ tx, displayAmount: getExpenseShare(tx) }))
    .filter((item) => item.displayAmount > 0)
    .sort((a, b) => b.displayAmount - a.displayAmount)
    .slice(0, 10);

  // Status Pill Logic
  const expectedPacePct = isCurrentMonth ? (currentDay / daysInMonth) * 100 : 100;
  let statusLabel = "Tracking";
  let statusClass = "status-lime";
  if (activeBudget > 0) {
    if (budgetRemaining < 0) {
      statusLabel = "Over budget";
      statusClass = "status-rose";
    } else if (budgetProgressRaw > expectedPacePct + 12) {
      statusLabel = "Watch pace";
      statusClass = "status-amber";
    } else {
      statusLabel = "On track";
      statusClass = "status-lime";
    }
  } else if (prevActiveSpend > 0) {
    if (spendDiff > 10) {
      statusLabel = `+${spendDiff.toFixed(0)}% vs last mo.`;
      statusClass = "status-rose";
    } else if (spendDiff < -5) {
      statusLabel = `${spendDiff.toFixed(0)}% vs last mo.`;
      statusClass = "status-lime";
    } else {
      statusLabel = "Steady pace";
      statusClass = "status-amber";
    }
  }

  // Editorial Headline
  const monthLabel = format(new Date(year, month - 1), "MMMM");
  let heroTitle = "";
  let heroAccent = "";
  if (activeBudget > 0 && isCurrentMonth && budgetRemaining > 0) {
    heroTitle = isIndividual
      ? `You can spend ${formatINR(dailySpendLimit)} a day.`
      : `Safe spend is ${formatINR(dailySpendLimit)} a day.`;
    heroAccent =
      topVariableCategory && topVariableCategory.pct >= 28
        ? `Go easy on ${topVariableCategory.name.toLowerCase()}.`
        : budgetProgressRaw > expectedPacePct + 10
          ? "Pace is running slightly hot."
          : "Right on track this month.";
  } else if (activeBudget > 0 && budgetRemaining < 0) {
    heroTitle = `${formatINR(Math.abs(budgetRemaining))} over budget.`;
    heroAccent = topVariableCategory
      ? `Watch ${topVariableCategory.name.toLowerCase()} closely.`
      : "Time to slow down spending.";
  } else {
    heroTitle = `${formatINR(activeSpend)} spent in ${monthLabel}.`;
    heroAccent = topVariableCategory
      ? `${topVariableCategory.name} led ${isIndividual ? "your" : "household"} spend.`
      : "Add an expense to get started.";
  }

  const donutData = categoryRows.slice(0, 6).map((c) => ({
    name: c.name,
    value: c.value,
    color: c.style.color,
  }));

  // Rotating hero insights ticker
  const tickerItems: string[] = [];
  if (isCurrentMonth) {
    tickerItems.push(
      `${isIndividual ? "You spent" : "Household spent"} ${formatINR(spentToday)} today`
    );
  } else {
    tickerItems.push(
      `${visibleTransactions.length} transaction${visibleTransactions.length === 1 ? "" : "s"} in ${monthLabel}`
    );
  }
  if (prevActiveSpend > 0) {
    tickerItems.push(
      `${spendDiff > 0 ? "+" : "-"}${Math.abs(spendDiff).toFixed(1)}% vs last month`
    );
  }
  if (topVariableCategory) {
    tickerItems.push(
      `${topVariableCategory.name} is ${topVariableCategory.pct.toFixed(0)}% of spend`
    );
  }
  if (activeBudget > 0 && isCurrentMonth && budgetRemaining > 0) {
    tickerItems.push(`${daysLeft} day${daysLeft === 1 ? "" : "s"} left in ${monthLabel}`);
  }
  const overdueBillsNow = getOverdueBills(recurringTemplates, new Date());
  overdueBillsNow.slice(0, 2).forEach((bill) => {
    tickerItems.unshift(
      `${bill.description} (${formatINR(bill.amount)}) overdue by ${bill.daysOverdue}d`
    );
  });
  const upcomingBillsSoon = getUpcomingBills(recurringTemplates, new Date(), 4);
  upcomingBillsSoon.slice(0, 2).forEach((bill) => {
    const when =
      bill.daysUntil === 0
        ? "today"
        : bill.daysUntil === 1
          ? "tomorrow"
          : `in ${bill.daysUntil} days`;
    tickerItems.push(`${bill.description} (${formatINR(bill.amount)}) due ${when}`);
  });
  const activeTickerIdx = tickerItems.length > 0 ? tickerIndex % tickerItems.length : 0;

  const otherTotal = categoryRows.slice(6).reduce((s, c) => s + c.value, 0);
  if (otherTotal > 0) {
    donutData.push({ name: "More", value: otherTotal, color: "rgba(255,255,255,0.28)" });
  }

  return (
    <div className="space-y-6">
      {/* Top Meta & Utility Row */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5 flex-wrap">
          <img
            src="/fundtrack-mark.png"
            alt="FundTrack"
            className="md:hidden h-6 w-6 object-contain shrink-0 drop-shadow-[0_0_10px_rgba(56,189,248,0.4)]"
          />
          <span className="text-xs sm:text-sm font-medium text-white/70">
            {clockLabel?.date || format(new Date(year, month - 1), "MMMM yyyy")}
          </span>
          {clockLabel && (
            <span className="inline-flex items-center gap-1.5 rounded-full bg-white/[0.08] border border-white/12 px-2.5 py-0.5 text-[11px] font-medium text-white/80 tabular-nums backdrop-blur-md">
              <span className="h-1.5 w-1.5 rounded-full bg-emerald-400 shadow-[0_0_8px_rgba(52,211,153,0.9)]" />
              {clockLabel.time}
            </span>
          )}
        </div>

        <div className="flex items-center gap-2">
          {activeHousehold && (
            <>
              {(activeHousehold.role === "OWNER" || activeHousehold.role === "ADMIN") && (
                <Button
                  variant="ghost"
                  size="icon"
                  className="h-9 w-9 rounded-full border border-white/12 bg-white/[0.06] text-white/80 hover:bg-white/12 hover:text-white shrink-0"
                  onClick={() => {
                    const inviteLink = `${window.location.origin}/invite/${activeHousehold.householdId}`;
                    navigator.clipboard.writeText(inviteLink);
                    toast("Invite link copied to clipboard!");
                  }}
                  title="Copy Invite Link"
                >
                  <UserPlus className="h-4 w-4" />
                </Button>
              )}
              <Link
                href="/notifications"
                title="Notifications"
                className="relative h-9 w-9 rounded-full border border-white/12 bg-white/[0.06] text-white/80 hover:bg-white/12 hover:text-white shrink-0 inline-flex items-center justify-center"
              >
                <Bell className="h-4 w-4" />
                {unreadCount > 0 && (
                  <span className="absolute -top-0.5 -right-0.5 min-w-[16px] h-4 px-1 rounded-full bg-indigo-500 text-white text-[9px] font-bold flex items-center justify-center tabular-nums">
                    {unreadCount > 9 ? "9+" : unreadCount}
                  </span>
                )}
              </Link>
              <Button
                variant="ghost"
                size="icon"
                className="h-9 w-9 rounded-full border border-white/12 bg-white/[0.06] text-white/80 hover:bg-white/12 hover:text-white shrink-0"
                onClick={() => setIsManageModalOpen(true)}
                title="Manage Household"
              >
                <SettingsIcon className="h-4 w-4" />
              </Button>
            </>
          )}
          <HouseholdSwitcher />
        </div>
      </div>

      {/* Editorial Hero Headline */}
      <div className="space-y-3 pt-1">
        <div className="space-y-1">
          <h1 className="text-[34px] sm:text-5xl font-bold tracking-tight text-white leading-[1.08] tabular-nums">
            {heroTitle}
          </h1>
          <p className="font-serif italic text-[28px] sm:text-[40px] leading-[1.1] text-[#b9c6ff] tracking-tight">
            {heroAccent}
          </p>
        </div>

        <div className="flex items-center gap-3 min-h-[24px] text-sm text-white/70">
          <AnimatePresence mode="wait">
            <motion.span
              key={tickerItems[activeTickerIdx]}
              initial={{ opacity: 0, y: 6 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -6 }}
              transition={{ duration: 0.25 }}
              className="truncate"
            >
              {tickerItems[activeTickerIdx]}
            </motion.span>
          </AnimatePresence>
          {tickerItems.length > 1 && (
            <div className="flex items-center gap-1 shrink-0">
              {tickerItems.map((_, idx) => (
                <button
                  key={idx}
                  type="button"
                  aria-label={`Insight ${idx + 1}`}
                  onClick={() => setTickerIndex(idx)}
                  className={`h-1.5 rounded-full transition-all ${
                    idx === activeTickerIdx ? "w-4 bg-white" : "w-1.5 bg-white/30"
                  }`}
                />
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Quick-Add Pill Bar (wired to /api/ai/parse-text) */}
      <form
        onSubmit={handleQuickAdd}
        className="w-full flex items-center justify-between gap-2 rounded-full border border-white/14 bg-white/[0.06] focus-within:border-indigo-400/50 focus-within:bg-white/[0.09] pl-5 pr-2 py-2 backdrop-blur-xl transition-all duration-200 shadow-[0_12px_36px_-18px_rgba(0,0,0,0.8),inset_0_1px_0_rgba(255,255,255,0.12)]"
      >
        <input
          type="text"
          value={quickInput}
          onChange={(e) => setQuickInput(e.target.value)}
          placeholder="Add spending, like groceries ₹450…"
          disabled={isParsingQuick}
          className="flex-1 bg-transparent text-sm sm:text-base text-white placeholder:text-white/50 outline-none min-w-0"
        />
        <div className="flex items-center gap-1.5 shrink-0">
          {quickInput.trim().length > 0 && !isParsingQuick && (
            <button
              type="button"
              onClick={handleQuickPersonalSave}
              title="1-tap save as personal expense"
              className="hidden sm:inline-flex items-center rounded-full border border-white/16 bg-white/10 hover:bg-white/20 text-white px-3.5 py-2 text-xs font-semibold transition-colors"
            >
              Quick save
            </button>
          )}
          <button
            type="submit"
            disabled={isParsingQuick}
            className="inline-flex items-center gap-1.5 shrink-0 rounded-full bg-white text-[#0c0e22] px-5 py-2.5 text-sm font-semibold shadow-md transition-transform hover:scale-[1.03] active:scale-95 disabled:opacity-70"
          >
            {isParsingQuick ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin" />
                Parsing
              </>
            ) : (
              <>
                Add
                <ArrowRight className="h-4 w-4" />
              </>
            )}
          </button>
        </div>
      </form>

      {/* Top-Level View Mode Toggle + Month Picker */}
      <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
        <div className="flex rounded-full border border-white/12 bg-white/[0.05] p-1 backdrop-blur-xl">
          <button
            type="button"
            onClick={() => setViewMode("individual")}
            className={`px-4 py-1.5 text-xs sm:text-sm font-semibold rounded-full transition-all duration-200 ${
              isIndividual
                ? "bg-white text-[#0c0e22] shadow-md"
                : "text-white/65 hover:text-white"
            }`}
          >
            My Share
          </button>
          <button
            type="button"
            onClick={() => setViewMode("household")}
            className={`px-4 py-1.5 text-xs sm:text-sm font-semibold rounded-full transition-all duration-200 ${
              !isIndividual
                ? "bg-white text-[#0c0e22] shadow-md"
                : "text-white/65 hover:text-white"
            }`}
          >
            Household Total
          </button>
        </div>

        <MonthPicker
          value={selectedMonth}
          onChange={(val) => setSelectedMonth(val)}
          className="w-[175px] rounded-full border-white/12 bg-white/[0.06] text-white hover:bg-white/[0.12] hover:text-white"
        />
      </div>

      {/* Cobalt Safe-to-Spend Hero Card */}
      <motion.div
        initial={{ opacity: 0, y: 14 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.4, ease: "easeOut" }}
        className="hero-cobalt rounded-[30px] p-5 sm:p-7 text-white"
      >
        <div className="relative z-10 space-y-6">
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-2 text-sm sm:text-base font-medium text-white/90">
              <ShieldCheck className="h-5 w-5 text-blue-200" />
              <span>
                {activeBudget > 0
                  ? isIndividual
                    ? "Safe to spend"
                    : "Household safe to spend"
                  : isIndividual
                    ? "Your total spend"
                    : "Total household spend"}
              </span>
            </div>
            <span className={`inline-flex items-center rounded-full px-3.5 py-1 text-xs font-semibold ${statusClass}`}>
              {statusLabel}
            </span>
          </div>

          <div className="flex items-center justify-between gap-4">
            <div className="space-y-1.5 min-w-0">
              <div className="text-[40px] sm:text-6xl font-bold tracking-tight text-white leading-none tabular-nums">
                {activeBudget > 0 ? (
                  <>
                    {budgetRemaining < 0 ? "-" : ""}
                    <AnimatedNumber value={Math.abs(budgetRemaining)} format={formatINR} />
                  </>
                ) : (
                  <AnimatedNumber value={activeSpend} format={formatINR} />
                )}
              </div>
              <p className="text-sm text-blue-100/80">
                {activeBudget > 0 ? (
                  budgetRemaining < 0 ? (
                    <>over {formatINR(activeBudget)} variable budget</>
                  ) : isCurrentMonth ? (
                    <>
                      left for {daysLeft} day{daysLeft === 1 ? "" : "s"} in {monthLabel}
                    </>
                  ) : (
                    <>left of {formatINR(activeBudget)} variable budget</>
                  )
                ) : (
                  <>
                    {visibleTransactions.length} transaction{visibleTransactions.length === 1 ? "" : "s"} in {monthLabel}
                  </>
                )}
              </p>
            </div>

            {activeBudget > 0 ? (
              <ProgressRing progress={budgetProgressRaw} size={104} strokeWidth={9} />
            ) : (
              <div className="hidden sm:flex h-20 w-20 items-center justify-center rounded-full bg-white/10 border border-white/15">
                <Wallet className="h-8 w-8 text-blue-100" />
              </div>
            )}
          </div>

          {/* 4 Frosted Mini-Stat Tiles */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 sm:gap-3">
            <div className="glass-inner rounded-2xl p-3 sm:p-3.5">
              <div className="text-[11px] font-medium text-blue-100/75">Total Spent</div>
              <div className="text-base sm:text-lg font-bold text-white tabular-nums mt-0.5">
                {formatINR(activeSpend)}
              </div>
            </div>

            <div className="glass-inner rounded-2xl p-3 sm:p-3.5">
              <div className="text-[11px] font-medium text-blue-100/75">
                {fixedCategories.length > 0 ? "Fixed" : "Variable"}
              </div>
              <div className="text-base sm:text-lg font-bold text-white tabular-nums mt-0.5">
                {formatINR(fixedCategories.length > 0 ? activeFixedSpend : activeVariableSpend)}
              </div>
            </div>

            <button
              type="button"
              onClick={() => setIsDailyAvgModalOpen(true)}
              className="glass-inner rounded-2xl p-3 sm:p-3.5 text-left hover:bg-white/[0.16] transition-colors cursor-pointer"
            >
              <div className="flex items-center justify-between text-[11px] font-medium text-blue-100/75">
                <span>Daily Avg</span>
                <Clock className="h-3 w-3 opacity-75" />
              </div>
              <div className="text-base sm:text-lg font-bold text-white tabular-nums mt-0.5">
                {formatINR(avgDailySpend)}
              </div>
            </button>

            <div className="glass-inner rounded-2xl p-3 sm:p-3.5">
              <div className="text-[11px] font-medium text-blue-100/75">
                {activeIncome > 0 ? "Income" : prevActiveSpend > 0 ? "Last Month" : "Budget"}
              </div>
              <div className="text-base sm:text-lg font-bold text-white tabular-nums mt-0.5">
                {activeIncome > 0
                  ? formatINR(activeIncome)
                  : prevActiveSpend > 0
                    ? formatINR(prevActiveSpend)
                    : activeBudget > 0
                      ? formatINR(activeBudget)
                      : "Not set"}
              </div>
            </div>
          </div>
        </div>
      </motion.div>

      {/* Next-to-Usual Comparison Card */}
      {prevVariableToSameDay > 0 && (
        <div className="glass-card rounded-[28px] p-5 sm:p-6 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-sm font-semibold text-white">Next to usual (day {currentDay})</h3>
              <p className="text-xs text-white/55">
                {usualDelta <= 0
                  ? `${formatINR(Math.abs(usualDelta))} less than last month by this day`
                  : `${formatINR(usualDelta)} more than last month by this day`}
              </p>
            </div>
            <span className={`rounded-full px-3 py-1 text-xs font-semibold ${usualDelta <= 0 ? "status-lime" : "status-rose"}`}>
              {usualDelta <= 0 ? "Below usual" : "Above usual"}
            </span>
          </div>
          <div className="grid grid-cols-2 gap-3 items-end">
            <div className="space-y-1.5">
              <div
                className="rounded-2xl bg-white/10 border border-white/12 p-3 flex items-start justify-center font-bold text-white tabular-nums transition-all"
                style={{
                  height: `${Math.max(58, Math.min(108, (prevVariableToSameDay / Math.max(prevVariableToSameDay, activeVariableSpend, 1)) * 108))}px`,
                }}
              >
                {formatINR(prevVariableToSameDay)}
              </div>
              <div className="text-center text-xs text-white/55">Usually</div>
            </div>
            <div className="space-y-1.5">
              <div
                className={`rounded-2xl border p-3 flex items-start justify-center font-bold tabular-nums transition-all ${
                  usualDelta <= 0
                    ? "bg-gradient-to-b from-amber-300 to-amber-500 border-amber-200/50 text-[#3b1c00]"
                    : "bg-gradient-to-b from-rose-300 to-rose-500 border-rose-200/50 text-[#4c0519]"
                }`}
                style={{
                  height: `${Math.max(58, Math.min(108, (activeVariableSpend / Math.max(prevVariableToSameDay, activeVariableSpend, 1)) * 108))}px`,
                }}
              >
                {formatINR(activeVariableSpend)}
              </div>
              <div className="text-center text-xs text-white/55">So far</div>
            </div>
          </div>
        </div>
      )}

      {/* Main Bento Grid: Categories + Pacing Chart */}
      <div className="grid gap-6 lg:grid-cols-2">
        {/* Where It Goes — Multi-color Donut + Category Bars */}
        <div className="glass-card rounded-[28px] p-5 sm:p-6 flex flex-col justify-between gap-5">
          <div className="space-y-5">
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-2 text-white font-semibold text-base sm:text-lg">
                <PieChartIcon className="h-5 w-5 text-indigo-300" />
                <span>{isIndividual ? "Your breakdown" : "Where it goes"}</span>
              </div>
              <span className="rounded-full bg-white/[0.08] border border-white/12 px-3 py-1 text-xs font-medium text-white/80 tabular-nums">
                {activeBudget > 0
                  ? budgetRemaining >= 0
                    ? `${formatINR(budgetRemaining)} left`
                    : `${formatINR(Math.abs(budgetRemaining))} over`
                  : `${categoryRows.length} categor${categoryRows.length === 1 ? "y" : "ies"}`}
              </span>
            </div>

            {categoryRows.length === 0 ? (
              <div className="py-10 text-center text-white/55 text-sm">
                No expenses recorded for {monthLabel} yet.
              </div>
            ) : (
              <>
                <div className="relative mx-auto h-[196px] w-[196px]">
                  <ResponsiveContainer width="100%" height="100%">
                    <PieChart>
                      <Pie
                        data={donutData}
                        cx="50%"
                        cy="50%"
                        innerRadius={68}
                        outerRadius={88}
                        paddingAngle={4}
                        cornerRadius={8}
                        dataKey="value"
                        stroke="none"
                        isAnimationActive={true}
                        animationDuration={1000}
                      >
                        {donutData.map((entry, idx) => (
                          <Cell key={`cat-cell-${idx}`} fill={entry.color} />
                        ))}
                      </Pie>
                      <RechartsTooltip
                        contentStyle={{
                          backgroundColor: "rgba(15, 18, 40, 0.94)",
                          borderColor: "rgba(255,255,255,0.16)",
                          borderRadius: "12px",
                          fontSize: "12px",
                          color: "#fff",
                        }}
                        formatter={(value: any) => [`₹${Math.round(Number(value || 0)).toLocaleString("en-IN")}`, ""]}
                      />
                    </PieChart>
                  </ResponsiveContainer>
                  <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center text-center px-4">
                    <span className="text-2xl font-bold text-white tabular-nums leading-tight">
                      {formatINR(activeSpend)}
                    </span>
                    <span className="text-[11px] text-white/55 mt-0.5 tabular-nums">
                      {activeBudget > 0 ? `of ${formatINR(activeBudget)}` : `in ${monthLabel}`}
                    </span>
                    {isCurrentMonth && (
                      <span className="font-serif italic text-sm text-blue-200/80 mt-0.5">
                        {daysLeft} day{daysLeft === 1 ? "" : "s"} left
                      </span>
                    )}
                  </div>
                </div>

                <div className="space-y-3.5">
                  {categoryRows.slice(0, 6).map((cat) => {
                    const Icon = cat.style.icon;
                    return (
                      <div key={cat.name} className="space-y-1.5">
                        <div className="flex items-center justify-between gap-3">
                          <div className="flex items-center gap-3 min-w-0">
                            <div
                              className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl"
                              style={{ backgroundColor: cat.style.bg, color: cat.style.text }}
                            >
                              <Icon className="h-4 w-4" />
                            </div>
                            <span className="text-sm font-medium text-white truncate">{cat.name}</span>
                          </div>
                          <div className="text-sm font-semibold text-white tabular-nums shrink-0">
                            {formatINR(cat.value)}
                            <span className="text-white/45 font-normal text-xs ml-1.5">
                              {cat.pct.toFixed(0)}%
                            </span>
                          </div>
                        </div>
                        <div className="h-1.5 w-full overflow-hidden rounded-full bg-white/[0.08]">
                          <motion.div
                            className="h-full rounded-full"
                            style={{ backgroundColor: cat.style.color }}
                            initial={{ width: 0 }}
                            animate={{ width: `${Math.min(cat.pct, 100)}%` }}
                            transition={{ duration: 0.9, ease: "easeOut" }}
                          />
                        </div>
                      </div>
                    );
                  })}
                </div>
              </>
            )}
          </div>

          <div className="flex justify-end pt-1">
            <Link
              href="/budgets"
              className="inline-flex items-center gap-1.5 text-xs font-medium text-blue-200/85 hover:text-white transition-colors"
            >
              Manage budgets
              <ArrowRight className="h-3.5 w-3.5" />
            </Link>
          </div>
        </div>

        {/* Plum Pacing Chart Card */}
        <PacingChart
          transactions={transactions}
          prevTransactions={prevTransactions}
          budget={myBudget}
          overallBudget={overallBudget}
          currentUserId={currentUserId}
          selectedMonth={selectedMonth}
          fixedCategories={fixedCategories}
          excludedEventIds={excludedEventIds}
          viewMode={viewMode}
        />
      </div>

      {/* Highlights Row: Cashflow Emerald + Top Expenses Violet */}
      <div className="grid gap-6 lg:grid-cols-2">
        {/* Emerald Cashflow & Net Card */}
        <div className="hero-emerald rounded-[28px] p-5 sm:p-6 text-white flex flex-col justify-between gap-5">
          <div className="relative z-10 space-y-5">
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-2 text-base font-semibold">
                <TrendingUp className="h-5 w-5 text-emerald-200" />
                <span>{isIndividual ? "Your cashflow" : "Household cashflow"}</span>
              </div>
              {activeIncome > 0 && (
                <span
                  className={`inline-flex items-center rounded-full px-3 py-1 text-xs font-semibold ${
                    activeNet >= 0 ? "status-lime" : "status-rose"
                  }`}
                >
                  {savingsRate >= 0 ? `${savingsRate.toFixed(0)}% kept` : "Deficit"}
                </span>
              )}
            </div>

            <div className="space-y-1">
              <div className="text-3xl sm:text-4xl font-bold tracking-tight tabular-nums">
                {activeIncome > 0 ? (
                  <>
                    {activeNet >= 0 ? "+" : "-"}
                    <AnimatedNumber value={Math.abs(activeNet)} format={formatINR} />
                  </>
                ) : (
                  <AnimatedNumber value={activeVariableSpend} format={formatINR} />
                )}
              </div>
              <p className="text-sm text-emerald-100/75">
                {activeIncome > 0
                  ? `Net balance after ${formatINR(activeSpend)} spent`
                  : fixedCategories.length > 0
                    ? `Variable spend (${formatINR(activeFixedSpend)} fixed this month)`
                    : `Total ${isIndividual ? "personal" : "household"} spend this month`}
              </p>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div className="glass-inner rounded-2xl p-3.5">
                <div className="text-[11px] font-medium text-emerald-100/75">
                  {activeIncome > 0 ? "Income" : "Daily Avg"}
                </div>
                <div className="text-lg font-bold text-white tabular-nums mt-0.5">
                  {activeIncome > 0 ? formatINR(activeIncome) : formatINR(avgDailySpend)}
                </div>
              </div>
              <div className="glass-inner rounded-2xl p-3.5">
                <div className="text-[11px] font-medium text-emerald-100/75">
                  {activeIncome > 0 ? "Spent" : "Last Month"}
                </div>
                <div className="text-lg font-bold text-white tabular-nums mt-0.5">
                  {activeIncome > 0 ? formatINR(activeSpend) : prevActiveSpend > 0 ? formatINR(prevActiveSpend) : "—"}
                </div>
              </div>
            </div>
          </div>

          <div className="relative z-10 flex items-center justify-between pt-2 border-t border-white/12">
            <span className="text-xs text-emerald-100/70">
              {isIndividual ? "Synced with your savings goals" : "Combined household balance"}
            </span>
            <Link
              href="/savings"
              className="inline-flex items-center gap-1.5 rounded-full bg-white text-[#0b242a] px-4 py-1.5 text-xs font-semibold hover:bg-emerald-50 transition-colors"
            >
              Savings
              <ArrowRight className="h-3.5 w-3.5" />
            </Link>
          </div>
        </div>

        {/* Violet Top Expenses Card */}
        <div className="hero-violet rounded-[28px] p-5 sm:p-6 text-white flex flex-col gap-4">
          <div className="relative z-10 flex items-center justify-between gap-3">
            <div className="flex items-center gap-2 text-base font-semibold">
              <Sparkles className="h-5 w-5 text-violet-200" />
              <span>{isIndividual ? "Your biggest spends" : "Top expenses"}</span>
            </div>
            <span className="rounded-full bg-white/12 border border-white/15 px-3 py-1 text-xs font-medium text-violet-100 tabular-nums">
              Top {Math.min(topExpenses.length, 5)}
            </span>
          </div>

          <div className="relative z-10 flex-1">
            {topExpenses.length === 0 ? (
              <div className="py-10 text-center text-violet-100/65 text-sm">
                No expenses found for {monthLabel}.
              </div>
            ) : (
              <StaggerContainer className="space-y-2.5 max-h-[300px] overflow-y-auto pr-1 custom-scrollbar">
                {topExpenses.slice(0, 6).map(({ tx, displayAmount }, idx) => {
                  const style = getCategoryStyle(tx.category);
                  const Icon = style.icon;
                  const isPartialShare = isIndividual && tx.isShared && Math.abs(displayAmount - tx.amount) > 0.01;

                  return (
                    <StaggerItem
                      key={tx.id}
                      onClick={() => setSelectedTx(tx)}
                      className="flex items-center justify-between gap-3 rounded-2xl bg-white/[0.08] hover:bg-white/[0.14] border border-white/10 p-3 cursor-pointer transition-colors"
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <div
                          className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl"
                          style={{ backgroundColor: style.bg, color: style.text }}
                        >
                          <Icon className="h-4 w-4" />
                        </div>
                        <div className="min-w-0">
                          <p className="text-sm font-medium text-white truncate">{tx.description}</p>
                          <p className="text-xs text-violet-100/65 truncate">
                            #{idx + 1} • {tx.category}
                          </p>
                        </div>
                      </div>
                      <div className="text-right shrink-0">
                        <div className="text-sm font-bold text-white tabular-nums">
                          {formatINRPrecise(displayAmount)}
                        </div>
                        {isPartialShare && (
                          <div className="text-[11px] text-violet-100/60 tabular-nums">
                            of {formatINRPrecise(tx.amount)}
                          </div>
                        )}
                      </div>
                    </StaggerItem>
                  );
                })}
              </StaggerContainer>
            )}
          </div>
        </div>
      </div>

      {/* Latest Transactions — Frosted Glass Card */}
      <div className="glass-card rounded-[28px] p-5 sm:p-6 space-y-4">
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-2 text-white font-semibold text-base sm:text-lg">
            <ReceiptText className="h-5 w-5 text-cyan-300" />
            <span>{isIndividual ? "Latest (Your share)" : "Latest"}</span>
          </div>
          <Link
            href="/transactions"
            className="inline-flex items-center gap-1 rounded-full border border-white/14 bg-white/[0.06] hover:bg-white/[0.12] px-3.5 py-1.5 text-xs font-medium text-white transition-colors"
          >
            View all
          </Link>
        </div>

        {visibleTransactions.length === 0 ? (
          <EmptyState
            title="No expenses yet"
            description={
              isIndividual
                ? `You haven't recorded any transactions for ${monthLabel}.`
                : `No household expenses recorded for ${monthLabel}.`
            }
            action={
              <Button
                onClick={() => {
                  setScannedData(null);
                  setIsModalOpen(true);
                }}
                className="rounded-full bg-white text-[#0c0e22] hover:bg-white/90"
              >
                Add your first expense
              </Button>
            }
          />
        ) : (
          <StaggerContainer className="space-y-2.5 max-h-[440px] overflow-y-auto pr-1 custom-scrollbar">
            {visibleTransactions.slice(0, 20).map((tx) => {
              const displayAmount = getTxShare(tx);
              const isIncome = tx.transactionType === "INCOME";
              const isPartialShare = isIndividual && tx.isShared && Math.abs(displayAmount - tx.amount) > 0.01;
              const style = getCategoryStyle(isIncome ? "Income" : tx.category);
              const Icon = style.icon;

              return (
                <StaggerItem
                  key={tx.id}
                  onClick={() => setSelectedTx(tx)}
                  className="flex items-center justify-between gap-3 rounded-2xl border border-white/[0.08] bg-white/[0.045] hover:bg-white/[0.09] p-3.5 cursor-pointer transition-all"
                >
                  <div className="flex items-center gap-3.5 min-w-0">
                    <div
                      className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl"
                      style={{ backgroundColor: style.bg, color: style.text }}
                    >
                      <Icon className="h-5 w-5" />
                    </div>
                    <div className="min-w-0">
                      <p className="text-sm font-semibold text-white truncate">{tx.description}</p>
                      <p className="text-xs text-white/55 truncate mt-0.5">
                        {tx.category}
                        {tx.isShared ? " • Shared" : ""}
                      </p>
                    </div>
                  </div>
                  <div className="text-right shrink-0">
                    <div
                      className={`text-sm sm:text-base font-bold tabular-nums ${
                        isIncome ? "text-emerald-300" : "text-white"
                      }`}
                    >
                      {isIncome ? "+" : ""}
                      {formatINRPrecise(displayAmount)}
                    </div>
                    <div className="text-[11px] text-white/50 tabular-nums mt-0.5">
                      {isPartialShare
                        ? `of ${formatINRPrecise(tx.amount)}`
                        : format(new Date(tx.date || tx.createdAt), "MMM d")}
                    </div>
                  </div>
                </StaggerItem>
              );
            })}
          </StaggerContainer>
        )}
      </div>

      {/* Modals & Mobile FAB */}
      {activeHousehold?.householdId && (
        <>
          <AddExpenseModal
            isOpen={isModalOpen}
            onClose={() => {
              setIsModalOpen(false);
              setScannedData(null);
            }}
            householdId={activeHousehold.householdId}
            currentUserId={currentUserId || undefined}
            onSuccess={() => {
              handleTransactionSuccess();
              setScannedData(null);
            }}
            initialData={scannedData}
          />
          <TransactionDetailsModal
            isOpen={!!selectedTx}
            onClose={() => setSelectedTx(null)}
            transaction={selectedTx}
            householdId={activeHousehold.householdId}
            onDelete={handleTransactionSuccess}
            onUpdate={(updatedTx) => {
              setSelectedTx(updatedTx);
              mutateTx((prev: any[] | undefined) =>
                prev ? prev.map((t) => (t.id === updatedTx.id ? updatedTx : t)) : []
              );
            }}
          />
          <ManageHouseholdModal
            isOpen={isManageModalOpen}
            onClose={() => setIsManageModalOpen(false)}
            household={activeHousehold}
            onSuccess={() => setIsManageModalOpen(false)}
          />
          <DailyAvgModal
            isOpen={isDailyAvgModalOpen}
            onClose={() => setIsDailyAvgModalOpen(false)}
            transactions={transactions}
            fixedCategories={fixedCategories}
            currentUserId={currentUserId}
            selectedMonth={selectedMonth}
            currentDay={currentDay}
            viewMode={viewMode}
          />

          {/* Mobile Floating Add Button above glass dock */}
          <div className="md:hidden fixed bottom-[88px] right-4 z-40">
            <button
              onClick={() => {
                setScannedData(null);
                setIsModalOpen(true);
              }}
              className="flex items-center justify-center gap-1.5 rounded-full bg-white text-[#0c0e22] px-4 py-3 text-sm font-bold shadow-[0_10px_30px_rgba(37,99,255,0.45)] active:scale-95 transition-transform"
            >
              <IndianRupee className="h-4 w-4" />
              Add
            </button>
          </div>
        </>
      )}
    </div>
  );
}
