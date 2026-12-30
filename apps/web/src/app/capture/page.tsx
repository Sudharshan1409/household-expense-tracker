"use client";

import { useState, useEffect, useCallback } from "react";
import { useHousehold } from "@/components/providers/household-provider";
import { useAppAlerts } from "@/components/providers/app-bridge";
import { HouseholdSwitcher } from "@/components/household/household-switcher";
import { AddExpenseModal, type ScannedReceiptData } from "@/components/transactions/add-expense-modal";
import { PageLoader } from "@/components/ui/page-loader";
import { Button } from "@/components/ui/button";
import {
  getHouseholdNative,
  getNativePermissionStatus,
  type NativeCapturedItem,
  type NativePermissionStatus,
} from "@/lib/native-bridge";
import { parseFinancialMessage } from "@/lib/sms-parser";
import { formatINRPrecise } from "@/lib/format";
import { format } from "date-fns";
import {
  MessageSquareText,
  BellRing,
  ShieldCheck,
  Smartphone,
  Sparkles,
  Check,
  X,
  Trash2,
  RefreshCw,
  ArrowDownLeft,
  ArrowUpRight,
  Plus,
  ChevronDown,
  ChevronUp,
} from "lucide-react";
import { toast } from "sonner";

function toISTInput(tsMs: number): string {
  const ist = new Date(tsMs + 5.5 * 60 * 60 * 1000);
  const y = ist.getUTCFullYear();
  const m = String(ist.getUTCMonth() + 1).padStart(2, "0");
  const d = String(ist.getUTCDate()).padStart(2, "0");
  const hh = String(ist.getUTCHours()).padStart(2, "0");
  const mm = String(ist.getUTCMinutes()).padStart(2, "0");
  return `${y}-${m}-${d}T${hh}:${mm}`;
}

function sortNewestFirst(list: NativeCapturedItem[]): NativeCapturedItem[] {
  return [...list].sort((a, b) => Number(b.timestampMs || 0) - Number(a.timestampMs || 0));
}

