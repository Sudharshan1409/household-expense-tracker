export interface NativePermissionStatus {
  isAndroid: boolean;
  smsGranted: boolean;
  notificationListenerGranted: boolean;
  postNotificationsGranted: boolean;
  autoCaptureEnabled: boolean;
}

export interface NativeCapturedItem {
  id: string;
  rawText: string;
  senderOrApp: string;
  sourceType: "SMS" | "NOTIFICATION";
  amount: number;
  transactionType: "EXPENSE" | "INCOME";
  merchant?: string;
  source?: string;
  accountHint?: string;
  referenceId?: string;
  timestampMs: number;
  dedupeKey: string;
}

interface HouseholdNativePluginInterface {
  getPermissionStatus(): Promise<NativePermissionStatus>;
  requestSmsPermission(): Promise<{ granted: boolean }>;
  requestNotificationPermission(): Promise<{ granted: boolean }>;
  openNotificationListenerSettings(): Promise<void>;
  setAutoCaptureEnabled(opts: { enabled: boolean }): Promise<{ enabled: boolean }>;
  getCapturedTransactions(): Promise<{ items: NativeCapturedItem[] }>;
  removeCapturedTransaction(opts: { id: string }): Promise<{ removed: boolean }>;
  clearCapturedTransactions(): Promise<void>;
  scanRecentSms(opts: { days: number }): Promise<{ added: number; items: NativeCapturedItem[] }>;
  showLocalNotification(opts: {
    id: number;
    title: string;
    body: string;
    route?: string;
    channel?: "household_alerts" | "captured_tx";
  }): Promise<void>;
  consumePendingRoute(): Promise<{ route: string | null }>;
  addListener(
    eventName: "captureAdded" | "navigateToRoute",
    listenerFunc: (data: any) => void
  ): Promise<{ remove: () => void }>;
}

function getCapacitor(): any | null {
  if (typeof window === "undefined") return null;
  const cap = (window as any).Capacitor;
  return cap || null;
}

export function isNativeAndroid(): boolean {
  const cap = getCapacitor();
  if (!cap) return false;
  try {
    return cap.isNativePlatform?.() && cap.getPlatform?.() === "android";
  } catch {
    return false;
  }
}

export function getHouseholdNative(): HouseholdNativePluginInterface | null {
  const cap = getCapacitor();
  if (!cap || !isNativeAndroid()) return null;
  return (cap.Plugins?.HouseholdNative as HouseholdNativePluginInterface) || null;
}

export async function getNativePermissionStatus(): Promise<NativePermissionStatus> {
  const plugin = getHouseholdNative();
  if (!plugin) {
    return {
      isAndroid: false,
      smsGranted: false,
      notificationListenerGranted: false,
      postNotificationsGranted:
        typeof window !== "undefined" && "Notification" in window
          ? Notification.permission === "granted"
          : false,
      autoCaptureEnabled: false,
    };
  }
  return plugin.getPermissionStatus();
}

export async function showSystemNotification(opts: {
  id: number;
  title: string;
  body: string;
  route?: string;
  channel?: "household_alerts" | "captured_tx";
}): Promise<boolean> {
  const plugin = getHouseholdNative();
  if (plugin) {
    try {
      await plugin.showLocalNotification(opts);
      return true;
    } catch (err) {
      console.error("Native notification failed:", err);
      return false;
    }
  }
  // Browser Web Notification fallback
  if (
    typeof window !== "undefined" &&
    "Notification" in window &&
    Notification.permission === "granted"
  ) {
    try {
      const n = new Notification(opts.title, { body: opts.body, icon: "/icon-192.png" });
      if (opts.route) {
        n.onclick = () => {
          window.focus();
          window.location.href = opts.route!;
        };
      }
      return true;
    } catch {
      return false;
    }
  }
  return false;
}
