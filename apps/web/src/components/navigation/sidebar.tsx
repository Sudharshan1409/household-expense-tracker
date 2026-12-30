"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  LayoutGrid,
  ReceiptText,
  PieChart,
  Wallet,
  CalendarClock,
  LineChart,
  Hash,
  CreditCard,
  Users,
  Bell,
  Smartphone,
} from "lucide-react";
import { UserMenu } from "@/components/auth/user-menu";
import { useAppAlerts } from "@/components/providers/app-bridge";

const navItems = [
  { href: "/", label: "Overview", icon: LayoutGrid },
  { href: "/transactions", label: "Spending", icon: ReceiptText },
  { href: "/capture", label: "Auto-Capture", icon: Smartphone, badgeKey: "capture" as const },
  { href: "/budgets", label: "Budgets", icon: Wallet },
  { href: "/recurring", label: "Bills & Recurring", icon: CalendarClock },
  { href: "/savings", label: "Savings", icon: LineChart },
  { href: "/debt", label: "Debt Planner", icon: CreditCard },
  { href: "/reports", label: "Reports", icon: PieChart },
  { href: "/tags", label: "Tags & Events", icon: Hash },
  { href: "/notifications", label: "Notifications", icon: Bell, badgeKey: "notif" as const },
  { href: "/households", label: "Households", icon: Users },
];

export function Sidebar() {
  const pathname = usePathname();
  const { unreadCount, captureCount } = useAppAlerts();
  if (pathname === "/onboarding" || pathname.startsWith("/auth") || pathname.startsWith("/invite")) {
    return null;
  }

  return (
    <aside className="hidden md:flex sticky top-0 h-screen w-64 shrink-0 flex-col border-r border-white/10 bg-[#0b0d20]/70 backdrop-blur-2xl">
      <div className="flex h-16 items-center gap-3 border-b border-white/8 px-6">
        <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-white/[0.06] border border-white/10 shadow-[0_0_24px_rgba(56,189,248,0.22)]">
          <img src="/fundtrack-mark.png" alt="FundTrack" className="w-7 h-7 object-contain" />
        </div>
        <div className="leading-tight">
          <span className="font-bold tracking-tight text-white block text-sm">
            Fund<span className="text-cyan-300">Track</span>
          </span>
          <span className="text-[11px] text-white/45 font-medium">Expense Tracker</span>
        </div>
      </div>
      <nav className="flex-1 overflow-y-auto py-5 custom-scrollbar">
        <ul className="grid gap-1 px-3">
          {navItems.map(({ href, label, icon: Icon, badgeKey }) => {
            const isActive = href === "/" ? pathname === "/" : pathname.startsWith(href);
            const badgeCount =
              badgeKey === "notif" ? unreadCount : badgeKey === "capture" ? captureCount : 0;
            return (
              <li key={href}>
                <Link
                  href={href}
                  className={`flex items-center gap-3 rounded-xl px-3.5 py-2.5 text-sm font-medium transition-all duration-200 ${
                    isActive
                      ? "bg-white/12 text-white shadow-[inset_0_1px_0_rgba(255,255,255,0.16)] border border-white/10"
                      : "text-white/60 hover:text-white hover:bg-white/[0.06] border border-transparent"
                  }`}
                >
                  <Icon className={`h-4 w-4 ${isActive ? "text-blue-300" : ""}`} />
                  <span className="flex-1 truncate">{label}</span>
                  {badgeCount > 0 && (
                    <span className="min-w-[20px] h-5 px-1.5 rounded-full bg-indigo-500 text-white text-[10px] font-bold flex items-center justify-center tabular-nums">
                      {badgeCount > 99 ? "99+" : badgeCount}
                    </span>
                  )}
                </Link>
              </li>
            );
          })}
        </ul>
      </nav>
      <div className="border-t border-white/8">
        <UserMenu />
      </div>
    </aside>
  );
}
