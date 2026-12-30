"use client";

import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { X, Receipt, User, Loader2, Trash2, Pencil, Copy } from "lucide-react";
import { fetchAuthSession } from "aws-amplify/auth";
import { getHouseholdMembers, addHouseholdTag } from "@/actions/household";
import { getDownloadPresignedUrl } from "@/actions/s3";
import { deleteTransaction, updateTransactionTags, updateTransactionDebtLink, updateTransactionEventLink } from "@/actions/transaction";
import { getEvents } from "@/actions/event";
import type { HouseholdEvent } from "@/lib/events";
import { useHousehold } from "@/components/providers/household-provider";
import { getCategoryStyle } from "@/lib/category-style";
import { formatINRPrecise } from "@/lib/format";
import { Badge } from "@/components/ui/badge";
import { AddExpenseModal } from "@/components/transactions/add-expense-modal";
import { format } from "date-fns";
import { toast } from "sonner";
import confetti from "canvas-confetti";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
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

interface TransactionDetailsModalProps {
  isOpen: boolean;
  onClose: () => void;
  transaction: any;
  householdId: string;
  onDelete?: () => void;
  onUpdate?: (updatedTx: any) => void;
}

export function TransactionDetailsModal({
  isOpen,
  onClose,
  transaction,
  householdId,
  onDelete,
  onUpdate,
}: TransactionDetailsModalProps) {
  const [members, setMembers] = useState<any[]>([]);
  const [isLoading, setIsLoading] = useState(false);
  const [isDeleting, setIsDeleting] = useState(false);
  const [isOpeningReceipt, setIsOpeningReceipt] = useState(false);
  const [viewerUrl, setViewerUrl] = useState<string | null>(null);
  const [isEditOpen, setIsEditOpen] = useState(false);
  const [isDuplicateOpen, setIsDuplicateOpen] = useState(false);
  const { activeHousehold, currentUserId } = useHousehold();

  const [tags, setTags] = useState<string[]>([]);
  const [tagInput, setTagInput] = useState("");
  const [isEditingTags, setIsEditingTags] = useState(false);

  const [isEditingDebt, setIsEditingDebt] = useState(false);
  const [selectedDebtId, setSelectedDebtId] = useState("");

  const [events, setEvents] = useState<HouseholdEvent[]>([]);
  const [isEditingEvent, setIsEditingEvent] = useState(false);
  const [selectedEventId, setSelectedEventId] = useState("");

  useEffect(() => {
    if (transaction) {
      setTags(transaction.tags || []);
      setSelectedDebtId(transaction.linkedDebtId || "");
      setSelectedEventId(transaction.eventId || "");
      setIsEditingTags(false);
      setIsEditingDebt(false);
      setIsEditingEvent(false);
      setTagInput("");
    }
  }, [transaction]);

  const loadMembers = async () => {
    setIsLoading(true);
    try {
      const session = await fetchAuthSession();
      const token = session.tokens?.idToken?.toString();
      if (token && householdId) {
        const [mems, evs] = await Promise.all([
          getHouseholdMembers(token, householdId),
          getEvents(token, householdId).catch(() => [] as HouseholdEvent[]),
        ]);
        setMembers(mems);
        setEvents(evs);
      }
    } catch (err) {
      console.error(err);
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    if (isOpen && transaction) {
      loadMembers();
    }
  }, [isOpen, transaction]);

  const handleSaveTags = async () => {
    try {
      const session = await fetchAuthSession();
      const token = session.tokens?.idToken?.toString();
      if (!token) return;

      for (const tag of tags) {
        if (!activeHousehold?.metadata?.tags?.includes(tag)) {
          await addHouseholdTag(token, householdId, tag);
        }
      }

      await updateTransactionTags(token, householdId, transaction.SK, tags);
      setIsEditingTags(false);
      toast.success("Tags updated successfully");
      if (onUpdate) {
        onUpdate({ ...transaction, tags });
      } else if (onDelete) {
        onDelete();
      }
    } catch {
      toast.error("Failed to update tags");
    }
  };

  const handleViewReceipt = async () => {
    if (!transaction?.receiptUrl) return;
    try {
      setIsOpeningReceipt(true);
      const session = await fetchAuthSession();
      const token = session.tokens?.idToken?.toString();
      if (token) {
        const presignedUrl = await getDownloadPresignedUrl(token, transaction.receiptUrl);
        setViewerUrl(presignedUrl);
      }
    } catch (err) {
      console.error("Failed to open receipt", err);
      toast.error("Failed to securely open receipt");
    } finally {
      setIsOpeningReceipt(false);
    }
  };

  const handleDelete = async () => {
    setIsDeleting(true);
    const txToDelete = transaction;
    try {
      const session = await fetchAuthSession();
      const token = session.tokens?.idToken?.toString();
      if (!token) throw new Error("Not authenticated");

      let undone = false;
      const timer = setTimeout(async () => {
        if (undone) return;
        try {
          await deleteTransaction(token, householdId, txToDelete.SK);
          if (onDelete) onDelete();
        } catch (err) {
          console.error(err);
          toast.error("Failed to delete transaction");
        }
      }, 5000);

      confetti({
        particleCount: 30,
        spread: 70,
        origin: { y: 0.8 },
        colors: ["#ff5c7c", "#9ca5c8", "#64748b"],
        startVelocity: 20,
        gravity: 1.2,
        scalar: 0.7,
        ticks: 120,
        shapes: ["circle", "square"],
      });

      toast(`Deleted "${txToDelete.description}"`, {
        duration: 5000,
        action: {
          label: "Undo",
          onClick: () => {
            undone = true;
            clearTimeout(timer);
            toast.success("Deletion canceled");
            if (onDelete) onDelete();
          },
        },
      });

      onClose();
    } catch (e) {
      console.error(e);
      toast.error("Failed to delete transaction");
    } finally {
      setIsDeleting(false);
    }
  };

  const handleSaveDebtLink = async () => {
    try {
      const session = await fetchAuthSession();
      const token = session.tokens?.idToken?.toString();
      if (!token) return;

      const debtToSave = selectedDebtId === "" ? undefined : selectedDebtId;
      await updateTransactionDebtLink(token, householdId, transaction.SK, debtToSave);
      toast.success("Debt link updated");
      setIsEditingDebt(false);

      if (onUpdate) {
        onUpdate({
          ...transaction,
          linkedDebtId: debtToSave,
        });
      }
    } catch {
      toast.error("Failed to update debt link");
    }
  };

  const handleSaveEventLink = async () => {
    try {
      const session = await fetchAuthSession();
      const token = session.tokens?.idToken?.toString();
      if (!token) return;

      const eventToSave = selectedEventId === "" ? undefined : selectedEventId;
      await updateTransactionEventLink(token, householdId, transaction.SK, eventToSave);
      toast.success("Event link updated");
      setIsEditingEvent(false);

      if (onUpdate) {
        onUpdate({
          ...transaction,
          eventId: eventToSave,
        });
      }
    } catch {
      toast.error("Failed to update event link");
    }
  };

  if (!isOpen || !transaction) return null;

  const getMemberName = (id: string) => {
    const m = members.find((mem) => mem.userId === id);
    return m?.userName || "Unknown";
  };

  const payerName = getMemberName(transaction.paidBy);
  const isIncome = transaction.transactionType === "INCOME";
  const style = getCategoryStyle(isIncome ? "Income" : transaction.category);
  const Icon = style.icon;

  if (isEditOpen) {
    return (
      <AddExpenseModal
        isOpen={true}
        onClose={() => setIsEditOpen(false)}
        householdId={householdId}
        currentUserId={currentUserId || undefined}
        editTransaction={transaction}
        onSuccess={(updatedTx) => {
          setIsEditOpen(false);
          if (updatedTx && onUpdate) {
            onUpdate(updatedTx);
          }
          // Trigger parent reload so prevMonth / monthly summaries stay synced if date changed
          if (onDelete) onDelete();
          onClose();
        }}
      />
    );
  }

  if (isDuplicateOpen) {
    return (
      <AddExpenseModal
        isOpen={true}
        onClose={() => setIsDuplicateOpen(false)}
        householdId={householdId}
        currentUserId={currentUserId || undefined}
        initialData={{
          amount: transaction.amount,
          description: transaction.description,
          category: transaction.category,
          transactionType: transaction.transactionType || "EXPENSE",
          isShared: Boolean(transaction.isShared),
          splitType: transaction.splitType || "NONE",
          splits: transaction.splits || {},
          tags: transaction.tags || [],
          linkedDebtId: transaction.linkedDebtId,
          eventId: transaction.eventId,
        }}
        onSuccess={() => {
          setIsDuplicateOpen(false);
          if (onDelete) onDelete();
          onClose();
        }}
      />
    );
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 backdrop-blur-md p-3 animate-in fade-in duration-200">
      <div className="w-full max-w-md rounded-[26px] border border-white/14 bg-[#111329]/95 shadow-[0_24px_80px_rgba(0,0,0,0.8)] relative animate-spring-in flex flex-col max-h-[90vh] overflow-hidden text-white">
        <button
          type="button"
          onClick={onClose}
          className="absolute right-4 top-4 rounded-full p-2 text-white/60 hover:text-white hover:bg-white/10 transition-colors z-10"
        >
          <X className="h-4 w-4" />
        </button>

        <div className="overflow-y-auto p-6 space-y-5 custom-scrollbar">
          <div>
            <div
              className="flex h-12 w-12 items-center justify-center rounded-2xl mb-4"
              style={{ backgroundColor: style.bg, color: style.text }}
            >
              <Icon className="h-6 w-6" />
            </div>
            <h2 className="text-2xl font-bold tracking-tight pr-8">{transaction.description}</h2>
            <div className="flex items-center gap-2 text-xs text-white/55 mt-1.5">
              <span className="bg-white/[0.08] border border-white/12 px-2.5 py-0.5 rounded-full text-white/80">
                {transaction.category}
              </span>
              <span>•</span>
              <span>{format(new Date(transaction.date || transaction.createdAt), "dd MMM yyyy, hh:mm a")}</span>
            </div>

            <div className="mt-5 flex flex-col items-center justify-center p-6 rounded-2xl border border-white/12 bg-white/[0.04]">
              <span className="text-[11px] font-semibold text-white/50 uppercase tracking-wider mb-1">
                {isIncome ? "Total Income" : "Total Amount"}
              </span>
              <span className={`text-4xl font-bold tabular-nums ${isIncome ? "text-emerald-300" : "text-white"}`}>
                {isIncome ? "+" : ""}
                {formatINRPrecise(Number(transaction.amount || 0))}
              </span>
              <span className="text-xs text-white/55 mt-2">
                {isIncome ? "Received by " : "Paid by "}
                <strong className="text-white">{payerName}</strong>
              </span>
            </div>

            {transaction.receiptUrl && (
              <div className="mt-3">
                <button
                  type="button"
                  onClick={handleViewReceipt}
                  disabled={isOpeningReceipt}
                  className="flex items-center justify-center gap-2 w-full py-2.5 rounded-full border border-white/14 bg-white/[0.06] hover:bg-white/[0.12] text-indigo-200 text-sm font-medium transition-colors disabled:opacity-50"
                >
                  {isOpeningReceipt ? <Loader2 className="h-4 w-4 animate-spin" /> : <Receipt className="h-4 w-4" />}
                  {isOpeningReceipt ? "Securely Opening..." : "View Original Receipt"}
                </button>
              </div>
            )}
          </div>

          {/* Linked Debt Section */}
          {!isIncome &&
            activeHousehold?.metadata?.debts &&
            activeHousehold.metadata.debts.length > 0 && (
              <div className="border-t border-white/10 pt-4">
                <div className="flex items-center justify-between mb-2">
                  <h3 className="text-xs font-semibold uppercase tracking-wider text-white/55">
                    Linked Debt
                  </h3>
                  {!isEditingDebt && (
                    <button
                      type="button"
                      onClick={() => setIsEditingDebt(true)}
                      className="text-xs text-indigo-300 hover:underline font-medium"
                    >
                      Edit Link
                    </button>
                  )}
                </div>

                {!isEditingDebt ? (
                  <div className="flex items-center gap-2">
                    {transaction.linkedDebtId ? (
                      <Badge variant="outline" className="text-rose-300 border-rose-400/30 bg-rose-500/15">
                        {activeHousehold.metadata.debts.find((d: any) => d.id === transaction.linkedDebtId)?.name ||
                          "Unknown Debt"}
                      </Badge>
                    ) : (
                      <span className="text-xs text-white/45">Not linked to any debt</span>
                    )}
                  </div>
                ) : (
                  <div className="flex gap-2">
                    <Select
                      value={selectedDebtId || "none"}
                      onValueChange={(val: any) => setSelectedDebtId(val === "none" ? "" : val || "")}
                    >
                      <SelectTrigger className="flex h-9 flex-1 rounded-xl border border-white/14 bg-white/[0.06] px-3 py-1 text-sm text-white">
                        <SelectValue placeholder="-- None --">
                          {selectedDebtId && selectedDebtId !== "none"
                            ? activeHousehold.metadata.debts.find((d: any) => d.id === selectedDebtId)?.name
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
                    <Button size="sm" className="rounded-xl" onClick={handleSaveDebtLink}>
                      Save
                    </Button>
                  </div>
                )}
              </div>
            )}

          {/* Event Section */}
          {events.length > 0 && (
            <div className="border-t border-white/10 pt-4">
              <div className="flex items-center justify-between mb-2">
                <h3 className="text-xs font-semibold uppercase tracking-wider text-white/55">
                  Event
                </h3>
                {!isEditingEvent && (
                  <button
                    type="button"
                    onClick={() => setIsEditingEvent(true)}
                    className="text-xs text-indigo-300 hover:underline font-medium"
                  >
                    Edit Event
                  </button>
                )}
              </div>

              {!isEditingEvent ? (
                <div className="flex items-center gap-2">
                  {transaction.eventId ? (() => {
                    const ev = events.find((e) => e.id === transaction.eventId);
                    return ev ? (
                      <Badge
                        variant="outline"
                        className="text-white border-white/20"
                        style={{ backgroundColor: `${ev.color || "#3b82f6"}2a` }}
                      >
                        {ev.emoji || "🎉"} {ev.name}
                      </Badge>
                    ) : (
                      <span className="text-xs text-white/45">Linked event removed</span>
                    );
                  })() : (
                    <span className="text-xs text-white/45">Not linked to any event</span>
                  )}
                </div>
              ) : (
                <div className="flex gap-2">
                  <Select
                    value={selectedEventId || "none"}
                    onValueChange={(val: any) => setSelectedEventId(val === "none" ? "" : val || "")}
                  >
                    <SelectTrigger className="flex h-9 flex-1 rounded-xl border border-white/14 bg-white/[0.06] px-3 py-1 text-sm text-white">
                      <SelectValue placeholder="-- None --">
                        {selectedEventId && selectedEventId !== "none"
                          ? (() => {
                              const ev = events.find((e) => e.id === selectedEventId);
                              return ev ? `${ev.emoji || "🎉"} ${ev.name}` : "-- None --";
                            })()
                          : "-- None --"}
                      </SelectValue>
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="none">-- None --</SelectItem>
                      {events.map((ev) => (
                        <SelectItem key={ev.id} value={ev.id}>
                          {ev.emoji || "🎉"} {ev.name}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  <Button size="sm" className="rounded-xl" onClick={handleSaveEventLink}>
                    Save
                  </Button>
                </div>
              )}
            </div>
          )}

          {/* Tags Section */}
          <div className="border-t border-white/10 pt-4">
            <div className="flex items-center justify-between mb-2">
              <h3 className="text-xs font-semibold uppercase tracking-wider text-white/55">
                Tags / Events
              </h3>
              {!isEditingTags && (
                <button
                  type="button"
                  onClick={() => setIsEditingTags(true)}
                  className="text-xs text-indigo-300 hover:underline font-medium"
                >
                  Edit Tags
                </button>
              )}
            </div>

            {!isEditingTags ? (
              <div className="flex flex-wrap gap-2">
                {tags.length > 0 ? (
                  tags.map((tag) => (
                    <Badge key={tag} variant="secondary" className="bg-white/10 text-white border border-white/12">
                      #{tag}
                    </Badge>
                  ))
                ) : (
                  <span className="text-xs text-white/45">No tags</span>
                )}
              </div>
            ) : (
              <div className="space-y-3">
                <div className="flex flex-wrap gap-2">
                  {tags.map((tag) => (
                    <Badge
                      key={tag}
                      variant="secondary"
                      className="px-2 py-1 flex items-center gap-1 bg-white/12 text-white"
                    >
                      #{tag}
                      <button
                        type="button"
                        className="flex items-center justify-center rounded-full hover:bg-white/15 p-0.5"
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
                <div className="flex gap-2">
                  <input
                    type="text"
                    placeholder="e.g. #Goa2026"
                    value={tagInput}
                    onChange={(e) => setTagInput(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" && tagInput.trim()) {
                        e.preventDefault();
                        const normalized = tagInput.trim().startsWith("#")
                          ? tagInput.trim().substring(1)
                          : tagInput.trim();
                        if (normalized && !tags.includes(normalized)) setTags([...tags, normalized]);
                        setTagInput("");
                      }
                    }}
                    className="flex h-9 w-full rounded-xl border border-white/14 bg-white/[0.06] px-3 py-1 text-sm text-white placeholder:text-white/35 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
                  />
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    className="rounded-xl border-white/14 bg-white/[0.06] text-white"
                    onClick={() => {
                      if (tagInput.trim()) {
                        const normalized = tagInput.trim().startsWith("#")
                          ? tagInput.trim().substring(1)
                          : tagInput.trim();
                        if (normalized && !tags.includes(normalized)) setTags([...tags, normalized]);
                        setTagInput("");
                      }
                    }}
                    disabled={!tagInput.trim()}
                  >
                    Add
                  </Button>
                </div>

                {activeHousehold?.metadata?.tags && activeHousehold.metadata.tags.length > 0 && (
                  <div className="flex flex-wrap gap-1.5">
                    {activeHousehold.metadata.tags
                      .filter((t: string) => !tags.includes(t))
                      .slice(0, 8)
                      .map((t: string) => (
                        <Badge
                          key={t}
                          variant="outline"
                          className="cursor-pointer border-white/18 text-white/75 hover:bg-white/10 text-xs font-normal"
                          onClick={() => setTags([...tags, t])}
                        >
                          + #{t}
                        </Badge>
                      ))}
                  </div>
                )}

                <div className="flex gap-2 justify-end pt-1">
                  <Button
                    variant="ghost"
                    size="sm"
                    className="text-white/70 hover:text-white"
                    onClick={() => {
                      setTags(transaction.tags || []);
                      setIsEditingTags(false);
                    }}
                  >
                    Cancel
                  </Button>
                  <Button size="sm" className="rounded-full bg-white text-[#0c0e22]" onClick={handleSaveTags}>
                    Save Tags
                  </Button>
                </div>
              </div>
            )}
          </div>

          {/* Split Details */}
          <div className="border-t border-white/10 pt-4">
            <h3 className="text-xs font-semibold uppercase tracking-wider text-white/55 mb-3">
              Split Details
            </h3>

            {isLoading ? (
              <div className="space-y-2.5 animate-pulse">
                {[1, 2].map((i) => (
                  <div key={i} className="h-10 bg-white/[0.06] rounded-xl" />
                ))}
              </div>
            ) : (
              <div className="space-y-2 border border-white/10 rounded-2xl divide-y divide-white/8 bg-white/[0.03]">
                {transaction.splits &&
                  Object.entries(transaction.splits).map(([userId, amount]: [string, any]) => {
                    if (Number(amount) === 0) return null;
                    return (
                      <div key={userId} className="flex items-center justify-between p-3">
                        <div className="flex items-center gap-3">
                          <div className="h-8 w-8 rounded-full bg-white/10 flex items-center justify-center text-white/70">
                            <User className="h-4 w-4" />
                          </div>
                          <span className="font-medium text-sm text-white">{getMemberName(userId)}</span>
                        </div>
                        <span className="font-semibold text-sm tabular-nums text-white">
                          {formatINRPrecise(Number(amount))}
                        </span>
                      </div>
                    );
                  })}

                {(!transaction.splits || Object.keys(transaction.splits).length === 0) &&
                  !transaction.isShared && (
                    <div className="p-4 text-xs text-white/55 text-center">
                      Personal transaction (not shared).
                    </div>
                  )}
              </div>
            )}
          </div>

          {/* Actions */}
          <div className="flex gap-2 pt-2">
            <Button
              type="button"
              variant="outline"
              className="flex-1 rounded-full border-white/15 bg-white/[0.08] hover:bg-white/[0.15] text-white h-10"
              onClick={() => setIsEditOpen(true)}
            >
              <Pencil className="w-4 h-4 mr-1.5" />
              Edit
            </Button>
            <Button
              type="button"
              variant="outline"
              title="Duplicate transaction"
              className="rounded-full border-white/15 bg-white/[0.08] hover:bg-white/[0.15] text-white h-10 px-3.5"
              onClick={() => setIsDuplicateOpen(true)}
            >
              <Copy className="w-4 h-4" />
            </Button>

            <AlertDialog>
              <AlertDialogTrigger
                type="button"
                className="flex-1 inline-flex items-center justify-center rounded-full text-sm font-medium bg-rose-500/20 text-rose-200 border border-rose-400/30 hover:bg-rose-500/30 h-10 px-4 transition-colors disabled:opacity-50"
                disabled={isDeleting}
              >
                {isDeleting ? <Loader2 className="w-4 h-4 mr-1.5 animate-spin" /> : <Trash2 className="w-4 h-4 mr-1.5" />}
                Delete
              </AlertDialogTrigger>
              <AlertDialogContent>
                <AlertDialogHeader>
                  <AlertDialogTitle>Delete transaction?</AlertDialogTitle>
                  <AlertDialogDescription>
                    This permanently deletes <strong>{transaction.description}</strong> and updates your monthly summaries and tags.
                  </AlertDialogDescription>
                </AlertDialogHeader>
                <AlertDialogFooter>
                  <AlertDialogCancel>Cancel</AlertDialogCancel>
                  <AlertDialogAction onClick={handleDelete} className="bg-destructive text-white hover:bg-destructive/90">
                    Yes, delete it
                  </AlertDialogAction>
                </AlertDialogFooter>
              </AlertDialogContent>
            </AlertDialog>
          </div>
        </div>
      </div>

      {viewerUrl && (
        <div className="fixed inset-0 z-[60] flex items-center justify-center bg-black/85 backdrop-blur-md p-4 animate-in fade-in duration-200">
          <div className="w-full max-w-4xl h-[90vh] flex flex-col bg-[#0e1024] rounded-[24px] border border-white/14 shadow-2xl relative overflow-hidden">
            <div className="flex items-center justify-between p-4 border-b border-white/10">
              <h3 className="font-semibold flex items-center gap-2 text-white">
                <Receipt className="h-5 w-5 text-indigo-300" /> Receipt Viewer
              </h3>
              <button
                type="button"
                onClick={() => setViewerUrl(null)}
                className="rounded-full p-2 text-white/70 hover:text-white hover:bg-white/10 transition-colors"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <div className="flex-1 p-4 flex items-center justify-center overflow-hidden">
              {transaction.receiptUrl?.toLowerCase().includes(".pdf") ? (
                <iframe src={viewerUrl} className="w-full h-full rounded-xl border border-white/12 bg-slate-900" title="Receipt Viewer" />
              ) : (
                <img src={viewerUrl} alt="Receipt" className="max-w-full max-h-full rounded-xl object-contain shadow-sm" />
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
