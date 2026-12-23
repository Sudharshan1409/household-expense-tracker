"use client";

import { useState, useEffect } from "react";
import { Button } from "@/components/ui/button";
import { useHousehold } from "@/components/providers/household-provider";
import { updateHouseholdCategoryConfig } from "@/actions/household";
import { fetchAuthSession } from "aws-amplify/auth";
import { Trash2, Plus, Tag, Anchor } from "lucide-react";
import { toast } from "sonner";

export function CategoriesManager() {
  const { activeHousehold, refreshHouseholds } = useHousehold();

  const [categories, setCategories] = useState<string[]>(activeHousehold?.categories || []);
  const [fixedCategories, setFixedCategories] = useState<string[]>(activeHousehold?.fixedCategories || []);
  const [newCat, setNewCat] = useState("");
  const [isLoading, setIsLoading] = useState(false);

  useEffect(() => {
    setCategories(activeHousehold?.categories || []);
    setFixedCategories(activeHousehold?.fixedCategories || []);
  }, [activeHousehold?.categories, activeHousehold?.fixedCategories]);

  if (!activeHousehold) return null;
  const isOwnerOrAdmin = activeHousehold.role === "OWNER" || activeHousehold.role === "ADMIN";

  const saveConfig = async (
    updatedCategories: string[],
    updatedFixed: string[],
    successMsg?: string
  ) => {
    if (!isOwnerOrAdmin) return;
    setIsLoading(true);
    try {
      const session = await fetchAuthSession();
      const token = session.tokens?.idToken?.toString();
      if (!token) throw new Error("No token");

      await updateHouseholdCategoryConfig(token, activeHousehold.householdId, {
        categories: updatedCategories,
        fixedCategories: updatedFixed,
      });
      setCategories(updatedCategories);
      setFixedCategories(updatedFixed);
      await refreshHouseholds();
      if (successMsg) toast.success(successMsg);
    } catch (e) {
      console.error(e);
      toast.error("Failed to update categories. Only Admins and Owners can do this.");
    } finally {
      setIsLoading(false);
    }
  };

  const toggleFixedCategory = (cat: string) => {
    const isFixed = fixedCategories.includes(cat);
    const updatedFixed = isFixed
      ? fixedCategories.filter((c) => c !== cat)
      : [...fixedCategories, cat];

    saveConfig(
      categories,
      updatedFixed,
      isFixed ? `"${cat}" removed from Fixed Expenses` : `"${cat}" marked as Fixed Expense`
    );
  };

  const addCategory = () => {
    const trimmed = newCat.trim();
    if (!trimmed) return;
    if (categories.includes(trimmed)) {
      toast("Category already exists!");
      return;
    }
    setNewCat("");
    saveConfig([...categories, trimmed], fixedCategories, `Added "${trimmed}"`);
  };

  const removeCategory = (catToRemove: string) => {
    const updated = categories.filter((c) => c !== catToRemove);
    const updatedFixed = fixedCategories.filter((c) => c !== catToRemove);
    saveConfig(updated, updatedFixed, `Removed "${catToRemove}"`);
  };

  return (
    <div className="space-y-4">
      <div className="flex gap-2">
        <input
          value={newCat}
          onChange={(e) => setNewCat(e.target.value)}
          placeholder="New Category Name"
          className="flex h-10 w-full rounded-xl border border-white/12 bg-white/[0.05] px-3 py-2 text-sm text-white placeholder:text-white/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
          disabled={!isOwnerOrAdmin || isLoading}
          onKeyDown={(e) => e.key === "Enter" && (e.preventDefault(), addCategory())}
        />
        <Button
          type="button"
          onClick={addCategory}
          disabled={!isOwnerOrAdmin || isLoading || !newCat.trim()}
          className="rounded-xl"
        >
          <Plus className="h-4 w-4 mr-1.5" />
          Add
        </Button>
      </div>

      <div className="flex flex-wrap gap-2 mt-4">
        {categories.map((cat) => {
          const isFixed = fixedCategories.includes(cat);
          return (
            <div
              key={cat}
              className={`flex items-center gap-2 px-3 py-1.5 rounded-full text-sm font-medium border transition-colors ${
                isFixed
                  ? "bg-indigo-500/18 border-indigo-400/35 text-indigo-200"
                  : "bg-white/[0.06] border-white/12 text-white/85"
              }`}
            >
              <Tag className="h-3 w-3 opacity-70" />
              {cat}
              {isOwnerOrAdmin && (
                <div className="flex items-center gap-1 ml-1 pl-2 border-l border-white/15">
                  <button
                    type="button"
                    onClick={() => toggleFixedCategory(cat)}
                    disabled={isLoading}
                    title={isFixed ? "Unmark as Fixed Expense" : "Mark as Fixed Expense"}
                    className={`focus:outline-none transition-colors ${
                      isFixed ? "text-indigo-300 hover:text-indigo-100" : "text-white/45 hover:text-indigo-300"
                    }`}
                  >
                    <Anchor className="h-3.5 w-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => removeCategory(cat)}
                    disabled={isLoading}
                    title="Delete Category"
                    className="text-white/45 hover:text-rose-400 focus:outline-none ml-1"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              )}
            </div>
          );
        })}
      </div>
      {!isOwnerOrAdmin && (
        <p className="text-xs text-white/50">Only Admins and Owners can modify custom categories.</p>
      )}
    </div>
  );
}
