"use client";

import { useState } from "react";
import { useHousehold } from "@/components/providers/household-provider";
import { HouseholdSwitcher } from "@/components/household/household-switcher";
import { Button } from "@/components/ui/button";
import { PageLoader } from "@/components/ui/page-loader";
import { Repeat, Plus, Play, Trash2, Edit2, MoreHorizontal, CheckCircle2, CalendarClock, AlertTriangle } from "lucide-react";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { EmptyState } from "@/components/ui/empty-state";
import { useAuthSWR } from "@/hooks/use-auth-swr";
import { getTemplates, deleteTemplate, markTemplatePaid } from "@/actions/recurring";
import { TemplateModal } from "@/components/recurring/recurring-modal";
import { AddExpenseModal } from "@/components/transactions/add-expense-modal";
import { getCategoryStyle } from "@/lib/category-style";
import { getISTMonthString, formatINR } from "@/lib/format";
import { buildUpcomingBillsDailySeries, getOverdueBills } from "@/lib/finance";
import {
  ResponsiveContainer,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  Tooltip as RechartsTooltip,
  CartesianGrid,
  Cell,
} from "recharts";
import { toast } from "sonner";
import { fetchAuthSession } from "aws-amplify/auth";

export default function RecurringPage() {
  const { activeHousehold, currentUserId, isLoading: isHouseholdLoading } = useHousehold();
  const { data: templates = [], isLoading, mutate: mutateTemplates } = useAuthSWR(
    getTemplates,
    activeHousehold?.householdId
  );

  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingTemplate, setEditingTemplate] = useState<any>(null);
  const [templateToDelete, setTemplateToDelete] = useState<any>(null);
  const [postModalData, setPostModalData] = useState<any>(null);

  const currentMonth = getISTMonthString();

  const loadTemplates = () => {
    mutateTemplates();
  };

  const handleDelete = async (templateId: string) => {
    if (!activeHousehold?.householdId) return;
    try {
      const session = await fetchAuthSession();
      const token = session.tokens?.idToken?.toString();
      if (token) {
        await deleteTemplate(token, activeHousehold.householdId, templateId);
        toast.success("Template deleted successfully.");
        loadTemplates();
      }
    } catch (e) {
      console.error(e);
      toast.error("Failed to delete template.");
    } finally {
      setTemplateToDelete(null);
    }
  };

  const openExpenseTemplates = templates.filter(
    (t: any) => t.transactionType !== "INCOME" && t.lastPaidMonth !== currentMonth
  );
  const totalStillDue = openExpenseTemplates.reduce((sum: number, t: any) => sum + Number(t.amount || 0), 0);
  const upcomingSeries = buildUpcomingBillsDailySeries(templates, new Date(), 7);
  const upcoming7Total = upcomingSeries.reduce((sum, d) => sum + d.amount, 0);
  const hasDueDates = templates.some((t: any) => t.transactionType !== "INCOME" && t.dueDay);
  const overdueBills = getOverdueBills(templates, new Date());
  const overdueTotal = overdueBills.reduce((sum, b) => sum + b.amount, 0);
  const overdueById = new Map(overdueBills.map((b) => [b.templateId, b]));

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="space-y-1">
          <h1 className="text-3xl font-bold tracking-tight text-white">Bills & Recurring</h1>
          <p className="text-white/60 text-sm">
            Track monthly bills, due dates, and one-tap recurring entries.
          </p>
        </div>
        <div className="flex items-center gap-3">
          <HouseholdSwitcher />
          <Button
            onClick={() => {
              setEditingTemplate(null);
              setIsModalOpen(true);
            }}
            className="rounded-full bg-white text-[#0c0e22] hover:bg-white/90 font-semibold"
          >
            <Plus className="mr-1.5 h-4 w-4" />
            New Bill
          </Button>
        </div>
      </div>

      {/* Cobalt Summary Card */}
      {templates.length > 0 && (
        <div className="hero-cobalt rounded-[28px] p-5 sm:p-6 text-white">
          <div className="relative z-10 flex flex-wrap items-center justify-between gap-4">
            <div className="space-y-1">
              <div className="flex items-center gap-2 text-sm text-blue-100/80">
                <CalendarClock className="h-4 w-4" />
                <span>Still to pay in {currentMonth}</span>
              </div>
              <div className="text-3xl sm:text-4xl font-bold tabular-nums">{formatINR(totalStillDue)}</div>
            </div>
            <div className="flex items-center gap-2 flex-wrap">
              {overdueBills.length > 0 && (
                <span className="inline-flex items-center gap-1 rounded-full px-3.5 py-1 text-xs font-semibold status-rose tabular-nums">
                  <AlertTriangle className="h-3.5 w-3.5" />
                  {overdueBills.length} overdue • {formatINR(overdueTotal)}
                </span>
              )}
              <span className={`rounded-full px-3.5 py-1 text-xs font-semibold ${openExpenseTemplates.length === 0 ? "status-lime" : "status-amber"}`}>
                {openExpenseTemplates.length === 0 ? "All caught up" : `${openExpenseTemplates.length} open`}
              </span>
            </div>
          </div>
        </div>
      )}

      {/* 7-Day Upcoming Bills Chart */}
      {hasDueDates && (
        <div className="glass-card rounded-[28px] p-5 sm:p-6 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-base sm:text-lg font-semibold text-white">Due in the Next 7 Days</h2>
              <p className="text-xs text-white/55">
                {upcoming7Total > 0
                  ? `${formatINR(upcoming7Total)} scheduled across upcoming unpaid bills`
                  : "Nothing due in the next 7 days"}
              </p>
            </div>
            <span className="rounded-full bg-white/[0.08] border border-white/12 px-3 py-1 text-xs font-semibold text-white/85 tabular-nums">
              {formatINR(upcoming7Total)}
            </span>
          </div>
          <div className="h-[190px] w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={upcomingSeries} margin={{ top: 8, right: 6, left: -14, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="rgba(255,255,255,0.08)" />
                <XAxis
                  dataKey="label"
                  axisLine={false}
                  tickLine={false}
                  tick={{ fontSize: 11, fill: "rgba(255,255,255,0.65)" }}
                />
                <YAxis
                  axisLine={false}
                  tickLine={false}
                  tick={{ fontSize: 11, fill: "rgba(255,255,255,0.5)" }}
                  tickFormatter={(v) => (v >= 1000 ? `₹${(v / 1000).toFixed(0)}k` : `₹${v}`)}
                />
                <RechartsTooltip
                  cursor={{ fill: "rgba(255,255,255,0.06)" }}
                  content={({ active, payload }) => {
                    if (!active || !payload?.length) return null;
                    const row = payload[0].payload;
                    return (
                      <div className="rounded-xl border border-white/15 bg-[#12102c]/95 px-3 py-2 text-xs text-white shadow-xl">
                        <p className="font-semibold mb-0.5">{row.label}</p>
                        <p className="tabular-nums text-amber-200 font-bold">{formatINR(row.amount)}</p>
                        {row.names?.length > 0 && (
                          <p className="text-white/65 mt-1">{row.names.join(", ")}</p>
                        )}
                      </div>
                    );
                  }}
                />
                <Bar dataKey="amount" radius={[8, 8, 4, 4]} maxBarSize={38}>
                  {upcomingSeries.map((entry, idx) => (
                    <Cell
                      key={entry.dateKey}
                      fill={
                        entry.amount <= 0
                          ? "rgba(255,255,255,0.08)"
                          : idx === 0
                            ? "#fda4af"
                            : "#fbbf24"
                      }
                    />
                  ))}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>
      )}

      <div className="glass-card rounded-[28px] p-4 sm:p-6">
        <div className="space-y-3">
          {isHouseholdLoading || isLoading ? (
            <PageLoader title="Loading recurring bills..." />
          ) : templates.length === 0 ? (
            <EmptyState
              icon={<Repeat className="h-10 w-10 text-indigo-300" />}
              title="No recurring bills yet"
              description="Create templates for rent, utilities, EMI, and subscriptions."
            />
          ) : (
            templates.map((tpl: any) => {
              const isPaid = tpl.lastPaidMonth === currentMonth;
              const isIncome = tpl.transactionType === "INCOME";
              const style = getCategoryStyle(isIncome ? "Income" : tpl.category);
              const Icon = style.icon;

              return (
                <div
                  key={tpl.id}
                  className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 rounded-2xl border border-white/[0.08] bg-white/[0.045] hover:bg-white/[0.08] p-4 transition-colors"
                >
                  <div className="flex items-center gap-3.5 min-w-0">
                    <div
                      className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl"
                      style={{ backgroundColor: style.bg, color: style.text }}
                    >
                      <Icon className="h-5 w-5" />
                    </div>
                    <div className="min-w-0">
                      <div className="flex items-center gap-2 flex-wrap">
                        <h3 className="font-semibold text-white truncate">{tpl.description}</h3>
                        {isPaid ? (
                          <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/20 border border-emerald-400/30 text-emerald-200 px-2 py-0.5 text-[10px] font-semibold">
                            <CheckCircle2 className="h-3 w-3" /> Paid
                          </span>
                        ) : overdueById.has(tpl.id) ? (
                          <span className="inline-flex items-center gap-1 rounded-full bg-rose-500/20 border border-rose-400/35 text-rose-200 px-2 py-0.5 text-[10px] font-semibold tabular-nums">
                            <AlertTriangle className="h-3 w-3" /> Overdue {overdueById.get(tpl.id)!.daysOverdue}d
                          </span>
                        ) : null}
                      </div>
                      <p className="text-xs text-white/55 truncate mt-0.5 tabular-nums">
                        {formatINR(Number(tpl.amount || 0))} • {tpl.category}
                        {tpl.dueDay ? ` • Due day ${tpl.dueDay}` : ""}
                        {isIncome ? " • Income" : ""}
                      </p>
                    </div>
                  </div>
                  <div className="flex items-center gap-2 self-end sm:self-auto">
                    <Button
                      variant="outline"
                      size="sm"
                      className="rounded-full border-white/14 bg-white/[0.08] hover:bg-white/[0.14] text-white"
                      onClick={() => setPostModalData(tpl)}
                    >
                      <Play className="mr-1.5 h-3.5 w-3.5" />
                      {isPaid ? "Post Again" : "Post & Mark Paid"}
                    </Button>

                    <DropdownMenu>
                      <DropdownMenuTrigger className="inline-flex items-center justify-center rounded-full hover:bg-white/10 text-white/75 h-9 w-9">
                        <MoreHorizontal className="h-4 w-4" />
                        <span className="sr-only">Open menu</span>
                      </DropdownMenuTrigger>
                      <DropdownMenuContent align="end">
                        <DropdownMenuItem
                          onClick={() => {
                            setEditingTemplate(tpl);
                            setIsModalOpen(true);
                          }}
                        >
                          <Edit2 className="mr-2 h-4 w-4" />
                          Edit Template
                        </DropdownMenuItem>
                        <DropdownMenuItem
                          onClick={() => setTemplateToDelete(tpl)}
                          className="text-destructive focus:text-destructive"
                        >
                          <Trash2 className="mr-2 h-4 w-4" />
                          Delete Template
                        </DropdownMenuItem>
                      </DropdownMenuContent>
                    </DropdownMenu>
                  </div>
                </div>
              );
            })
          )}
        </div>
      </div>

      <TemplateModal
        isOpen={isModalOpen}
        onClose={() => setIsModalOpen(false)}
        householdId={activeHousehold?.householdId || ""}
        onSuccess={loadTemplates}
        existingTemplate={editingTemplate}
      />

      <AlertDialog open={!!templateToDelete} onOpenChange={(open) => !open && setTemplateToDelete(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete Template?</AlertDialogTitle>
            <AlertDialogDescription>
              Are you sure you want to delete <strong>{templateToDelete?.description}</strong>?
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => templateToDelete && handleDelete(templateToDelete.id)}
              className="bg-destructive text-white hover:bg-destructive/90"
            >
              Delete Template
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <AddExpenseModal
        isOpen={!!postModalData}
        onClose={() => setPostModalData(null)}
        householdId={activeHousehold?.householdId || ""}
        currentUserId={currentUserId || undefined}
        onSuccess={async () => {
          if (postModalData?.id && activeHousehold?.householdId) {
            try {
              const session = await fetchAuthSession();
              const token = session.tokens?.idToken?.toString();
              if (token) {
                await markTemplatePaid(token, activeHousehold.householdId, postModalData.id, currentMonth);
                mutateTemplates();
              }
            } catch (e) {
              console.error("Failed to mark template paid:", e);
            }
          }
          setPostModalData(null);
        }}
        initialData={
          postModalData
            ? {
                amount: postModalData.amount,
                description: postModalData.description,
                category: postModalData.transactionType === "INCOME" ? "Income" : postModalData.category,
                transactionType: postModalData.transactionType || "EXPENSE",
                isShared: postModalData.isShared || false,
                splitType: postModalData.isShared ? postModalData.splitType || "NONE" : "NONE",
                splits: postModalData.isShared
                  ? postModalData.splits || {}
                  : currentUserId
                    ? { [currentUserId]: postModalData.amount }
                    : {},
                tags: postModalData.tags || [],
                linkedDebtId: postModalData.linkedDebtId,
              }
            : null
        }
      />
    </div>
  );
}
