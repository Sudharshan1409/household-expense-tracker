"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { fetchAuthSession } from "aws-amplify/auth";
import { useHousehold } from "@/components/providers/household-provider";
import { useAppAlerts } from "@/components/providers/app-bridge";
import { HouseholdSwitcher } from "@/components/household/household-switcher";
import { PageLoader } from "@/components/ui/page-loader";
import { Button } from "@/components/ui/button";
import { useAuthSWR } from "@/hooks/use-auth-swr";
import {
  getNotifications,
  getNotificationPreferences,
  updateNotificationPreferences,
  markNotificationRead,
  markAllNotificationsRead,
  clearNotifications,
  type AppNotification,
} from "@/actions/notification";
import {
  DEFAULT_NOTIFICATION_PREFERENCES,
  type NotificationPreferences,
} from "@/lib/notification-prefs";
import { getHouseholdNative } from "@/lib/native-bridge";
import {
  Bell,
  BellRing,
  CheckCheck,
  Trash2,
  ReceiptText,
  CalendarClock,
  AlertTriangle,
  CalendarRange,
  Users,
  Wallet,
  SlidersHorizontal,
  X,
} from "lucide-react";
import { formatDistanceToNow } from "date-fns";
import { toast } from "sonner";

function getNotifVisual(type: string) {
  switch (type) {
    case "BILL_OVERDUE":
      return { icon: AlertTriangle, bg: "bg-rose-500/20 text-rose-300" };
    case "BILL_DUE":
      return { icon: CalendarClock, bg: "bg-amber-500/20 text-amber-200" };
    case "BUDGET_ALERT":
      return { icon: Wallet, bg: "bg-rose-500/20 text-rose-200" };
    case "EVENT_CREATED":
    case "EVENT_COMPLETED":
      return { icon: CalendarRange, bg: "bg-cyan-500/20 text-cyan-200" };
    case "MEMBER_JOINED":
      return { icon: Users, bg: "bg-emerald-500/20 text-emerald-300" };
    default:
      return { icon: ReceiptText, bg: "bg-indigo-500/20 text-indigo-200" };
  }
}

