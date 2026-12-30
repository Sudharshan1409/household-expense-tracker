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
  markNotificationRead,
  markAllNotificationsRead,
  clearNotifications,
  type AppNotification,
} from "@/actions/notification";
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

  const {
    data: notifications = [],
    isLoading,
    mutate,
  } = useAuthSWR(getNotifications, activeHousehold?.householdId, [60]);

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
    </div>
  );
}
