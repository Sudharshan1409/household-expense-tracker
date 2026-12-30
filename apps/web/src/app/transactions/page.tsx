"use client";

import { useEffect, useState } from "react";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { MonthPicker } from "@/components/ui/month-picker";
import { EmptyState } from "@/components/ui/empty-state";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogTrigger, DialogFooter } from "@/components/ui/dialog";
import { Badge } from "@/components/ui/badge";
import { PageLoader } from "@/components/ui/page-loader";
import { Plus } from "lucide-react";
import { fetchAuthSession } from "aws-amplify/auth";
import { Search, Filter } from "lucide-react";
import { useHousehold } from "@/components/providers/household-provider";
import { HouseholdSwitcher } from "@/components/household/household-switcher";
import { useAuthSWR } from "@/hooks/use-auth-swr";
import { getRecentTransactions, deleteTransaction, updateTransactionTags, updateTransactionEventLink, getTransactionsFromDate } from "@/actions/transaction";
import { getHouseholdMembers, addHouseholdTag } from "@/actions/household";
import { getEvents } from "@/actions/event";
import { AddExpenseModal, ScannedReceiptData } from "@/components/transactions/add-expense-modal";
import { TransactionDetailsModal } from "@/components/transactions/transaction-details-modal";
import { getCategoryStyle } from "@/lib/category-style";
import { getISTMonthString, formatINRPrecise, escapeCSVField } from "@/lib/format";
import { format } from "date-fns";
import { toast } from "sonner";
import { ChevronLeft, ChevronRight, Trash2, Tag, X, Download, CalendarRange } from "lucide-react";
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