export default function NotificationsPage() {
  const { activeHousehold, isLoading: isHouseholdLoading } = useHousehold();
  const { refreshAlerts } = useAppAlerts();
  const router = useRouter();
  const [filter, setFilter] = useState<"all" | "unread">("all");
  const [isBusy, setIsBusy] = useState(false);
  const [isPrefsOpen, setIsPrefsOpen] = useState(false);
  const [savingPrefKey, setSavingPrefKey] = useState<string | null>(null);

  const {
    data: notifications = [],
    isLoading,
    mutate,
  } = useAuthSWR(getNotifications, activeHousehold?.householdId, [60]);

  const {
    data: prefs = DEFAULT_NOTIFICATION_PREFERENCES,
    mutate: mutatePrefs,
  } = useAuthSWR(getNotificationPreferences, activeHousehold?.householdId);

  const handleTogglePref = async (key: keyof NotificationPreferences) => {
    if (!activeHousehold?.householdId) return;
    const nextPrefs: NotificationPreferences = { ...prefs, [key]: !prefs[key] };
    setSavingPrefKey(key);
    mutatePrefs(nextPrefs, false);
    try {
      const session = await fetchAuthSession();
      const token = session.tokens?.idToken?.toString();
      if (!token) throw new Error("Not signed in");
      const saved = await updateNotificationPreferences(
        token,
        activeHousehold.householdId,
        nextPrefs
      );
      mutatePrefs(saved, false);
      await mutate();
      await refreshAlerts();
    } catch {
      mutatePrefs(prefs, false);
      toast.error("Failed to save notification preference");
    } finally {
      setSavingPrefKey(null);
    }
  };

  const handleEnablePush = async () => {
    const plugin = getHouseholdNative();
    if (plugin) {
      try {
        const res = await plugin.requestNotificationPermission();
        toast[res.granted ? "success" : "error"](
          res.granted ? "App notifications enabled" : "Notification permission denied"
        );
      } catch {
        toast.error("Could not request notification permission");
      }
      return;
    }
    if (typeof window !== "undefined" && "Notification" in window) {
      const perm = await Notification.requestPermission();
      toast[perm === "granted" ? "success" : "error"](
        perm === "granted" ? "Browser notifications enabled" : "Notifications blocked"
      );
    } else {
      toast("Notifications aren't supported on this browser.");
    }
  };

  const handleOpenNotification = async (n: AppNotification) => {
    if (!n.read && !n.synthetic && activeHousehold?.householdId) {
      try {
        const session = await fetchAuthSession();
        const token = session.tokens?.idToken?.toString();
        if (token) {
          await markNotificationRead(token, activeHousehold.householdId, n.SK);
          mutate(
            (prev: AppNotification[] | undefined) =>
              prev ? prev.map((it) => (it.SK === n.SK ? { ...it, read: true } : it)) : [],
            false
          );
          refreshAlerts();
        }
      } catch {
        // non-blocking
      }
    }
    if (n.route) {
      router.push(n.route);
    }
  };

  const handleMarkAllRead = async () => {
    if (!activeHousehold?.householdId) return;
    setIsBusy(true);
    try {
      const session = await fetchAuthSession();
      const token = session.tokens?.idToken?.toString();
      if (!token) return;
      await markAllNotificationsRead(token, activeHousehold.householdId);
      await mutate();
      await refreshAlerts();
      toast.success("All notifications marked read");
    } catch {
      toast.error("Failed to mark notifications read");
    } finally {
      setIsBusy(false);
    }
  };

  const handleClear = async () => {
    if (!activeHousehold?.householdId) return;
    setIsBusy(true);
    try {
      const session = await fetchAuthSession();
      const token = session.tokens?.idToken?.toString();
      if (!token) return;
      await clearNotifications(token, activeHousehold.householdId);
      await mutate();
      await refreshAlerts();
      toast.success("Notification history cleared");
    } catch {
      toast.error("Failed to clear notifications");
    } finally {
      setIsBusy(false);
    }
  };

  if (isHouseholdLoading || isLoading) {
    return <PageLoader title="Loading notifications..." />;
  }

  const visible =
    filter === "unread" ? notifications.filter((n) => !n.read) : notifications;
  const unreadTotal = notifications.filter((n) => !n.read).length;

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-3xl font-bold tracking-tight text-white">Notifications</h1>
          <p className="text-white/60 text-sm mt-1">
            Household activity, budget alerts, overdue &amp; upcoming bills.
          </p>
        </div>
        <div className="flex items-center gap-2 flex-wrap">
          <HouseholdSwitcher />
          <Button
            size="sm"
            variant="outline"
            onClick={() => setIsPrefsOpen(true)}
            className="rounded-full border-white/14 bg-white/[0.06] text-white hover:bg-white/12"
          >
            <SlidersHorizontal className="h-4 w-4 mr-1.5" /> Preferences
          </Button>
          <Button
            size="sm"
            variant="outline"
            onClick={handleEnablePush}
            className="rounded-full border-white/14 bg-white/[0.06] text-white hover:bg-white/12"
          >
            <BellRing className="h-4 w-4 mr-1.5" /> Enable Alerts
          </Button>
        </div>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex rounded-full border border-white/12 bg-white/[0.05] p-1">
          <button
            type="button"
            onClick={() => setFilter("all")}
            className={`px-4 py-1 text-xs font-semibold rounded-full transition-all ${
              filter === "all" ? "bg-white text-[#0c0e22]" : "text-white/65 hover:text-white"
            }`}
          >
            All ({notifications.length})
          </button>
          <button
            type="button"
            onClick={() => setFilter("unread")}
            className={`px-4 py-1 text-xs font-semibold rounded-full transition-all ${
              filter === "unread" ? "bg-white text-[#0c0e22]" : "text-white/65 hover:text-white"
            }`}
          >
            Unread ({unreadTotal})
          </button>
        </div>

        <div className="flex items-center gap-2">
          <Button
            size="sm"
            variant="ghost"
            disabled={isBusy || unreadTotal === 0}
            onClick={handleMarkAllRead}
            className="rounded-full text-white/80 hover:text-white hover:bg-white/10 text-xs"
          >
            <CheckCheck className="h-3.5 w-3.5 mr-1" /> Mark all read
          </Button>
          <Button
            size="sm"
            variant="ghost"
            disabled={isBusy || notifications.filter((n) => !n.synthetic).length === 0}
            onClick={handleClear}
            className="rounded-full text-rose-300 hover:text-rose-200 hover:bg-rose-500/15 text-xs"
          >
            <Trash2 className="h-3.5 w-3.5 mr-1" /> Clear
          </Button>
        </div>
      </div>

      <div className="glass-card rounded-[28px] overflow-hidden">
        {visible.length === 0 ? (
          <div className="p-12 text-center space-y-2">
            <Bell className="h-10 w-10 text-white/20 mx-auto" />
            <p className="text-sm font-medium text-white/80">You&apos;re all caught up</p>
            <p className="text-xs text-white/45">
              When household members add expenses, events complete, or budgets hit 80%, alerts appear here.
            </p>
          </div>
        ) : (
          <div className="divide-y divide-white/[0.07]">
            {visible.map((n) => {
              const { icon: Icon, bg } = getNotifVisual(n.type);
              return (
                <button
                  key={n.id}
                  type="button"
                  onClick={() => handleOpenNotification(n)}
                  className={`w-full text-left p-4 sm:p-5 flex items-start gap-3.5 transition-colors hover:bg-white/[0.06] ${
                    !n.read ? "bg-indigo-500/[0.07]" : ""
                  }`}
                >
                  <div className={`h-10 w-10 rounded-xl flex items-center justify-center shrink-0 ${bg}`}>
                    <Icon className="h-5 w-5" />
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center justify-between gap-2">
                      <p className="text-sm font-semibold text-white truncate">{n.title}</p>
                      {!n.read && (
                        <span className="h-2 w-2 rounded-full bg-indigo-400 shrink-0 shadow-[0_0_8px_rgba(129,140,248,0.9)]" />
                      )}
                    </div>
                    <p className="text-xs text-white/65 mt-0.5">{n.body}</p>
                    <p className="text-[11px] text-white/40 mt-1.5">
                      {n.synthetic
                        ? "Live Alert"
                        : formatDistanceToNow(new Date(n.createdAt), { addSuffix: true })}
                    </p>
                  </div>
                </button>
              );
            })}
          </div>
        )}
      </div>

      {/* Notification Preferences Modal */}
      {isPrefsOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 backdrop-blur-md p-3 animate-in fade-in duration-150"
          onClick={() => setIsPrefsOpen(false)}
        >
          <div
            className="w-full max-w-md max-h-[85vh] overflow-y-auto rounded-[26px] border border-white/14 bg-[#111329]/95 p-6 shadow-[0_24px_80px_rgba(0,0,0,0.8)] text-white space-y-5"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <h2 className="text-lg font-bold">Notification Preferences</h2>
                <p className="text-xs text-white/55 mt-0.5">
                  Choose which alerts you receive for this household.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setIsPrefsOpen(false)}
                className="rounded-full p-1.5 text-white/60 hover:text-white hover:bg-white/10"
                aria-label="Close"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {[
              {
                heading: "Household Activity",
                items: [
                  { key: "txCreated" as const, label: "New transactions", desc: "When another member logs an expense or income" },
                  { key: "txUpdated" as const, label: "Edited transactions", desc: "When another member changes an existing entry" },
                  { key: "txDeleted" as const, label: "Deleted transactions", desc: "When another member deletes an entry" },
                  { key: "events" as const, label: "Events", desc: "When events are created or marked completed" },
                  { key: "memberJoined" as const, label: "New members", desc: "When someone joins this household" },
                ],
              },
              {
                heading: "Important Alerts",
                items: [
                  { key: "budgetAlerts" as const, label: "Budget alerts (80% & 100%)", desc: "When household variable spending hits 80% or exceeds budget" },
                  { key: "billDue" as const, label: "Bills due soon", desc: "Recurring bills due today or tomorrow" },
                  { key: "billOverdue" as const, label: "Overdue bills", desc: "Unpaid bills past their due day this month" },
                ],
              },
            ].map((group) => (
              <div key={group.heading} className="space-y-2.5">
                <h3 className="text-[11px] font-semibold uppercase tracking-wider text-white/45">
                  {group.heading}
                </h3>
                <div className="divide-y divide-white/[0.07] rounded-2xl border border-white/[0.09] bg-white/[0.035] overflow-hidden">
                  {group.items.map((item) => {
                    const enabled = Boolean(prefs[item.key]);
                    const isSaving = savingPrefKey === item.key;
                    return (
                      <button
                        key={item.key}
                        type="button"
                        disabled={isSaving}
                        onClick={() => handleTogglePref(item.key)}
                        className="w-full px-4 py-3 flex items-center justify-between gap-3 text-left hover:bg-white/[0.04] transition-colors disabled:opacity-70"
                      >
                        <div className="min-w-0">
                          <p className="text-sm font-medium text-white">{item.label}</p>
                          <p className="text-[11px] text-white/50">{item.desc}</p>
                        </div>
                        <span
                          className={`relative inline-flex h-6 w-11 shrink-0 rounded-full transition-colors ${
                            enabled ? "bg-indigo-500" : "bg-white/15"
                          }`}
                        >
                          <span
                            className={`inline-block h-5 w-5 rounded-full bg-white shadow transform transition-transform mt-0.5 ${
                              enabled ? "translate-x-5.5" : "translate-x-0.5"
                            }`}
                          />
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>
            ))}

            <p className="text-[11px] text-white/40">
              Tip: To pause SMS/UPI auto-capture alerts on Android, use the toggle on{" "}
              <span className="text-white/65">Auto-Capture</span>.
            </p>
          </div>
        </div>
      )}
    </div>
  );
}
