"use client";

import { useEffect, useState } from "react";
import { fetchAuthSession } from "aws-amplify/auth";
import { Button } from "@/components/ui/button";
import { X, CalendarRange } from "lucide-react";
import { toast } from "sonner";
import { createEvent, updateEvent } from "@/actions/event";
import {
  EVENT_COLOR_PRESETS,
  EVENT_EMOJI_PRESETS,
  type HouseholdEvent,
} from "@/lib/events";

interface EventModalProps {
  isOpen: boolean;
  onClose: () => void;
  householdId: string;
  onSuccess: (event: HouseholdEvent) => void;
  existingEvent?: HouseholdEvent | null;
}

export function EventModal({
  isOpen,
  onClose,
  householdId,
  onSuccess,
  existingEvent,
}: EventModalProps) {
  const isEditing = Boolean(existingEvent);
  const [name, setName] = useState("");
  const [emoji, setEmoji] = useState("🎉");
  const [color, setColor] = useState("#3b82f6");
  const [description, setDescription] = useState("");
  const [startDate, setStartDate] = useState("");
  const [endDate, setEndDate] = useState("");
  const [budget, setBudget] = useState("");
  const [excludeFromMonthlyBudget, setExcludeFromMonthlyBudget] = useState(false);
  const [isSaving, setIsSaving] = useState(false);

  useEffect(() => {
    if (!isOpen) return;
    if (existingEvent) {
      setName(existingEvent.name || "");
      setEmoji(existingEvent.emoji || "🎉");
      setColor(existingEvent.color || "#3b82f6");
      setDescription(existingEvent.description || "");
      setStartDate(existingEvent.startDate || "");
      setEndDate(existingEvent.endDate || "");
      setBudget(existingEvent.budget ? String(existingEvent.budget) : "");
      setExcludeFromMonthlyBudget(Boolean(existingEvent.excludeFromMonthlyBudget));
    } else {
      setName("");
      setEmoji("🎉");
      setColor("#3b82f6");
      setDescription("");
      setStartDate("");
      setEndDate("");
      setBudget("");
      setExcludeFromMonthlyBudget(false);
    }
  }, [isOpen, existingEvent]);

  if (!isOpen) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) {
      toast.error("Please enter an event name");
      return;
    }
    if (startDate && endDate && endDate < startDate) {
      toast.error("End date cannot be before start date");
      return;
    }

    setIsSaving(true);
    try {
      const session = await fetchAuthSession();
      const token = session.tokens?.idToken?.toString();
      if (!token) throw new Error("Not authenticated");

      const parsedBudget = budget ? parseFloat(budget) : undefined;
      const payload = {
        name: name.trim(),
        emoji,
        color,
        description: description.trim(),
        startDate: startDate || undefined,
        endDate: endDate || undefined,
        budget: parsedBudget && parsedBudget > 0 ? parsedBudget : undefined,
        excludeFromMonthlyBudget,
      };

      const saved = isEditing && existingEvent
        ? await updateEvent(token, householdId, existingEvent.id, payload)
        : await createEvent(token, householdId, payload);

      toast.success(isEditing ? "Event updated!" : `Created event "${saved.name}"`);
      onSuccess(saved);
      onClose();
    } catch (err: any) {
      console.error(err);
      toast.error(err?.message || "Failed to save event");
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 backdrop-blur-md p-3 animate-in fade-in duration-200">
      <div className="w-full max-w-lg rounded-[26px] border border-white/14 bg-[#111329]/95 p-5 sm:p-6 shadow-[0_24px_80px_rgba(0,0,0,0.8)] relative animate-spring-in max-h-[90vh] flex flex-col text-white">
        <button
          type="button"
          onClick={onClose}
          className="absolute right-4 top-4 rounded-full p-2 text-white/60 hover:text-white hover:bg-white/10 transition-colors"
        >
          <X className="h-4 w-4" />
        </button>

        <div className="mb-4 flex items-center gap-3 pr-8">
          <div
            className="flex h-11 w-11 items-center justify-center rounded-2xl text-xl border border-white/15"
            style={{ backgroundColor: `${color}30` }}
          >
            {emoji}
          </div>
          <div>
            <h2 className="text-lg sm:text-xl font-semibold tracking-tight">
              {isEditing ? "Edit Event" : "New Event"}
            </h2>
            <p className="text-xs text-white/55">
              Track trips, weddings, festivals, or renovations with their own budget
            </p>
          </div>
        </div>

        <form onSubmit={handleSubmit} className="flex-1 overflow-y-auto pr-1 space-y-4 custom-scrollbar">
          <div className="space-y-1.5">
            <label className="text-xs font-medium text-white/70">Event Name</label>
            <input
              required
              placeholder="e.g. Goa Trip 2026, Diwali, Home Renovation"
              value={name}
              onChange={(e) => setName(e.target.value)}
              className="flex h-10 w-full rounded-xl border border-white/14 bg-white/[0.06] px-3.5 py-2 text-sm text-white placeholder:text-white/35 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
            />
          </div>

          <div className="space-y-2">
            <label className="text-xs font-medium text-white/70">Icon</label>
            <div className="flex flex-wrap gap-1.5">
              {EVENT_EMOJI_PRESETS.map((item) => (
                <button
                  key={item}
                  type="button"
                  onClick={() => setEmoji(item)}
                  className={`h-9 w-9 rounded-xl text-lg flex items-center justify-center border transition-all ${
                    emoji === item
                      ? "bg-white/20 border-white/50 scale-105"
                      : "bg-white/[0.05] border-white/10 hover:bg-white/12"
                  }`}
                >
                  {item}
                </button>
              ))}
            </div>
          </div>

          <div className="space-y-2">
            <label className="text-xs font-medium text-white/70">Accent Color</label>
            <div className="flex flex-wrap gap-2">
              {EVENT_COLOR_PRESETS.map((preset) => (
                <button
                  key={preset.hex}
                  type="button"
                  title={preset.name}
                  onClick={() => setColor(preset.hex)}
                  className={`h-7 w-7 rounded-full transition-all border-2 ${
                    color === preset.hex ? "border-white scale-110" : "border-transparent opacity-75 hover:opacity-100"
                  }`}
                  style={{ backgroundColor: preset.hex }}
                />
              ))}
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <label className="text-xs font-medium text-white/70 flex items-center gap-1">
                <CalendarRange className="h-3.5 w-3.5" /> Start Date (optional)
              </label>
              <input
                type="date"
                value={startDate}
                onChange={(e) => setStartDate(e.target.value)}
                className="flex h-10 w-full rounded-xl border border-white/14 bg-white/[0.06] px-3 py-2 text-sm text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
              />
            </div>
            <div className="space-y-1.5">
              <label className="text-xs font-medium text-white/70">End Date (optional)</label>
              <input
                type="date"
                value={endDate}
                onChange={(e) => setEndDate(e.target.value)}
                className="flex h-10 w-full rounded-xl border border-white/14 bg-white/[0.06] px-3 py-2 text-sm text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
              />
            </div>
          </div>

          <div className="space-y-1.5">
            <label className="text-xs font-medium text-white/70">Event Budget (₹, optional)</label>
            <input
              type="number"
              step="1"
              min="0"
              placeholder="e.g. 40000"
              value={budget}
              onChange={(e) => setBudget(e.target.value)}
              className="flex h-10 w-full rounded-xl border border-white/14 bg-white/[0.06] px-3.5 py-2 text-sm text-white tabular-nums placeholder:text-white/35 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
            />
          </div>

          <div className="space-y-1.5">
            <label className="text-xs font-medium text-white/70">Notes (optional)</label>
            <input
              placeholder="Short note about this event"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              className="flex h-10 w-full rounded-xl border border-white/14 bg-white/[0.06] px-3.5 py-2 text-sm text-white placeholder:text-white/35 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
            />
          </div>

          {/* Exclude from monthly budget toggle */}
          <div
            onClick={() => setExcludeFromMonthlyBudget((v) => !v)}
            className="flex items-center justify-between gap-3 rounded-2xl border border-white/12 bg-white/[0.04] hover:bg-white/[0.07] p-3.5 cursor-pointer transition-colors"
          >
            <div>
              <p className="text-sm font-medium text-white">Exclude from monthly budget &amp; pacing</p>
              <p className="text-xs text-white/55">
                Keep big trips or weddings from skewing your daily allowance
              </p>
            </div>
            <div className="relative inline-flex h-5 w-9 shrink-0 items-center justify-center rounded-full">
              <span
                className={`flex h-5 w-9 rounded-full transition-colors ${
                  excludeFromMonthlyBudget ? "bg-indigo-500" : "bg-white/20"
                }`}
              />
              <span
                className={`absolute left-0.5 inline-block h-4 w-4 rounded-full bg-white transition-transform ${
                  excludeFromMonthlyBudget ? "translate-x-4" : "translate-x-0"
                }`}
              />
            </div>
          </div>

          <div className="flex gap-3 pt-3 border-t border-white/10">
            <Button
              type="button"
              variant="outline"
              onClick={onClose}
              className="flex-1 rounded-full border-white/15 bg-white/[0.06] text-white hover:bg-white/12"
            >
              Cancel
            </Button>
            <Button
              type="submit"
              disabled={isSaving}
              className="flex-1 rounded-full bg-white text-[#0c0e22] hover:bg-white/90 font-semibold"
            >
              {isSaving ? "Saving..." : isEditing ? "Save Changes" : "Create Event"}
            </Button>
          </div>
        </form>
      </div>
    </div>
  );
}
