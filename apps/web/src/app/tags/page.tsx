"use client";

import { useState } from "react";
import { fetchAuthSession } from "aws-amplify/auth";
import { motion } from "framer-motion";
import { useAuthSWR } from "@/hooks/use-auth-swr";
import { useHousehold } from "@/components/providers/household-provider";
import { HouseholdSwitcher } from "@/components/household/household-switcher";
import { deleteHouseholdTag, addHouseholdTag, getHouseholdMembers } from "@/actions/household";
import { getTransactionsByTag, removeTagFromHouseholdTransactions } from "@/actions/transaction";
import { getEvents, getEventSpendSummaries, getTransactionsByEvent, updateEvent, deleteEvent } from "@/actions/event";
import { EventModal } from "@/components/events/event-modal";
import { TransactionDetailsModal } from "@/components/transactions/transaction-details-modal";
import { PageLoader } from "@/components/ui/page-loader";
import { Badge } from "@/components/ui/badge";
import { Button, buttonVariants } from "@/components/ui/button";
import { getCategoryStyle } from "@/lib/category-style";
import { formatINR, formatINRPrecise, getISTDayKey, escapeCSVField } from "@/lib/format";
import { getEventDisplayStatus, type HouseholdEvent } from "@/lib/events";
import {
  Hash,
  Trash2,
  Calendar,
  CalendarRange,
  Receipt,
  ChevronRight,
  Plus,
  X,
  Search,
  Edit2,
  CheckCircle2,
  RotateCcw,
  Download,
  Sparkles,
  Users,
} from "lucide-react";
import { format } from "date-fns";
import { cn } from "@/lib/utils";
import { toast } from "sonner";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog";

function formatEventDateRange(startDate?: string, endDate?: string) {
  const fmt = (d: string) => format(new Date(`${d}T00:00:00`), "MMM d, yyyy");
  if (startDate && endDate) return `${format(new Date(`${startDate}T00:00:00`), "MMM d")} – ${fmt(endDate)}`;
  if (startDate) return `From ${fmt(startDate)}`;
  if (endDate) return `Until ${fmt(endDate)}`;
  return "Open-ended";
}

