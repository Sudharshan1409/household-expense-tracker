"use client";

import { useEffect, useState } from "react";
import { motion } from "framer-motion";
import { EmptyState } from "@/components/ui/empty-state";
import { useHousehold } from "@/components/providers/household-provider";
import { HouseholdSwitcher } from "@/components/household/household-switcher";
import { Button } from "@/components/ui/button";
import { KPICard } from "@/components/ui/kpi-card";
import { PageLoader } from "@/components/ui/page-loader";
import { useAuthSWR } from "@/hooks/use-auth-swr";
import { getRecentTransactions, getMonthlySummaries, getTransactionsFromDate } from "@/actions/transaction";
import { getHouseholdMembers } from "@/actions/household";
import { getEvents } from "@/actions/event";
import { computeDebtStatus } from "@/lib/finance";
import { getISTMonthString, escapeCSVField, formatINR } from "@/lib/format";
import { PieChart, Pie, Cell, ResponsiveContainer, Tooltip, Legend, LineChart, Line, XAxis, YAxis, CartesianGrid, BarChart, Bar } from "recharts";
import { MonthPicker } from "@/components/ui/month-picker";
import { AnimatedNumber } from "@/components/ui/animated-number";
import { PieChart as PieChartIcon, Download, Calendar, TrendingUp, Users, FileSpreadsheet, FileText, ArrowUpRight, ArrowDownRight, IndianRupee, Tag, Scale, Sparkles } from "lucide-react";
import * as XLSX from "xlsx";
import jsPDF from "jspdf";
import autoTable from "jspdf-autotable";
import { format, subMonths } from "date-fns";
import Link from "next/link";

const COLORS = ['#8b5cf6', '#3b82f6', '#10b981', '#f59e0b', '#ef4444', '#ec4899', '#6366f1', '#14b8a6'];

