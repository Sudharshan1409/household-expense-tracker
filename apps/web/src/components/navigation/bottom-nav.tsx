"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  LayoutGrid,
  ReceiptText,
  PieChart,
  Wallet,
  LineChart,
  MoreHorizontal,
  CalendarClock,
  Users,
  Hash,
  ChevronRight,
  CreditCard,
  Bell,
  Smartphone,
} from "lucide-react";
import { Sheet, SheetContent, SheetHeader, SheetTitle, SheetTrigger } from "@/components/ui/sheet";
import { useAppAlerts } from "@/components/providers/app-bridge";
import { useState } from "react";

const primaryTabs = [
  { href: "/", label: "Overview", icon: LayoutGrid },
  { href: "/transactions", label: "Spending", icon: ReceiptText },
  { href: "/budgets", label: "Budgets", icon: Wallet },
  { href: "/recurring", label: "Bills", icon: CalendarClock },
];

const moreLinks = [
  {
    href: "/capture",
    title: "Auto-Capture",
    desc: "SMS & UPI notification inbox",
    icon: Smartphone,
    iconBg: "bg-blue-500/20 text-blue-300",
    borderHover: "hover:border-blue-400/50",
    badgeKey: "capture" as const,
  },
  {
    href: "/notifications",
    title: "Notifications",
    desc: "Household activity & bill alerts",
    icon: Bell,
    iconBg: "bg-amber-500/20 text-amber-200",
    borderHover: "hover:border-amber-400/50",
    badgeKey: "notif" as const,
  },
  {
    href: "/reports",
    title: "Reports",
    desc: "Analytics & spending insights",
    icon: PieChart,
    iconBg: "bg-indigo-500/20 text-indigo-300",
    borderHover: "hover:border-indigo-400/50",
  },
  {
    href: "/savings",
    title: "Savings Goals",
    desc: "Track your milestones & runway",
    icon: LineChart,
    iconBg: "bg-emerald-500/20 text-emerald-300",
    borderHover: "hover:border-emerald-400/50",
  },
  {
    href: "/debt",
    title: "Debt Planner",
    desc: "Pay off loans faster",
    icon: CreditCard,
    iconBg: "bg-rose-500/20 text-rose-300",
    borderHover: "hover:border-rose-400/50",
  },
  {
    href: "/tags",
    title: "Tags & Events",
    desc: "Group expenses across time",
    icon: Hash,
    iconBg: "bg-cyan-500/20 text-cyan-300",
    borderHover: "hover:border-cyan-400/50",
  },
  {
    href: "/households",
    title: "Households",
    desc: "Switch or manage families",
    icon: Users,
    iconBg: "bg-violet-500/20 text-violet-300",
    borderHover: "hover:border-violet-400/50",
  },
];

export function BottomNav() {
  const pathname = usePathname();
  const [open, setOpen] = useState(false);
  const { unreadCount, captureCount } = useAppAlerts();

  if (pathname === "/onboarding" || pathname.startsWith("/auth") || pathname.startsWith("/invite")) {
    return null;
  }

  const isMoreActive = moreLinks.some((item) => pathname.startsWith(item.href));
  const totalBadge = unreadCount + captureCount;

  return (
    <div className="md:hidden fixed bottom-3 inset-x-3 z-50 pointer-events-none">
      <nav className="pointer-events-auto mx-auto max-w-md flex items-center justify-between gap-1 rounded-[26px] border border-white/14 bg-[#14172b]/82 px-2 py-1.5 backdrop-blur-2xl shadow-[0_14px_44px_rgba(0,0,0,0.6),inset_0_1px_0_rgba(255,255,255,0.14)]">
        {primaryTabs.map(({ href, label, icon: Icon }) => {
          const isActive = href === "/" ? pathname === "/" : pathname.startsWith(href);
          return (
            <Link
              key={href}
              href={href}
              className={`flex flex-1 flex-col items-center justify-center gap-0.5 rounded-[18px] py-2 px-1 transition-all duration-200 ${
                isActive
                  ? "bg-white/14 text-white shadow-[inset_0_1px_0_rgba(255,255,255,0.18)]"
                  : "text-white/55 hover:text-white/90"
              }`}
            >
              <Icon className={`h-[19px] w-[19px] ${isActive ? "stroke-[2.2]" : "stroke-[1.7]"}`} />
              <span className="text-[10px] font-medium tracking-tight">{label}</span>
            </Link>
          );
        })}

        <Sheet open={open} onOpenChange={setOpen}>
          <SheetTrigger
            className={`relative flex flex-1 flex-col items-center justify-center gap-0.5 rounded-[18px] py-2 px-1 transition-all duration-200 ${
              isMoreActive
                ? "bg-white/14 text-white shadow-[inset_0_1px_0_rgba(255,255,255,0.18)]"
                : "text-white/55 hover:text-white/90"
            }`}
          >
            <MoreHorizontal className="h-[19px] w-[19px]" />
            {totalBadge > 0 && (
              <span className="absolute top-1.5 right-3.5 h-2 w-2 rounded-full bg-indigo-400 shadow-[0_0_8px_rgba(129,140,248,0.9)]" />
            )}
            <span className="text-[10px] font-medium tracking-tight">More</span>
          </SheetTrigger>
          <SheetContent
            side="bottom"
            className="h-auto rounded-t-[28px] border-t border-white/14 bg-[#101226]/95 backdrop-blur-2xl pb-8 text-foreground"
          >
            <SheetHeader>
              <SheetTitle className="text-left text-white">Explore</SheetTitle>
            </SheetHeader>
            <div className="flex flex-col gap-2.5 px-4">
              {moreLinks.map(({ href, title, desc, icon: Icon, iconBg, borderHover, badgeKey }) => {
                const count =
                  badgeKey === "notif" ? unreadCount : badgeKey === "capture" ? captureCount : 0;
                return (
                  <Link
                    key={href}
                    href={href}
                    onClick={() => setOpen(false)}
                    className={`group flex items-center gap-4 rounded-2xl border border-white/10 bg-white/[0.045] p-3.5 transition-all active:scale-[0.98] hover:bg-white/[0.08] ${borderHover}`}
                  >
                    <div className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-xl ${iconBg} transition-transform group-hover:scale-105`}>
                      <Icon className="h-5 w-5" />
                    </div>
                    <div className="flex flex-1 flex-col">
                      <span className="font-semibold text-white text-sm">{title}</span>
                      <span className="text-xs text-white/55">{desc}</span>
                    </div>
                    {count > 0 && (
                      <span className="min-w-[22px] h-5 px-1.5 rounded-full bg-indigo-500 text-white text-[10px] font-bold flex items-center justify-center tabular-nums">
                        {count > 99 ? "99+" : count}
                      </span>
                    )}
                    <ChevronRight className="h-4 w-4 text-white/35 transition-transform group-hover:translate-x-1 group-hover:text-white/80" />
                  </Link>
                );
              })}
            </div>
          </SheetContent>
        </Sheet>
      </nav>
    </div>
  );
}