export default function TagsAndEventsPage() {
  const { activeHousehold, isLoading: isHouseholdLoading, refreshHouseholds, currentUserId } = useHousehold();
  const [activeTab, setActiveTab] = useState<"events" | "tags">("events");
  const [viewMode, setViewMode] = useState<"individual" | "household">("household");

  // Events State
  const [selectedEventId, setSelectedEventId] = useState<string | null>(null);
  const [isEventModalOpen, setIsEventModalOpen] = useState(false);
  const [editingEvent, setEditingEvent] = useState<HouseholdEvent | null>(null);
  const [isUpdatingEvent, setIsUpdatingEvent] = useState(false);

  // Tags State
  const [selectedTag, setSelectedTag] = useState<string | null>(null);
  const [isDeletingTag, setIsDeletingTag] = useState(false);
  const [isCreatingTag, setIsCreatingTag] = useState(false);
  const [newTagName, setNewTagName] = useState("");
  const [isAddingTag, setIsAddingTag] = useState(false);
  const [tagSearchTerm, setTagSearchTerm] = useState("");

  // Shared Transaction Modal
  const [selectedTx, setSelectedTx] = useState<any>(null);
  const [isTxModalOpen, setIsTxModalOpen] = useState(false);

  const { data: events = [], isLoading: isEventsLoading, mutate: mutateEvents } = useAuthSWR(
    getEvents,
    activeHousehold?.householdId
  );

  const { data: eventSummaries = {}, mutate: mutateEventSummaries } = useAuthSWR(
    getEventSpendSummaries,
    activeHousehold?.householdId
  );

  const { data: members = [] } = useAuthSWR(getHouseholdMembers, activeHousehold?.householdId);

  const { data: eventTxs = [], isLoading: isEventTxsLoading, mutate: mutateEventTxs } = useAuthSWR(
    getTransactionsByEvent,
    selectedEventId ? activeHousehold?.householdId : null,
    selectedEventId ? [selectedEventId] : undefined
  );

  const { data: tagTxs = [], isLoading: isTagTxsLoading, mutate: mutateTagTxs } = useAuthSWR(
    getTransactionsByTag,
    selectedTag ? activeHousehold?.householdId : null,
    selectedTag ? [selectedTag] : undefined
  );

  if (isHouseholdLoading) {
    return <PageLoader title="Loading tags & events..." />;
  }

  const todayKey = getISTDayKey();
  const isIndividual = viewMode === "individual";

  const selectedEvent = events.find((e) => e.id === selectedEventId) || null;
  const activeOrUpcomingEvents = events.filter((e) => getEventDisplayStatus(e, todayKey) !== "COMPLETED");
  const completedEvents = events.filter((e) => getEventDisplayStatus(e, todayKey) === "COMPLETED");

  const tags: string[] = activeHousehold?.metadata?.tags || [];
  const filteredTags = tags.filter((tag) => tag.toLowerCase().includes(tagSearchTerm.toLowerCase()));

  const getExpenseShare = (tx: any) =>
    isIndividual
      ? tx.isShared
        ? tx.splits?.[currentUserId || ""] || 0
        : tx.paidBy === currentUserId
          ? tx.amount
          : 0
      : Number(tx.amount || 0);

  const getMemberName = (uid: string) => {
    if (uid === currentUserId) return "You";
    return members.find((m: any) => m.userId === uid)?.userName || "Member";
  };

  // Event detail metrics
  const eventExpenses = eventTxs.filter((tx: any) => tx.transactionType !== "INCOME");
  const eventIncomes = eventTxs.filter((tx: any) => tx.transactionType === "INCOME");
  const getIncomeShare = (tx: any) =>
    isIndividual
      ? tx.splits?.[currentUserId || ""] ?? (tx.paidBy === currentUserId ? Number(tx.amount || 0) : 0)
      : Number(tx.amount || 0);
  const visibleEventTxs = isIndividual
    ? eventTxs.filter((tx: any) => getExpenseShare(tx) > 0 || (tx.transactionType === "INCOME" && getIncomeShare(tx) > 0))
    : eventTxs;
  const eventTotalSpent = eventExpenses.reduce((sum: number, tx: any) => sum + getExpenseShare(tx), 0);
  const eventTotalIncome = eventIncomes.reduce((sum: number, tx: any) => sum + getIncomeShare(tx), 0);
  const eventNetSpent = eventTotalSpent - eventTotalIncome;
  const eventBudget = selectedEvent?.budget || 0;
  const eventProgress = eventBudget > 0 ? (eventTotalSpent / eventBudget) * 100 : 0;

  const eventCategoryMap: Record<string, number> = {};
  eventExpenses.forEach((tx: any) => {
    const share = getExpenseShare(tx);
    if (share <= 0) return;
    const cat = tx.category || "Other";
    eventCategoryMap[cat] = (eventCategoryMap[cat] || 0) + share;
  });
  const eventCategories = Object.entries(eventCategoryMap)
    .map(([name, value]) => ({ name, value, style: getCategoryStyle(name) }))
    .sort((a, b) => b.value - a.value);

  const eventMemberMap: Record<string, { paid: number; share: number }> = {};
  eventExpenses.forEach((tx: any) => {
    if (tx.paidBy) {
      if (!eventMemberMap[tx.paidBy]) eventMemberMap[tx.paidBy] = { paid: 0, share: 0 };
      eventMemberMap[tx.paidBy].paid += Number(tx.amount || 0);
    }
    if (tx.isShared && tx.splits) {
      Object.entries(tx.splits).forEach(([uid, amt]) => {
        if (!eventMemberMap[uid]) eventMemberMap[uid] = { paid: 0, share: 0 };
        eventMemberMap[uid].share += Number(amt || 0);
      });
    } else if (tx.paidBy) {
      if (!eventMemberMap[tx.paidBy]) eventMemberMap[tx.paidBy] = { paid: 0, share: 0 };
      eventMemberMap[tx.paidBy].share += Number(tx.amount || 0);
    }
  });
  const eventMemberRows = Object.entries(eventMemberMap).map(([uid, stats]) => ({
    uid,
    name: getMemberName(uid),
    ...stats,
  }));

  const handleToggleEventStatus = async (ev: HouseholdEvent) => {
    if (!activeHousehold?.householdId) return;
    setIsUpdatingEvent(true);
    try {
      const session = await fetchAuthSession();
      const token = session.tokens?.idToken?.toString();
      if (!token) return;
      const nextStatus = ev.status === "COMPLETED" ? "ACTIVE" : "COMPLETED";
      await updateEvent(token, activeHousehold.householdId, ev.id, { status: nextStatus });
      toast.success(nextStatus === "COMPLETED" ? `Marked "${ev.name}" completed` : `Reopened "${ev.name}"`);
      await mutateEvents();
    } catch {
      toast.error("Failed to update event status");
    } finally {
      setIsUpdatingEvent(false);
    }
  };

  const handleDeleteEvent = async (ev: HouseholdEvent) => {
    if (!activeHousehold?.householdId) return;
    setIsUpdatingEvent(true);
    try {
      const session = await fetchAuthSession();
      const token = session.tokens?.idToken?.toString();
      if (!token) return;
      await deleteEvent(token, activeHousehold.householdId, ev.id);
      toast.success(`Deleted "${ev.name}" (transactions kept & unlinked)`);
      setSelectedEventId(null);
      await mutateEvents();
      await mutateEventSummaries();
    } catch {
      toast.error("Failed to delete event");
    } finally {
      setIsUpdatingEvent(false);
    }
  };

  const handleExportEventCSV = () => {
    if (!selectedEvent || eventTxs.length === 0) return;
    const headers = ["Date", "Description", "Category", "Amount", "Paid By", "Type", "Tags"];
    const csv = [
      headers.join(","),
      ...eventTxs.map((t: any) =>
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
    link.download = `event_${selectedEvent.name.toLowerCase().replace(/[^a-z0-9]+/g, "_")}.csv`;
    link.click();
  };

  const handleDeleteTag = async () => {
    if (!activeHousehold?.householdId || !selectedTag) return;
    setIsDeletingTag(true);
    try {
      const session = await fetchAuthSession();
      const token = session.tokens?.idToken?.toString();
      if (!token) return;

      await removeTagFromHouseholdTransactions(token, activeHousehold.householdId, selectedTag);
      await deleteHouseholdTag(token, activeHousehold.householdId, selectedTag);

      toast.success(`Tag #${selectedTag} deleted`);
      setSelectedTag(null);
      await refreshHouseholds();
    } catch (err) {
      console.error(err);
      toast.error("Failed to delete tag");
    } finally {
      setIsDeletingTag(false);
    }
  };

  const handleCreateTag = async () => {
    if (!newTagName.trim() || !activeHousehold?.householdId) return;
    const validTag = newTagName.trim().startsWith("#") ? newTagName.trim().substring(1) : newTagName.trim();
    if (!validTag) return;
    if (tags.includes(validTag)) {
      toast("Tag already exists");
      setNewTagName("");
      setIsCreatingTag(false);
      return;
    }

    setIsAddingTag(true);
    try {
      const session = await fetchAuthSession();
      const token = session.tokens?.idToken?.toString();
      if (!token) return;

      await addHouseholdTag(token, activeHousehold.householdId, validTag);
      toast.success(`Tag #${validTag} created`);
      setNewTagName("");
      setIsCreatingTag(false);
      setSelectedTag(validTag);
      await refreshHouseholds();
    } catch (err) {
      console.error(err);
      toast.error("Failed to create tag");
    } finally {
      setIsAddingTag(false);
    }
  };

  const tagTotalSpent = tagTxs.reduce((sum: number, tx: any) => sum + Number(tx.amount || 0), 0);

  const renderEventCard = (ev: HouseholdEvent) => {
    const status = getEventDisplayStatus(ev, todayKey);
    const isSelected = selectedEventId === ev.id;
    const badgeClass =
      status === "ACTIVE"
        ? "status-lime"
        : status === "UPCOMING"
          ? "bg-sky-500/20 text-sky-200 border border-sky-400/30"
          : "bg-white/10 text-white/60 border border-white/12";
    const summary = eventSummaries[ev.id];
    const spentVal = summary
      ? isIndividual
        ? Number(summary.byMemberExpense?.[currentUserId || ""] || 0)
        : Number(summary.totalExpense || 0)
      : 0;
    const incomeVal = summary
      ? isIndividual
        ? Number(summary.byMemberIncome?.[currentUserId || ""] || 0)
        : Number(summary.totalIncome || 0)
      : 0;
    const netVal = spentVal - incomeVal;
    const budgetVal = Number(ev.budget || 0);
    const pct = budgetVal > 0 ? Math.min(100, (spentVal / budgetVal) * 100) : 0;

    return (
      <button
        key={ev.id}
        type="button"
        onClick={() => setSelectedEventId(ev.id)}
        className={`w-full text-left rounded-2xl border p-3.5 transition-all space-y-2.5 ${
          isSelected
            ? "bg-white/14 border-white/35 shadow-lg"
            : "bg-white/[0.045] border-white/[0.09] hover:bg-white/[0.09]"
        }`}
      >
        <div className="flex items-center gap-3">
          <div
            className="h-11 w-11 rounded-2xl flex items-center justify-center text-xl shrink-0 border border-white/15"
            style={{ backgroundColor: `${ev.color || "#3b82f6"}30` }}
          >
            {ev.emoji || "🎉"}
          </div>
          <div className="min-w-0 flex-1">
            <div className="flex items-center justify-between gap-2">
              <span className="font-semibold text-sm text-white truncate">{ev.name}</span>
              {summary && (spentVal > 0 || incomeVal > 0) && (
                <span className="text-xs font-bold text-white tabular-nums shrink-0">
                  {netVal < 0 ? "+" : ""}
                  {formatINR(Math.abs(netVal))}
                </span>
              )}
            </div>
            <p className="text-[11px] text-white/55 truncate mt-0.5">
              {formatEventDateRange(ev.startDate, ev.endDate)}
            </p>
            <div className="flex items-center gap-1.5 mt-1.5 flex-wrap">
              <span className={`px-2 py-0.5 rounded-full text-[10px] font-semibold ${badgeClass}`}>
                {status === "ACTIVE" ? "Live" : status === "UPCOMING" ? "Upcoming" : "Completed"}
              </span>
              {ev.excludeFromMonthlyBudget && (
                <span className="px-2 py-0.5 rounded-full text-[10px] font-medium bg-indigo-500/20 text-indigo-200 border border-indigo-400/25">
                  Excluded
                </span>
              )}
              {summary && summary.count > 0 && (
                <span className="text-[10px] text-white/45 tabular-nums">
                  {summary.count} tx
                </span>
              )}
            </div>
          </div>
          <ChevronRight className={`h-4 w-4 shrink-0 ${isSelected ? "text-white" : "text-white/35"}`} />
        </div>
        {budgetVal > 0 && summary && (
          <div className="space-y-1">
            <div className="h-1.5 w-full rounded-full bg-white/10 overflow-hidden">
              <div
                className={`h-full rounded-full transition-all ${
                  spentVal > budgetVal ? "bg-rose-400" : spentVal / budgetVal > 0.8 ? "bg-amber-300" : "bg-emerald-300"
                }`}
                style={{ width: `${pct}%` }}
              />
            </div>
            <div className="flex justify-between text-[10px] text-white/50 tabular-nums">
              <span>{formatINR(spentVal)} spent</span>
              <span>{formatINR(budgetVal)} budget</span>
            </div>
          </div>
        )}
      </button>
    );
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-3xl font-bold tracking-tight text-white">Tags &amp; Events</h1>
          <p className="text-white/60 text-sm mt-1">
            Organize trips, festivals &amp; projects as Events, and label everyday spend with Tags.
          </p>
        </div>
        <div className="flex items-center gap-2.5 flex-wrap">
          <HouseholdSwitcher />
          {activeTab === "events" && (
            <Button
              onClick={() => {
                setEditingEvent(null);
                setIsEventModalOpen(true);
              }}
              className="rounded-full bg-white text-[#0c0e22] hover:bg-white/90 font-semibold"
            >
              <Plus className="h-4 w-4 mr-1.5" />
              New Event
            </Button>
          )}
        </div>
      </div>

      {/* Events / Tags Switcher + View Mode */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex rounded-full border border-white/12 bg-white/[0.05] p-1 backdrop-blur-xl">
          <button
            type="button"
            onClick={() => setActiveTab("events")}
            className={`inline-flex items-center gap-1.5 px-4 py-1.5 text-sm font-semibold rounded-full transition-all ${
              activeTab === "events" ? "bg-white text-[#0c0e22] shadow-md" : "text-white/65 hover:text-white"
            }`}
          >
            <CalendarRange className="h-4 w-4" />
            Events
            <span className="text-xs opacity-70 tabular-nums">({events.length})</span>
          </button>
          <button
            type="button"
            onClick={() => setActiveTab("tags")}
            className={`inline-flex items-center gap-1.5 px-4 py-1.5 text-sm font-semibold rounded-full transition-all ${
              activeTab === "tags" ? "bg-white text-[#0c0e22] shadow-md" : "text-white/65 hover:text-white"
            }`}
          >
            <Hash className="h-4 w-4" />
            Tags
            <span className="text-xs opacity-70 tabular-nums">({tags.length})</span>
          </button>
        </div>

        {activeTab === "events" && (
          <div className="flex rounded-full border border-white/12 bg-white/[0.05] p-1 backdrop-blur-xl">
            <button
              type="button"
              onClick={() => setViewMode("individual")}
              className={`px-3.5 py-1 text-xs font-semibold rounded-full transition-all ${
                isIndividual ? "bg-white text-[#0c0e22]" : "text-white/65 hover:text-white"
              }`}
            >
              My Share
            </button>
            <button
              type="button"
              onClick={() => setViewMode("household")}
              className={`px-3.5 py-1 text-xs font-semibold rounded-full transition-all ${
                !isIndividual ? "bg-white text-[#0c0e22]" : "text-white/65 hover:text-white"
              }`}
            >
              Household Total
            </button>
          </div>
        )}
      </div>

      {/* EVENTS TAB */}
      {activeTab === "events" && (
        <div className="flex flex-col lg:flex-row gap-6">
          {/* Left Event List */}
          <div className="w-full lg:w-72 shrink-0 space-y-4">
            {isEventsLoading ? (
              <PageLoader title="Loading events..." />
            ) : events.length === 0 ? (
              <div className="glass-card rounded-[24px] p-6 text-center space-y-3">
                <Sparkles className="h-8 w-8 text-indigo-300 mx-auto" />
                <p className="text-sm font-medium text-white">No events yet</p>
                <p className="text-xs text-white/55">
                  Create your first event for a trip, wedding, festival, or renovation.
                </p>
                <Button
                  size="sm"
                  onClick={() => {
                    setEditingEvent(null);
                    setIsEventModalOpen(true);
                  }}
                  className="rounded-full bg-white text-[#0c0e22]"
                >
                  <Plus className="h-3.5 w-3.5 mr-1" /> Create Event
                </Button>
              </div>
            ) : (
              <>
                {activeOrUpcomingEvents.length > 0 && (
                  <div className="space-y-2">
                    <h3 className="text-[11px] font-semibold uppercase tracking-wider text-white/50 px-1">
                      Active &amp; Upcoming
                    </h3>
                    <div className="space-y-2">{activeOrUpcomingEvents.map(renderEventCard)}</div>
                  </div>
                )}
                {completedEvents.length > 0 && (
                  <div className="space-y-2">
                    <h3 className="text-[11px] font-semibold uppercase tracking-wider text-white/50 px-1">
                      Completed
                    </h3>
                    <div className="space-y-2">{completedEvents.map(renderEventCard)}</div>
                  </div>
                )}
              </>
            )}
          </div>

          {/* Right Event Details */}
          <div className="flex-1 space-y-5 min-w-0">
            {!selectedEvent ? (
              <div className="glass-card rounded-[28px] p-12 flex flex-col items-center justify-center text-center">
                <div className="w-16 h-16 rounded-2xl bg-indigo-500/20 text-indigo-200 flex items-center justify-center mb-4 border border-indigo-400/25">
                  <CalendarRange className="w-8 h-8" />
                </div>
                <h3 className="text-xl font-bold text-white mb-1">Select an event</h3>
                <p className="text-sm text-white/55 max-w-md">
                  Pick any event on the left to inspect its budget progress, category breakdown, member shares, and transactions.
                </p>
              </div>
            ) : (
              <>
                {/* Hero Summary Card */}
                <div
                  className="rounded-[28px] border border-white/15 p-6 text-white relative overflow-hidden"
                  style={{
                    background: `radial-gradient(circle at 85% 15%, ${selectedEvent.color || "#3b82f6"}66, transparent 55%), linear-gradient(155deg, #111633 0%, #161d46 100%)`,
                    boxShadow: `0 20px 50px -24px ${selectedEvent.color || "#3b82f6"}aa`,
                  }}
                >
                  <div className="flex flex-wrap items-start justify-between gap-4">
                    <div className="flex items-start gap-3.5 min-w-0">
                      <div
                        className="h-14 w-14 rounded-2xl flex items-center justify-center text-3xl shrink-0 border border-white/20"
                        style={{ backgroundColor: `${selectedEvent.color || "#3b82f6"}33` }}
                      >
                        {selectedEvent.emoji || "🎉"}
                      </div>
                      <div className="min-w-0">
                        <div className="flex items-center gap-2 flex-wrap">
                          <h2 className="text-2xl font-bold truncate">{selectedEvent.name}</h2>
                          <span className="rounded-full px-2.5 py-0.5 text-[11px] font-semibold bg-white/15 border border-white/20">
                            {getEventDisplayStatus(selectedEvent, todayKey)}
                          </span>
                        </div>
                        <p className="text-xs text-white/70 mt-1">
                          {formatEventDateRange(selectedEvent.startDate, selectedEvent.endDate)}
                          {selectedEvent.excludeFromMonthlyBudget ? " • Excluded from monthly budget" : ""}
                        </p>
                        {selectedEvent.description && (
                          <p className="text-sm text-white/80 mt-2">{selectedEvent.description}</p>
                        )}
                      </div>
                    </div>

                    <div className="flex items-center gap-1.5 flex-wrap">
                      <Button
                        size="sm"
                        variant="outline"
                        disabled={isUpdatingEvent}
                        onClick={() => handleToggleEventStatus(selectedEvent)}
                        className="rounded-full border-white/20 bg-white/10 hover:bg-white/20 text-white h-8 text-xs"
                      >
                        {selectedEvent.status === "COMPLETED" ? (
                          <>
                            <RotateCcw className="h-3.5 w-3.5 mr-1" /> Reopen
                          </>
                        ) : (
                          <>
                            <CheckCircle2 className="h-3.5 w-3.5 mr-1" /> Complete
                          </>
                        )}
                      </Button>
                      <Button
                        size="icon"
                        variant="outline"
                        disabled={eventTxs.length === 0}
                        onClick={handleExportEventCSV}
                        title="Export Event CSV"
                        className="rounded-full border-white/20 bg-white/10 hover:bg-white/20 text-white h-8 w-8"
                      >
                        <Download className="h-3.5 w-3.5" />
                      </Button>
                      <Button
                        size="icon"
                        variant="outline"
                        onClick={() => {
                          setEditingEvent(selectedEvent);
                          setIsEventModalOpen(true);
                        }}
                        title="Edit Event"
                        className="rounded-full border-white/20 bg-white/10 hover:bg-white/20 text-white h-8 w-8"
                      >
                        <Edit2 className="h-3.5 w-3.5" />
                      </Button>
                      <AlertDialog>
                        <AlertDialogTrigger
                          className={cn(
                            buttonVariants({ variant: "outline", size: "icon" }),
                            "rounded-full border-rose-400/35 bg-rose-500/20 text-rose-200 hover:bg-rose-500/35 h-8 w-8"
                          )}
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </AlertDialogTrigger>
                        <AlertDialogContent>
                          <AlertDialogHeader>
                            <AlertDialogTitle>Delete &ldquo;{selectedEvent.name}&rdquo;?</AlertDialogTitle>
                            <AlertDialogDescription>
                              All {eventTxs.length} linked transaction{eventTxs.length === 1 ? "" : "s"} will be kept and simply unlinked from this event.
                            </AlertDialogDescription>
                          </AlertDialogHeader>
                          <AlertDialogFooter>
                            <AlertDialogCancel>Cancel</AlertDialogCancel>
                            <AlertDialogAction
                              onClick={() => handleDeleteEvent(selectedEvent)}
                              disabled={isUpdatingEvent}
                              className="bg-destructive text-white hover:bg-destructive/90"
                            >
                              Delete Event
                            </AlertDialogAction>
                          </AlertDialogFooter>
                        </AlertDialogContent>
                      </AlertDialog>
                    </div>
                  </div>

                  {/* Metrics */}
                  <div className="mt-6 space-y-3">
                    <div className="flex items-end justify-between gap-4 flex-wrap">
                      <div>
                        <p className="text-xs uppercase tracking-wider text-white/60">
                          {eventTotalIncome > 0
                            ? isIndividual
                              ? "Your Net Event Cost"
                              : "Net Event Cost"
                            : isIndividual
                              ? "Your Share Spent"
                              : "Total Event Spend"}
                        </p>
                        <p className="text-4xl font-bold tabular-nums mt-0.5">
                          {eventTotalIncome > 0 ? (
                            <>
                              {eventNetSpent < 0 ? "+" : ""}
                              {formatINR(Math.abs(eventNetSpent))}
                            </>
                          ) : (
                            formatINR(eventTotalSpent)
                          )}
                        </p>
                      </div>
                      {eventBudget > 0 && (
                        <div className="text-right tabular-nums">
                          <p className="text-xs text-white/65">
                            Budget: {formatINR(eventBudget)}
                            {eventTotalIncome > 0 ? " (vs gross spend)" : ""}
                          </p>
                          <p
                            className={`text-sm font-semibold ${
                              eventTotalSpent > eventBudget ? "text-rose-300" : "text-lime-200"
                            }`}
                          >
                            {eventTotalSpent > eventBudget
                              ? `Over by ${formatINR(eventTotalSpent - eventBudget)}`
                              : `${formatINR(eventBudget - eventTotalSpent)} left`}
                          </p>
                        </div>
                      )}
                    </div>
                    {eventTotalIncome > 0 && (
                      <div className="grid grid-cols-3 gap-2.5 pt-1">
                        <div className="glass-inner rounded-2xl p-3">
                          <p className="text-[11px] font-medium text-white/60">Expenses</p>
                          <p className="text-sm sm:text-base font-bold text-white tabular-nums mt-0.5">
                            {formatINR(eventTotalSpent)}
                          </p>
                        </div>
                        <div className="glass-inner rounded-2xl p-3">
                          <p className="text-[11px] font-medium text-emerald-200/80">Income</p>
                          <p className="text-sm sm:text-base font-bold text-emerald-300 tabular-nums mt-0.5">
                            +{formatINR(eventTotalIncome)}
                          </p>
                        </div>
                        <div className="glass-inner rounded-2xl p-3">
                          <p className="text-[11px] font-medium text-white/60">Net</p>
                          <p
                            className={`text-sm sm:text-base font-bold tabular-nums mt-0.5 ${
                              eventNetSpent <= 0 ? "text-emerald-300" : "text-indigo-100"
                            }`}
                          >
                            {eventNetSpent < 0 ? "+" : ""}
                            {formatINR(Math.abs(eventNetSpent))}
                          </p>
                        </div>
                      </div>
                    )}
                    {eventBudget > 0 && (
                      <div className="h-2.5 w-full rounded-full bg-white/15 overflow-hidden">
                        <motion.div
                          initial={{ width: 0 }}
                          animate={{ width: `${Math.min(eventProgress, 100)}%` }}
                          transition={{ duration: 0.8, ease: "easeOut" }}
                          className={`h-full rounded-full ${
                            eventProgress > 100 ? "bg-rose-400" : eventProgress > 80 ? "bg-amber-300" : "bg-white"
                          }`}
                        />
                      </div>
                    )}
                  </div>
                </div>

                {/* Category & Member Breakdown */}
                {eventExpenses.length > 0 && (
                  <div className="grid gap-5 md:grid-cols-2">
                    <div className="glass-card rounded-[24px] p-5 space-y-3">
                      <h3 className="text-sm font-semibold text-white">Category Breakdown</h3>
                      <div className="space-y-3">
                        {eventCategories.map((cat) => {
                          const Icon = cat.style.icon;
                          const pct = eventTotalSpent > 0 ? (cat.value / eventTotalSpent) * 100 : 0;
                          return (
                            <div key={cat.name} className="space-y-1">
                              <div className="flex items-center justify-between text-xs">
                                <span className="flex items-center gap-2 text-white">
                                  <span
                                    className="h-6 w-6 rounded-lg flex items-center justify-center"
                                    style={{ backgroundColor: cat.style.bg, color: cat.style.text }}
                                  >
                                    <Icon className="h-3.5 w-3.5" />
                                  </span>
                                  {cat.name}
                                </span>
                                <span className="tabular-nums font-semibold text-white">
                                  {formatINR(cat.value)} <span className="text-white/45 font-normal">{pct.toFixed(0)}%</span>
                                </span>
                              </div>
                              <div className="h-1.5 rounded-full bg-white/10 overflow-hidden">
                                <div className="h-full rounded-full" style={{ width: `${pct}%`, backgroundColor: cat.style.color }} />
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    </div>

                    <div className="glass-card rounded-[24px] p-5 space-y-3">
                      <h3 className="text-sm font-semibold text-white flex items-center gap-2">
                        <Users className="h-4 w-4 text-indigo-300" /> Member Breakdown
                      </h3>
                      <div className="space-y-2.5">
                        {eventMemberRows.map((m) => (
                          <div
                            key={m.uid}
                            className="flex items-center justify-between rounded-xl bg-white/[0.05] border border-white/[0.08] p-3 text-sm"
                          >
                            <span className="font-medium text-white truncate">{m.name}</span>
                            <div className="flex gap-4 text-xs tabular-nums shrink-0">
                              <span className="text-white/60">
                                Paid <strong className="text-white">{formatINR(m.paid)}</strong>
                              </span>
                              <span className="text-white/60">
                                Share <strong className="text-indigo-200">{formatINR(m.share)}</strong>
                              </span>
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>
                  </div>
                )}

                {/* Event Transactions */}
                <div className="glass-card rounded-[24px] overflow-hidden">
                  <div className="px-5 py-3.5 border-b border-white/10 flex items-center justify-between">
                    <h3 className="text-sm font-semibold text-white">Transactions</h3>
                    <span className="text-xs text-white/55 tabular-nums">{visibleEventTxs.length} items</span>
                  </div>
                  {isEventTxsLoading ? (
                    <div className="p-10 flex justify-center">
                      <div className="relative flex items-center justify-center h-12 w-12">
                        <div className="absolute inset-0 rounded-full border-2 border-white/10 border-t-cyan-300 border-r-violet-400 animate-spin" />
                        <img src="/fundtrack-mark.png" alt="FundTrack" className="relative h-6 w-6 object-contain animate-pulse" />
                      </div>
                    </div>
                  ) : visibleEventTxs.length === 0 ? (
                    <div className="p-10 text-center text-white/55 text-sm flex flex-col items-center gap-2">
                      <Receipt className="w-10 h-10 opacity-25" />
                      <p>No transactions linked to this event yet.</p>
                      <p className="text-xs text-white/40">
                        Pick &ldquo;{selectedEvent.name}&rdquo; in Add Transaction or Edit Event on any existing transaction.
                      </p>
                    </div>
                  ) : (
                    <div className="divide-y divide-white/[0.07]">
                      {visibleEventTxs.map((tx: any) => {
                        const isIncome = tx.transactionType === "INCOME";
                        const style = getCategoryStyle(isIncome ? "Income" : tx.category);
                        const Icon = style.icon;
                        const displayAmt = isIncome
                          ? isIndividual
                            ? tx.splits?.[currentUserId || ""] ?? (tx.paidBy === currentUserId ? tx.amount : 0)
                            : Number(tx.amount || 0)
                          : getExpenseShare(tx);
                        return (
                          <div
                            key={tx.id}
                            onClick={() => {
                              setSelectedTx(tx);
                              setIsTxModalOpen(true);
                            }}
                            className="p-4 hover:bg-white/[0.06] cursor-pointer transition-colors flex items-center justify-between gap-3"
                          >
                            <div className="flex items-center gap-3 min-w-0">
                              <div
                                className="h-10 w-10 rounded-xl flex items-center justify-center shrink-0"
                                style={{ backgroundColor: style.bg, color: style.text }}
                              >
                                <Icon className="h-4 w-4" />
                              </div>
                              <div className="min-w-0">
                                <h4 className="font-semibold text-sm text-white truncate">{tx.description}</h4>
                                <div className="flex items-center gap-2 text-xs text-white/55 mt-0.5">
                                  <span>{tx.category}</span>
                                  <span>•</span>
                                  <span className="flex items-center gap-1">
                                    <Calendar className="w-3 h-3" />
                                    {format(new Date(tx.date || tx.createdAt), "MMM d, yyyy")}
                                  </span>
                                </div>
                              </div>
                            </div>
                            <div className="text-right shrink-0 tabular-nums">
                              <p className={`font-bold text-sm ${isIncome ? "text-emerald-300" : "text-white"}`}>
                                {isIncome ? "+" : ""}
                                {formatINRPrecise(Number(displayAmt))}
                              </p>
                              {isIndividual && tx.isShared && Math.abs(displayAmt - tx.amount) > 0.01 && (
                                <p className="text-[11px] text-white/45">of {formatINRPrecise(tx.amount)}</p>
                              )}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              </>
            )}
          </div>
        </div>
      )}

      {/* TAGS TAB */}
      {activeTab === "tags" && (
        <div className="flex flex-col lg:flex-row gap-6">
          <div className="w-full lg:w-64 shrink-0 flex flex-col gap-2">
            <div className="flex items-center justify-between mb-1">
              <h3 className="font-semibold text-xs text-white/55 uppercase tracking-wider">Available Tags</h3>
              {!isCreatingTag && (
                <Button variant="ghost" size="sm" className="h-7 w-7 p-0 rounded-full text-white/80" onClick={() => setIsCreatingTag(true)}>
                  <Plus className="h-4 w-4" />
                </Button>
              )}
            </div>

            {isCreatingTag && (
              <div className="flex items-center gap-2 mb-2 p-2 border border-white/12 rounded-2xl bg-white/[0.05]">
                <input
                  placeholder="e.g. #essential"
                  className="flex h-9 w-full rounded-xl border border-white/12 bg-white/[0.05] px-3 py-1 text-sm text-white placeholder:text-white/35 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
                  value={newTagName}
                  onChange={(e) => setNewTagName(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") handleCreateTag();
                    if (e.key === "Escape") {
                      setIsCreatingTag(false);
                      setNewTagName("");
                    }
                  }}
                  autoFocus
                />
                <Button size="sm" className="h-8 rounded-full" onClick={handleCreateTag} disabled={isAddingTag || !newTagName.trim()}>
                  {isAddingTag ? "..." : "Add"}
                </Button>
                <Button
                  variant="ghost"
                  size="sm"
                  className="h-8 w-8 p-0 text-white/60"
                  onClick={() => {
                    setIsCreatingTag(false);
                    setNewTagName("");
                  }}
                >
                  <X className="h-4 w-4" />
                </Button>
              </div>
            )}

            {!isCreatingTag && tags.length > 0 && (
              <div className="relative mb-2">
                <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-white/45" />
                <input
                  placeholder="Search tags..."
                  value={tagSearchTerm}
                  onChange={(e) => setTagSearchTerm(e.target.value)}
                  className="flex h-9 w-full rounded-full border border-white/12 bg-white/[0.05] pl-9 pr-3 py-1 text-sm text-white placeholder:text-white/40 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-primary"
                />
              </div>
            )}

            <div className="flex lg:flex-col flex-row flex-wrap gap-2 max-h-[60vh] overflow-y-auto pr-1 custom-scrollbar">
              {filteredTags.length === 0 && tags.length > 0 && (
                <div className="text-sm text-white/50 py-4 text-center border border-white/10 rounded-xl border-dashed w-full">
                  No tags found.
                </div>
              )}
              {filteredTags.map((tag) => (
                <button
                  key={tag}
                  type="button"
                  onClick={() => setSelectedTag(tag)}
                  className={`flex items-center justify-between px-4 py-2.5 rounded-xl transition-all border text-sm font-medium ${
                    selectedTag === tag
                      ? "bg-white text-[#0c0e22] border-white shadow-sm"
                      : "bg-white/[0.045] text-white/85 border-white/10 hover:bg-white/[0.09]"
                  }`}
                >
                  <span className="flex items-center gap-2 truncate pr-2">
                    <Hash className="w-4 h-4 shrink-0" />
                    <span className="truncate">{tag}</span>
                  </span>
                  <ChevronRight className={`shrink-0 w-4 h-4 ${selectedTag === tag ? "opacity-100" : "opacity-35"}`} />
                </button>
              ))}
            </div>
          </div>

          <div className="flex-1 space-y-5 min-w-0">
            {selectedTag ? (
              <>
                <div className="glass-card rounded-[28px] p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                  <div>
                    <h2 className="text-2xl font-bold flex items-center gap-2 text-white">
                      <Hash className="w-6 h-6 text-indigo-300" />
                      {selectedTag}
                    </h2>
                    <p className="text-white/55 text-sm mt-1">
                      {tagTxs.length} transaction{tagTxs.length !== 1 ? "s" : ""} across all time
                    </p>
                  </div>

                  <div className="flex items-center gap-6">
                    <div className="text-right tabular-nums">
                      <p className="text-[11px] uppercase text-white/50 font-semibold tracking-wider">Total</p>
                      <p className="text-2xl font-bold text-white">{formatINRPrecise(tagTotalSpent)}</p>
                    </div>

                    <AlertDialog>
                      <AlertDialogTrigger
                        className={cn(
                          buttonVariants({ variant: "outline", size: "icon" }),
                          "rounded-full border-rose-400/35 bg-rose-500/20 text-rose-200 hover:bg-rose-500/35"
                        )}
                      >
                        <Trash2 className="w-4 h-4" />
                      </AlertDialogTrigger>
                      <AlertDialogContent>
                        <AlertDialogHeader>
                          <AlertDialogTitle>Delete Tag #{selectedTag}?</AlertDialogTitle>
                          <AlertDialogDescription>
                            This will untag all {tagTxs.length} expenses associated with this tag. The expenses themselves will NOT be deleted.
                          </AlertDialogDescription>
                        </AlertDialogHeader>
                        <AlertDialogFooter>
                          <AlertDialogCancel>Cancel</AlertDialogCancel>
                          <AlertDialogAction onClick={handleDeleteTag} disabled={isDeletingTag} className="bg-destructive text-white hover:bg-destructive/90">
                            {isDeletingTag ? "Deleting..." : "Yes, remove tag"}
                          </AlertDialogAction>
                        </AlertDialogFooter>
                      </AlertDialogContent>
                    </AlertDialog>
                  </div>
                </div>

                <div className="glass-card rounded-[28px] overflow-hidden">
                  {isTagTxsLoading ? (
                    <div className="p-12 flex justify-center">
                      <div className="relative flex items-center justify-center h-12 w-12">
                        <div className="absolute inset-0 rounded-full border-2 border-white/10 border-t-cyan-300 border-r-violet-400 animate-spin" />
                        <img src="/fundtrack-mark.png" alt="FundTrack" className="relative h-6 w-6 object-contain animate-pulse" />
                      </div>
                    </div>
                  ) : tagTxs.length === 0 ? (
                    <div className="p-12 text-center text-white/55 flex flex-col items-center gap-3">
                      <Receipt className="w-12 h-12 opacity-20" />
                      <p>No transactions found for this tag.</p>
                    </div>
                  ) : (
                    <div className="divide-y divide-white/[0.07]">
                      {tagTxs.map((tx: any) => {
                        const style = getCategoryStyle(tx.transactionType === "INCOME" ? "Income" : tx.category);
                        const Icon = style.icon;
                        return (
                          <div
                            key={tx.id}
                            className="p-4 hover:bg-white/[0.06] cursor-pointer transition-colors flex items-center justify-between gap-3"
                            onClick={() => {
                              setSelectedTx(tx);
                              setIsTxModalOpen(true);
                            }}
                          >
                            <div className="flex items-center gap-3.5 min-w-0">
                              <div
                                className="h-10 w-10 rounded-xl flex items-center justify-center shrink-0"
                                style={{ backgroundColor: style.bg, color: style.text }}
                              >
                                <Icon className="h-4 w-4" />
                              </div>
                              <div className="min-w-0">
                                <h4 className="font-semibold text-white truncate">{tx.description}</h4>
                                <div className="flex items-center gap-2 text-xs text-white/55 mt-0.5">
                                  <span>{tx.category}</span>
                                  <span>•</span>
                                  <span className="flex items-center gap-1">
                                    <Calendar className="w-3 h-3" />
                                    {format(new Date(tx.date || tx.createdAt), "MMM d, yyyy")}
                                  </span>
                                </div>
                              </div>
                            </div>
                            <div className="text-right tabular-nums shrink-0">
                              <p className="font-bold text-white">{formatINRPrecise(Number(tx.amount || 0))}</p>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              </>
            ) : (
              <div className="glass-card rounded-[28px] p-12 flex flex-col items-center justify-center text-center">
                <div className="w-16 h-16 rounded-2xl bg-cyan-500/20 text-cyan-200 flex items-center justify-center mb-4 border border-cyan-400/25">
                  <Hash className="w-8 h-8" />
                </div>
                <h3 className="text-xl font-bold text-white mb-2">Select a tag to view expenses</h3>
                <p className="text-white/55 max-w-md text-sm">
                  Click any tag on the left to see all expenses associated with it across time.
                </p>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Event Create / Edit Modal */}
      {activeHousehold?.householdId && (
        <EventModal
          isOpen={isEventModalOpen}
          onClose={() => {
            setIsEventModalOpen(false);
            setEditingEvent(null);
          }}
          householdId={activeHousehold.householdId}
          existingEvent={editingEvent}
          onSuccess={async (saved) => {
            await mutateEvents();
            await mutateEventSummaries();
            setSelectedEventId(saved.id);
          }}
        />
      )}

      {/* Transaction Details Modal */}
      {selectedTx && activeHousehold?.householdId && (
        <TransactionDetailsModal
          isOpen={isTxModalOpen}
          onClose={() => setIsTxModalOpen(false)}
          transaction={selectedTx}
          householdId={activeHousehold.householdId}
          onDelete={() => {
            mutateEventTxs();
            mutateEventSummaries();
            mutateTagTxs();
            setIsTxModalOpen(false);
          }}
          onUpdate={(updatedTx) => {
            setSelectedTx(updatedTx);
            mutateEventTxs();
            mutateEventSummaries();
            mutateTagTxs();
          }}
        />
      )}
    </div>
  );
}
