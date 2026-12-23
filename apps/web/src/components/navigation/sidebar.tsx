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
} from "lucide-react";
import { UserMenu } from "@/components/auth/user-menu";

const navItems = [
  { href: "/", label: "Overview", icon: LayoutGrid },
  { href: "/transactions", label: "Spending", icon: ReceiptText },
  { href: "/budgets", label: "Budgets", icon: Wallet },
  { href: "/recurring", label: "Bills & Recurring", icon: CalendarClock },
  { href: "/savings", label: "Savings", icon: LineChart },
  { href: "/debt", label: "Debt Planner", icon: CreditCard },
  { href: "/reports", label: "Reports", icon: PieChart },
  { href: "/tags", label: "Tags & Events", icon: Hash },
  { href: "/households", label: "Households", icon: Users },
];

export function Sidebar() {
  const pathname = usePathname();
  if (pathname === "/onboarding" || pathname.startsWith("/auth") || pathname.startsWith("/invite")) {
    return null;
  }

  return (
    <aside className="hidden md:flex sticky top-0 h-screen w-64 shrink-0 flex-col border-r border-white/10 bg-[#0b0d20]/70 backdrop-blur-2xl">
      <div className="flex h-16 items-center gap-3 border-b border-white/8 px-6">
        <div className="relative rounded-xl p-[1.5px] bg-gradient-to-tr from-blue-500 via-violet-500 to-pink-500 shadow-[0_0_20px_rgba(124,58,237,0.35)]">
          <img src="/logo.jpg" alt="Logo" className="w-7 h-7 rounded-[10px] block object-cover" />
        </div>
        <div className="leading-tight">
          <span className="font-semibold tracking-tight text-white block text-sm">Household</span>
          <span className="text-[11px] text-white/45 font-medium">Expense Tracker</span>
        </div>
      </div>
      <nav className="flex-1 overflow-y-auto py-5 custom-scrollbar">
        <ul className="grid gap-1 px-3">
          {navItems.map(({ href, label, icon: Icon }) => {
            const isActive = href === "/" ? pathname === "/" : pathname.startsWith(href);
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
                  {label}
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
