export interface NotificationPreferences {
  txCreated: boolean;
  txUpdated: boolean;
  txDeleted: boolean;
  budgetAlerts: boolean;
  billDue: boolean;
  billOverdue: boolean;
  events: boolean;
  memberJoined: boolean;
  captureAlerts: boolean;
}

export const DEFAULT_NOTIFICATION_PREFERENCES: NotificationPreferences = {
  txCreated: true,
  txUpdated: true,
  txDeleted: true,
  budgetAlerts: true,
  billDue: true,
  billOverdue: true,
  events: true,
  memberJoined: true,
  captureAlerts: true,
};

export function mergeNotificationPreferences(
  raw?: Partial<NotificationPreferences> | null
): NotificationPreferences {
  return {
    txCreated: raw?.txCreated ?? DEFAULT_NOTIFICATION_PREFERENCES.txCreated,
    txUpdated: raw?.txUpdated ?? DEFAULT_NOTIFICATION_PREFERENCES.txUpdated,
    txDeleted: raw?.txDeleted ?? DEFAULT_NOTIFICATION_PREFERENCES.txDeleted,
    budgetAlerts: raw?.budgetAlerts ?? DEFAULT_NOTIFICATION_PREFERENCES.budgetAlerts,
    billDue: raw?.billDue ?? DEFAULT_NOTIFICATION_PREFERENCES.billDue,
    billOverdue: raw?.billOverdue ?? DEFAULT_NOTIFICATION_PREFERENCES.billOverdue,
    events: raw?.events ?? DEFAULT_NOTIFICATION_PREFERENCES.events,
    memberJoined: raw?.memberJoined ?? DEFAULT_NOTIFICATION_PREFERENCES.memberJoined,
    captureAlerts: raw?.captureAlerts ?? DEFAULT_NOTIFICATION_PREFERENCES.captureAlerts,
  };
}

export function isNotificationTypeEnabled(
  prefs: Partial<NotificationPreferences> | null | undefined,
  type: string
): boolean {
  const resolved = mergeNotificationPreferences(prefs);
  switch (type) {
    case "TX_CREATED":
      return resolved.txCreated;
    case "TX_UPDATED":
      return resolved.txUpdated;
    case "TX_DELETED":
      return resolved.txDeleted;
    case "BUDGET_ALERT":
      return resolved.budgetAlerts;
    case "BILL_DUE":
      return resolved.billDue;
    case "BILL_OVERDUE":
      return resolved.billOverdue;
    case "EVENT_CREATED":
    case "EVENT_COMPLETED":
      return resolved.events;
    case "MEMBER_JOINED":
      return resolved.memberJoined;
    default:
      return true;
  }
}
