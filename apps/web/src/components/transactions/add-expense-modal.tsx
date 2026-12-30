"use client";

import { useState, useEffect } from "react";
import { Button } from "@/components/ui/button";
import { X, Receipt, SplitSquareHorizontal, Camera, Info } from "lucide-react";
import { fetchAuthSession } from "aws-amplify/auth";
import { createTransaction, updateTransaction } from "@/actions/transaction";
import { getHouseholdMembers, addHouseholdTag } from "@/actions/household";
import { getEvents } from "@/actions/event";
import { findMatchingEventForDate, type HouseholdEvent } from "@/lib/events";
import { Badge } from "@/components/ui/badge";
import { getUploadPresignedUrl } from "@/actions/s3";
import { useHousehold } from "@/components/providers/household-provider";
import { getISTNow } from "@/lib/format";
import { format } from "date-fns";
import { toast } from "sonner";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { ScanReceiptButton } from "@/components/transactions/scan-receipt-button";
import confetti from "canvas-confetti";

export interface ScannedReceiptData {
  amount?: number | string;
  description?: string;
  category?: string;
  date?: string;
  tags?: string[];
  file?: File | null;
  transactionType?: "EXPENSE" | "INCOME";
  isShared?: boolean;
  splitType?: "EQUAL" | "PERCENTAGE" | "EXACT" | "NONE";
  splits?: Record<string, number>;
  linkedDebtId?: string;
  eventId?: string;
}

interface AddExpenseModalProps {
  isOpen: boolean;
  onClose: () => void;
  householdId: string;
  onSuccess: (updatedTx?: any) => void;
  currentUserId?: string;
  initialData?: ScannedReceiptData | null;
  editTransaction?: any | null;
}

function toISTInputString(iso?: string): string {
  const ist = getISTNow(iso ? new Date(iso) : new Date());
  if (Number.isNaN(ist.getTime())) return getISTNow(new Date()).toISOString().slice(0, 16);
  return ist.toISOString().slice(0, 16);
}

function fromISTInputToISO(input: string): string {
  // Treat YYYY-MM-DDTHH:mm entered by user as Asia/Kolkata (+05:30)
  if (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(input)) {
    return new Date(`${input}:00+05:30`).toISOString();
  }
  const d = new Date(input);
  return Number.isNaN(d.getTime()) ? new Date().toISOString() : d.toISOString();
}

