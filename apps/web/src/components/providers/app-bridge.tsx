"use client";

import React, { createContext, useContext, useEffect, useRef, useState, useCallback } from "react";
import { useRouter } from "next/navigation";
import { fetchAuthSession } from "aws-amplify/auth";
import { toast } from "sonner";
import { useHousehold } from "@/components/providers/household-provider";
import { getNotifications, type AppNotification } from "@/actions/notification";
import { getHouseholdNative, showSystemNotification } from "@/lib/native-bridge";

interface AppAlertsContextType {
  unreadCount: number;
  captureCount: number;
  refreshAlerts: () => Promise<void>;
  refreshCaptures: () => Promise<void>;
}

const AppAlertsContext = createContext<AppAlertsContextType>({
  unreadCount: 0,
  captureCount: 0,
  refreshAlerts: async () => {},
  refreshCaptures: async () => {},
});

const SEEN_STORAGE_KEY = "ht_seen_notif_ids_v1";

function loadSeenIds(): Set<string> {
  if (typeof window === "undefined") return new Set();
  try {
    const raw = localStorage.getItem(SEEN_STORAGE_KEY);
    if (!raw) return new Set();
    const arr = JSON.parse(raw);
    return new Set(Array.isArray(arr) ? arr : []);
  } catch {
    return new Set();
  }
}

function saveSeenIds(ids: Set<string>) {
  if (typeof window === "undefined") return;
  try {
    const trimmed = Array.from(ids).slice(-200);
    localStorage.setItem(SEEN_STORAGE_KEY, JSON.stringify(trimmed));
  } catch {
    // ignore storage quota errors
  }
}

export function AppBridgeProvider({ children }: { children: React.ReactNode }) {
  const { activeHousehold } = useHousehold();
  const router = useRouter();
  const [unreadCount, setUnreadCount] = useState(0);
  const [captureCount, setCaptureCount] = useState(0);
  const initialPollDoneRef = useRef<string | null>(null);

  const refreshCaptures = useCallback(async () => {
    const plugin = getHouseholdNative();
    if (!plugin) {
      setCaptureCount(0);
      return;
    }
    try {
      const res = await plugin.getCapturedTransactions();
      setCaptureCount(Array.isArray(res?.items) ? res.items.length : 0);
    } catch {
      // ignore if native plugin unavailable
    }
  }, []);

  const refreshAlerts = useCallback(async () => {
    const householdId = activeHousehold?.householdId;
    if (!householdId) {
      setUnreadCount(0);
      return;
    }
    try {
      const session = await fetchAuthSession();
      const token = session.tokens?.idToken?.toString();
      if (!token) return;

      const list: AppNotification[] = await getNotifications(token, householdId, 40);
      const unread = list.filter((n) => !n.read);
      setUnreadCount(unread.length);

      const seen = loadSeenIds();
      const isFirstLoad = initialPollDoneRef.current !== householdId;
      initialPollDoneRef.current = householdId;

      if (isFirstLoad) {
        // Seed existing notifications so user isn't spammed on initial app launch
        unread.forEach((n) => seen.add(n.id));
        saveSeenIds(seen);
        return;
      }

      const fresh = unread.filter((n) => !seen.has(n.id));
      if (fresh.length > 0) {
        fresh.slice(0, 3).forEach((n, idx) => {
          seen.add(n.id);
          const numericId = Math.abs(
            Array.from(n.id).reduce((h, c) => (h * 31 + c.charCodeAt(0)) | 0, 7) + idx
          );
          showSystemNotification({
            id: numericId,
            title: n.title,
            body: n.body,
            route: n.route || "/notifications",
            channel: "household_alerts",
          });
          toast(n.title, {
            description: n.body,
            action: {
              label: "View",
              onClick: () => router.push(n.route || "/notifications"),
            },
          });
        });
        fresh.forEach((n) => seen.add(n.id));
        saveSeenIds(seen);
      }
    } catch {
      // ignore transient network errors during background poll
    }
  }, [activeHousehold?.householdId, router]);

  // Listen to native Android events (SMS/notification captured, notification tap route)
  useEffect(() => {
    const plugin = getHouseholdNative();
    if (!plugin) return;

    let removeCapture: (() => void) | undefined;
    let removeNav: (() => void) | undefined;

    (async () => {
      try {
        const pending = await plugin.consumePendingRoute();
        if (pending?.route) {
          router.push(pending.route);
        }
      } catch {
        // ignore
      }

      try {
        const capSub = await plugin.addListener("captureAdded", () => {
          refreshCaptures();
        });
        removeCapture = capSub.remove;
      } catch {
        // ignore
      }

      try {
        const navSub = await plugin.addListener("navigateToRoute", (data: any) => {
          if (data?.route) {
            router.push(data.route);
          }
        });
        removeNav = navSub.remove;
      } catch {
        // ignore
      }
    })();

    return () => {
      removeCapture?.();
      removeNav?.();
    };
  }, [router, refreshCaptures]);

  // Initial + foreground polling every 30s
  useEffect(() => {
    refreshAlerts();
    refreshCaptures();

    const interval = setInterval(() => {
      if (typeof document !== "undefined" && document.visibilityState === "visible") {
        refreshAlerts();
        refreshCaptures();
      }
    }, 30000);

    const onVisibility = () => {
      if (document.visibilityState === "visible") {
        refreshAlerts();
        refreshCaptures();
      }
    };
    document.addEventListener("visibilitychange", onVisibility);

    return () => {
      clearInterval(interval);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [refreshAlerts, refreshCaptures]);

  return (
    <AppAlertsContext.Provider
      value={{ unreadCount, captureCount, refreshAlerts, refreshCaptures }}
    >
      {children}
    </AppAlertsContext.Provider>
  );
}

export function useAppAlerts() {
  return useContext(AppAlertsContext);
}