export default function CapturePage() {
  const { activeHousehold, isLoading: isHouseholdLoading, currentUserId } = useHousehold();
  const { refreshCaptures } = useAppAlerts();

  const [status, setStatus] = useState<NativePermissionStatus>({
    isAndroid: false,
    smsGranted: false,
    notificationListenerGranted: false,
    postNotificationsGranted: false,
    autoCaptureEnabled: false,
  });
  const [items, setItems] = useState<NativeCapturedItem[]>([]);
  const [isScanning, setIsScanning] = useState(false);
  const [expandedIds, setExpandedIds] = useState<Set<string>>(new Set());

  // Review modal state
  const [activeItem, setActiveItem] = useState<NativeCapturedItem | null>(null);
  const [modalInitialData, setModalInitialData] = useState<ScannedReceiptData | null>(null);

  // Manual SMS paste test box (works on web & Android)
  const [pasteText, setPasteText] = useState("");

  const loadNativeState = useCallback(async () => {
    try {
      const s = await getNativePermissionStatus();
      setStatus(s);
      const plugin = getHouseholdNative();
      if (plugin) {
        const res = await plugin.getCapturedTransactions();
        setItems(Array.isArray(res?.items) ? sortNewestFirst(res.items) : []);
      }
      await refreshCaptures();
    } catch (err) {
      console.error("Failed to load capture status:", err);
    }
  }, [refreshCaptures]);

  useEffect(() => {
    loadNativeState();
    const onFocus = () => loadNativeState();
    window.addEventListener("focus", onFocus);
    return () => window.removeEventListener("focus", onFocus);
  }, [loadNativeState]);

  const handleToggleCapture = async () => {
    const plugin = getHouseholdNative();
    if (!plugin) return;
    try {
      const next = !status.autoCaptureEnabled;
      await plugin.setAutoCaptureEnabled({ enabled: next });
      setStatus((prev) => ({ ...prev, autoCaptureEnabled: next }));
      toast.success(next ? "Auto-capture enabled" : "Auto-capture paused");
    } catch {
      toast.error("Could not update auto-capture setting");
    }
  };

  const handleRequestSms = async () => {
    const plugin = getHouseholdNative();
    if (!plugin) return;
    try {
      const res = await plugin.requestSmsPermission();
      toast[res.granted ? "success" : "error"](
        res.granted ? "SMS permission granted" : "SMS permission denied"
      );
      await loadNativeState();
    } catch {
      toast.error("Failed to request SMS permission");
    }
  };

  const handleRequestNotifications = async () => {
    const plugin = getHouseholdNative();
    if (plugin) {
      try {
        const res = await plugin.requestNotificationPermission();
        toast[res.granted ? "success" : "error"](
          res.granted ? "App notifications enabled" : "Notification permission denied"
        );
        await loadNativeState();
      } catch {
        toast.error("Failed to request notification permission");
      }
      return;
    }
    if (typeof window !== "undefined" && "Notification" in window) {
      const perm = await Notification.requestPermission();
      setStatus((prev) => ({ ...prev, postNotificationsGranted: perm === "granted" }));
      toast[perm === "granted" ? "success" : "error"](
        perm === "granted" ? "Browser notifications enabled" : "Notifications blocked"
      );
    }
  };

  const handleOpenListenerSettings = async () => {
    const plugin = getHouseholdNative();
    if (!plugin) return;
    try {
      await plugin.openNotificationListenerSettings();
      toast("Enable FundTrack in Notification Access, then return here.");
    } catch {
      toast.error("Could not open system settings");
    }
  };

  const handleScanRecentSms = async () => {
    const plugin = getHouseholdNative();
    if (!plugin) return;
    setIsScanning(true);
    try {
      const res = await plugin.scanRecentSms({ days: 7 });
      setItems(Array.isArray(res?.items) ? sortNewestFirst(res.items) : []);
      await refreshCaptures();
      toast.success(
        res.added > 0
          ? `Found ${res.added} new transaction${res.added === 1 ? "" : "s"} from SMS`
          : "No new transactions found in the last 7 days"
      );
    } catch {
      toast.error("Failed to scan SMS inbox — check SMS permission");
    } finally {
      setIsScanning(false);
    }
  };

  const handleDismiss = async (id: string) => {
    const plugin = getHouseholdNative();
    if (plugin) {
      try {
        await plugin.removeCapturedTransaction({ id });
      } catch {
        toast.error("Failed to dismiss item");
        return;
      }
    }
    setItems((prev) => prev.filter((it) => it.id !== id));
    await refreshCaptures();
  };

  const handleClearAll = async () => {
    const plugin = getHouseholdNative();
    if (plugin) {
      try {
        await plugin.clearCapturedTransactions();
      } catch {
        toast.error("Failed to clear inbox");
        return;
      }
    }
    setItems([]);
    await refreshCaptures();
    toast.success("Capture inbox cleared");
  };

  const openReviewModal = (item: NativeCapturedItem) => {
    const parsed = parseFinancialMessage(item.rawText, {
      senderOrApp: item.senderOrApp,
      timestampMs: item.timestampMs,
      availableCategories: activeHousehold?.categories || [],
    });
    const resolvedType = parsed?.transactionType || item.transactionType;
    setActiveItem(item);
    setModalInitialData({
      amount: parsed?.amount || item.amount,
      description: parsed?.description || item.merchant || "Auto-captured payment",
      category:
        resolvedType === "INCOME"
          ? "Income"
          : parsed?.category || activeHousehold?.categories?.[0] || "Other",
      date: toISTInput(item.timestampMs),
      transactionType: resolvedType,
      tags: item.source ? [item.source] : [],
    });
  };

  const handlePasteParse = () => {
    const text = pasteText.trim();
    if (!text) return;
    const parsed = parseFinancialMessage(text, {
      availableCategories: activeHousehold?.categories || [],
    });
    if (!parsed) {
      toast.error("Couldn't detect a debit/credit amount (OTPs, promos & failed alerts are ignored).");
      return;
    }
    setActiveItem(null);
    setModalInitialData({
      amount: parsed.amount,
      description: parsed.description,
      category:
        parsed.transactionType === "INCOME"
          ? "Income"
          : parsed.category || activeHousehold?.categories?.[0] || "Other",
      date: toISTInput(Date.now()),
      transactionType: parsed.transactionType,
      tags: parsed.source ? [parsed.source] : [],
    });
    setPasteText("");
  };

  if (isHouseholdLoading) {
    return <PageLoader title="Loading auto-capture..." />;
  }

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-3xl font-bold tracking-tight text-white">Auto-Capture</h1>
          <p className="text-white/60 text-sm mt-1">
            Review Indian bank SMS &amp; UPI notifications (GPay, PhonePe, Paytm, CRED) before saving.
          </p>
        </div>
        <div className="flex items-center gap-2.5 flex-wrap">
          <HouseholdSwitcher />
          {status.isAndroid && (
            <Button
              size="sm"
              variant="outline"
              onClick={loadNativeState}
              className="rounded-full border-white/14 bg-white/[0.06] text-white hover:bg-white/12"
            >
              <RefreshCw className="h-4 w-4 mr-1.5" /> Refresh
            </Button>
          )}
        </div>
      </div>

      {/* Android Permission & Setup Panel */}
      {status.isAndroid ? (
        <div className="hero-cobalt rounded-[28px] p-5 sm:p-6 text-white space-y-5">
          <div className="relative z-10 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <div className="h-11 w-11 rounded-2xl bg-white/15 border border-white/20 flex items-center justify-center">
                <Smartphone className="h-5 w-5 text-blue-100" />
              </div>
              <div>
                <h2 className="text-lg font-semibold">On-Device Android Capture</h2>
                <p className="text-xs text-blue-100/75">
                  Parsed privately on your phone — nothing uploads until you tap Save.
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={handleToggleCapture}
              className={`rounded-full px-4 py-1.5 text-xs font-semibold transition-all ${
                status.autoCaptureEnabled
                  ? "status-lime"
                  : "bg-white/12 text-white/75 border border-white/20"
              }`}
            >
              {status.autoCaptureEnabled ? "Capture Active" : "Capture Paused"}
            </button>
          </div>

          <div className="relative z-10 grid gap-3 sm:grid-cols-3">
            <div className="glass-inner rounded-2xl p-4 flex flex-col justify-between gap-3">
              <div className="flex items-center justify-between">
                <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-white">
                  <MessageSquareText className="h-4 w-4 text-blue-200" /> SMS Alerts
                </span>
                <span
                  className={`h-2 w-2 rounded-full ${
                    status.smsGranted ? "bg-emerald-400" : "bg-amber-400"
                  }`}
                />
              </div>
              {status.smsGranted ? (
                <Button
                  size="sm"
                  onClick={handleScanRecentSms}
                  disabled={isScanning}
                  className="w-full rounded-full bg-white text-[#0c0e22] hover:bg-white/90 text-xs font-semibold"
                >
                  {isScanning ? "Scanning..." : "Scan Last 7 Days"}
                </Button>
              ) : (
                <Button
                  size="sm"
                  onClick={handleRequestSms}
                  className="w-full rounded-full bg-white text-[#0c0e22] hover:bg-white/90 text-xs font-semibold"
                >
                  Allow SMS
                </Button>
              )}
            </div>

            <div className="glass-inner rounded-2xl p-4 flex flex-col justify-between gap-3">
              <div className="flex items-center justify-between">
                <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-white">
                  <BellRing className="h-4 w-4 text-violet-200" /> UPI Notifications
                </span>
                <span
                  className={`h-2 w-2 rounded-full ${
                    status.notificationListenerGranted ? "bg-emerald-400" : "bg-amber-400"
                  }`}
                />
              </div>
              <Button
                size="sm"
                variant="outline"
                onClick={handleOpenListenerSettings}
                className="w-full rounded-full border-white/25 bg-white/10 hover:bg-white/20 text-white text-xs font-semibold"
              >
                {status.notificationListenerGranted ? "Enabled (Manage)" : "Enable Access"}
              </Button>
            </div>

            <div className="glass-inner rounded-2xl p-4 flex flex-col justify-between gap-3">
              <div className="flex items-center justify-between">
                <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-white">
                  <ShieldCheck className="h-4 w-4 text-emerald-200" /> App Alerts
                </span>
                <span
                  className={`h-2 w-2 rounded-full ${
                    status.postNotificationsGranted ? "bg-emerald-400" : "bg-amber-400"
                  }`}
                />
              </div>
              <Button
                size="sm"
                variant="outline"
                onClick={handleRequestNotifications}
                disabled={status.postNotificationsGranted}
                className="w-full rounded-full border-white/25 bg-white/10 hover:bg-white/20 text-white text-xs font-semibold disabled:opacity-75"
              >
                {status.postNotificationsGranted ? "Alerts Enabled" : "Allow Alerts"}
              </Button>
            </div>
          </div>
        </div>
      ) : (
        <div className="glass-card rounded-[24px] p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4 border border-white/12">
          <div className="flex items-center gap-3">
            <div className="h-11 w-11 rounded-2xl bg-indigo-500/20 text-indigo-200 flex items-center justify-center border border-indigo-400/25">
              <Smartphone className="h-5 w-5" />
            </div>
            <div>
              <h2 className="text-sm font-semibold text-white">Native Capture Runs in the Android App</h2>
              <p className="text-xs text-white/55">
                Install the updated FundTrack APK to auto-capture SMS &amp; UPI alerts. You can still test SMS parsing below!
              </p>
            </div>
          </div>
        </div>
      )}

      {/* Paste SMS Test / Quick Parse */}
      <div className="glass-card rounded-[24px] p-5 space-y-3">
        <div className="flex items-center gap-2 text-sm font-semibold text-white">
          <Sparkles className="h-4 w-4 text-indigo-300" />
          <span>Paste Bank / UPI SMS</span>
        </div>
        <div className="flex flex-col sm:flex-row gap-2.5">
          <input
            type="text"
            value={pasteText}
            onChange={(e) => setPasteText(e.target.value)}
            onKeyDown={(e) => e.key === "Enter" && handlePasteParse()}
            placeholder="e.g. Rs.450.00 debited from A/c **1234 to SWIGGY via UPI..."
            className="flex-1 h-10 rounded-full border border-white/14 bg-white/[0.06] px-4 text-sm text-white placeholder:text-white/40 outline-none focus:border-indigo-400/60"
          />
          <Button
            onClick={handlePasteParse}
            disabled={!pasteText.trim()}
            className="rounded-full bg-white text-[#0c0e22] hover:bg-white/90 font-semibold shrink-0"
          >
            <Plus className="h-4 w-4 mr-1" /> Parse &amp; Review
          </Button>
        </div>
      </div>

      {/* Captured Queue */}
      <div className="glass-card rounded-[28px] overflow-hidden">
        <div className="px-5 py-4 border-b border-white/10 flex items-center justify-between gap-2">
          <div>
            <h2 className="text-base font-semibold text-white">Pending Review</h2>
            <p className="text-xs text-white/55 tabular-nums">
              {items.length} captured item{items.length === 1 ? "" : "s"}
            </p>
          </div>
          {items.length > 0 && (
            <Button
              size="sm"
              variant="ghost"
              onClick={handleClearAll}
              className="rounded-full text-rose-300 hover:text-rose-200 hover:bg-rose-500/15 text-xs"
            >
              <Trash2 className="h-3.5 w-3.5 mr-1" /> Clear All
            </Button>
          )}
        </div>

        {items.length === 0 ? (
          <div className="p-12 text-center space-y-2">
            <MessageSquareText className="h-10 w-10 text-white/20 mx-auto" />
            <p className="text-sm font-medium text-white/80">Inbox is empty</p>
            <p className="text-xs text-white/45 max-w-sm mx-auto">
              New bank/UPI SMS and payment app notifications will appear here automatically for quick 1-tap review.
            </p>
          </div>
        ) : (
          <div className="divide-y divide-white/[0.07]">
            {items.map((item) => {
              const isIncome = item.transactionType === "INCOME";
              const isExpanded = expandedIds.has(item.id);
              return (
                <div key={item.id} className="p-4 sm:p-5 space-y-3 hover:bg-white/[0.04] transition-colors">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div className="flex items-center gap-3 min-w-0 flex-1">
                      <div
                        className={`h-10 w-10 rounded-xl flex items-center justify-center shrink-0 ${
                          isIncome
                            ? "bg-emerald-500/20 text-emerald-300"
                            : "bg-indigo-500/20 text-indigo-200"
                        }`}
                      >
                        {isIncome ? (
                          <ArrowDownLeft className="h-5 w-5" />
                        ) : (
                          <ArrowUpRight className="h-5 w-5" />
                        )}
                      </div>
                      <div className="min-w-0">
                        <p className="font-semibold text-sm text-white truncate">
                          {item.merchant || item.source || (isIncome ? "Bank credit" : "Payment")}
                        </p>
                        <div className="flex items-center gap-1.5 text-[11px] text-white/55 flex-wrap mt-0.5">
                          <span className="rounded-full bg-white/[0.08] px-2 py-0.5">
                            {item.sourceType === "SMS" ? "SMS" : "Notification"}
                          </span>
                          {item.source && <span>{item.source}</span>}
                          {item.accountHint && <span>{item.accountHint}</span>}
                          <span>•</span>
                          <span>{format(new Date(item.timestampMs), "MMM d, h:mm a")}</span>
                        </div>
                      </div>
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                      <span
                        className={`font-bold text-base tabular-nums mr-1 ${
                          isIncome ? "text-emerald-300" : "text-white"
                        }`}
                      >
                        {isIncome ? "+" : ""}
                        {formatINRPrecise(Number(item.amount || 0))}
                      </span>
                      <Button
                        size="sm"
                        onClick={() => openReviewModal(item)}
                        className="rounded-full bg-white text-[#0c0e22] hover:bg-white/90 font-semibold h-8 text-xs px-3.5"
                      >
                        <Check className="h-3.5 w-3.5 mr-1" /> Review
                      </Button>
                      <Button
                        size="icon"
                        variant="ghost"
                        onClick={() => handleDismiss(item.id)}
                        title="Dismiss"
                        className="h-8 w-8 rounded-full text-white/50 hover:text-rose-300 hover:bg-rose-500/15"
                      >
                        <X className="h-4 w-4" />
                      </Button>
                    </div>
                  </div>

                  <button
                    type="button"
                    onClick={() => {
                      setExpandedIds((prev) => {
                        const next = new Set(prev);
                        if (next.has(item.id)) next.delete(item.id);
                        else next.add(item.id);
                        return next;
                      });
                    }}
                    className="inline-flex items-center gap-1 text-[11px] text-white/45 hover:text-white/75"
                  >
                    {isExpanded ? <ChevronUp className="h-3 w-3" /> : <ChevronDown className="h-3 w-3" />}
                    {isExpanded ? "Hide original text" : "Show original text"}
                  </button>
                  {isExpanded && (
                    <p className="text-xs text-white/65 bg-white/[0.04] border border-white/[0.08] rounded-xl p-3 break-words">
                      {item.rawText}
                    </p>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>

      {activeHousehold?.householdId && (
        <AddExpenseModal
          isOpen={Boolean(modalInitialData)}
          onClose={() => {
            setModalInitialData(null);
            setActiveItem(null);
          }}
          householdId={activeHousehold.householdId}
          currentUserId={currentUserId || undefined}
          initialData={modalInitialData}
          onSuccess={async () => {
            if (activeItem) {
              await handleDismiss(activeItem.id);
            }
            setModalInitialData(null);
            setActiveItem(null);
          }}
        />
      )}
    </div>
  );
}