export default function TransactionsPage() {
  const { activeHousehold, isLoading: isHouseholdLoading, currentUserId } = useHousehold();
  const [isAddModalOpen, setIsAddModalOpen] = useState(false);
  const [scannedData, setScannedData] = useState<ScannedReceiptData | null>(null);
  const [selectedTx, setSelectedTx] = useState<any>(null);

  const [searchTerm, setSearchTerm] = useState("");
  const [filterCategory, setFilterCategory] = useState("ALL");
  const [filterMember, setFilterMember] = useState("ALL");
  const [filterTag, setFilterTag] = useState("ALL");
  const [filterEvent, setFilterEvent] = useState("ALL");

  // Default to current month in IST
  const [selectedMonth, setSelectedMonth] = useState<string>(getISTMonthString());

  const { data: transactions = [], isLoading: isTxLoading, mutate: mutateTx } = useAuthSWR(
    getRecentTransactions,
    activeHousehold?.householdId,
    [1000, selectedMonth]
  );

  const { data: members = [], isLoading: isMembersLoading } = useAuthSWR(
    getHouseholdMembers,
    activeHousehold?.householdId
  );

  const { data: events = [] } = useAuthSWR(getEvents, activeHousehold?.householdId);

  const isLoadingTx = isTxLoading || isMembersLoading;

  const [isFilterModalOpen, setIsFilterModalOpen] = useState(false);
  const [tempCategory, setTempCategory] = useState("ALL");
  const [tempMember, setTempMember] = useState("ALL");
  const [tempTag, setTempTag] = useState("ALL");
  const [tempEvent, setTempEvent] = useState("ALL");
  const [tagSearchTerm, setTagSearchTerm] = useState("");
  const [tempMonth, setTempMonth] = useState<string>(getISTMonthString());

  const applyFilters = () => {
    const monthChanged = tempMonth !== selectedMonth;
    setFilterCategory(tempCategory);
    setFilterMember(tempMember);
    setFilterTag(tempTag);
    setFilterEvent(tempEvent);
    if (monthChanged) {
      setSelectedMonth(tempMonth);
    }
    setCurrentPage(1);
    setIsFilterModalOpen(false);
  };

  const clearFilters = () => {
    setFilterCategory("ALL");
    setFilterMember("ALL");
    setFilterTag("ALL");
    setFilterEvent("ALL");
    const m = getISTMonthString();
    setSelectedMonth(m);
    
    setTempCategory("ALL");
    setTempMember("ALL");
    setTempTag("ALL");
    setTempEvent("ALL");
    setTempMonth(m);
    setCurrentPage(1);
  };

  const activeFilterCount = (filterCategory !== "ALL" ? 1 : 0) + 
                            (filterMember !== "ALL" ? 1 : 0) + 
                            (filterTag !== "ALL" ? 1 : 0) + 
                            (filterEvent !== "ALL" ? 1 : 0) +
                            (selectedMonth !== getISTMonthString() ? 1 : 0);

  // Pagination & Selection
  const [currentPage, setCurrentPage] = useState(1);
  const ITEMS_PER_PAGE = 30;
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [isBulkTagModalOpen, setIsBulkTagModalOpen] = useState(false);
  const [isBulkEventModalOpen, setIsBulkEventModalOpen] = useState(false);
  const [bulkEventId, setBulkEventId] = useState<string>("NONE");
  const [isBulkDeleteAlertOpen, setIsBulkDeleteAlertOpen] = useState(false);
  const [bulkTagInput, setBulkTagInput] = useState("");
  const [isBulkUpdating, setIsBulkUpdating] = useState(false);
  const [isExportingAll, setIsExportingAll] = useState(false);

  const handleExportAllCSV = async () => {
    if (!activeHousehold?.householdId) return;
    setIsExportingAll(true);
    try {
      const session = await fetchAuthSession();
      const token = session.tokens?.idToken?.toString();
      if (!token) return;
      const allTxs = await getTransactionsFromDate(token, activeHousehold.householdId, "2000-01-01");
      if (allTxs.length === 0) {
        toast("No transactions to export");
        return;
      }
      const headers = ["Date", "Description", "Category", "Amount", "Paid By", "Type", "Tags"];
      const csv = [
        headers.join(","),
        ...allTxs.map((t: any) =>
          [
            escapeCSVField(format(new Date(t.date || t.createdAt), "yyyy-MM-dd")),
            escapeCSVField(t.description),
            escapeCSVField(t.category),
            Number(t.amount || 0),
            escapeCSVField(members.find((m: any) => m.userId === t.paidBy)?.userName || "Unknown"),
            escapeCSVField(t.transactionType || "EXPENSE"),
            escapeCSVField((t.tags || []).join("; ")),
          ].join(",")
        ),
      ].join("\n");
      const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
      const link = document.createElement("a");
      link.href = URL.createObjectURL(blob);
      link.download = `all_transactions_${getISTMonthString()}.csv`;
      link.click();
      toast.success(`Exported ${allTxs.length} transactions`);
    } catch {
      toast.error("Failed to export transactions");
    } finally {
      setIsExportingAll(false);
    }
  };

  // We no longer need loadTransactions since SWR handles revalidation,
  // but we keep the reference for onUpdate/onDelete success callbacks
  const loadTransactions = () => {
    setSelectedIds(new Set());
    mutateTx();
  };

  useEffect(() => {
    // When month changes, just reset selection
    setSelectedIds(new Set());
    
    // Check if we should open the modal from URL params
    if (typeof window !== "undefined") {
      const params = new URLSearchParams(window.location.search);
      if (params.get("new") === "true") {
        setIsAddModalOpen(true);
        // Optional: remove it from URL so it doesn't re-trigger on refresh
        window.history.replaceState({}, document.title, window.location.pathname);
      }
    }
  }, [activeHousehold?.householdId, selectedMonth]);

  const getMemberName = (id: string) => {
    if (id === currentUserId) return "you";
    const m = members.find(m => m.userId === id);
    return m?.userName || "someone else";
  };

  const filteredTransactions = transactions.filter(tx => {
    const q = searchTerm.trim().toLowerCase();
    const matchesSearch =
      !q ||
      tx.description?.toLowerCase().includes(q) ||
      tx.category?.toLowerCase().includes(q) ||
      String(tx.amount ?? "").includes(q) ||
      (Array.isArray(tx.tags) && tx.tags.some((t: string) => t.toLowerCase().includes(q.replace(/^#/, ""))));
    const matchesCategory = filterCategory === "ALL" || tx.category === filterCategory;
    const matchesMember = filterMember === "ALL" || tx.paidBy === filterMember;
    const matchesTag = filterTag === "ALL" || (tx.tags && tx.tags.includes(filterTag));
    const matchesEvent =
      filterEvent === "ALL" ||
      (filterEvent === "NONE" ? !tx.eventId : tx.eventId === filterEvent);
    return matchesSearch && matchesCategory && matchesMember && matchesTag && matchesEvent;
  });

  const totalPages = Math.ceil(filteredTransactions.length / ITEMS_PER_PAGE);

  const availableTags: string[] = activeHousehold?.metadata?.tags || [];
  const filteredAvailableTags = availableTags.filter(tag => 
    tag.toLowerCase().includes(tagSearchTerm.toLowerCase())
  );

  const paginatedTransactions = filteredTransactions.slice((currentPage - 1) * ITEMS_PER_PAGE, currentPage * ITEMS_PER_PAGE);

  const handleSelectAll = () => {
    const isAllSelected = paginatedTransactions.length > 0 && paginatedTransactions.every(tx => selectedIds.has(tx.id));
    if (isAllSelected) {
      // Deselect current page items
      const newSet = new Set(selectedIds);
      paginatedTransactions.forEach(tx => newSet.delete(tx.id));
      setSelectedIds(newSet);
    } else {
      // Select current page items
      const newSet = new Set(selectedIds);
      paginatedTransactions.forEach(tx => newSet.add(tx.id));
      setSelectedIds(newSet);
    }
  };

  const toggleSelection = (id: string, e: React.MouseEvent) => {
    e.stopPropagation();
    const newSet = new Set(selectedIds);
    if (newSet.has(id)) newSet.delete(id);
    else newSet.add(id);
    setSelectedIds(newSet);
  };

  const confirmBulkDelete = async () => {
    if (!activeHousehold?.householdId || selectedIds.size === 0) return;
    
    setIsBulkUpdating(true);
    try {
      const session = await fetchAuthSession();
      const token = session.tokens?.idToken?.toString();
      if (!token) return;

      const promises = Array.from(selectedIds).map(async (id) => {
        const tx = transactions.find(t => t.id === id);
        if (tx) await deleteTransaction(token, activeHousehold.householdId, tx.SK);
      });
      await Promise.all(promises);
      toast(`Successfully deleted ${selectedIds.size} transactions`);
      setSelectedIds(new Set());
      await loadTransactions();
    } catch (e) {
      toast("Failed to delete some transactions");
    } finally {
      setIsBulkUpdating(false);
      setIsBulkDeleteAlertOpen(false);
    }
  };

  const handleBulkAddTags = async () => {
    if (!activeHousehold?.householdId || selectedIds.size === 0 || !bulkTagInput.trim()) return;
    
    setIsBulkUpdating(true);
    try {
      const session = await fetchAuthSession();
      const token = session.tokens?.idToken?.toString();
      if (!token) return;

      const newTags = bulkTagInput.split(",")
        .map(t => t.trim())
        .filter(Boolean)
        .map(t => t.startsWith('#') ? t.substring(1) : t);

      const existingHouseholdTags = activeHousehold.metadata?.tags || [];
      const tagsToAddToHousehold = newTags.filter(t => !existingHouseholdTags.includes(t));
      
      for (const tag of tagsToAddToHousehold) {
        await addHouseholdTag(token, activeHousehold.householdId, tag);
      }

      const promises = Array.from(selectedIds).map(async (id) => {
        const tx = transactions.find(t => t.id === id);
        if (tx) {
          const existingTags = tx.tags || [];
          const mergedTags = Array.from(new Set([...existingTags, ...newTags]));
          await updateTransactionTags(token, activeHousehold.householdId, tx.SK, mergedTags);
        }
      });
      await Promise.all(promises);
      toast(`Successfully added tags to ${selectedIds.size} transactions`);
      setIsBulkTagModalOpen(false);
      setBulkTagInput("");
      await loadTransactions();
    } catch (e) {
      toast("Failed to add tags");
    } finally {
      setIsBulkUpdating(false);
    }
  };

  const handleBulkAssignEvent = async () => {
    if (!activeHousehold?.householdId || selectedIds.size === 0) return;

    setIsBulkUpdating(true);
    try {
      const session = await fetchAuthSession();
      const token = session.tokens?.idToken?.toString();
      if (!token) return;

      const targetEventId = bulkEventId === "NONE" ? undefined : bulkEventId;
      const promises = Array.from(selectedIds).map(async (id) => {
        const tx = transactions.find((t) => t.id === id);
        if (tx) {
          await updateTransactionEventLink(token, activeHousehold.householdId, tx.SK, targetEventId);
        }
      });
      await Promise.all(promises);
      const evName = targetEventId
        ? events.find((e: any) => e.id === targetEventId)?.name || "event"
        : null;
      toast.success(
        evName
          ? `Assigned ${selectedIds.size} transaction${selectedIds.size === 1 ? "" : "s"} to "${evName}"`
          : `Removed event from ${selectedIds.size} transaction${selectedIds.size === 1 ? "" : "s"}`
      );
      setIsBulkEventModalOpen(false);
      await loadTransactions();
    } catch {
      toast.error("Failed to update events");
    } finally {
      setIsBulkUpdating(false);
    }
  };

  if (isHouseholdLoading) {
    return <PageLoader title="Loading your household..." />;
  }

  return (
    <div className="space-y-8">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="space-y-1">
          <h1 className="text-3xl font-bold tracking-tight">Transactions</h1>
          <p className="text-muted-foreground">
            View and manage your household expenses.
          </p>
        </div>
        <div className="flex items-center gap-3">
          <Button
            variant="outline"
            size="sm"
            onClick={handleExportAllCSV}
            disabled={isExportingAll}
            className="rounded-full border-white/14 bg-white/[0.06] text-white hover:bg-white/12 h-9"
            title="Export all-time transactions as CSV"
          >
            <Download className="h-4 w-4 sm:mr-1.5" />
            <span className="hidden sm:inline">{isExportingAll ? "Exporting..." : "Export All"}</span>
          </Button>
          <HouseholdSwitcher />

          <Button
            className="hidden sm:flex"
            onClick={() => {
              setScannedData(null);
              setIsAddModalOpen(true);
            }}
          >
            <Plus className="mr-2 h-4 w-4" />
            Add Expense
          </Button>
        </div>
      </div>

      <div className="flex flex-col sm:flex-row gap-3 items-center">
        <div className="relative flex-1 w-full">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
          <input
            placeholder="Search transactions..."
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            className="flex h-10 w-full rounded-md border border-input bg-background pl-9 pr-3 py-2 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2"
          />
        </div>
        
        <Dialog open={isFilterModalOpen} onOpenChange={(open) => {
          setIsFilterModalOpen(open);
          if (open) {
            setTempCategory(filterCategory);
            setTempMember(filterMember);
            setTempTag(filterTag);
            setTempEvent(filterEvent);
            setTempMonth(selectedMonth);
            setTagSearchTerm("");
          }
        }}>
          <Button variant="outline" className="h-10 w-full sm:w-auto" onClick={() => setIsFilterModalOpen(true)}>
            <Filter className="mr-2 h-4 w-4" />
            Filters
            {activeFilterCount > 0 && (
              <Badge variant="secondary" className="ml-2 px-1 rounded-sm text-xs">
                {activeFilterCount}
              </Badge>
            )}
          </Button>
          <DialogContent className="sm:max-w-[425px]">
            <DialogHeader>
              <DialogTitle>Filter Transactions</DialogTitle>
            </DialogHeader>
            <div className="grid gap-4 py-4">
              <div className="grid gap-2">
                <span className="text-sm font-medium">Month</span>
                <MonthPicker 
                  value={tempMonth} 
                  onChange={(val) => setTempMonth(val)}
                  className="w-full"
                />
              </div>

              <div className="grid gap-2">
                <span className="text-sm font-medium">Category</span>
                <Select value={tempCategory} onValueChange={(val) => setTempCategory(val as string)}>
                  <SelectTrigger className="w-full">
                    <SelectValue placeholder="All Categories">
                      {tempCategory === "ALL" ? "All Categories" : tempCategory}
                    </SelectValue>
                  </SelectTrigger>
                  <SelectContent alignItemWithTrigger={false}>
                    <SelectItem value="ALL">All Categories</SelectItem>
                    {activeHousehold?.categories?.map((c: string) => (
                      <SelectItem key={c} value={c}>{c}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>

              <div className="grid gap-2">
                <span className="text-sm font-medium">Paid By</span>
                <Select value={tempMember} onValueChange={(val) => setTempMember(val as string)}>
                  <SelectTrigger className="w-full">
                    <SelectValue placeholder="All Members">
                      {tempMember === "ALL" ? "All Members" : (members.find(m => m.userId === tempMember)?.userName || tempMember)}
                    </SelectValue>
                  </SelectTrigger>
                  <SelectContent alignItemWithTrigger={false}>
                    <SelectItem value="ALL">All Members</SelectItem>
                    {members.map(m => (
                      <SelectItem key={m.userId} value={m.userId}>{m.userName}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>

              <div className="grid gap-2">
                <span className="text-sm font-medium">Tag</span>
                <Select value={tempTag} onValueChange={(val) => setTempTag(val as string)}>
                  <SelectTrigger className="w-full">
                    <SelectValue placeholder="All Tags">
                      {tempTag === "ALL" ? "All Tags" : `#${tempTag}`}
                    </SelectValue>
                  </SelectTrigger>
                  <SelectContent alignItemWithTrigger={false}>
                    <div className="p-2 pb-1 sticky top-0 bg-popover z-10">
                      <div className="relative">
                        <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
                        <input 
                          type="text" 
                          placeholder="Search tags..." 
                          value={tagSearchTerm}
                          onChange={(e) => setTagSearchTerm(e.target.value)}
                          onKeyDown={(e) => e.stopPropagation()}
                          className="flex h-9 w-full rounded-md border border-input bg-transparent pl-9 pr-3 py-1 text-sm shadow-sm transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
                        />
                      </div>
                    </div>
                    <div className="max-h-[200px] overflow-y-auto">
                      <SelectItem value="ALL">All Tags</SelectItem>
                      {filteredAvailableTags.length === 0 && (
                        <div className="px-2 py-4 text-center text-xs text-muted-foreground">No tags found.</div>
                      )}
                      {filteredAvailableTags.map((t: string) => (
                        <SelectItem key={t} value={t}>#{t}</SelectItem>
                      ))}
                    </div>
                  </SelectContent>
                </Select>
              </div>
              <div className="grid gap-2">
                <span className="text-sm font-medium">Event</span>
                <Select value={tempEvent} onValueChange={(val) => setTempEvent(val as string)}>
                  <SelectTrigger className="w-full">
                    <SelectValue placeholder="All Events">
                      {tempEvent === "ALL"
                        ? "All Events"
                        : tempEvent === "NONE"
                          ? "No Event"
                          : (() => {
                              const ev = events.find((e: any) => e.id === tempEvent);
                              return ev ? `${ev.emoji || "🎉"} ${ev.name}` : "All Events";
                            })()}
                    </SelectValue>
                  </SelectTrigger>
                  <SelectContent alignItemWithTrigger={false}>
                    <SelectItem value="ALL">All Events</SelectItem>
                    <SelectItem value="NONE">No Event</SelectItem>
                    {events.map((ev: any) => (
                      <SelectItem key={ev.id} value={ev.id}>
                        {ev.emoji || "🎉"} {ev.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </div>
            <DialogFooter className="flex flex-col sm:flex-row sm:justify-between sm:space-x-2 gap-2 mt-4">
              <Button type="button" variant="ghost" onClick={() => {
                setTempCategory("ALL");
                setTempMember("ALL");
                setTempTag("ALL");
                setTempEvent("ALL");
                setTempMonth(getISTMonthString());
              }}>
                Reset defaults
              </Button>
              <Button type="button" onClick={applyFilters}>Apply Filters</Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      </div>

      {activeFilterCount > 0 && (
        <div className="flex items-center gap-2 flex-wrap animate-in fade-in slide-in-from-top-1 duration-200">
          <span className="text-sm font-medium text-muted-foreground mr-1">Filters applied:</span>
          {filterCategory !== "ALL" && (
            <Badge variant="secondary" className="flex items-center gap-1.5 px-2 py-0.5 rounded-md font-normal">
              {filterCategory}
              <button onClick={() => { setFilterCategory("ALL"); setCurrentPage(1); }} className="hover:bg-muted rounded-full p-0.5">
                <X className="h-3 w-3" />
              </button>
            </Badge>
          )}
          {filterMember !== "ALL" && (
            <Badge variant="secondary" className="flex items-center gap-1.5 px-2 py-0.5 rounded-md font-normal">
              {members.find(m => m.userId === filterMember)?.userName || "Member"}
              <button onClick={() => { setFilterMember("ALL"); setCurrentPage(1); }} className="hover:bg-muted rounded-full p-0.5">
                <X className="h-3 w-3" />
              </button>
            </Badge>
          )}
          {filterTag !== "ALL" && (
            <Badge variant="secondary" className="flex items-center gap-1.5 px-2 py-0.5 rounded-md font-normal">
              #{filterTag}
              <button onClick={() => { setFilterTag("ALL"); setCurrentPage(1); }} className="hover:bg-muted rounded-full p-0.5">
                <X className="h-3 w-3" />
              </button>
            </Badge>
          )}
          {filterEvent !== "ALL" && (
            <Badge variant="secondary" className="flex items-center gap-1.5 px-2 py-0.5 rounded-md font-normal">
              {filterEvent === "NONE"
                ? "No Event"
                : (() => {
                    const ev = events.find((e: any) => e.id === filterEvent);
                    return ev ? `${ev.emoji || "🎉"} ${ev.name}` : "Event";
                  })()}
              <button onClick={() => { setFilterEvent("ALL"); setCurrentPage(1); }} className="hover:bg-muted rounded-full p-0.5">
                <X className="h-3 w-3" />
              </button>
            </Badge>
          )}
          {selectedMonth !== getISTMonthString() && (
            <Badge variant="secondary" className="flex items-center gap-1.5 px-2 py-0.5 rounded-md font-normal">
              {(() => {
                const [y, m] = selectedMonth.split('-');
                const d = new Date(parseInt(y), parseInt(m) - 1);
                return d.toLocaleDateString('default', { month: 'short', year: 'numeric' });
              })()}
              <button onClick={() => { setSelectedMonth(getISTMonthString()); setCurrentPage(1); }} className="hover:bg-muted rounded-full p-0.5">
                <X className="h-3 w-3" />
              </button>
            </Badge>
          )}
          <Button variant="ghost" size="sm" onClick={clearFilters} className="h-6 px-2 text-xs hover:bg-destructive/10 hover:text-destructive">
            Clear all
          </Button>
        </div>
      )}

      {selectedIds.size > 0 && (
        <div className="bg-primary/10 border border-primary/20 rounded-xl p-3 flex flex-col sm:flex-row items-center justify-between gap-4 animate-in slide-in-from-top-2">
          <div className="flex items-center gap-2 text-primary font-medium">
            <span className="flex h-6 w-6 items-center justify-center rounded-full bg-primary text-primary-foreground text-xs">{selectedIds.size}</span>
            <span>transactions selected</span>
          </div>
          <div className="flex items-center gap-2 w-full sm:w-auto flex-wrap">
            <Button
              variant="secondary"
              size="sm"
              onClick={() => {
                setBulkEventId(events[0]?.id || "NONE");
                setIsBulkEventModalOpen(true);
              }}
              disabled={isBulkUpdating}
              className="flex-1 sm:flex-none"
            >
              <CalendarRange className="w-4 h-4 mr-2" /> Event
            </Button>
            <Button variant="secondary" size="sm" onClick={() => setIsBulkTagModalOpen(true)} disabled={isBulkUpdating} className="flex-1 sm:flex-none">
              <Tag className="w-4 h-4 mr-2" /> Tag
            </Button>
            <Button variant="destructive" size="sm" onClick={() => setIsBulkDeleteAlertOpen(true)} disabled={isBulkUpdating} className="flex-1 sm:flex-none">
              <Trash2 className="w-4 h-4 mr-2" /> Delete
            </Button>
            <Button variant="ghost" size="sm" onClick={() => setSelectedIds(new Set())} disabled={isBulkUpdating} className="px-2">
              <X className="w-4 h-4" />
            </Button>
          </div>
        </div>
      )}

      {isLoadingTx ? (
        <PageLoader title="Loading transactions..." />
      ) : transactions.length === 0 ? (
        <EmptyState
          title="No transactions found"
          description={`Try adjusting your filters or add a new expense for ${selectedMonth}.`}
          action={
            <Button variant="outline" className="mt-4" onClick={() => setIsAddModalOpen(true)}>
              <Plus className="mr-2 h-4 w-4" />
              Add Expense
            </Button>
          }
        />
      ) : (
        <div className="glass-card rounded-[28px] overflow-hidden">
          <div className="bg-white/[0.04] p-4 border-b border-white/10 flex items-center justify-between text-sm font-medium text-white">
            <div className="flex items-center gap-3">
              <input
                type="checkbox"
                className="w-4 h-4 rounded border-white/25 bg-white/10 accent-indigo-500 cursor-pointer"
                checked={paginatedTransactions.length > 0 && paginatedTransactions.every(tx => selectedIds.has(tx.id))}
                onChange={handleSelectAll}
              />
              <span>Select All (Page {currentPage})</span>
            </div>
            <div className="text-white/60 tabular-nums">
              Total {filteredTransactions.length} results
            </div>
          </div>
          <div className="divide-y divide-white/[0.07]">
            {paginatedTransactions.map((tx) => {
              const myLiability = tx.splits?.[currentUserId || ""] || 0;
              const isPayer = tx.paidBy === currentUserId;
              const isSelected = selectedIds.has(tx.id);
              const isIncome = tx.transactionType === "INCOME";
              const style = getCategoryStyle(isIncome ? "Income" : tx.category);
              const Icon = style.icon;

              return (
                <div
                  key={tx.id}
                  className={`flex flex-col sm:flex-row sm:items-center justify-between p-4 sm:p-5 transition-colors hover:bg-white/[0.06] gap-3 cursor-pointer ${isSelected ? 'bg-indigo-500/15 hover:bg-indigo-500/20' : ''}`}
                  onClick={() => setSelectedTx(tx)}
                >
                  <div className="flex items-center gap-3.5 min-w-0">
                    <div className="flex items-center h-full" onClick={(e) => e.stopPropagation()}>
                      <input
                        type="checkbox"
                        className="w-4 h-4 rounded border-white/25 bg-white/10 accent-indigo-500 cursor-pointer"
                        checked={isSelected}
                        onChange={(e) => toggleSelection(tx.id, e as any)}
                      />
                    </div>
                    <div
                      className="h-10 w-10 rounded-xl flex items-center justify-center flex-shrink-0"
                      style={{ backgroundColor: style.bg, color: style.text }}
                    >
                      <Icon className="h-5 w-5" />
                    </div>
                    <div className="min-w-0">
                      <p className="font-semibold text-white truncate">{tx.description}</p>
                      <div className="flex items-center gap-2 text-xs text-white/55 mt-0.5 flex-wrap">
                        <span className="bg-white/[0.08] px-2 py-0.5 rounded-full text-white/75">{tx.category}</span>
                        {tx.eventId && (() => {
                          const ev = events.find((e: any) => e.id === tx.eventId);
                          return ev ? (
                            <span
                              className="px-2 py-0.5 rounded-full text-white border border-white/15"
                              style={{ backgroundColor: `${ev.color || "#3b82f6"}28` }}
                            >
                              {ev.emoji || "🎉"} {ev.name}
                            </span>
                          ) : null;
                        })()}
                        <span>•</span>
                        <span>{format(new Date(tx.date || tx.createdAt), "dd/MM/yyyy")}</span>
                      </div>
                    </div>
                  </div>
                  <div className="flex sm:flex-col items-center sm:items-end justify-between sm:justify-center ml-8 sm:ml-0 shrink-0">
                    <div className={`font-bold text-base sm:text-lg tabular-nums ${isIncome ? "text-emerald-300" : "text-white"}`}>
                      {isIncome ? "+" : ""}{formatINRPrecise(Number(tx.amount || 0))}
                    </div>
                    <div className={`text-xs mt-0.5 font-medium ${isPayer ? "text-emerald-300/90" : "text-white/55"}`}>
                      {isIncome
                        ? isPayer
                          ? tx.isShared
                            ? `Received by you • Your share: ${formatINRPrecise(myLiability)}`
                            : "Received by you"
                          : tx.isShared
                            ? `Your share: ${formatINRPrecise(myLiability)}`
                            : `Received by ${getMemberName(tx.paidBy)}`
                        : isPayer
                          ? "Paid by you"
                          : tx.isShared
                            ? `Your share: ${formatINRPrecise(myLiability)}`
                            : `Paid by ${getMemberName(tx.paidBy)}`}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
          
          {/* Pagination Controls */}
          {totalPages > 1 && (
            <div className="p-4 border-t flex items-center justify-between bg-muted/20">
              <Button 
                variant="outline" 
                size="sm" 
                onClick={() => setCurrentPage(prev => Math.max(1, prev - 1))}
                disabled={currentPage === 1}
              >
                <ChevronLeft className="h-4 w-4 mr-1" /> Prev
              </Button>
              <div className="text-sm font-medium">
                Page {currentPage} of {totalPages}
              </div>
              <Button 
                variant="outline" 
                size="sm" 
                onClick={() => setCurrentPage(prev => Math.min(totalPages, prev + 1))}
                disabled={currentPage === totalPages}
              >
                Next <ChevronRight className="h-4 w-4 ml-1" />
              </Button>
            </div>
          )}
        </div>
      )}

      {activeHousehold?.householdId && (
        <>
          <AddExpenseModal
            isOpen={isAddModalOpen}
            onClose={() => {
              setIsAddModalOpen(false);
              setScannedData(null);
            }}
            householdId={activeHousehold.householdId}
            currentUserId={currentUserId || undefined}
            onSuccess={() => {
              loadTransactions();
              setScannedData(null);
            }}
            initialData={scannedData}
          />
          <TransactionDetailsModal
            isOpen={!!selectedTx}
            onClose={() => setSelectedTx(null)}
            transaction={selectedTx}
            householdId={activeHousehold.householdId}
            onDelete={loadTransactions}
            onUpdate={(updatedTx) => {
              setSelectedTx(updatedTx);
              mutateTx((prev: any[] | undefined) => prev ? prev.map(t => t.id === updatedTx.id ? updatedTx : t) : []);
            }}
          />

          {isBulkEventModalOpen && (
            <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 backdrop-blur-md p-3">
              <div className="w-full max-w-sm rounded-[24px] border border-white/14 bg-[#111329]/95 p-6 shadow-2xl relative text-white">
                <button
                  onClick={() => setIsBulkEventModalOpen(false)}
                  className="absolute right-4 top-4 rounded-full p-2 hover:bg-white/10 transition-colors"
                >
                  <X className="h-4 w-4" />
                </button>
                <h3 className="text-lg font-bold mb-2">Assign Event</h3>
                <p className="text-sm text-white/60 mb-4">
                  Link the {selectedIds.size} selected transaction{selectedIds.size === 1 ? "" : "s"} to an event, or unlink them.
                </p>
                <Select value={bulkEventId} onValueChange={(val) => setBulkEventId(val as string)}>
                  <SelectTrigger className="w-full mb-4 bg-white/[0.06] border-white/14 text-white">
                    <SelectValue placeholder="Choose an event">
                      {bulkEventId === "NONE"
                        ? "No Event (Unlink)"
                        : (() => {
                            const ev = events.find((e: any) => e.id === bulkEventId);
                            return ev ? `${ev.emoji || "🎉"} ${ev.name}` : "Choose an event";
                          })()}
                    </SelectValue>
                  </SelectTrigger>
                  <SelectContent alignItemWithTrigger={false}>
                    <SelectItem value="NONE">No Event (Unlink)</SelectItem>
                    {events.map((ev: any) => (
                      <SelectItem key={ev.id} value={ev.id}>
                        {ev.emoji || "🎉"} {ev.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                <Button className="w-full" onClick={handleBulkAssignEvent} disabled={isBulkUpdating}>
                  {isBulkUpdating ? "Updating..." : "Apply Event"}
                </Button>
              </div>
            </div>
          )}

          {isBulkTagModalOpen && (
            <div className="fixed inset-0 z-50 flex items-center justify-center bg-background/80 backdrop-blur-sm">
              <div className="w-full max-w-sm rounded-xl border bg-card p-6 shadow-lg relative">
                <button 
                  onClick={() => setIsBulkTagModalOpen(false)}
                  className="absolute right-4 top-4 rounded-full p-2 hover:bg-muted transition-colors"
                >
                  <X className="h-4 w-4" />
                </button>
                <h3 className="text-lg font-bold mb-4">Attach Tags</h3>
                <p className="text-sm text-muted-foreground mb-4">
                  These tags will be added to the {selectedIds.size} selected transactions. Use commas to separate multiple tags (e.g. #Trip, #Food).
                </p>
                <input
                  autoFocus
                  placeholder="#Vacation, #Dinner"
                  value={bulkTagInput}
                  onChange={e => setBulkTagInput(e.target.value)}
                  className="w-full h-10 rounded-md border bg-background px-3 py-2 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary mb-4"
                />
                <Button className="w-full" onClick={handleBulkAddTags} disabled={isBulkUpdating || !bulkTagInput.trim()}>
                  {isBulkUpdating ? "Saving..." : "Apply Tags"}
                </Button>
              </div>
            </div>
          )}

          <AlertDialog open={isBulkDeleteAlertOpen} onOpenChange={setIsBulkDeleteAlertOpen}>
            <AlertDialogContent>
              <AlertDialogHeader>
                <AlertDialogTitle>Delete {selectedIds.size} transactions?</AlertDialogTitle>
                <AlertDialogDescription>
                  This action cannot be undone. This will permanently delete {selectedIds.size} selected transaction{selectedIds.size !== 1 ? 's' : ''} from your household and remove their tags.
                </AlertDialogDescription>
              </AlertDialogHeader>
              <AlertDialogFooter>
                <AlertDialogCancel disabled={isBulkUpdating}>Cancel</AlertDialogCancel>
                <Button variant="destructive" onClick={confirmBulkDelete} disabled={isBulkUpdating}>
                  {isBulkUpdating ? "Deleting..." : "Delete"}
                </Button>
              </AlertDialogFooter>
            </AlertDialogContent>
          </AlertDialog>
        </>
      )}
    </div>
  );
}