export default function ReportsPage() {
  const { activeHousehold, isLoading: isHouseholdLoading, currentUserId } = useHousehold();
  
  const [selectedMonth, setSelectedMonth] = useState<string>(getISTMonthString());
  const [viewMode, setViewMode] = useState<"individual" | "household">("individual");
  const [spendType, setSpendType] = useState<"all" | "variable">("variable");
  const [excludeEvents, setExcludeEvents] = useState(true);

  const getExportRows = () => {
    const isInd = viewMode === "individual";
    return scopedTransactions
      .map((t: any) => {
        const isInc = t.transactionType === "INCOME";
        const share = isInd
          ? isInc
            ? t.splits?.[currentUserId || ""] ?? (t.paidBy === currentUserId ? t.amount : 0)
            : t.isShared
              ? t.splits?.[currentUserId || ""] || 0
              : t.paidBy === currentUserId
                ? t.amount
                : 0
          : t.amount;
        if (isInd && Number(share || 0) <= 0) return null;
        return {
          Date: format(new Date(t.date || t.createdAt), "dd/MM/yyyy"),
          Description: t.description,
          Category: t.category,
          Amount: Number(share || 0),
          "Paid By": members.find((m: any) => m.userId === t.paidBy)?.userName || "Unknown",
          Type: t.transactionType || "EXPENSE",
        };
      })
      .filter(Boolean) as Array<{
      Date: string;
      Description: string;
      Category: string;
      Amount: number;
      "Paid By": string;
      Type: string;
    }>;
  };

  const handleExportCSV = () => {
    const rows = getExportRows();
    if (rows.length === 0) return;
    const headers = ["Date", "Description", "Category", "Amount", "Paid By", "Type"];
    const csvContent = [
      headers.join(","),
      ...rows.map((r) =>
        [
          escapeCSVField(r.Date),
          escapeCSVField(r.Description),
          escapeCSVField(r.Category),
          r.Amount,
          escapeCSVField(r["Paid By"]),
          escapeCSVField(r.Type),
        ].join(",")
      ),
    ].join("\n");

    const blob = new Blob([csvContent], { type: "text/csv;charset=utf-8;" });
    const link = document.createElement("a");
    link.href = URL.createObjectURL(blob);
    link.download = `transactions_${viewMode}_${selectedMonth}.csv`;
    link.click();
  };

  const handleExportExcel = () => {
    const rows = getExportRows();
    if (rows.length === 0) return;
    const worksheet = XLSX.utils.json_to_sheet(rows);
    const workbook = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(workbook, worksheet, "Transactions");
    XLSX.writeFile(workbook, `transactions_${viewMode}_${selectedMonth}.xlsx`);
  };

  const handleExportPDF = () => {
    const rows = getExportRows();
    if (rows.length === 0) return;
    const doc = new jsPDF();
    doc.text(
      `${viewMode === "individual" ? "Personal Share" : "Household"} Transactions - ${selectedMonth}`,
      14,
      15
    );

    const tableColumn = ["Date", "Description", "Category", "Amount", "Paid By", "Type"];
    const tableRows = rows.map((r) => [
      r.Date,
      r.Description,
      r.Category,
      r.Amount.toString(),
      r["Paid By"],
      r.Type,
    ]);

    autoTable(doc, {
      head: [tableColumn],
      body: tableRows,
      startY: 20,
    });

    doc.save(`transactions_${viewMode}_${selectedMonth}.pdf`);
  };

  const [year, month] = selectedMonth.split("-").map(Number);
  const prevMonth = month === 1 ? 12 : month - 1;
  const prevYear = month === 1 ? year - 1 : year;
  const prevMonthString = `${prevYear}-${String(prevMonth).padStart(2, '0')}`;

  const { data: transactions = [], isLoading: isTxLoading } = useAuthSWR(
    getRecentTransactions,
    activeHousehold?.householdId,
    [1000, selectedMonth]
  );

  const { data: prevTransactions = [] } = useAuthSWR(
    getRecentTransactions,
    activeHousehold?.householdId,
    [1000, prevMonthString]
  );

  const { data: members = [], isLoading: isMembersLoading } = useAuthSWR(
    getHouseholdMembers,
    activeHousehold?.householdId
  );

  const { data: summaries = [] } = useAuthSWR(
    getMonthlySummaries,
    activeHousehold?.householdId
  );

  const { data: events = [], isLoading: isEventsLoading } = useAuthSWR(
    getEvents,
    activeHousehold?.householdId
  );

  const debtsList: any[] = activeHousehold?.metadata?.debts || [];
  const { data: allDebtHistoryTxs = [] } = useAuthSWR(
    getTransactionsFromDate,
    debtsList.length > 0 ? activeHousehold?.householdId : null,
    ["2000-01-01"]
  );

  const isLoading = isTxLoading || isMembersLoading || isEventsLoading;

  const excludedEventSet = new Set(
    events.filter((e: any) => e.excludeFromMonthlyBudget).map((e: any) => e.id)
  );
  const scopedTransactions = excludeEvents
    ? transactions.filter((tx: any) => !(tx.eventId && excludedEventSet.has(tx.eventId)))
    : transactions;
  const scopedPrevTransactions = excludeEvents
    ? prevTransactions.filter((tx: any) => !(tx.eventId && excludedEventSet.has(tx.eventId)))
    : prevTransactions;

  const getMemberName = (id: string) => {
    if (id === currentUserId) return "You";
    const m = members.find(m => m.userId === id);
    return m?.userName?.split('@')[0] || "Someone";
  };

  if (isHouseholdLoading) {
    return <PageLoader title="Loading reports..." />;
  }

  // --- Data Crunching ---
  const expenseTxs = scopedTransactions.filter(tx => tx.transactionType !== "INCOME");
  const incomeTxs = scopedTransactions.filter(tx => tx.transactionType === "INCOME");

  const getSpendShare = (tx: any) => viewMode === "household" ? tx.amount : (tx.isShared ? (tx.splits?.[currentUserId || ""] || 0) : (tx.paidBy === currentUserId ? tx.amount : 0));
  const getIncomeShare = (tx: any) => viewMode === "household" ? tx.amount : (tx.splits?.[currentUserId || ""] ?? (tx.paidBy === currentUserId ? tx.amount : 0));

  const mySpend = expenseTxs.reduce((sum, tx) => sum + getSpendShare(tx), 0);
  const myIncome = incomeTxs.reduce((sum, tx) => sum + getIncomeShare(tx), 0);
  const mySavings = myIncome - mySpend;
  
  // Month-over-Month logic
  const prevExpenseTxs = scopedPrevTransactions.filter(tx => tx.transactionType !== "INCOME");
  const prevIncomeTxs = scopedPrevTransactions.filter(tx => tx.transactionType === "INCOME");
  const prevMySpend = prevExpenseTxs.reduce((sum, tx) => sum + getSpendShare(tx), 0);
  const prevMyIncome = prevIncomeTxs.reduce((sum, tx) => sum + getIncomeShare(tx), 0);
  
  const mySpendDiff = prevMySpend > 0 ? ((mySpend - prevMySpend) / prevMySpend) * 100 : 0;
  const myIncomeDiff = prevMyIncome > 0 ? ((myIncome - prevMyIncome) / prevMyIncome) * 100 : 0;

  const incomeVsExpenseData = [
    { name: 'Income', amount: myIncome, fill: '#10b981' },
    { name: 'Expense', amount: mySpend, fill: '#ef4444' }
  ];
  
  const fixedCategories = activeHousehold?.fixedCategories || [];
  const chartExpenseTxs = spendType === "all" ? expenseTxs : expenseTxs.filter(tx => !fixedCategories.includes(tx.category));

  // 1. Category Data
  const categoryMap = chartExpenseTxs.reduce((acc, tx) => {
    const cat = tx.category || "Other";
    const myShare = getSpendShare(tx);
    if (myShare > 0) {
      acc[cat] = (acc[cat] || 0) + myShare;
    }
    return acc;
  }, {} as Record<string, number>);
  const categoryData = Object.entries(categoryMap)
    .sort(([, a], [, b]) => (b as number) - (a as number))
    .map(([name, value]) => ({ name, value }));

  // 2. Member Data (Who paid)
  const memberMap = chartExpenseTxs.reduce((acc, tx) => {
    const shareToCount = getSpendShare(tx);
    if (shareToCount > 0) {
      const mName = getMemberName(tx.paidBy);
      acc[mName] = (acc[mName] || 0) + shareToCount;
    }
    return acc;
  }, {} as Record<string, number>);
  const memberData = Object.entries(memberMap)
    .sort(([, a], [, b]) => (b as number) - (a as number))
    .map(([name, value]) => ({ name, value }));

  // 3. Daily Trend Data
  const dailyMap: Record<string, number> = {};
  [...chartExpenseTxs].reverse().forEach(tx => {
    const dateStr = format(new Date(tx.date || tx.createdAt), "dd/MM/yyyy");
    const myShare = getSpendShare(tx);
    dailyMap[dateStr] = (dailyMap[dateStr] || 0) + myShare;
  });
  const dailyData = Object.entries(dailyMap).map(([date, amount]) => ({ date, amount }));

  // 4. Tags Data
  const tagMap = chartExpenseTxs.reduce((acc, tx) => {
    const myShare = getSpendShare(tx);
    if (myShare > 0 && tx.tags && tx.tags.length > 0) {
      tx.tags.forEach((t: string) => {
        acc[t] = (acc[t] || 0) + myShare;
      });
    }
    return acc;
  }, {} as Record<string, number>);
  
  const tagData = Object.entries(tagMap)
    .sort(([, a], [, b]) => (b as number) - (a as number))
    .slice(0, 10) // Top 10 tags
    .map(([name, value]) => ({ name: `#${name}`, value }));

  // 5. 6-Month In vs Out + Net Worth (from MONTHLY_SUMMARY & debts)
  const sixMonthData = [...summaries]
    .sort((a: any, b: any) => String(a.month).localeCompare(String(b.month)))
    .slice(-6)
    .map((s: any) => {
      let income = 0;
      let spend = 0;
      const users = s.users || {};
      if (viewMode === "individual") {
        income = Number(users[currentUserId || ""]?.income || 0);
        spend = Number(users[currentUserId || ""]?.spend || 0);
      } else {
        Object.values(users).forEach((u: any) => {
          income += Number(u?.income || 0);
          spend += Number(u?.spend || 0);
        });
      }
      return {
        month: s.month,
        label: format(new Date(`${s.month}-01T00:00:00`), "MMM"),
        Income: Math.round(income),
        Spend: Math.round(spend),
        Kept: Math.round(income - spend),
      };
    });

  const allTimeSaved = summaries.reduce((sum: number, s: any) => {
    const users = s.users || {};
    if (viewMode === "individual") {
      const u = users[currentUserId || ""] || { income: 0, spend: 0 };
      return sum + (Number(u.income || 0) - Number(u.spend || 0));
    }
    return (
      sum +
      Object.values(users).reduce(
        (acc: number, u: any) => acc + (Number(u?.income || 0) - Number(u?.spend || 0)),
        0
      )
    );
  }, 0);

  const totalDebtRemaining = debtsList.reduce(
    (sum: number, d: any) => sum + computeDebtStatus(d, allDebtHistoryTxs).currentBalance,
    0
  );
  const netWorthEstimate = allTimeSaved - totalDebtRemaining;

  // Custom Tooltip Formatter
  const CustomTooltip = ({ active, payload, label }: any) => {
    if (active && payload && payload.length) {
      return (
        <div className="bg-popover text-popover-foreground border shadow-md rounded-lg p-3 text-sm">
          <p className="font-semibold mb-1">{label || payload[0].name}</p>
          <p className="text-primary">
            ₹{payload[0].value.toFixed(2)}
          </p>
        </div>
      );
    }
    return null;
  };

  return (
    <div className="space-y-8">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="space-y-1">
          <h1 className="text-3xl font-bold tracking-tight">Reports</h1>
          <p className="text-muted-foreground">
            Analyze your spending habits.
          </p>
        </div>
        <div className="flex flex-col sm:flex-row items-start sm:items-center gap-3">
          <div className="flex bg-muted/50 p-1 rounded-lg border">
            <button
              onClick={() => setViewMode("individual")}
              className={`px-3 py-1.5 text-sm font-medium rounded-md transition-all ${
                viewMode === "individual"
                  ? "bg-background text-foreground shadow-sm"
                  : "text-muted-foreground hover:text-foreground"
              }`}
            >
              My Share
            </button>
            <button
              onClick={() => setViewMode("household")}
              className={`px-3 py-1.5 text-sm font-medium rounded-md transition-all ${
                viewMode === "household"
                  ? "bg-background text-foreground shadow-sm"
                  : "text-muted-foreground hover:text-foreground"
              }`}
            >
              Household Total
            </button>
          </div>
          {(activeHousehold?.fixedCategories || []).length > 0 && (
            <div className="flex bg-muted/50 p-1 rounded-lg border">
              <button
                onClick={() => setSpendType("all")}
                className={`px-3 py-1.5 text-sm font-medium rounded-md transition-all ${
                  spendType === "all"
                    ? "bg-background text-foreground shadow-sm"
                    : "text-muted-foreground hover:text-foreground"
                }`}
              >
                All Expenses
              </button>
              <button
                onClick={() => setSpendType("variable")}
                className={`px-3 py-1.5 text-sm font-medium rounded-md transition-all ${
                  spendType === "variable"
                    ? "bg-background text-foreground shadow-sm"
                    : "text-muted-foreground hover:text-foreground"
                }`}
              >
                Variable Only
              </button>
            </div>
          )}
          {excludedEventSet.size > 0 && (
            <div className="flex bg-muted/50 p-1 rounded-lg border">
              <button
                onClick={() => setExcludeEvents(true)}
                className={`px-3 py-1.5 text-sm font-medium rounded-md transition-all ${
                  excludeEvents
                    ? "bg-background text-foreground shadow-sm"
                    : "text-muted-foreground hover:text-foreground"
                }`}
              >
                Exclude Events
              </button>
              <button
                onClick={() => setExcludeEvents(false)}
                className={`px-3 py-1.5 text-sm font-medium rounded-md transition-all ${
                  !excludeEvents
                    ? "bg-background text-foreground shadow-sm"
                    : "text-muted-foreground hover:text-foreground"
                }`}
              >
                All
              </button>
            </div>
          )}
          <HouseholdSwitcher />
        </div>
      </div>

      <div className="flex justify-end gap-3 flex-wrap items-center">
        <Link href="/reports/wrapped">
          <Button variant="default" className="h-10 bg-gradient-to-r from-indigo-500 to-pink-500 hover:from-indigo-600 hover:to-pink-600 text-white shadow-md border-0 gap-2">
            <Sparkles className="h-4 w-4" />
            <span className="hidden sm:inline">Year in Review</span>
            <span className="sm:hidden">Wrapped</span>
          </Button>
        </Link>
        <div className="flex rounded-md shadow-sm" role="group">
          <Button 
            variant="outline" 
            onClick={handleExportCSV} 
            disabled={isLoading || transactions.length === 0}
            className="h-10 rounded-none rounded-l-md border-r-0"
            title="Export to CSV"
          >
            <Download className="h-4 w-4" />
            <span className="ml-2 hidden sm:inline">CSV</span>
          </Button>
          <Button 
            variant="outline" 
            onClick={handleExportExcel} 
            disabled={isLoading || transactions.length === 0}
            className="h-10 rounded-none border-r-0 text-green-600 dark:text-green-400"
            title="Export to Excel"
          >
            <FileSpreadsheet className="h-4 w-4" />
            <span className="ml-2 hidden sm:inline">Excel</span>
          </Button>
          <Button 
            variant="outline" 
            onClick={handleExportPDF} 
            disabled={isLoading || transactions.length === 0}
            className="h-10 rounded-none rounded-r-md text-red-600 dark:text-red-400"
            title="Export to PDF"
          >
            <FileText className="h-4 w-4" />
            <span className="ml-2 hidden sm:inline">PDF</span>
          </Button>
        </div>
        <MonthPicker 
          value={selectedMonth} 
          onChange={(val) => setSelectedMonth(val)}
          className="w-[180px]"
        />
      </div>

      {isHouseholdLoading || isLoading ? (
        <PageLoader title="Loading reports..." />
      ) : transactions.length === 0 ? (
        <EmptyState
          title="No data available"
          description={`No transactions found for ${selectedMonth}.`}
        />
      ) : (
        <div className="space-y-6">
          <motion.div 
            initial={{ opacity: 0, y: 30 }}
            whileInView={{ opacity: 1, y: 0 }}
            viewport={{ once: true, margin: "-50px" }}
            transition={{ duration: 0.5, ease: "easeOut" }}
            className="hero-cobalt rounded-[28px] text-white overflow-hidden"
          >
            <div className="grid grid-cols-1 md:grid-cols-3 divide-y md:divide-y-0 md:divide-x divide-border">
              <div className="p-6 flex flex-col justify-center space-y-2 hover:-translate-y-1 transition-all duration-300">
                <div className="flex items-center gap-2 text-emerald-600 dark:text-emerald-400">
                  <div className="p-2 bg-emerald-100 dark:bg-emerald-900/30 rounded-lg">
                    <ArrowDownRight className="h-4 w-4" />
                  </div>
                  <span className="text-sm font-medium">Total Income</span>
                </div>
                <div className="text-3xl font-bold tracking-tight flex items-center">
                  <span>₹</span><AnimatedNumber value={myIncome} />
                </div>
                <div className="flex items-center gap-1.5 text-xs">
                  {myIncomeDiff !== 0 ? (
                    <span className={`inline-flex items-center font-medium ${myIncomeDiff >= 0 ? "text-emerald-500" : "text-destructive"}`}>
                      {myIncomeDiff > 0 ? "+" : "-"}{Math.abs(myIncomeDiff).toFixed(1)}%
                    </span>
                  ) : (
                    <span className="font-medium text-muted-foreground">+0%</span>
                  )}
                  <span className="text-muted-foreground">vs last month</span>
                </div>
              </div>
              
              <div className="p-6 flex flex-col justify-center space-y-2 hover:-translate-y-1 transition-all duration-300">
                <div className="flex items-center gap-2 text-destructive">
                  <div className="p-2 bg-destructive/10 rounded-lg">
                    <ArrowUpRight className="h-4 w-4" />
                  </div>
                  <span className="text-sm font-medium">Total Spend</span>
                </div>
                <div className="text-3xl font-bold tracking-tight flex items-center">
                  <span>₹</span><AnimatedNumber value={mySpend} />
                </div>
                <div className="flex items-center gap-1.5 text-xs">
                  {mySpendDiff !== 0 ? (
                    <span className={`inline-flex items-center font-medium ${mySpendDiff <= 0 ? "text-emerald-500" : "text-destructive"}`}>
                      {mySpendDiff > 0 ? "+" : "-"}{Math.abs(mySpendDiff).toFixed(1)}%
                    </span>
                  ) : (
                    <span className="font-medium text-muted-foreground">+0%</span>
                  )}
                  <span className="text-muted-foreground">vs last month</span>
                </div>
              </div>

              <div className="p-6 flex flex-col justify-center space-y-2 bg-muted/20 hover:-translate-y-1 transition-all duration-300">
                <div className="flex items-center gap-2 text-primary">
                  <div className="p-2 bg-primary/10 rounded-lg">
                    <IndianRupee className="h-4 w-4" />
                  </div>
                  <span className="text-sm font-medium">Net Savings</span>
                </div>
                <div className="text-3xl font-bold tracking-tight flex items-center">
                  <span>₹</span><AnimatedNumber value={mySavings} />
                </div>
                <div className="flex items-center gap-1.5 mt-1 text-xs">
                  <span className={`inline-flex items-center font-medium ${mySavings >= 0 ? "text-emerald-500" : "text-destructive"}`}>
                    {mySavings >= 0 ? "Positive" : "Negative"} cash flow
                  </span>
                </div>
              </div>
            </div>
          </motion.div>

          <motion.div 
            initial={{ opacity: 0, y: 30 }}
            whileInView={{ opacity: 1, y: 0 }}
            viewport={{ once: true, margin: "-50px" }}
            transition={{ duration: 0.5, delay: 0.1, ease: "easeOut" }}
            className="grid gap-6 md:grid-cols-2"
          >
            
            {/* Category Pie Chart */}
            <div className="glass-card rounded-[28px] p-6 flex flex-col items-center">
              <div className="flex items-center gap-2 self-start mb-4">
                <TrendingUp className="h-5 w-5 text-primary" />
                <h2 className="text-xl font-semibold tracking-tight">By Category</h2>
              </div>
              <div className="h-[300px] w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <PieChart>
                    <Pie
                      data={categoryData}
                      cx="50%"
                      cy="50%"
                      innerRadius={60}
                      outerRadius={100}
                      paddingAngle={5}
                      dataKey="value"
                      stroke="none"
                      isAnimationActive={true}
                      animationBegin={100}
                      animationDuration={1200}
                      style={{ outline: 'none' }}
                    >
                      {categoryData.map((entry, index) => (
                        <Cell 
                          key={`cell-${index}`} 
                          fill={COLORS[index % COLORS.length]} 
                          style={{ outline: 'none' }} 
                        />
                      ))}
                    </Pie>
                    <Tooltip content={<CustomTooltip />} />
                    <Legend />
                  </PieChart>
                </ResponsiveContainer>
              </div>
            </div>

            {/* Member Pie Chart */}
            <div className="glass-card rounded-[28px] p-6 flex flex-col items-center">
              <div className="flex items-center gap-2 self-start mb-4">
                <Users className="h-5 w-5 text-primary" />
                <h2 className="text-xl font-semibold tracking-tight">By Member (Who Paid)</h2>
              </div>
              <div className="h-[300px] w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <PieChart>
                    <Pie
                      data={memberData}
                      cx="50%"
                      cy="50%"
                      innerRadius={60}
                      outerRadius={100}
                      paddingAngle={5}
                      dataKey="value"
                      stroke="none"
                      isAnimationActive={true}
                      animationBegin={300}
                      animationDuration={1200}
                      style={{ outline: 'none' }}
                    >
                      {memberData.map((entry, index) => (
                        <Cell 
                          key={`cell-${index}`} 
                          fill={COLORS[(index + 3) % COLORS.length]} 
                          style={{ outline: 'none' }} 
                        />
                      ))}
                    </Pie>
                    <Tooltip content={<CustomTooltip />} />
                    <Legend />
                  </PieChart>
                </ResponsiveContainer>
              </div>
            </div>
          </motion.div>

          {/* Daily Trend Bar Chart */}
          <motion.div 
            initial={{ opacity: 0, y: 30 }}
            whileInView={{ opacity: 1, y: 0 }}
            viewport={{ once: true, margin: "-50px" }}
            transition={{ duration: 0.5, delay: 0.2, ease: "easeOut" }}
            className="hero-plum rounded-[28px] p-6 text-white"
          >
            <div className="flex items-center gap-2 mb-6">
              <Calendar className="h-5 w-5 text-primary" />
              <h2 className="text-xl font-semibold tracking-tight">Daily Spending Trend</h2>
            </div>
            <div className="h-[350px] w-full">
              <ResponsiveContainer width="100%" height="100%">
                <LineChart data={dailyData} margin={{ top: 10, right: 10, left: 0, bottom: 20 }}>
                  <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="var(--border)" />
                  <XAxis 
                    dataKey="date" 
                    axisLine={false} 
                    tickLine={false} 
                    tick={{ fontSize: 12, fill: "var(--muted-foreground)" }} 
                    dy={10} 
                  />
                  <YAxis 
                    axisLine={false} 
                    tickLine={false} 
                    tick={{ fontSize: 12, fill: "var(--muted-foreground)" }}
                    tickFormatter={(val) => `₹${val}`}
                    dx={-10}
                  />
                  <Tooltip content={<CustomTooltip />} />
                  <Line 
                    type="monotone" 
                    dataKey="amount" 
                    stroke="#8b5cf6" 
                    strokeWidth={3}
                    dot={{ fill: "#8b5cf6", strokeWidth: 2, r: 4 }}
                    activeDot={{ r: 6 }} 
                    isAnimationActive={true}
                    animationBegin={500}
                    animationDuration={1500}
                  />
                </LineChart>
              </ResponsiveContainer>
            </div>
          </motion.div>
          
          <motion.div 
            initial={{ opacity: 0, y: 30 }}
            whileInView={{ opacity: 1, y: 0 }}
            viewport={{ once: true, margin: "-50px" }}
            transition={{ duration: 0.5, delay: 0.3, ease: "easeOut" }}
            className="grid gap-6 md:grid-cols-2"
          >
            {/* Income vs Expenses Bar Chart */}
            <div className="glass-card rounded-[28px] p-6">
              <div className="flex items-center gap-2 mb-6">
                <Scale className="h-5 w-5 text-primary" />
                <h2 className="text-xl font-semibold tracking-tight">Income vs Expenses</h2>
              </div>
              <div className="h-[300px] w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={incomeVsExpenseData} margin={{ top: 10, right: 10, left: 0, bottom: 20 }}>
                    <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="var(--border)" />
                    <XAxis 
                      dataKey="name" 
                      axisLine={false} 
                      tickLine={false} 
                      tick={{ fontSize: 12, fill: "var(--muted-foreground)" }} 
                      dy={10} 
                    />
                    <YAxis 
                      axisLine={false} 
                      tickLine={false} 
                      tick={{ fontSize: 12, fill: "var(--muted-foreground)" }}
                      tickFormatter={(val) => `₹${val}`}
                      dx={-10}
                    />
                    <Tooltip content={<CustomTooltip />} cursor={{ fill: 'var(--muted)', opacity: 0.4 }} />
                    <Bar dataKey="amount" radius={[4, 4, 0, 0]} isAnimationActive={true} animationBegin={700} animationDuration={1000}>
                      {incomeVsExpenseData.map((entry, index) => (
                        <Cell key={`cell-${index}`} fill={entry.fill} />
                      ))}
                    </Bar>
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </div>

            {/* Top Tags Bar Chart */}
            <div className="glass-card rounded-[28px] p-6">
              <div className="flex items-center gap-2 mb-6">
                <Tag className="h-5 w-5 text-primary" />
                <h2 className="text-xl font-semibold tracking-tight">Spending by Tags (Top 10)</h2>
              </div>
              <div className="h-[300px] w-full">
                {tagData.length === 0 ? (
                  <div className="h-full flex items-center justify-center text-muted-foreground text-sm flex-col gap-2">
                    <Tag className="h-8 w-8 opacity-20" />
                    No tagged expenses found
                  </div>
                ) : (
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={tagData} layout="vertical" margin={{ top: 10, right: 30, left: 40, bottom: 0 }}>
                      <CartesianGrid strokeDasharray="3 3" horizontal={false} stroke="var(--border)" />
                      <XAxis 
                        type="number"
                        axisLine={false} 
                        tickLine={false} 
                        tick={{ fontSize: 12, fill: "var(--muted-foreground)" }}
                        tickFormatter={(val) => `₹${val}`}
                      />
                      <YAxis 
                        type="category"
                        dataKey="name" 
                        axisLine={false} 
                        tickLine={false} 
                        tick={{ fontSize: 12, fill: "var(--muted-foreground)", fontWeight: 500 }}
                      />
                      <Tooltip content={<CustomTooltip />} cursor={{ fill: 'var(--muted)', opacity: 0.4 }} />
                      <Bar dataKey="value" fill="#6366f1" radius={[0, 4, 4, 0]} barSize={24} isAnimationActive={true} animationBegin={900} animationDuration={1000} />
                    </BarChart>
                  </ResponsiveContainer>
                )}
              </div>
            </div>
          </motion.div>

          {/* 6-Month In vs Out + Clickable Month Table + Net Worth */}
          {sixMonthData.length > 0 && (
            <div className="grid gap-6 lg:grid-cols-3">
              <div className="hero-violet rounded-[28px] p-6 text-white lg:col-span-2 space-y-4">
                <div className="relative z-10 flex items-center justify-between">
                  <div>
                    <h2 className="text-xl font-semibold">6-Month In vs Out</h2>
                    <p className="text-xs text-violet-100/70">Click any month in the table to jump straight to it</p>
                  </div>
                  <span className="rounded-full bg-white/15 px-3 py-1 text-xs font-semibold">
                    {sixMonthData.length} mo
                  </span>
                </div>
                <div className="relative z-10 h-[240px] w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={sixMonthData} margin={{ top: 10, right: 8, left: -12, bottom: 0 }}>
                      <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="rgba(255,255,255,0.1)" />
                      <XAxis dataKey="label" axisLine={false} tickLine={false} tick={{ fontSize: 12, fill: "rgba(255,255,255,0.75)" }} />
                      <YAxis axisLine={false} tickLine={false} tick={{ fontSize: 11, fill: "rgba(255,255,255,0.55)" }} tickFormatter={(v) => `₹${v >= 1000 ? `${(v / 1000).toFixed(0)}k` : v}`} />
                      <Tooltip
                        contentStyle={{
                          backgroundColor: "rgba(18, 14, 42, 0.94)",
                          borderColor: "rgba(255,255,255,0.16)",
                          borderRadius: "12px",
                          color: "#fff",
                          fontSize: "12px",
                        }}
                        formatter={(val: any, name: any) => [formatINR(Number(val || 0)), name]}
                      />
                      <Legend wrapperStyle={{ fontSize: "12px" }} />
                      <Bar dataKey="Income" fill="#34d399" radius={[6, 6, 0, 0]} maxBarSize={26} />
                      <Bar dataKey="Spend" fill="#fda4af" radius={[6, 6, 0, 0]} maxBarSize={26} />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              </div>

              <div className="hero-emerald rounded-[28px] p-6 text-white flex flex-col justify-between gap-4">
                <div className="relative z-10 space-y-2">
                  <span className="text-xs font-semibold uppercase tracking-wider text-emerald-100/75">
                    Own &amp; Owe (Est.)
                  </span>
                  <div className="text-3xl sm:text-4xl font-bold tabular-nums">
                    {netWorthEstimate < 0 ? "-" : ""}
                    {formatINR(Math.abs(netWorthEstimate))}
                  </div>
                  <p className="text-xs text-emerald-100/70">
                    All-time tracked savings minus tracked loan balances
                  </p>
                </div>
                <div className="relative z-10 space-y-2 border-t border-white/15 pt-3 text-sm tabular-nums">
                  <div className="flex justify-between">
                    <span className="text-emerald-100/75">Tracked Savings</span>
                    <span className="font-semibold text-emerald-200">{formatINR(allTimeSaved)}</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-emerald-100/75">Remaining Debts</span>
                    <span className="font-semibold text-rose-200">-{formatINR(Math.round(totalDebtRemaining))}</span>
                  </div>
                </div>
              </div>

              <div className="glass-card rounded-[28px] p-5 lg:col-span-3 space-y-2">
                <div className="flex items-center justify-between px-2 pb-1 text-xs font-semibold uppercase tracking-wider text-white/50">
                  <span>Month</span>
                  <div className="flex gap-8 sm:gap-14">
                    <span>Spending</span>
                    <span>Kept</span>
                  </div>
                </div>
                {[...sixMonthData].reverse().map((row) => {
                  const isActive = row.month === selectedMonth;
                  return (
                    <button
                      key={row.month}
                      type="button"
                      onClick={() => setSelectedMonth(row.month)}
                      className={`w-full flex items-center justify-between px-4 py-3 rounded-2xl text-sm transition-all tabular-nums ${
                        isActive
                          ? "bg-white text-[#0c0e22] font-bold shadow-md"
                          : "bg-white/[0.04] hover:bg-white/[0.09] text-white border border-white/[0.06]"
                      }`}
                    >
                      <span>{format(new Date(`${row.month}-01T00:00:00`), "MMMM yyyy")}</span>
                      <div className="flex gap-8 sm:gap-14">
                        <span className={isActive ? "text-[#0c0e22]/80" : "text-white/75"}>{formatINR(row.Spend)}</span>
                        <span className={row.Kept >= 0 ? (isActive ? "text-emerald-700" : "text-emerald-300") : (isActive ? "text-rose-700" : "text-rose-300")}>
                          {row.Kept >= 0 ? "+" : "-"}{formatINR(Math.abs(row.Kept))}
                        </span>
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>
          )}

        </div>
      )}
    </div>
  );
}
