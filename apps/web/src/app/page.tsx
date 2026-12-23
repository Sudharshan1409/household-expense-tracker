"use client";

import { useState } from "react";
import { MonthPicker } from "@/components/ui/month-picker";
import { EmptyState } from "@/components/ui/empty-state";
import { Button } from "@/components/ui/button";
import { IndianRupee, Home, User, Clock, Target, Settings as SettingsIcon, UserPlus } from "lucide-react";
import { useAuthSWR } from "@/hooks/use-auth-swr";
import { getRecentTransactions } from "@/actions/transaction";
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
import { format } from "date-fns";
import { toast } from "sonner";

const formatINR = (val: number) => {
  return `₹${val.toLocaleString("en-IN", { maximumFractionDigits: 2, minimumFractionDigits: 0 })}`;
};

const getISTNow = () => {
  const now = new Date();
  now.setHours(now.getHours() + 5);
  now.setMinutes(now.getMinutes() + 30);
  return now;
};

const getISTMonthString = () => {
  const now = getISTNow();
  return `${now.getUTCFullYear()}-${String(now.getUTCMonth() + 1).padStart(2, "0")}`;
};

export default function Dashboard() {
  const { activeHousehold, isLoading: isHouseholdLoading, currentUserId } = useHousehold();
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [scannedData, setScannedData] = useState<ScannedReceiptData | null>(null);
  const [isManageModalOpen, setIsManageModalOpen] = useState(false);
  const [isDailyAvgModalOpen, setIsDailyAvgModalOpen] = useState(false);
  const [selectedTx, setSelectedTx] = useState<any>(null);
  const [viewMode, setViewMode] = useState<"individual" | "household">("individual");
  const [selectedMonth, setSelectedMonth] = useState<string>(getISTMonthString());

  // Calculate previous month string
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

  const isLoadingTx = isTxLoading || isPrevTxLoading;

  const handleTransactionSuccess = () => {
    mutateTx();
    mutatePrevTx();
  };

  if (isHouseholdLoading || isLoadingTx) {
    return <PageLoader title="Loading overview..." />;
  }

  const isIndividual = viewMode === "individual";
  const fixedCategories = activeHousehold?.fixedCategories || [];

  const getExpenseShare = (tx: any) =>
    isIndividual
      ? (tx.isShared ? (tx.splits?.[currentUserId || ""] || 0) : (tx.paidBy === currentUserId ? tx.amount : 0))
      : (tx.amount || 0);

  const getIncomeShare = (tx: any) =>
    isIndividual
      ? (tx.splits?.[currentUserId || ""] ?? (tx.paidBy === currentUserId ? tx.amount : 0))
      : (tx.amount || 0);

  const getTxShare = (tx: any) => (tx.transactionType === "INCOME" ? getIncomeShare(tx) : getExpenseShare(tx));

  // Budgets for the active view
  const myBudgetBase = activeHousehold?.monthlyBudget ?? 0;
  const myBudgetIncrease = activeHousehold?.budgetIncreases?.[selectedMonth] ?? 0;
  const myBudget = myBudgetBase + myBudgetIncrease;

  const overallBudgetBase = activeHousehold?.overallBudget ?? 0;
  const overallBudgetIncrease = activeHousehold?.overallBudgetIncreases?.[selectedMonth] ?? 0;
  const overallBudget = overallBudgetBase + overallBudgetIncrease;

  const activeBudget = isIndividual ? myBudget : overallBudget;

  // Current month metrics strictly scoped to viewMode
  const visibleTransactions = isIndividual
    ? transactions.filter((tx) => getTxShare(tx) > 0)
    : transactions;

  const expenseTxs = transactions.filter((tx) => tx.transactionType !== "INCOME");
  const incomeTxs = transactions.filter((tx) => tx.transactionType === "INCOME");

  const activeSpend = expenseTxs.reduce((sum, tx) => sum + getExpenseShare(tx), 0);
  const activeFixedSpend = expenseTxs
    .filter((tx) => fixedCategories.includes(tx.category))
    .reduce((sum, tx) => sum + getExpenseShare(tx), 0);
  const activeVariableSpend = activeSpend - activeFixedSpend;

  const activeIncome = incomeTxs.reduce((sum, tx) => sum + getIncomeShare(tx), 0);
  const activeNet = activeIncome - activeSpend;

  const budgetRemaining = (activeBudget || 0) - activeVariableSpend;
  const budgetProgress = activeBudget ? Math.min((activeVariableSpend / activeBudget) * 100, 100) : 0;

  // Date and daily calculations (aligned with IST)
  const istNow = getISTNow();
  const daysInMonth = new Date(year, month, 0).getDate();
  const isCurrentMonth = selectedMonth === getISTMonthString();
  const currentDay = isCurrentMonth ? istNow.getUTCDate() : daysInMonth;
  const daysLeft = daysInMonth - currentDay + 1;
  const avgDailySpend = currentDay > 0 ? activeVariableSpend / currentDay : 0;
  const dailySpendLimit = activeBudget && budgetRemaining > 0 && isCurrentMonth ? budgetRemaining / daysLeft : 0;

  // Previous month metrics strictly scoped to viewMode
  const prevExpenseTxs = prevTransactions.filter((tx) => tx.transactionType !== "INCOME");
  const prevActiveSpend = prevExpenseTxs.reduce((sum, tx) => sum + getExpenseShare(tx), 0);
  const spendDiff = prevActiveSpend > 0 ? ((activeSpend - prevActiveSpend) / prevActiveSpend) * 100 : 0;

  // Top 10 Expenses strictly scoped to viewMode
  const topExpenses = expenseTxs
    .map((tx) => ({ tx, displayAmount: getExpenseShare(tx) }))
    .filter((item) => item.displayAmount > 0)
    .sort((a, b) => b.displayAmount - a.displayAmount)
    .slice(0, 10);

  return (
    <div className="space-y-8">
      {/* Header Section */}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="space-y-1">
          <h1 className="text-3xl font-bold tracking-tight">Overview</h1>
          <p className="text-muted-foreground">
            {isIndividual
              ? "Your personal spending and share of expenses."
              : "Here's what's happening across your household."}
          </p>
        </div>
        <div className="flex items-center gap-2">
          {activeHousehold && (
            <>
              {(activeHousehold.role === "OWNER" || activeHousehold.role === "ADMIN") && (
                <Button
                  variant="outline"
                  size="icon"
                  className="h-10 w-10 text-muted-foreground hover:text-primary shrink-0 flex"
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
              <Button
                variant="outline"
                size="icon"
                className="h-10 w-10 text-muted-foreground hover:text-primary shrink-0 flex"
                onClick={() => setIsManageModalOpen(true)}
                title="Manage Household"
              >
                <SettingsIcon className="h-4 w-4" />
              </Button>
            </>
          )}

          <div className="mx-1">
            <HouseholdSwitcher />
          </div>

          <Button
            onClick={() => {
              setScannedData(null);
              setIsModalOpen(true);
            }}
            className="hidden sm:flex ml-2 group relative overflow-hidden"
          >
            <div className="absolute inset-0 bg-white/20 translate-y-full group-hover:translate-y-0 transition-transform duration-300 ease-out" />
            <IndianRupee className="mr-2 h-4 w-4 transition-transform duration-300 group-hover:rotate-12 group-hover:scale-110 relative z-10" />
            <span className="relative z-10">Add Expense</span>
          </Button>
        </div>
      </div>

      {/* View Mode Toggle & Month Picker */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex bg-muted/50 p-1 rounded-lg border">
          <button
            type="button"
            onClick={() => setViewMode("individual")}
            className={`px-3 py-1.5 text-sm font-medium rounded-md transition-all ${
              isIndividual
                ? "bg-background text-foreground shadow-sm"
                : "text-muted-foreground hover:text-foreground"
            }`}
          >
            My Share
          </button>
          <button
            type="button"
            onClick={() => setViewMode("household")}
            className={`px-3 py-1.5 text-sm font-medium rounded-md transition-all ${
              !isIndividual
                ? "bg-background text-foreground shadow-sm"
                : "text-muted-foreground hover:text-foreground"
            }`}
          >
            Household Total
          </button>
        </div>

        <MonthPicker
          value={selectedMonth}
          onChange={(val) => setSelectedMonth(val)}
          className="w-[180px]"
        />
      </div>

      <div className="space-y-4">
        {/* Hero Banner Card */}
        <div className="rounded-2xl border bg-card text-card-foreground shadow-sm overflow-hidden hover:-translate-y-1 hover:shadow-xl transition-all duration-300">
          <div className="p-5 sm:p-6 space-y-4">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <div className="p-2 rounded-lg bg-primary/10 text-primary">
                  {isIndividual ? <User className="h-5 w-5" /> : <Home className="h-5 w-5" />}
                </div>
                <div>
                  <h3 className="text-sm font-medium text-muted-foreground">
                    {isIndividual ? "Your Total Spend" : "Total Household Spend"}
                  </h3>
                </div>
              </div>
              <span className="text-xs font-semibold px-2.5 py-1 rounded-full bg-muted text-muted-foreground">
                {format(new Date(year, month - 1), "MMM yyyy")}
              </span>
            </div>

            <div className="flex flex-col sm:flex-row sm:items-baseline sm:justify-between gap-2">
              <div className="text-3xl sm:text-4xl font-extrabold tracking-tight">
                <AnimatedNumber value={activeSpend} format={formatINR} />
              </div>
              <div className="flex flex-col sm:items-end gap-1 text-xs">
                {prevActiveSpend > 0 ? (
                  <span className={`inline-flex items-center font-semibold ${spendDiff <= 0 ? "text-emerald-500" : "text-destructive"}`}>
                    {spendDiff > 0 ? "+" : "-"}{Math.abs(spendDiff).toFixed(1)}%{" "}
                    <span className="text-muted-foreground font-normal ml-1">vs last month</span>
                  </span>
                ) : (
                  <span className="font-semibold text-muted-foreground">
                    No prior month data
                  </span>
                )}
                {fixedCategories.length > 0 && (
                  <div className="flex items-center gap-3 text-muted-foreground mt-1">
                    <div className="flex items-center gap-1.5">
                      <div className="h-1.5 w-1.5 rounded-full bg-primary/40" />
                      <span>Fixed: {formatINR(activeFixedSpend)}</span>
                    </div>
                    <div className="flex items-center gap-1.5">
                      <div className="h-1.5 w-1.5 rounded-full bg-primary" />
                      <span>Variable: {formatINR(activeVariableSpend)}</span>
                    </div>
                  </div>
                )}
              </div>
            </div>

            <div className="pt-3 border-t border-border/50 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs sm:text-sm">
              {activeIncome > 0 ? (
                <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
                  <div className="flex items-center gap-1.5">
                    <div className="h-2 w-2 rounded-full bg-emerald-500" />
                    <span className="text-muted-foreground">Income:</span>
                    <span className="font-semibold text-emerald-600 dark:text-emerald-400">
                      <AnimatedNumber value={activeIncome} format={formatINR} />
                    </span>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <span className="text-muted-foreground">Net:</span>
                    <span className={`font-semibold ${activeNet >= 0 ? "text-emerald-600 dark:text-emerald-400" : "text-destructive"}`}>
                      {activeNet >= 0 ? "+" : "-"}{formatINR(Math.abs(activeNet))}
                    </span>
                  </div>
                </div>
              ) : (
                <div className="text-muted-foreground">
                  {visibleTransactions.length} transaction{visibleTransactions.length === 1 ? "" : "s"} this month
                </div>
              )}
              {prevActiveSpend > 0 && (
                <div className="flex items-center gap-1 text-xs text-muted-foreground">
                  <span>Last month:</span>
                  <span className="font-medium text-foreground">{formatINR(prevActiveSpend)}</span>
                </div>
              )}
            </div>
          </div>
        </div>

        {/* Compact 2-Column Row */}
        <div className="grid grid-cols-2 gap-3 sm:gap-4">
          <div
            onClick={() => setIsDailyAvgModalOpen(true)}
            className="rounded-xl border bg-card text-card-foreground shadow-sm p-4 flex flex-col justify-between space-y-2 hover:-translate-y-1 hover:shadow-md transition-all duration-300 cursor-pointer"
          >
            <div className="flex items-center justify-between">
              <span className="text-xs sm:text-sm font-medium text-muted-foreground">
                {isIndividual ? "Your Daily Avg" : "Household Daily Avg"}
              </span>
              <Clock className="h-4 w-4 text-muted-foreground shrink-0" />
            </div>
            <div>
              <div className="text-lg sm:text-2xl font-bold">
                <AnimatedNumber value={avgDailySpend} format={formatINR} />
              </div>
              <p className="text-[11px] sm:text-xs text-muted-foreground mt-1">
                Based on {currentDay} day{currentDay === 1 ? "" : "s"}
              </p>
            </div>
          </div>

          <div className="rounded-xl border bg-card text-card-foreground shadow-sm p-4 flex flex-col justify-between space-y-2 hover:-translate-y-1 hover:shadow-md transition-all duration-300">
            <div className="flex items-center justify-between">
              <span className="text-xs sm:text-sm font-medium text-muted-foreground">
                {isIndividual ? "Your Budget Left" : "Household Budget Left"}
              </span>
              <Target className="h-4 w-4 text-muted-foreground shrink-0" />
            </div>
            <div>
              <div className={`text-lg sm:text-2xl font-bold ${activeBudget && budgetRemaining < 0 ? "text-destructive" : ""}`}>
                {activeBudget ? <AnimatedNumber value={budgetRemaining} format={formatINR} /> : "Not set"}
              </div>
              <p className="text-[11px] sm:text-xs text-muted-foreground mt-1 truncate">
                {activeBudget ? (
                  budgetRemaining < 0 ? (
                    <span className="text-destructive font-medium">Over by {formatINR(Math.abs(budgetRemaining))}</span>
                  ) : (
                    <span>
                      {budgetProgress.toFixed(0)}% used
                      {isCurrentMonth && dailySpendLimit > 0 ? ` • ${formatINR(dailySpendLimit)}/day left` : ` of ${formatINR(activeBudget)}`}
                    </span>
                  )
                ) : (
                  "Set in Budgets tab"
                )}
              </p>
            </div>
          </div>
        </div>
      </div>

      <div className="animate-spring-in" style={{ animationDelay: "100ms" }}>
        <PacingChart
          transactions={transactions}
          prevTransactions={prevTransactions}
          budget={myBudget}
          overallBudget={overallBudget}
          currentUserId={currentUserId}
          selectedMonth={selectedMonth}
          fixedCategories={fixedCategories}
          viewMode={viewMode}
        />
      </div>

      <div className="grid gap-6 md:grid-cols-2">
        <div className="space-y-4">
          <h2 className="text-xl font-semibold tracking-tight">
            {isIndividual ? "Your Recent Transactions" : "Recent Transactions"}
          </h2>
          <div className="rounded-xl border bg-card text-card-foreground shadow-sm">
            <div className="p-6">
              {visibleTransactions.length === 0 ? (
                <EmptyState
                  title="No expenses yet"
                  description={
                    isIndividual
                      ? `You don't have any transactions recorded for ${selectedMonth}.`
                      : `No household expenses recorded for ${selectedMonth}.`
                  }
                  action={<Button onClick={() => setIsModalOpen(true)}>Add your first expense</Button>}
                />
              ) : (
                <StaggerContainer className="space-y-4 max-h-[400px] overflow-y-auto pr-2 custom-scrollbar">
                  {visibleTransactions.slice(0, 50).map((tx) => {
                    const displayAmount = getTxShare(tx);
                    const isPartialShare = isIndividual && tx.isShared && Math.abs(displayAmount - tx.amount) > 0.01;
                    return (
                      <StaggerItem
                        key={tx.id}
                        className="flex items-center justify-between border-b pb-4 last:border-0 last:pb-0 hover:bg-muted/30 p-2 -mx-2 rounded-lg cursor-pointer transition-colors"
                        onClick={() => setSelectedTx(tx)}
                      >
                        <div>
                          <p className="font-medium">{tx.description}</p>
                          <p className="text-sm text-muted-foreground">
                            {tx.category} • {format(new Date(tx.date || tx.createdAt), "dd/MM/yyyy")}
                          </p>
                        </div>
                        <div className="font-semibold text-right">
                          <div className={tx.transactionType === "INCOME" ? "text-emerald-600 dark:text-emerald-400" : ""}>
                            {tx.transactionType === "INCOME" ? "+" : ""}₹{displayAmount.toFixed(2)}
                          </div>
                          {isPartialShare && (
                            <div className="text-[11px] font-normal text-muted-foreground">
                              of ₹{tx.amount.toFixed(2)}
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

        <div className="space-y-4">
          <h2 className="text-xl font-semibold tracking-tight">
            {isIndividual ? "Your Top 10 Expenses" : "Top 10 Expenses"}
          </h2>
          <div className="rounded-xl border bg-card text-card-foreground shadow-sm">
            <div className="p-6">
              {topExpenses.length === 0 ? (
                <EmptyState
                  title="No expenses yet"
                  description={
                    isIndividual
                      ? `No personal expenses found for ${selectedMonth}.`
                      : `No high-value expenses found for ${selectedMonth}.`
                  }
                />
              ) : (
                <StaggerContainer className="space-y-4 max-h-[400px] overflow-y-auto pr-2 custom-scrollbar">
                  {topExpenses.map(({ tx, displayAmount }, idx) => {
                    const isPartialShare = isIndividual && tx.isShared && Math.abs(displayAmount - tx.amount) > 0.01;
                    return (
                      <StaggerItem
                        key={tx.id}
                        className="flex items-center justify-between border-b pb-4 last:border-0 last:pb-0 hover:bg-muted/30 p-2 -mx-2 rounded-lg cursor-pointer transition-colors"
                        onClick={() => setSelectedTx(tx)}
                      >
                        <div className="flex items-center gap-3">
                          <div className="flex items-center justify-center h-8 w-8 rounded-full bg-muted text-muted-foreground font-semibold text-sm">
                            #{idx + 1}
                          </div>
                          <div>
                            <p className="font-medium">{tx.description}</p>
                            <p className="text-sm text-muted-foreground">
                              {tx.category}
                            </p>
                          </div>
                        </div>
                        <div className="font-semibold text-right">
                          <div>₹{displayAmount.toFixed(2)}</div>
                          {isPartialShare && (
                            <div className="text-[11px] font-normal text-muted-foreground">
                              of ₹{tx.amount.toFixed(2)}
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
      </div>

      {activeHousehold?.householdId && (
        <>
          <AddExpenseModal
            isOpen={isModalOpen}
            onClose={() => {
              setIsModalOpen(false);
              setScannedData(null);
            }}
            householdId={activeHousehold.householdId}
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
              mutateTx((prev: any[] | undefined) => prev ? prev.map((t) => (t.id === updatedTx.id ? updatedTx : t)) : []);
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

          {/* Mobile FAB for Add Expense */}
          <div className="md:hidden fixed bottom-20 right-4 z-40 flex flex-col gap-3 items-end">
            <button
              onClick={() => {
                setScannedData(null);
                setIsModalOpen(true);
              }}
              className="group flex items-center justify-center gap-2 rounded-2xl bg-primary px-5 py-3.5 font-bold text-primary-foreground shadow-[0_0_20px_rgba(var(--primary),0.4)] hover:shadow-[0_0_30px_rgba(var(--primary),0.6)] active:scale-95 transition-all duration-300 relative overflow-hidden"
            >
              <div className="absolute inset-0 bg-white/20 translate-y-full group-hover:translate-y-0 transition-transform duration-300 ease-out" />
              <div className="absolute inset-0 animate-ping opacity-20 bg-white rounded-2xl" />
              <IndianRupee className="h-5 w-5 transition-transform duration-300 group-hover:rotate-12 group-hover:scale-110 relative z-10" />
              <span className="relative z-10">Add Expense</span>
            </button>
          </div>
        </>
      )}
    </div>
  );
}