export function AddExpenseModal({
  isOpen,
  onClose,
  householdId,
  onSuccess,
  currentUserId: currentUserIdProp,
  initialData,
  editTransaction,
}: AddExpenseModalProps) {
  const { activeHousehold, currentUserId: contextUserId } = useHousehold();
  const effectiveUserId = currentUserIdProp || contextUserId || "";
  const isEditing = Boolean(editTransaction);

  const [amount, setAmount] = useState("");
  const [description, setDescription] = useState("");
  const [category, setCategory] = useState("Other");
  const [isDatetimeFocused, setIsDatetimeFocused] = useState(false);
  const [datetime, setDatetime] = useState(() => toISTInputString());
  const [paidBy, setPaidBy] = useState(effectiveUserId);
  const [isShared, setIsShared] = useState(false);
  const [splitType, setSplitType] = useState<"EQUAL" | "PERCENTAGE" | "EXACT">("EQUAL");
  const [members, setMembers] = useState<any[]>([]);
  const [splits, setSplits] = useState<Record<string, number>>({});
  const [transactionType, setTransactionType] = useState<"EXPENSE" | "INCOME">("EXPENSE");
  const [receiptFile, setReceiptFile] = useState<File | null>(null);
  const [existingReceiptUrl, setExistingReceiptUrl] = useState<string | undefined>(undefined);
  const [tags, setTags] = useState<string[]>([]);
  const [tagInput, setTagInput] = useState("");
  const [linkedDebtId, setLinkedDebtId] = useState("");
  const [eventId, setEventId] = useState("");
  const [events, setEvents] = useState<HouseholdEvent[]>([]);
  const [hasAiData, setHasAiData] = useState(false);

  const [isLoading, setIsLoading] = useState(false);
  const [recentTags, setRecentTags] = useState<string[]>([]);
  const [aiSuggestedTags, setAiSuggestedTags] = useState<string[]>([]);

  const applyScannedData = (data: ScannedReceiptData) => {
    setHasAiData(true);
    if (data.amount !== undefined && data.amount !== "") setAmount(String(data.amount));
    if (data.description) setDescription(data.description);
    if (data.category) setCategory(data.category);
    if (data.date && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(data.date)) {
      setDatetime(data.date);
    } else if (data.date && /^\d{4}-\d{2}-\d{2}$/.test(data.date)) {
      setDatetime(`${data.date}T12:00`);
    }
    if (data.file) setReceiptFile(data.file);
    if (data.tags?.length) setAiSuggestedTags(data.tags);
    if (data.transactionType) setTransactionType(data.transactionType);
    if (data.isShared !== undefined) setIsShared(data.isShared);
    if (data.splitType && data.splitType !== "NONE") setSplitType(data.splitType);
    if (data.splits) setSplits(data.splits);
    if (data.linkedDebtId) setLinkedDebtId(data.linkedDebtId);
  };

  const loadMembers = async () => {
    try {
      const session = await fetchAuthSession();
      const token = session.tokens?.idToken?.toString();
      if (!token) return;
      const [mems, evs] = await Promise.all([
        getHouseholdMembers(token, householdId),
        getEvents(token, householdId).catch(() => [] as HouseholdEvent[]),
      ]);
      setMembers(mems);
      setEvents(evs);

      if (!editTransaction && !initialData?.splits && mems.length > 0) {
        setSplits((prev) => {
          if (Object.keys(prev).length > 0) return prev;
          const defaultSplit: Record<string, number> = {};
          mems.forEach((m: any) => {
            defaultSplit[m.userId] = 0;
          });
          return defaultSplit;
        });
      }
    } catch (e) {
      console.error(e);
    }
  };

  useEffect(() => {
    if (!isOpen) return;
    loadMembers();

    if (editTransaction) {
      const txAmount = Number(editTransaction.amount || 0);
      setAmount(String(txAmount));
      setDescription(editTransaction.description || "");
      setCategory(editTransaction.category || "Other");
      setDatetime(toISTInputString(editTransaction.date || editTransaction.createdAt));
      setTransactionType(editTransaction.transactionType || "EXPENSE");
      setPaidBy(editTransaction.paidBy || effectiveUserId);
      setIsShared(Boolean(editTransaction.isShared));
      const mode =
        editTransaction.splitType === "PERCENTAGE" || editTransaction.splitType === "EXACT"
          ? editTransaction.splitType
          : "EQUAL";
      setSplitType(mode);

      // Convert stored ₹ amounts back into % when editing a PERCENTAGE split
      const storedSplits = editTransaction.splits || {};
      if (mode === "PERCENTAGE" && txAmount > 0) {
        const pctSplits: Record<string, number> = {};
        Object.entries(storedSplits).forEach(([uid, val]) => {
          pctSplits[uid] = Number(((Number(val) / txAmount) * 100).toFixed(2));
        });
        setSplits(pctSplits);
      } else {
        setSplits({ ...storedSplits });
      }

      setTags(editTransaction.tags || []);
      setTagInput("");
      setLinkedDebtId(editTransaction.linkedDebtId || "");
      setEventId(editTransaction.eventId || "");
      setReceiptFile(null);
      setExistingReceiptUrl(editTransaction.receiptUrl);
      setAiSuggestedTags([]);
      setHasAiData(false);
    } else {
      setAmount(
        initialData?.amount !== undefined && initialData?.amount !== ""
          ? String(initialData.amount)
          : ""
      );
      setDescription(initialData?.description || "");
      setCategory(initialData?.category || "Other");
      if (initialData?.date && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(initialData.date)) {
        setDatetime(initialData.date);
      } else if (initialData?.date && /^\d{4}-\d{2}-\d{2}$/.test(initialData.date)) {
        setDatetime(`${initialData.date}T12:00`);
      } else {
        setDatetime(toISTInputString());
      }
      setTransactionType(initialData?.transactionType || "EXPENSE");
      setIsShared(initialData?.isShared ?? false);
      setSplitType(
        initialData?.splitType && initialData.splitType !== "NONE"
          ? initialData.splitType
          : "EQUAL"
      );
      setSplits(initialData?.splits || {});
      setPaidBy(effectiveUserId);
      setTags(initialData?.tags && initialData.isShared !== undefined ? initialData.tags : []);
      setTagInput("");
      setLinkedDebtId(initialData?.linkedDebtId || "");
      setEventId(initialData?.eventId || "");
      setReceiptFile(initialData?.file || null);
      setExistingReceiptUrl(undefined);
      setAiSuggestedTags(initialData?.tags && initialData.isShared === undefined ? initialData.tags : []);
      setHasAiData(Boolean(initialData));
    }

    try {
      const stored = localStorage.getItem("recent_tags");
      if (stored) setRecentTags(JSON.parse(stored));
    } catch {
      // ignore storage errors
    }
  }, [isOpen, effectiveUserId, initialData, editTransaction]);

  const handleSplitChange = (userId: string, val: string) => {
    setSplits((prev) => ({
      ...prev,
      [userId]: parseFloat(val) || 0,
    }));
  };

  if (!isOpen) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!amount || !description.trim()) return;

    const totalAmount = parseFloat(amount);
    if (Number.isNaN(totalAmount) || totalAmount <= 0) {
      toast.error("Please enter a valid positive amount");
      return;
    }

    const effectiveShared = Boolean(isShared);
    let payloadSplits: Record<string, number> = {};

    if (effectiveShared) {
      if (splitType === "EQUAL") {
        // Ensure all members are present for EQUAL splits
        const memberIds =
          members.length > 0
            ? members.map((m) => m.userId)
            : Object.keys(splits).length > 0
              ? Object.keys(splits)
              : [paidBy || effectiveUserId];
        memberIds.forEach((id) => {
          if (id) payloadSplits[id] = 0;
        });
      } else if (splitType === "PERCENTAGE") {
        const totalPct = Object.values(splits).reduce((a, b) => a + Number(b || 0), 0);
        if (Math.abs(totalPct - 100) > 0.1) {
          toast.error(`Percentages must add up to 100% (currently ${totalPct.toFixed(1)}%)`);
          return;
        }
        payloadSplits = { ...splits };
      } else if (splitType === "EXACT") {
        const totalSplit = Object.values(splits).reduce((a, b) => a + Number(b || 0), 0);
        if (Math.abs(totalSplit - totalAmount) > 0.05) {
          toast.error(`Exact splits must add up to ₹${totalAmount} (currently ₹${totalSplit.toFixed(2)})`);
          return;
        }
        payloadSplits = { ...splits };
      }
    }

    setIsLoading(true);
    try {
      const session = await fetchAuthSession();
      const token = session.tokens?.idToken?.toString();
      if (!token) throw new Error("No auth token");

      let finalReceiptUrl = existingReceiptUrl;
      if (receiptFile) {
        try {
          const { uploadUrl, publicUrl } = await getUploadPresignedUrl(
            token,
            householdId,
            receiptFile.name,
            receiptFile.type
          );
          const uploadRes = await fetch(uploadUrl, {
            method: "PUT",
            headers: { "Content-Type": receiptFile.type },
            body: receiptFile,
          });
          if (!uploadRes.ok) throw new Error("S3 Upload Failed");
          finalReceiptUrl = publicUrl;
        } catch (uploadError) {
          console.error("Receipt upload failed:", uploadError);
          toast.error("Receipt upload failed — saving transaction without new photo.");
        }
      }

      for (const tag of tags) {
        if (!activeHousehold?.metadata?.tags?.includes(tag)) {
          await addHouseholdTag(token, householdId, tag);
        }
      }

      const payload = {
        amount: totalAmount,
        description: description.trim(),
        category: transactionType === "INCOME" ? "Income" : category,
        isShared: effectiveShared,
        splitType: effectiveShared ? splitType : ("NONE" as const),
        splits: effectiveShared ? payloadSplits : {},
        date: fromISTInputToISO(datetime),
        transactionType,
        paidBy: paidBy || effectiveUserId,
        receiptUrl: finalReceiptUrl,
        tags,
        linkedDebtId:
          transactionType === "EXPENSE" && category.toLowerCase() === "loan" && linkedDebtId
            ? linkedDebtId
            : undefined,
        eventId: eventId || undefined,
      };

      let savedResult: any = undefined;
      if (isEditing) {
        savedResult = await updateTransaction(token, householdId, editTransaction.SK, payload);
        toast.success("Transaction updated!");
      } else {
        await createTransaction(token, householdId, payload);
        confetti({
          particleCount: 100,
          spread: 70,
          origin: { y: 0.6 },
          colors: ["#6c7bff", "#10b981", "#ec4899"],
        });
      }

      const updatedRecentTags = Array.from(new Set([...tags, ...recentTags])).slice(0, 20);
      setRecentTags(updatedRecentTags);
      try {
        localStorage.setItem("recent_tags", JSON.stringify(updatedRecentTags));
      } catch {
        // ignore storage errors
      }

      onSuccess(savedResult);
      onClose();
    } catch (err: any) {
      console.error(err);
      toast.error(err?.message || `Failed to ${isEditing ? "update" : "create"} transaction`);
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 backdrop-blur-md p-3 animate-in fade-in duration-200">
      <div className="w-full max-w-lg rounded-[26px] border border-white/14 bg-[#111329]/95 p-5 sm:p-6 shadow-[0_24px_80px_rgba(0,0,0,0.8)] relative animate-spring-in max-h-[90vh] flex flex-col text-white">
        <button
          type="button"
          onClick={onClose}
          className="absolute right-4 top-4 rounded-full p-2 text-white/60 hover:text-white hover:bg-white/10 transition-colors z-10"
        >
          <X className="h-4 w-4" />
        </button>

        <div className="mb-4 flex items-center justify-between gap-3 pr-9 flex-shrink-0">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-2xl bg-indigo-500/20 text-indigo-300 border border-indigo-400/25">
              <Receipt className="h-5 w-5" />
            </div>
            <div>
              <h2 className="text-lg sm:text-xl font-semibold tracking-tight text-white">
                {isEditing ? "Edit Transaction" : "Add Transaction"}
              </h2>
              <p className="text-xs text-white/55">
                {isEditing
                  ? "Updates monthly summaries & tags automatically"
                  : "Record a new household expense or income"}
              </p>
            </div>
          </div>
          {!isEditing && (
            <ScanReceiptButton
              onScanSuccess={applyScannedData}
              className="hidden sm:inline-flex h-8 px-3 text-xs"
            />
          )}
        </div>

        <form onSubmit={handleSubmit} className="flex-1 overflow-y-auto pr-1 pb-2 custom-scrollbar">
          <div className="space-y-4">
            {!isEditing && (
              <div className="sm:hidden">
                <ScanReceiptButton onScanSuccess={applyScannedData} className="w-full h-10" />
              </div>
            )}

            {hasAiData && !isEditing && (
              <div className="bg-gradient-to-r from-purple-500/15 via-pink-500/10 to-indigo-500/15 border border-purple-400/30 text-purple-100 p-3 rounded-2xl text-sm flex items-center gap-2.5">
                <span className="text-base">✨</span>
                <div>
                  <span className="font-semibold block text-xs">AI Extracted Details</span>
                  <span className="text-[11px] text-white/65">
                    Please review and confirm the auto-filled fields below.
                  </span>
                </div>
              </div>
            )}

            {/* Transaction Type Toggle */}
            <div className="flex rounded-full border border-white/12 p-1 bg-white/[0.05]">
              <button
                type="button"
                className={`flex-1 rounded-full py-1.5 text-sm font-medium transition-all ${
                  transactionType === "EXPENSE"
                    ? "bg-white text-[#0c0e22] shadow-sm"
                    : "text-white/60 hover:text-white"
                }`}
                onClick={() => setTransactionType("EXPENSE")}
              >
                Expense
              </button>
              <button
                type="button"
                className={`flex-1 rounded-full py-1.5 text-sm font-medium transition-all ${
                  transactionType === "INCOME"
                    ? "bg-emerald-400 text-[#052e16] shadow-sm"
                    : "text-white/60 hover:text-white"
                }`}
                onClick={() => setTransactionType("INCOME")}
              >
                Income
              </button>
            </div>

            <div className="space-y-1.5">
              <label className="text-xs font-medium text-white/70">Amount (₹)</label>
              <input
                type="number"
                step="0.01"
                required
                className="flex h-12 w-full rounded-xl border border-white/14 bg-white/[0.06] px-3.5 py-2 text-lg font-bold text-white tabular-nums placeholder:text-white/35 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
                placeholder="0.00"
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
                disabled={isLoading}
              />
            </div>

            <div className="space-y-4">
              <div className="space-y-1.5">
                <label className="text-xs font-medium text-white/70">Description</label>
                <input
                  required
                  className="flex h-10 w-full rounded-xl border border-white/14 bg-white/[0.06] px-3.5 py-2 text-sm text-white placeholder:text-white/35 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
                  placeholder="e.g. Groceries"
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  disabled={isLoading}
                />
              </div>

              <div className={`grid gap-3 ${transactionType === "EXPENSE" ? "grid-cols-2" : "grid-cols-1"}`}>
                <div className="space-y-1.5">
                  <label className="text-xs font-medium text-white/70">Date & Time (IST)</label>
                  <input
                    type={isDatetimeFocused ? "datetime-local" : "text"}
                    required
                    onFocus={() => setIsDatetimeFocused(true)}
                    onBlur={() => setIsDatetimeFocused(false)}
                    className="flex h-10 w-full rounded-xl border border-white/14 bg-white/[0.06] px-3 py-2 text-sm text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
                    value={
                      isDatetimeFocused
                        ? datetime
                        : datetime
                          ? format(new Date(datetime), "dd/MM/yyyy, hh:mm a")
                          : ""
                    }
                    onChange={(e) => setDatetime(e.target.value)}
                    disabled={isLoading}
                  />
                </div>

                {transactionType === "EXPENSE" && (
                  <div className="space-y-1.5">
                    <label className="text-xs font-medium text-white/70">Category</label>
                    <Select
                      value={category}
                      onValueChange={(val: any) => setCategory(val || "Other")}
                      disabled={isLoading}
                    >
                      <SelectTrigger className="flex h-10 w-full rounded-xl border border-white/14 bg-white/[0.06] px-3 py-2 text-sm text-white">
                        <SelectValue placeholder="Select category" />
                      </SelectTrigger>
                      <SelectContent>
                        {(activeHousehold?.categories || ["Other"]).map((cat) => (
                          <SelectItem key={cat} value={cat}>
                            {cat}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                )}
              </div>

              {/* Event Picker */}
              {events.length > 0 && (() => {
                const txDayKey = datetime ? datetime.slice(0, 10) : "";
                const suggestedEvent =
                  !isEditing && !eventId && txDayKey
                    ? findMatchingEventForDate(events, txDayKey)
                    : null;
                const visibleEvents = events.filter(
                  (ev) => ev.status !== "COMPLETED" || ev.id === eventId
                );
                const selectedEventObj = events.find((ev) => ev.id === eventId);

                return (
                  <div className="space-y-1.5">
                    <label className="text-xs font-medium text-white/70">Event (Optional)</label>
                    <Select
                      value={eventId || "none"}
                      onValueChange={(val: any) => setEventId(val === "none" ? "" : val || "")}
                      disabled={isLoading}
                    >
                      <SelectTrigger className="flex h-10 w-full rounded-xl border border-white/14 bg-white/[0.06] px-3 py-2 text-sm text-white">
                        <SelectValue placeholder="-- None --">
                          {selectedEventObj
                            ? `${selectedEventObj.emoji || "🎉"} ${selectedEventObj.name}`
                            : "-- None --"}
                        </SelectValue>
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="none">-- None --</SelectItem>
                        {visibleEvents.map((ev) => (
                          <SelectItem key={ev.id} value={ev.id}>
                            {ev.emoji || "🎉"} {ev.name}
                            {ev.status === "COMPLETED" ? " (Completed)" : ""}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                    {suggestedEvent && (
                      <button
                        type="button"
                        onClick={() => setEventId(suggestedEvent.id)}
                        className="inline-flex items-center gap-1.5 rounded-full border border-indigo-400/35 bg-indigo-500/15 hover:bg-indigo-500/25 px-3 py-1 text-[11px] font-medium text-indigo-200 transition-colors"
                      >
                        ✨ Attach to {suggestedEvent.emoji || "🎉"} {suggestedEvent.name}?
                      </button>
                    )}
                  </div>
                );
              })()}

              {/* Paid By Selector */}
              {members.length > 0 && (
                <div className="space-y-1.5">
                  <label className="text-xs font-medium text-white/70">
                    {transactionType === "INCOME" ? "Received By" : "Paid By"}
                  </label>
                  <Select
                    value={paidBy || effectiveUserId}
                    onValueChange={(val: any) => setPaidBy(val || effectiveUserId)}
                    disabled={isLoading}
                  >
                    <SelectTrigger className="flex h-10 w-full rounded-xl border border-white/14 bg-white/[0.06] px-3 py-2 text-sm text-white">
                      <SelectValue placeholder="Select member">
                        {members.find((m) => m.userId === (paidBy || effectiveUserId))?.userName ||
                          "Select member"}
                      </SelectValue>
                    </SelectTrigger>
                    <SelectContent>
                      {members.map((m) => (
                        <SelectItem key={m.userId} value={m.userId}>
                          {m.userName || m.userId}
                          {m.userId === effectiveUserId ? " (You)" : ""}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
              )}

              {transactionType === "EXPENSE" &&
                category.toLowerCase() === "loan" &&
                activeHousehold?.metadata?.debts &&
                activeHousehold.metadata.debts.length > 0 && (
                  <div className="space-y-1.5">
                    <label className="text-xs font-medium text-white/70">Link to Debt (Optional)</label>
                    <Select
                      value={linkedDebtId || "none"}
                      onValueChange={(val: any) => setLinkedDebtId(val === "none" ? "" : val || "")}
                      disabled={isLoading}
                    >
                      <SelectTrigger className="flex h-10 w-full rounded-xl border border-white/14 bg-white/[0.06] px-3 py-2 text-sm text-white">
                        <SelectValue placeholder="-- None --">
                          {linkedDebtId && linkedDebtId !== "none"
                            ? activeHousehold.metadata.debts.find((d: any) => d.id === linkedDebtId)?.name
                            : "-- None --"}
                        </SelectValue>
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="none">-- None --</SelectItem>
                        {activeHousehold.metadata.debts.map((d: any) => (
                          <SelectItem key={d.id} value={d.id}>
                            {d.name}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                )}
            </div>

            {/* Tags Input */}
            <div className="space-y-2">
              <label className="text-xs font-medium text-white/70">Tags / Events</label>
              {tags.length > 0 && (
                <div className="flex flex-wrap gap-2">
                  {tags.map((tag) => (
                    <Badge
                      key={tag}
                      variant="secondary"
                      className="px-2.5 py-1 flex items-center gap-1 bg-white/12 text-white border border-white/14"
                    >
                      #{tag}
                      <button
                        type="button"
                        className="flex items-center justify-center rounded-full hover:bg-white/15 p-0.5 transition-colors focus:outline-none"
                        onClick={(e) => {
                          e.preventDefault();
                          e.stopPropagation();
                          setTags(tags.filter((t) => t !== tag));
                        }}
                      >
                        <X className="h-3 w-3 text-white/70 hover:text-rose-300" />
                      </button>
                    </Badge>
                  ))}
                </div>
              )}
              <div className="flex gap-2">
                <input
                  type="text"
                  placeholder="e.g. #Goa2026"
                  value={tagInput}
                  onChange={(e) => setTagInput(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" && tagInput.trim()) {
                      e.preventDefault();
                      const normalizedTag = tagInput.trim().startsWith("#")
                        ? tagInput.trim().substring(1)
                        : tagInput.trim();
                      if (normalizedTag && !tags.includes(normalizedTag)) {
                        setTags([...tags, normalizedTag]);
                      }
                      setTagInput("");
                    }
                  }}
                  className="flex h-10 w-full rounded-xl border border-white/14 bg-white/[0.06] px-3 py-2 text-sm text-white placeholder:text-white/35 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
                  disabled={isLoading}
                />
                <Button
                  type="button"
                  variant="outline"
                  className="rounded-xl border-white/15 bg-white/[0.06] hover:bg-white/12 text-white"
                  onClick={() => {
                    if (tagInput.trim()) {
                      const normalizedTag = tagInput.trim().startsWith("#")
                        ? tagInput.trim().substring(1)
                        : tagInput.trim();
                      if (normalizedTag && !tags.includes(normalizedTag)) {
                        setTags([...tags, normalizedTag]);
                      }
                      setTagInput("");
                    }
                  }}
                  disabled={!tagInput.trim() || isLoading}
                >
                  Add
                </Button>
              </div>

              {(() => {
                const allAvailable = Array.from(
                  new Set([
                    ...aiSuggestedTags,
                    ...recentTags,
                    ...(activeHousehold?.metadata?.tags || []),
                  ])
                ).filter((t) => !tags.includes(t));

                const searchStr = tagInput.trim().replace(/^#/, "").toLowerCase();
                const displayTags = (
                  searchStr
                    ? allAvailable.filter((t) => t.toLowerCase().includes(searchStr))
                    : allAvailable
                ).slice(0, 8);

                if (displayTags.length === 0) return null;

                return (
                  <div className="pt-1">
                    <p className="text-[11px] text-white/50 mb-1.5 flex items-center gap-1">
                      <span className="text-indigo-300">✨</span> Recommended Tags
                    </p>
                    <div className="flex flex-wrap gap-1.5">
                      {displayTags.map((t: string) => {
                        const isAiSuggested = aiSuggestedTags.includes(t);
                        return (
                          <Badge
                            key={t}
                            variant="outline"
                            className={`cursor-pointer transition-colors text-xs font-normal border-dashed ${
                              isAiSuggested
                                ? "border-indigo-400/60 text-indigo-200 hover:bg-indigo-500/15"
                                : "border-white/18 text-white/75 hover:bg-white/10"
                            }`}
                            onClick={() => {
                              setTags([...tags, t]);
                              setTagInput("");
                            }}
                          >
                            + #{t}
                          </Badge>
                        );
                      })}
                    </div>
                  </div>
                );
              })()}
            </div>

            {/* Receipt Upload */}
            <div className="space-y-2">
              <label className="text-xs font-medium text-white/70 flex items-center gap-1.5">
                <Camera className="h-3.5 w-3.5" />
                Receipt Photo (Optional)
              </label>
              <input
                type="file"
                accept="image/*"
                onChange={(e) => setReceiptFile(e.target.files?.[0] || null)}
                disabled={isLoading}
                className="flex w-full rounded-xl border border-white/14 bg-white/[0.06] px-3 py-2 text-xs text-white/80 file:mr-3 file:border-0 file:bg-white/12 file:text-white file:rounded-lg file:px-2.5 file:py-1 file:text-xs file:font-medium"
              />
              {receiptFile && (
                <div className="text-xs bg-indigo-500/15 text-indigo-200 border border-indigo-400/25 rounded-xl px-3 py-2 flex items-center justify-between font-medium">
                  <span className="truncate max-w-[220px]">
                    📎 {receiptFile.name || "scanned-receipt.jpg"}
                  </span>
                  <button
                    type="button"
                    onClick={() => setReceiptFile(null)}
                    className="text-rose-300 hover:underline ml-2"
                  >
                    Remove
                  </button>
                </div>
              )}
              {!receiptFile && existingReceiptUrl && (
                <div className="text-xs bg-white/[0.06] text-white/75 border border-white/12 rounded-xl px-3 py-2 flex items-center justify-between">
                  <span>Existing receipt attached</span>
                  <button
                    type="button"
                    onClick={() => setExistingReceiptUrl(undefined)}
                    className="text-rose-300 hover:underline ml-2"
                  >
                    Remove
                  </button>
                </div>
              )}
            </div>

            {/* Split Toggle (Expenses & Income) */}
            <div className="border border-white/12 rounded-2xl overflow-hidden bg-white/[0.04]">
              <div
                className="flex items-center justify-between p-4 cursor-pointer hover:bg-white/[0.05] transition-colors"
                onClick={() => setIsShared(!isShared)}
              >
                <div className="flex items-center gap-3">
                  <div
                    className={`p-2 rounded-xl ${
                      isShared
                        ? transactionType === "INCOME"
                          ? "bg-emerald-500/25 text-emerald-200"
                          : "bg-indigo-500/25 text-indigo-200"
                        : "bg-white/10 text-white/55"
                    }`}
                  >
                    <SplitSquareHorizontal className="h-4 w-4" />
                  </div>
                  <div>
                    <h3 className="font-medium text-sm text-white">
                      {transactionType === "INCOME" ? "Split this income" : "Split this expense"}
                    </h3>
                    <p className="text-xs text-white/55">
                      {transactionType === "INCOME"
                        ? "Divide this income among household members"
                        : "Share this cost with household members"}
                    </p>
                  </div>
                </div>
                <div className="relative inline-flex h-5 w-9 shrink-0 cursor-pointer items-center justify-center rounded-full">
                  <input type="checkbox" className="sr-only" checked={isShared} readOnly />
                  <span
                    className={`flex h-5 w-9 rounded-full transition-colors ${
                      isShared
                        ? transactionType === "INCOME"
                          ? "bg-emerald-500"
                          : "bg-indigo-500"
                        : "bg-white/20"
                    }`}
                  />
                  <span
                    className={`absolute left-0.5 inline-block h-4 w-4 rounded-full bg-white transition-transform ${
                      isShared ? "translate-x-4" : "translate-x-0"
                    }`}
                  />
                </div>
              </div>

              {isShared && (
                <div className="p-4 border-t border-white/10 space-y-4">
                  <div className="space-y-2">
                    <div className="flex items-center gap-2">
                      <label className="text-[11px] font-semibold uppercase tracking-wider text-white/55">
                        Split Method
                      </label>
                      <Tooltip>
                        <TooltipTrigger type="button" className="text-white/50 hover:text-white">
                          <Info className="h-3.5 w-3.5" />
                        </TooltipTrigger>
                        <TooltipContent>
                          <p className="w-[200px] text-xs">
                            <strong>Equally:</strong> Divided evenly among members.
                            <br />
                            <strong>Percentage:</strong> Define the % each person{" "}
                            {transactionType === "INCOME" ? "receives" : "owes"}.
                            <br />
                            <strong>Exact:</strong> Define the exact ₹ each person{" "}
                            {transactionType === "INCOME" ? "receives" : "owes"}.
                          </p>
                        </TooltipContent>
                      </Tooltip>
                    </div>
                    <div className="flex gap-2">
                      {(["EQUAL", "PERCENTAGE", "EXACT"] as const).map((type) => (
                        <Button
                          key={type}
                          type="button"
                          variant={splitType === type ? "default" : "outline"}
                          size="sm"
                          className={`flex-1 rounded-full ${
                            splitType === type
                              ? "bg-white text-[#0c0e22] hover:bg-white/90"
                              : "border-white/14 bg-white/[0.05] text-white/75 hover:bg-white/12"
                          }`}
                          onClick={() => {
                            setSplitType(type);
                            const defaultSplit: Record<string, number> = {};
                            members.forEach((m) => (defaultSplit[m.userId] = 0));
                            setSplits(defaultSplit);
                          }}
                        >
                          {type === "EQUAL" ? "Equally" : type === "PERCENTAGE" ? "Percentage" : "Exact"}
                        </Button>
                      ))}
                    </div>
                  </div>

                  {splitType !== "EQUAL" ? (
                    <div className="space-y-2.5 pt-1">
                      <label className="text-[11px] font-semibold uppercase tracking-wider text-white/55">
                        Member Splits
                      </label>
                      <div className="space-y-2">
                        {members.map((m) => (
                          <div key={m.userId} className="flex items-center justify-between gap-3">
                            <span className="text-sm font-medium text-white truncate flex-1">
                              {m.userName || "Unknown"}
                            </span>
                            <div className="flex items-center gap-2 w-1/3 relative">
                              <input
                                type="number"
                                step="0.01"
                                className="flex h-9 w-full rounded-xl border border-white/14 bg-white/[0.06] px-3 py-1 text-sm text-white text-right pr-7 tabular-nums focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-primary"
                                placeholder="0"
                                value={splits[m.userId] || ""}
                                onChange={(e) => handleSplitChange(m.userId, e.target.value)}
                              />
                              <span className="absolute right-3 text-xs text-white/55 pointer-events-none">
                                {splitType === "PERCENTAGE" ? "%" : "₹"}
                              </span>
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>
                  ) : (
                    <p className="text-xs text-white/55 text-center italic py-1">
                      Split equally among all {members.length} members.
                    </p>
                  )}
                </div>
              )}
            </div>

            <div className="mt-4 flex gap-3 pt-4 border-t border-white/10">
              <Button
                type="button"
                variant="outline"
                className="flex-1 rounded-full border-white/15 bg-white/[0.06] text-white hover:bg-white/12"
                onClick={onClose}
              >
                Cancel
              </Button>
              <Button
                type="submit"
                className="flex-1 rounded-full bg-white text-[#0c0e22] hover:bg-white/90 font-semibold"
                disabled={isLoading}
              >
                {isLoading ? "Saving..." : isEditing ? "Save Changes" : "Save Transaction"}
              </Button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
}
