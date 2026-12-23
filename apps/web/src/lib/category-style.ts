import {
  ShoppingBasket,
  Utensils,
  Zap,
  Home,
  Car,
  Plane,
  Film,
  HeartPulse,
  ShoppingBag,
  Wrench,
  Repeat,
  Landmark,
  Gift,
  Shirt,
  Wallet,
  Sparkles,
  Tag,
  type LucideIcon,
} from "lucide-react";

export interface CategoryStyle {
  icon: LucideIcon;
  color: string;      // Hex for charts / progress bars
  bg: string;         // Translucent tile background
  text: string;       // Icon foreground color
}

const FALLBACK_PALETTE: Omit<CategoryStyle, "icon">[] = [
  { color: "#ff6b4a", bg: "rgba(255, 107, 74, 0.2)", text: "#ff8c73" },
  { color: "#a78bfa", bg: "rgba(167, 139, 250, 0.2)", text: "#c4b5fd" },
  { color: "#3b82f6", bg: "rgba(59, 130, 246, 0.22)", text: "#93c5fd" },
  { color: "#10b981", bg: "rgba(16, 185, 129, 0.2)", text: "#6ee7b7" },
  { color: "#ec4899", bg: "rgba(236, 72, 153, 0.22)", text: "#f9a8d4" },
  { color: "#f59e0b", bg: "rgba(245, 158, 11, 0.22)", text: "#fcd34d" },
  { color: "#06b6d4", bg: "rgba(6, 182, 212, 0.2)", text: "#67e8f9" },
  { color: "#f43f5e", bg: "rgba(244, 63, 94, 0.2)", text: "#fda4af" },
];

export function getCategoryStyle(category?: string): CategoryStyle {
  const key = (category || "Other").toLowerCase().trim();

  if (key.includes("grocer") || key.includes("mart") || key.includes("milk") || key.includes("veg")) {
    return { icon: ShoppingBasket, color: "#ff6b4a", bg: "rgba(255, 107, 74, 0.2)", text: "#ff9b85" };
  }
  if (key.includes("dining") || key.includes("food") || key.includes("restaurant") || key.includes("coffee") || key.includes("eat")) {
    return { icon: Utensils, color: "#fb7185", bg: "rgba(251, 113, 133, 0.2)", text: "#fda4af" };
  }
  if (key.includes("utilit") || key.includes("electric") || key.includes("bill") || key.includes("water") || key.includes("gas") || key.includes("internet") || key.includes("phone")) {
    return { icon: Zap, color: "#f59e0b", bg: "rgba(245, 158, 11, 0.2)", text: "#fcd34d" };
  }
  if (key.includes("rent") || key.includes("home") || key.includes("house") || key.includes("furnit")) {
    return { icon: Home, color: "#10b981", bg: "rgba(16, 185, 129, 0.2)", text: "#6ee7b7" };
  }
  if (key.includes("transport") || key.includes("fuel") || key.includes("petrol") || key.includes("cab") || key.includes("uber") || key.includes("auto") || key.includes("commute") || key.includes("car")) {
    return { icon: Car, color: "#3b82f6", bg: "rgba(59, 130, 246, 0.22)", text: "#93c5fd" };
  }
  if (key.includes("travel") || key.includes("trip") || key.includes("flight") || key.includes("hotel") || key.includes("vacation")) {
    return { icon: Plane, color: "#06b6d4", bg: "rgba(6, 182, 212, 0.2)", text: "#67e8f9" };
  }
  if (key.includes("entertain") || key.includes("fun") || key.includes("movie") || key.includes("game") || key.includes("concert")) {
    return { icon: Film, color: "#a78bfa", bg: "rgba(167, 139, 250, 0.22)", text: "#c4b5fd" };
  }
  if (key.includes("health") || key.includes("medical") || key.includes("doctor") || key.includes("pharm") || key.includes("gym")) {
    return { icon: HeartPulse, color: "#14b8a6", bg: "rgba(20, 184, 166, 0.2)", text: "#5eead4" };
  }
  if (key.includes("cloth") || key.includes("apparel") || key.includes("fashion")) {
    return { icon: Shirt, color: "#eab308", bg: "rgba(234, 179, 8, 0.2)", text: "#fde047" };
  }
  if (key.includes("gift") || key.includes("donat") || key.includes("celebrat")) {
    return { icon: Gift, color: "#ec4899", bg: "rgba(236, 72, 153, 0.22)", text: "#f9a8d4" };
  }
  if (key.includes("shop") || key.includes("amazon") || key.includes("flipkart")) {
    return { icon: ShoppingBag, color: "#f97316", bg: "rgba(249, 115, 22, 0.2)", text: "#fdba74" };
  }
  if (key.includes("maint")) {
    return { icon: Wrench, color: "#64748b", bg: "rgba(148, 163, 184, 0.2)", text: "#cbd5e1" };
  }
  if (key.includes("subscr")) {
    return { icon: Repeat, color: "#8b5cf6", bg: "rgba(139, 92, 246, 0.22)", text: "#c4b5fd" };
  }
  if (key.includes("loan") || key.includes("debt") || key.includes("emi")) {
    return { icon: Landmark, color: "#f43f5e", bg: "rgba(244, 63, 94, 0.2)", text: "#fda4af" };
  }
  if (key.includes("income") || key.includes("salary") || key.includes("bonus") || key.includes("cashback")) {
    return { icon: Wallet, color: "#34d399", bg: "rgba(52, 211, 153, 0.2)", text: "#6ee7b7" };
  }
  if (key === "general" || key === "other") {
    return { icon: Sparkles, color: "#818cf8", bg: "rgba(129, 140, 248, 0.2)", text: "#a5b4fc" };
  }

  let hash = 0;
  for (let i = 0; i < key.length; i++) {
    hash = key.charCodeAt(i) + ((hash << 5) - hash);
  }
  const palette = FALLBACK_PALETTE[Math.abs(hash) % FALLBACK_PALETTE.length];
  return { icon: Tag, ...palette };
}
