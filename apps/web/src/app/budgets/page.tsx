"use client";

import { useEffect, useRef, useState } from "react";
import { motion } from "framer-motion";
import { useHousehold } from "@/components/providers/household-provider";
import { HouseholdSwitcher } from "@/components/household/household-switcher";
import { Button } from "@/components/ui/button";
import { PageLoader } from "@/components/ui/page-loader";
import { Wallet, Target, AlertTriangle, Info, Edit2, X, Minus, Plus, ArrowLeftRight } from "lucide-react";
import { useAuthSWR } from "@/hooks/use-auth-swr";
import { getRecentTransactions } from "@/actions/transaction";
import { getEvents } from "@/actions/event";
import { getHouseholdMembers, updateCategoryBudgets, updateHouseholdSettings, updateMemberBudget, clearMemberBudgetIncrease, updateMemberBudgetIncrease } from "@/actions/household";
import { MonthPicker } from "@/components/ui/month-picker";
import { getISTMonthString } from "@/lib/format";
import { toast } from "sonner";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { format } from "date-fns";
import { TransactionDetailsModal } from "@/components/transactions/transaction-details-modal";
import { fetchAuthSession } from "aws-amplify/auth";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";

export default function BudgetsPage() {
  const { activeHousehold, isLoading: isHouseholdLoading, currentUserId, refreshHouseholds } = useHousehold();
  
  // Category Budget State
  const [categoryBudgets, setCategoryBudgets] = useState<Record<string, number>>({});
  const [isEditing, setIsEditing] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [selectedCategory, setSelectedCategory] = useState<string | null>(null);
  const [selectedTransaction, setSelectedTransaction] = useState<any>(null);

  // My Budget State
  const [isEditingMyBudget, setIsEditingMyBudget] = useState(false);
  const [myBudgetInput, setMyBudgetInput] = useState("");
  const [isEditingIncrease, setIsEditingIncrease] = useState(false);
  const [increaseInput, setIncreaseInput] = useState("");
  const [isClearIncreaseDialogOpen, setIsClearIncreaseDialogOpen] = useState(false);
  const [activeTab, setActiveTab] = useState<"variable" | "fixed">("variable");
  const [allocationMode, setAllocationMode] = useState<"individual" | "household">("individual");
  const [moveFromCat, setMoveFromCat] = useState("");
  const [moveToCat, setMoveToCat] = useState("");
  const [moveAmount, setMoveAmount] = useState(0);
  const saveTimerRef = useRef<NodeJS.Timeout | null>(null);

  const persistCategoryBudgetsDebounced = (next: Record<string, number>) => {
    if (saveTimerRef.current) clearTimeout(saveTimerRef.current);
    saveTimerRef.current = setTimeout(async () => {
      if (!activeHousehold?.householdId) return;
      try {
        const session = await fetchAuthSession();
        const token = session.tokens?.idToken?.toString();
        if (!token) return;
        const cleaned: Record<string, number> = {};
        Object.entries(next).forEach(([k, v]) => {
          if (v > 0) cleaned[k] = v;
        });
        await updateCategoryBudgets(token, activeHousehold.householdId, cleaned);
      } catch {
        toast.error("Failed to save budget change");
      }
    }, 450);
  };

  const stepCategoryBudget = (cat: string, delta: number) => {
    setCategoryBudgets((prev) => {
      const current = prev[cat] || 0;
      const nextVal = Math.max(0, current + delta);
      const next = { ...prev, [cat]: nextVal };
      persistCategoryBudgetsDebounced(next);
      return next;
    });
  };

  const handleMoveMoney = async (fromCat: string, toCat: string, amt: number) => {
    if (!fromCat || !toCat || fromCat === toCat || amt <= 0 || !activeHousehold?.householdId) return;
    const fromBudget = categoryBudgets[fromCat] || 0;
    const toBudget = categoryBudgets[toCat] || 0;
    const updated = {
      ...categoryBudgets,
      [fromCat]: Math.max(0, fromBudget - amt),
      [toCat]: toBudget + amt,
    };
    setCategoryBudgets(updated);
    setMoveAmount(0);
    try {
      const session = await fetchAuthSession();
      const token = session.tokens?.idToken?.toString();
      if (!token) return;
      await updateCategoryBudgets(token, activeHousehold.householdId, updated);
      toast.success(`Moved ₹${amt.toLocaleString("en-IN")} from ${fromCat} to ${toCat}`);
    } catch {
      toast.error("Failed to move budget");
    }
  };

  useEffect(() => {
    if (activeHousehold?.monthlyBudget) {
      setMyBudgetInput(activeHousehold.monthlyBudget.toString());
    }
  }, [activeHousehold?.monthlyBudget]);

  const [selectedMonth, setSelectedMonth] = useState<string>(getISTMonthString());

  const { data: transactions = [], isLoading: isTxLoading, mutate: mutateTx } = useAuthSWR(
    getRecentTransactions,
    activeHousehold?.householdId,
    [1000, selectedMonth]
  );

  const { data: mems = [], isLoading: isMemsLoading } = useAuthSWR(
    getHouseholdMembers,
    activeHousehold?.householdId
  );

  const { data: events = [], isLoading: isEventsLoading } = useAuthSWR(getEvents, activeHousehold?.householdId);

  const isLoading = isTxLoading || isMemsLoading || isEventsLoading;

  useEffect(() => {
    // Sync individual category budgets
    if (mems && currentUserId) {
      const me = mems.find((m: any) => m.userId === currentUserId);
      if (me?.categoryBudgets) {
        setCategoryBudgets(prev => JSON.stringify(prev) === JSON.stringify(me.categoryBudgets) ? prev : me.categoryBudgets);
      } else {
        setCategoryBudgets(prev => Object.keys(prev).length === 0 ? prev : {});
      }
    }
  }, [mems, currentUserId]);

  const handleSaveMyBudget = async () => {
    if (!activeHousehold?.householdId || !currentUserId) return;
    setIsSaving(true);
    try {
      const session = await fetchAuthSession();
      const token = session.tokens?.idToken?.toString();
      if (!token) throw new Error("No token");

      const numBudget = parseFloat(myBudgetInput);
      if (isNaN(numBudget) || numBudget < 0) throw new Error("Invalid budget");

      await updateMemberBudget(token, activeHousehold.householdId, numBudget);
      
      toast.success("Base budget updated");
      setIsEditingMyBudget(false);
      refreshHouseholds();
    } catch (err) {
      console.error(err);
      toast.error("Failed to update personal budget");
    } finally {
      setIsSaving(false);
    }
  };

  const handleSaveIncrease = async () => {
    if (!activeHousehold?.householdId || !currentUserId) return;
    setIsSaving(true);
    try {
      const session = await fetchAuthSession();
      const token = session.tokens?.idToken?.toString();
      if (!token) throw new Error("No token");

      const numIncrease = parseFloat(increaseInput);
      if (isNaN(numIncrease) || numIncrease <= 0) throw new Error("Invalid increase");

      await updateMemberBudgetIncrease(token, activeHousehold.householdId, numIncrease, selectedMonth);
      
      toast.success(`Temporary budget increased by ₹${numIncrease} for ${selectedMonth}`);
      setIsEditingIncrease(false);
      setIncreaseInput("");
      refreshHouseholds();
    } catch (err) {
      console.error(err);
      toast.error("Failed to increase budget");
    } finally {
      setIsSaving(false);
    }
  };

  const handleClearOverride = async () => {
    if (!activeHousehold?.householdId) return;
    
    setIsSaving(true);
    try {
      const session = await fetchAuthSession();
      const token = session.tokens?.idToken?.toString();
      if (!token) throw new Error("No token");

      await clearMemberBudgetIncrease(token, activeHousehold.householdId, selectedMonth);
      toast.success(`Cleared temporary budget increase for ${selectedMonth}`);
      refreshHouseholds();
    } catch (err) {
      console.error(err);
      toast.error("Failed to clear temporary budget increase");
    } finally {
      setIsSaving(false);
      setIsClearIncreaseDialogOpen(false);
    }
  };

  const handleSaveBudgets = async () => {
    if (!activeHousehold?.householdId) return;
    setIsSaving(true);
    try {
      const session = await fetchAuthSession();
      const token = session.tokens?.idToken?.toString();
      if (!token) throw new Error("No token");

      // Clean up empty budgets
      const cleaned: Record<string, number> = {};
      Object.entries(categoryBudgets).forEach(([k, v]) => {
        if (v > 0) cleaned[k] = v;
      });

      await updateCategoryBudgets(token, activeHousehold.householdId, cleaned);
      setCategoryBudgets(cleaned);
      setIsEditing(false);
      toast.success("Category budgets saved");
    } catch (err) {
      console.error(err);
      toast.error("Failed to save budgets");
    } finally {
      setIsSaving(false);
    }
  };

  const updateBudget = (cat: string, val: string) => {
    setCategoryBudgets(prev => ({
      ...prev,
      [cat]: parseFloat(val) || 0
    }));
  };

  if (isHouseholdLoading || isLoading) {
    return <PageLoader title="Loading budget data..." />;
  }

  // Calculate actuals based ONLY on the user's individual share of the split, ignoring INCOME transactions
  const expenseTxs = transactions.filter(tx => tx.transactionType !== "INCOME");
  const actualsMap = expenseTxs.reduce((acc, tx) => {
    const cat = tx.category || "Other";
    const myShare = tx.isShared ? (tx.splits?.[currentUserId || ""] || 0) : (tx.paidBy === currentUserId ? tx.amount : 0);
    acc[cat] = (acc[cat] || 0) + myShare;
    return acc;
  }, {} as Record<string, number>);

  const fixedCategories = activeHousehold?.fixedCategories || [];
  const excludedEventSet = new Set(
    events.filter((e: any) => e.excludeFromMonthlyBudget).map((e: any) => e.id)
  );
  const variableExpenseTxs = expenseTxs.filter(
    (tx) => !fixedCategories.includes(tx.category) && !(tx.eventId && excludedEventSet.has(tx.eventId))
  );

  const totalMySpend = variableExpenseTxs.reduce((acc: number, tx) => {
    const myShare = tx.isShared ? (tx.splits?.[currentUserId || ""] || 0) : (tx.paidBy === currentUserId ? tx.amount : 0);
    return acc + myShare;
  }, 0);
  const totalHouseholdSpend = variableExpenseTxs.reduce((a: number, b: any) => a + (b.amount || 0), 0);
  
  const grossTotalHouseholdSpend = expenseTxs.reduce((a: number, b: any) => a + (b.amount || 0), 0);
  const grossTotalMySpend = expenseTxs.reduce((acc: number, tx) => {
    const myShare = tx.isShared ? (tx.splits?.[currentUserId || ""] || 0) : (tx.paidBy === currentUserId ? tx.amount : 0);
    return acc + myShare;
  }, 0);

  const overallBudgetBase = activeHousehold?.overallBudget ?? 0;
  const overallBudgetIncrease = activeHousehold?.overallBudgetIncreases?.[selectedMonth] ?? 0;
  const overallBudgetNum = overallBudgetBase + overallBudgetIncrease;
  const overallProgress = overallBudgetNum > 0 ? (totalHouseholdSpend / overallBudgetNum) * 100 : 0;
  
  const myBudgetBase = activeHousehold?.monthlyBudget ?? 0;
  const myBudgetIncrease = activeHousehold?.budgetIncreases?.[selectedMonth] ?? 0;
  const myBudgetNum = myBudgetBase + myBudgetIncrease;
  const myProgress = myBudgetNum > 0 ? (totalMySpend / myBudgetNum) * 100 : 0;

  // Date and Daily calculations
  const isCurrentMonth = selectedMonth === getISTMonthString();
  const daysInMonth = new Date(Number(selectedMonth.split("-")[0]), Number(selectedMonth.split("-")[1]), 0).getDate();
  const currentDay = isCurrentMonth ? new Date().getDate() : daysInMonth;
  const daysLeft = daysInMonth - currentDay + 1;

  const householdBudgetRemaining = overallBudgetNum - totalHouseholdSpend;
  const householdDailyLimit = (overallBudgetNum > 0 && householdBudgetRemaining > 0 && isCurrentMonth) ? householdBudgetRemaining / daysLeft : 0;

  const myBudgetRemaining = myBudgetNum - totalMySpend;
  const myDailyLimit = (myBudgetNum > 0 && myBudgetRemaining > 0 && isCurrentMonth) ? myBudgetRemaining / daysLeft : 0;

  const formatPercentage = (actual: number, budget: number) => {
    if (budget <= 0) return "0%";
    const pct = (actual / budget) * 100;
    if (pct >= 100) return `${Math.round(pct)}%`;
    if (Math.round(pct) === 100) return "99.9%";
    return `${Math.round(pct)}%`;
  };

  return (
    <div className="space-y-8">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="space-y-1">
          <h1 className="text-3xl font-bold tracking-tight">Budgets</h1>
          <p className="text-muted-foreground">
            Set household limits and track your spending.
          </p>
        </div>
        <div className="flex items-center gap-3">
          <HouseholdSwitcher />
        </div>
      </div>

      <div className="flex justify-end">
        <MonthPicker 
          value={selectedMonth} 
          onChange={(val) => setSelectedMonth(val)}
          className="w-[180px]"
        />
      </div>

      <div className="grid gap-6 md:grid-cols-2">
        {/* Overall Household Budget Card */}
        <div className="hero-cobalt rounded-[28px] p-6 text-white flex flex-col justify-between">
          <div className="relative z-10 space-y-4">
            <div className="space-y-2">
              <div className="flex items-center gap-2">
                <h2 className="text-xl font-semibold tracking-tight">Overall Household Budget</h2>
                <Tooltip>
                  <TooltipTrigger type="button" className="text-muted-foreground hover:text-foreground transition-colors cursor-help">
                    <Info className="h-4 w-4" />
                  </TooltipTrigger>
                  <TooltipContent>
                    <p className="w-[200px] text-sm">This is the combined monthly spending limit for everyone in the household.</p>
                  </TooltipContent>
                </Tooltip>
              </div>
              
              <div className="flex items-baseline gap-2 pt-1">
                <span className="text-3xl md:text-4xl font-bold tracking-tight">₹{overallBudgetNum.toLocaleString()}</span>
                <span className="text-sm md:text-base text-muted-foreground font-medium">total monthly limit</span>
              </div>
              
              <div className="flex flex-wrap items-center gap-x-3 gap-y-2 mt-3 text-sm text-white/80">
                <div className="flex items-center gap-1 bg-white/12 px-2.5 py-1 rounded-full border border-white/15">
                  <span>Base: ₹{overallBudgetBase.toLocaleString()} (derived)</span>
                </div>
                
                {overallBudgetIncrease > 0 && (
                  <>
                    <span className="text-white/60">+</span>
                    <div className="flex flex-col gap-1.5 w-full mt-1">
                      <div className="flex items-center gap-1 w-fit bg-white/15 text-white px-3 py-1 rounded-full border border-white/20">
                        <span className="font-medium">Temp Increase: ₹{overallBudgetIncrease.toLocaleString()}</span>
                      </div>
                      
                      {mems.filter((m: any) => (m.budgetIncreases?.[selectedMonth] || 0) > 0).length > 0 && (
                        <div className="flex flex-col gap-1 mt-1 pl-1">
                          {mems
                            .filter((m: any) => (m.budgetIncreases?.[selectedMonth] || 0) > 0)
                            .map((m: any) => (
                              <div key={m.userId} className="flex items-center gap-2 text-xs text-muted-foreground">
                                <div className="w-1 h-1 rounded-full bg-indigo-500/50"></div>
                                <span className="font-medium">{m.userName?.split(' ')[0] || m.userId}</span>
                                <span>+₹{(m.budgetIncreases?.[selectedMonth] || 0).toLocaleString()}</span>
                              </div>
                            ))}
                        </div>
                      )}
                    </div>
                  </>
                )}
              </div>
            </div>
            
            <div className="space-y-3 pt-4 border-t">
              <div className="flex justify-between items-end mb-2">
                <div>
                  <span className="text-sm font-medium">₹{totalHouseholdSpend.toLocaleString()} spent</span>
                  {fixedCategories.length > 0 && (
                    <div className="text-xs text-muted-foreground mt-0.5">
                      (Total including fixed: ₹{grossTotalHouseholdSpend.toLocaleString()})
                    </div>
                  )}
                </div>
                <span className="text-sm font-medium text-muted-foreground">{formatPercentage(totalHouseholdSpend, overallBudgetNum)}</span>
              </div>
              <div className="space-y-1.5">
                <div className="h-3 w-full overflow-hidden rounded-full bg-muted">
                  <motion.div 
                    initial={{ width: 0 }}
                    animate={{ width: `${Math.min(overallProgress, 100)}%` }}
                    transition={{ duration: 1, ease: "easeOut" }}
                    className={`h-full rounded-full ${overallProgress > 100 ? 'bg-destructive' : overallProgress > 80 ? 'bg-amber-500' : 'bg-primary'}`}
                  />
                </div>
                {overallBudgetNum > 0 && (
                  <div className="text-xs text-muted-foreground">
                    {householdBudgetRemaining < 0 
                      ? <span className="text-destructive font-medium">Over by ₹{Math.abs(householdBudgetRemaining).toLocaleString()}</span>
                      : `₹${householdBudgetRemaining.toLocaleString()} left`
                    }
                    {isCurrentMonth && householdDailyLimit > 0 && ` • ₹${Math.round(householdDailyLimit).toLocaleString()}/day`}
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>

        {/* My Monthly Budget Card */}
        <div className="hero-violet rounded-[28px] p-6 text-white flex flex-col justify-between">
          <div className="relative z-10 space-y-4">
            <div className="space-y-2">
              <div className="flex items-center gap-2">
                <h2 className="text-xl font-semibold tracking-tight">My Monthly Budget</h2>
                <Tooltip>
                  <TooltipTrigger type="button" className="text-muted-foreground hover:text-foreground transition-colors cursor-help">
                  <Info className="h-4 w-4" />
                </TooltipTrigger>
                  <TooltipContent>
                    <p className="w-[200px] text-sm">This is your personal spending limit. It tracks only your share of the household expenses.</p>
                  </TooltipContent>
                </Tooltip>
              </div>
              
              {isEditingMyBudget ? (
                <div className="flex flex-col gap-3 pt-2">
                  <div className="flex items-center gap-3">
                    <div className="relative w-48">
                      <span className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground">₹</span>
                      <input
                        type="number"
                        value={myBudgetInput}
                        onChange={(e) => setMyBudgetInput(e.target.value)}
                        className="flex h-10 w-full rounded-md border border-input bg-background pl-8 pr-3 py-2 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
                      />
                    </div>
                    <Button size="sm" onClick={handleSaveMyBudget} disabled={isSaving}>Save Base</Button>
                    <Button variant="ghost" size="sm" onClick={() => setIsEditingMyBudget(false)}>Cancel</Button>
                  </div>
                </div>
              ) : (
                <div className="flex flex-col pt-1">
                  <div className="flex items-baseline gap-2">
                    <span className="text-3xl md:text-4xl font-bold tracking-tight">₹{myBudgetNum.toLocaleString()}</span>
                    <span className="text-sm md:text-base text-muted-foreground font-medium">total monthly limit</span>
                  </div>
                  
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-2 mt-3 text-sm text-white/80">
                    <div className="flex items-center gap-1 bg-white/12 px-2.5 py-1 rounded-full border border-white/15">
                      <span>Base: ₹{myBudgetBase.toLocaleString()}</span>
                      <Button variant="ghost" size="icon" onClick={() => setIsEditingMyBudget(true)} className="h-6 w-6 ml-1 text-white hover:bg-white/15">
                        <Edit2 className="h-3 w-3" />
                      </Button>
                    </div>
                    
                    <span className="text-white/60">+</span>
                    
                    <div className="flex items-center gap-1 bg-white/15 text-white px-2.5 py-1 rounded-full border border-white/20">
                      <span>Temporary Increase: ₹{myBudgetIncrease.toLocaleString()}</span>
                      {myBudgetIncrease > 0 ? (
                        <div className="flex items-center">
                          <Button variant="ghost" size="icon" onClick={() => { setIncreaseInput(myBudgetIncrease.toString()); setIsEditingIncrease(true); }} disabled={isSaving} className="h-6 w-6 ml-1 hover:bg-background text-indigo-700 dark:text-indigo-300">
                            <Edit2 className="h-3 w-3" />
                          </Button>
                          <Button variant="ghost" size="icon" onClick={() => setIsClearIncreaseDialogOpen(true)} disabled={isSaving} className="h-6 w-6 text-destructive hover:bg-background">
                            <X className="h-3 w-3" />
                          </Button>
                        </div>
                      ) : (
                        <Button variant="ghost" size="sm" onClick={() => { setIncreaseInput(""); setIsEditingIncrease(true); }} className="h-6 text-xs px-2 ml-1 hover:bg-background">
                          Increase
                        </Button>
                      )}
                    </div>
                  </div>

                  {isEditingIncrease && (
                    <div className="flex items-center gap-3 mt-4 p-3 bg-muted/30 rounded-lg border">
                      <div className="relative w-40">
                        <span className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground">₹</span>
                        <input
                          type="number"
                          placeholder="Amount"
                          value={increaseInput}
                          onChange={(e) => setIncreaseInput(e.target.value)}
                          className="flex h-9 w-full rounded-md border border-input bg-background pl-8 pr-3 py-1 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500"
                        />
                      </div>
                      <Button size="sm" className="h-9 bg-indigo-600 hover:bg-indigo-700" onClick={handleSaveIncrease} disabled={isSaving}>
                        {myBudgetIncrease > 0 ? "Save" : "Add"}
                      </Button>
                      <Button variant="ghost" size="sm" className="h-9" onClick={() => setIsEditingIncrease(false)}>Cancel</Button>
                    </div>
                  )}
                </div>
              )}
            </div>
            
            <div className="space-y-3 pt-4 border-t">
              <div className="flex justify-between items-end mb-2">
                <div>
                  <span className="text-sm font-medium">₹{totalMySpend.toLocaleString()} spent</span>
                  {fixedCategories.length > 0 && (
                    <div className="text-xs text-muted-foreground mt-0.5">
                      (Total including fixed: ₹{grossTotalMySpend.toLocaleString()})
                    </div>
                  )}
                </div>
                <span className="text-sm font-medium text-muted-foreground">{formatPercentage(totalMySpend, myBudgetNum)}</span>
              </div>
              <div className="space-y-1.5">
                <div className="h-3 w-full overflow-hidden rounded-full bg-muted">
                  <motion.div 
                    initial={{ width: 0 }}
                    animate={{ width: `${Math.min(myProgress, 100)}%` }}
                    transition={{ duration: 1, ease: "easeOut" }}
                    className={`h-full rounded-full ${myProgress > 100 ? 'bg-destructive' : myProgress > 80 ? 'bg-amber-500' : 'bg-indigo-500'}`}
                  />
                </div>
                {myBudgetNum > 0 && (
                  <div className="text-xs text-muted-foreground">
                    {myBudgetRemaining < 0 
                      ? <span className="text-destructive font-medium">Over by ₹{Math.abs(myBudgetRemaining).toLocaleString()}</span>
                      : `₹${myBudgetRemaining.toLocaleString()} left`
                    }
                    {isCurrentMonth && myDailyLimit > 0 && ` • ₹${Math.round(myDailyLimit).toLocaleString()}/day`}
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Days Remaining Calendar Grid & Move Money */}
      <div className="grid gap-6 md:grid-cols-2">
        <div className="hero-cobalt rounded-[28px] p-6 text-white space-y-4">
          <div className="relative z-10 flex items-center justify-between">
            <div>
              <h3 className="text-lg font-semibold">Month Progress</h3>
              <p className="text-xs text-blue-100/75">
                {daysLeft} day{daysLeft === 1 ? "" : "s"} left of {daysInMonth} • {Math.round((currentDay / daysInMonth) * 100)}% time elapsed
              </p>
            </div>
            <span className="rounded-full bg-white/15 px-3 py-1 text-xs font-semibold tabular-nums">
              Day {currentDay}/{daysInMonth}
            </span>
          </div>
          <div className="relative z-10 grid grid-cols-10 sm:grid-cols-11 gap-1.5">
            {Array.from({ length: daysInMonth }, (_, i) => {
              const dayNum = i + 1;
              const isPast = dayNum < currentDay;
              const isToday = dayNum === currentDay;
              return (
                <div
                  key={dayNum}
                  title={`Day ${dayNum}`}
                  className={`h-6 rounded-md transition-all ${
                    isPast
                      ? "bg-white/20"
                      : isToday
                        ? "bg-lime-300 shadow-[0_0_12px_rgba(190,242,100,0.6)]"
                        : "bg-white/85"
                  }`}
                />
              );
            })}
          </div>
        </div>

        {/* Move Money Between Category Budgets */}
        {(() => {
          const allCats: string[] = activeHousehold?.categories || [];
          const surplusCats = allCats.filter((c) => (categoryBudgets[c] || 0) - (actualsMap[c] || 0) > 0);
          const effectiveFrom = moveFromCat && surplusCats.includes(moveFromCat) ? moveFromCat : (surplusCats[0] || "");
          const effectiveTo = moveToCat && moveToCat !== effectiveFrom ? moveToCat : (allCats.find((c) => c !== effectiveFrom) || "");
          const maxMovable = effectiveFrom ? Math.max(0, Math.floor((categoryBudgets[effectiveFrom] || 0) - (actualsMap[effectiveFrom] || 0))) : 0;
          const clampedMove = Math.min(moveAmount, maxMovable);

          return (
            <div className="hero-emerald rounded-[28px] p-6 text-white space-y-4">
              <div className="relative z-10 flex items-center justify-between">
                <div className="flex items-center gap-2 font-semibold">
                  <ArrowLeftRight className="h-4 w-4 text-emerald-200" />
                  <span>Move Money</span>
                </div>
                <span className="status-lime rounded-full px-3 py-0.5 text-xs font-semibold tabular-nums">
                  ₹{maxMovable.toLocaleString("en-IN")} free
                </span>
              </div>

              {surplusCats.length === 0 ? (
                <p className="relative z-10 text-xs text-emerald-100/75 py-4">
                  Set category budgets below to shift unused funds between buckets.
                </p>
              ) : (
                <div className="relative z-10 space-y-3">
                  <div className="grid grid-cols-2 gap-3">
                    <div className="space-y-1">
                      <label className="text-[11px] text-emerald-100/75">From</label>
                      <select
                        value={effectiveFrom}
                        onChange={(e) => { setMoveFromCat(e.target.value); setMoveAmount(0); }}
                        className="w-full h-9 rounded-xl bg-white/12 border border-white/15 px-2.5 text-sm text-white outline-none"
                      >
                        {surplusCats.map((c) => (
                          <option key={c} value={c} className="bg-[#0f172a] text-white">{c}</option>
                        ))}
                      </select>
                    </div>
                    <div className="space-y-1">
                      <label className="text-[11px] text-emerald-100/75">To</label>
                      <select
                        value={effectiveTo}
                        onChange={(e) => setMoveToCat(e.target.value)}
                        className="w-full h-9 rounded-xl bg-white/12 border border-white/15 px-2.5 text-sm text-white outline-none"
                      >
                        {allCats.filter((c) => c !== effectiveFrom).map((c) => (
                          <option key={c} value={c} className="bg-[#0f172a] text-white">{c}</option>
                        ))}
                      </select>
                    </div>
                  </div>
                  <div className="space-y-1">
                    <div className="flex justify-between text-xs tabular-nums">
                      <span className="text-emerald-100/75">Amount</span>
                      <span className="font-bold">₹{clampedMove.toLocaleString("en-IN")}</span>
                    </div>
                    <input
                      type="range"
                      min={0}
                      max={maxMovable}
                      step={Math.max(100, Math.round(maxMovable / 40 / 100) * 100 || 100)}
                      value={clampedMove}
                      onChange={(e) => setMoveAmount(Number(e.target.value))}
                      className="w-full h-2 rounded-lg bg-white/20 accent-white cursor-pointer"
                    />
                  </div>
                  <Button
                    type="button"
                    size="sm"
                    disabled={clampedMove <= 0 || !effectiveFrom || !effectiveTo}
                    onClick={() => handleMoveMoney(effectiveFrom, effectiveTo, clampedMove)}
                    className="w-full rounded-full bg-white text-[#0b242a] hover:bg-emerald-50 font-semibold"
                  >
                    Move ₹{clampedMove.toLocaleString("en-IN")}
                  </Button>
                </div>
              )}
            </div>
          );
        })()}
      </div>

      {/* 100-Dot Income Allocation Matrix */}
      {(() => {
        const isAllocInd = allocationMode === "individual";
        const scopedIncome = transactions
          .filter((tx) => tx.transactionType === "INCOME")
          .reduce((sum: number, tx: any) => {
            const share = isAllocInd
              ? tx.splits?.[currentUserId || ""] ?? (tx.paidBy === currentUserId ? Number(tx.amount || 0) : 0)
              : Number(tx.amount || 0);
            return sum + Number(share || 0);
          }, 0);
        const scopedFixedSpend = isAllocInd
          ? Math.max(0, grossTotalMySpend - totalMySpend)
          : Math.max(0, grossTotalHouseholdSpend - totalHouseholdSpend);
        const variableCats = (activeHousehold?.categories || []).filter(
          (cat: string) => !fixedCategories.includes(cat)
        );
        const variableBudgetsSum = isAllocInd
          ? variableCats.reduce((sum: number, cat: string) => sum + Number(categoryBudgets[cat] || 0), 0)
          : mems.reduce(
              (mSum: number, m: any) =>
                mSum +
                variableCats.reduce(
                  (cSum: number, cat: string) => cSum + Number(m?.categoryBudgets?.[cat] || 0),
                  0
                ),
              0
            );
        const variableAllocated =
          variableBudgetsSum > 0
            ? variableBudgetsSum
            : isAllocInd
              ? myBudgetNum
              : overallBudgetNum;
        const debtMinimumsSum = (activeHousehold?.metadata?.debts || []).reduce(
          (sum: number, d: any) => sum + Number(d.minimumPayment || 0),
          0
        );
        const totalAllocated = scopedFixedSpend + variableAllocated + debtMinimumsSum;
        const base = scopedIncome > 0 ? scopedIncome : totalAllocated;
        const hasIncome = scopedIncome > 0;
        const freeAmount = hasIncome ? scopedIncome - totalAllocated : 0;
        const isOverAllocated = hasIncome && totalAllocated > scopedIncome;

        const segments = [
          { key: "fixed", label: "Fixed Bills", amount: scopedFixedSpend, color: "#60a5fa" },
          {
            key: "variable",
            label: variableBudgetsSum > 0 ? "Variable Budgets" : "Monthly Budget",
            amount: variableAllocated,
            color: "#a78bfa",
          },
          { key: "debt", label: "Debt Mins", amount: debtMinimumsSum, color: "#fbbf24" },
          ...(hasIncome && freeAmount > 0
            ? [{ key: "free", label: "Free / Savings", amount: freeAmount, color: "#34d399" }]
            : []),
        ].filter((s) => s.amount > 0);

        const dotCounts =
          base > 0
            ? segments.map((s) => ({
                ...s,
                pct: (s.amount / base) * 100,
                dots: Math.floor((s.amount / base) * 100),
              }))
            : [];
        let remainder = 100 - dotCounts.reduce((s, d) => s + d.dots, 0);
        const byFraction = [...dotCounts].sort(
          (a, b) => (b.pct - Math.floor(b.pct)) - (a.pct - Math.floor(a.pct))
        );
        for (let i = 0; i < byFraction.length && remainder > 0; i++) {
          byFraction[i].dots += 1;
          remainder -= 1;
        }
        const dots: Array<{ color: string; label: string }> = [];
        if (base > 0 && isOverAllocated) {
          const allocatedTotal = totalAllocated || 1;
          const overRatio = Math.min(1, (totalAllocated - scopedIncome) / allocatedTotal);
          const overDots = Math.max(1, Math.round(overRatio * 100));
          const okDots = 100 - overDots;
          let remainingOk = okDots;
          segments.forEach((seg, idx) => {
            const count =
              idx === segments.length - 1
                ? remainingOk
                : Math.min(remainingOk, Math.round((seg.amount / allocatedTotal) * okDots));
            for (let i = 0; i < count; i++) {
              dots.push({ color: seg.color, label: seg.label });
            }
            remainingOk -= count;
          });
          while (dots.length < 100) {
            dots.push({ color: "#fb7185", label: "Over-allocated" });
          }
        } else {
          dotCounts.forEach((seg) => {
            for (let i = 0; i < seg.dots; i++) {
              dots.push({ color: seg.color, label: seg.label });
            }
          });
          while (dots.length < 100) {
            dots.push({ color: "rgba(255,255,255,0.12)", label: "Unallocated" });
          }
        }

        if (base <= 0) return null;

        return (
          <div className="glass-card rounded-[28px] p-5 sm:p-6 space-y-5">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <h2 className="text-lg sm:text-xl font-semibold text-white">Income Allocation</h2>
                <p className="text-xs text-white/55 mt-0.5">
                  {hasIncome
                    ? `Every dot = 1% of ${isAllocInd ? "your" : "household"} ₹${Math.round(scopedIncome).toLocaleString("en-IN")} income in ${selectedMonth}`
                    : `No ${isAllocInd ? "personal" : "household"} income logged — showing share of planned commitments`}
                </p>
              </div>
              <div className="flex items-center gap-2 flex-wrap">
                <div className="flex rounded-full border border-white/12 bg-white/[0.05] p-0.5">
                  <button
                    type="button"
                    onClick={() => setAllocationMode("individual")}
                    className={`px-3 py-1 text-[11px] font-semibold rounded-full transition-all ${
                      isAllocInd ? "bg-white text-[#0c0e22]" : "text-white/65 hover:text-white"
                    }`}
                  >
                    My Share
                  </button>
                  <button
                    type="button"
                    onClick={() => setAllocationMode("household")}
                    className={`px-3 py-1 text-[11px] font-semibold rounded-full transition-all ${
                      !isAllocInd ? "bg-white text-[#0c0e22]" : "text-white/65 hover:text-white"
                    }`}
                  >
                    Household
                  </button>
                </div>
                {hasIncome && (
                  <span className={`rounded-full px-3 py-1 text-xs font-semibold tabular-nums ${isOverAllocated ? "status-rose" : "status-lime"}`}>
                    {isOverAllocated
                      ? `Over by ₹${Math.round(Math.abs(freeAmount)).toLocaleString("en-IN")}`
                      : `₹${Math.round(freeAmount).toLocaleString("en-IN")} free`}
                  </span>
                )}
              </div>
            </div>

            <div className="flex flex-col sm:flex-row gap-6 items-start sm:items-center">
              <div className="grid grid-cols-10 gap-1.5 shrink-0">
                {dots.slice(0, 100).map((dot, idx) => (
                  <div
                    key={idx}
                    title={`${dot.label} (1%)`}
                    className="h-3.5 w-3.5 sm:h-4 sm:w-4 rounded-[5px] transition-transform hover:scale-125"
                    style={{ backgroundColor: dot.color }}
                  />
                ))}
              </div>

              <div className="flex-1 grid grid-cols-2 gap-3 w-full">
                {dotCounts.map((seg) => (
                  <div
                    key={seg.key}
                    className="rounded-2xl bg-white/[0.045] border border-white/[0.08] p-3 flex items-center gap-2.5"
                  >
                    <span
                      className="h-3 w-3 rounded-full shrink-0"
                      style={{ backgroundColor: seg.color }}
                    />
                    <div className="min-w-0">
                      <p className="text-[11px] text-white/60 truncate">{seg.label}</p>
                      <p className="text-sm font-bold text-white tabular-nums">
                        {Math.round(seg.pct)}%{" "}
                        <span className="text-[11px] font-normal text-white/50">
                          ₹{Math.round(seg.amount).toLocaleString("en-IN")}
                        </span>
                      </p>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>
        );
      })()}

      {/* Category Budgets Card */}
      <div className="glass-card rounded-[28px] p-6 space-y-6">
        <div className="flex items-center justify-between border-b pb-4">
          <div className="flex items-center gap-2">
            <Target className="h-5 w-5 text-primary" />
            <h2 className="text-xl font-semibold tracking-tight">Your Category Budgets</h2>
            <Tooltip>
              <TooltipTrigger type="button" className="text-muted-foreground hover:text-foreground transition-colors cursor-help">
                <Info className="h-4 w-4" />
              </TooltipTrigger>
              <TooltipContent>
                <p className="w-[200px] text-sm">These limits apply only to your personal share of expenses. They help you track your own spending inside the household.</p>
              </TooltipContent>
            </Tooltip>
          </div>
          {isEditing ? (
            <div className="flex gap-2">
              <Button variant="outline" size="sm" onClick={() => setIsEditing(false)}>Cancel</Button>
              <Button size="sm" onClick={handleSaveBudgets} disabled={isSaving}>
                {isSaving ? "Saving..." : "Save Budgets"}
              </Button>
            </div>
          ) : (
            <Button variant="outline" size="sm" onClick={() => setIsEditing(true)}>
              Edit Budgets
            </Button>
          )}
        </div>

        {isLoading ? (
          <div className="animate-pulse space-y-4">
            {[1, 2, 3].map(i => <div key={i} className="h-16 bg-muted rounded-xl" />)}
          </div>
        ) : (
          <div className="space-y-8">
            {/* Tabs for Variable/Fixed */}
            {(activeHousehold?.fixedCategories || []).length > 0 && (
              <div className="flex bg-muted/50 p-1 rounded-lg w-full max-w-sm mb-6">
                <button
                  onClick={() => setActiveTab("variable")}
                  className={`flex-1 text-sm font-medium py-2 rounded-md transition-colors ${activeTab === "variable" ? "bg-background shadow-sm text-foreground" : "text-muted-foreground hover:text-foreground"}`}
                >
                  Variable Budgets
                </button>
                <button
                  onClick={() => setActiveTab("fixed")}
                  className={`flex-1 text-sm font-medium py-2 rounded-md transition-colors ${activeTab === "fixed" ? "bg-background shadow-sm text-foreground" : "text-muted-foreground hover:text-foreground"}`}
                >
                  Fixed Expenses
                </button>
              </div>
            )}

            {/* Budgets Grid */}
            <div>
              <div className="flex items-end justify-between mb-4">
                <h3 className="text-lg font-medium">
                  {activeTab === "variable" ? "Variable Budgets" : "Fixed Expenses & Debt"}
                </h3>
                <span className="text-sm font-medium text-muted-foreground bg-muted/30 px-2.5 py-1 rounded-md">
                  {activeTab === "variable" 
                    ? `₹${totalMySpend.toLocaleString()} spent` 
                    : `₹${(grossTotalMySpend - totalMySpend).toLocaleString()} spent`}
                </span>
              </div>
              <div className="grid gap-6 md:grid-cols-2">
                {(activeHousehold?.categories || [])
                  .filter(cat => activeTab === "fixed" 
                    ? (activeHousehold?.fixedCategories || []).includes(cat) 
                    : !(activeHousehold?.fixedCategories || []).includes(cat))
                  .map((cat: string) => {
                  const actual = actualsMap[cat] || 0;
                  const budget = categoryBudgets[cat] || 0;
                  const hasBudget = budget > 0;
                  const progress = hasBudget ? (actual / budget) * 100 : 0;
                  const isOver = hasBudget && actual > budget;
                  const isWarning = hasBudget && progress >= 80 && !isOver;

                  if (!hasBudget && !isEditing && actual === 0) return null; // Hide completely empty unbudgeted categories unless editing

                  return (
                    <div 
                      key={cat} 
                      className={`p-4 rounded-xl border bg-card shadow-sm space-y-3 ${!isEditing ? 'cursor-pointer hover:border-primary/50 transition-colors' : ''}`}
                      onClick={() => !isEditing && setSelectedCategory(cat)}
                    >
                      <div className="flex justify-between items-center">
                        <span className="font-medium">{cat}</span>
                        {isEditing ? (
                          <div className="flex items-center gap-2 w-32 relative">
                            <input
                              type="number"
                              className="flex h-8 w-full rounded-md border border-input bg-background px-3 py-1 text-sm focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-primary text-right"
                              placeholder="0"
                              value={categoryBudgets[cat] || ""}
                              onChange={(e) => updateBudget(cat, e.target.value)}
                            />
                          </div>
                        ) : (
                          <div className="flex items-center gap-1.5" onClick={(e) => e.stopPropagation()}>
                            <button
                              type="button"
                              onClick={() => stepCategoryBudget(cat, -500)}
                              title="Decrease budget by ₹500"
                              className="h-7 w-7 rounded-full border border-white/14 bg-white/[0.06] hover:bg-white/[0.14] flex items-center justify-center text-white/80"
                            >
                              <Minus className="h-3.5 w-3.5" />
                            </button>
                            <span className="text-xs sm:text-sm font-semibold text-white/90 tabular-nums min-w-[78px] text-center">
                              {hasBudget ? `₹${budget.toLocaleString("en-IN")}` : "No limit"}
                            </span>
                            <button
                              type="button"
                              onClick={() => stepCategoryBudget(cat, 500)}
                              title="Increase budget by ₹500"
                              className="h-7 w-7 rounded-full border border-white/14 bg-white/[0.06] hover:bg-white/[0.14] flex items-center justify-center text-white/80"
                            >
                              <Plus className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        )}
                      </div>
                      
                      {!isEditing && (
                        <div className="space-y-1">
                          <div className="flex justify-between text-sm">
                            <span className={isOver ? "text-destructive font-medium flex items-center gap-1" : ""}>
                              {isOver && <AlertTriangle className="h-3 w-3" />}
                              ₹{actual.toFixed(2)} spent
                            </span>
                            {hasBudget && (
                              <span className="text-muted-foreground">
                                {formatPercentage(actual, budget)}
                              </span>
                            )}
                          </div>
                          
                          {hasBudget ? (
                            <div className="relative h-2.5 w-full overflow-hidden rounded-full bg-white/[0.1]">
                              <motion.div
                                initial={{ width: 0 }}
                                animate={{ width: `${Math.min(progress, 100)}%` }}
                                transition={{ duration: 0.9, ease: "easeOut" }}
                                className={`h-full rounded-full ${isOver ? 'bg-rose-400' : isWarning ? 'bg-amber-400' : 'bg-emerald-400'}`}
                              />
                              {isCurrentMonth && (
                                <div
                                  title={`${Math.round((currentDay / daysInMonth) * 100)}% of month elapsed`}
                                  className="absolute top-0 bottom-0 w-0.5 bg-white/85"
                                  style={{ left: `${Math.min(100, (currentDay / daysInMonth) * 100)}%` }}
                                />
                              )}
                            </div>
                          ) : (
                            <div className="h-2 w-full rounded-full bg-muted flex items-center justify-center overflow-hidden">
                              <div className="h-full bg-primary/20" style={{ width: '100%' }} />
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
        )}
      </div>

      {/* Category Transactions Modal */}
      {selectedCategory && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-background/80 backdrop-blur-sm p-4 animate-in fade-in duration-200">
          <div className="w-full max-w-2xl bg-card rounded-xl border shadow-lg overflow-hidden flex flex-col max-h-[80vh]">
            <div className="flex items-center justify-between p-4 border-b">
              <h3 className="font-semibold text-lg">{selectedCategory} Expenses ({format(new Date(selectedMonth + "-01T00:00:00"), "MMMM yyyy")})</h3>
              <Button variant="ghost" size="icon" onClick={() => setSelectedCategory(null)} className="h-8 w-8">
                <X className="h-4 w-4" />
              </Button>
            </div>
            <div className="flex-1 overflow-y-auto p-4 space-y-4">
              {transactions.filter(tx => tx.category === selectedCategory).length === 0 ? (
                <p className="text-center text-muted-foreground py-8">No transactions for this category in the selected month.</p>
              ) : (
                transactions.filter(tx => tx.category === selectedCategory).map(tx => (
                  <div 
                    key={tx.SK} 
                    className="flex justify-between items-center p-3 border rounded-lg hover:bg-muted/50 transition-colors cursor-pointer"
                    onClick={() => setSelectedTransaction(tx)}
                  >
                    <div>
                      <p className="font-medium">{tx.description}</p>
                      <p className="text-xs text-muted-foreground">{format(new Date(tx.date || tx.createdAt), "dd MMM yyyy")}</p>
                    </div>
                    <div className="text-right">
                      <p className="font-semibold">₹{tx.amount.toFixed(2)}</p>
                      {(tx.isShared ? (tx.splits?.[currentUserId || ""] || 0) : (tx.paidBy === currentUserId ? tx.amount : 0)) > 0 ? (
                        <p className="text-xs text-muted-foreground">My share: ₹{(tx.isShared ? (tx.splits?.[currentUserId || ""] || 0) : (tx.paidBy === currentUserId ? tx.amount : 0)).toFixed(2)}</p>
                      ) : (
                        <p className="text-xs text-muted-foreground italic">No share</p>
                      )}
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}

      {/* Transaction Details Modal */}
      {selectedTransaction && (
        <TransactionDetailsModal
          isOpen={!!selectedTransaction}
          onClose={() => setSelectedTransaction(null)}
          transaction={selectedTransaction}
          householdId={activeHousehold?.householdId || ""}
          onDelete={() => {
            mutateTx((prev: any[] | undefined) => prev ? prev.filter(t => t.SK !== selectedTransaction.SK) : []);
            setSelectedTransaction(null);
          }}
          onUpdate={(updatedTx) => {
            setSelectedTransaction(updatedTx);
            mutateTx((prev: any[] | undefined) => prev ? prev.map(t => t.id === updatedTx.id ? updatedTx : t) : []);
          }}
        />
      )}

      <AlertDialog open={isClearIncreaseDialogOpen} onOpenChange={setIsClearIncreaseDialogOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Clear Temporary Increase</AlertDialogTitle>
            <AlertDialogDescription>
              Are you sure you want to clear the temporary budget increase for {selectedMonth}?
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={isSaving}>Cancel</AlertDialogCancel>
            <AlertDialogAction onClick={handleClearOverride} disabled={isSaving} className="bg-destructive text-destructive-foreground hover:bg-destructive/90">
              {isSaving ? "Clearing..." : "Clear"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
