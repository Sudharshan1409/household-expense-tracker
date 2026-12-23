"use client";

import { useEffect, useState } from "react";
import { WifiOff } from "lucide-react";

export function OfflineBanner() {
  const [isOffline, setIsOffline] = useState(false);

  useEffect(() => {
    const update = () => setIsOffline(!navigator.onLine);
    update();
    window.addEventListener("online", update);
    window.addEventListener("offline", update);
    return () => {
      window.removeEventListener("online", update);
      window.removeEventListener("offline", update);
    };
  }, []);

  if (!isOffline) return null;

  return (
    <div className="fixed top-2 inset-x-4 z-[70] mx-auto max-w-md flex items-center justify-center gap-2 rounded-full border border-amber-300/35 bg-amber-950/90 px-4 py-2 text-xs font-medium text-amber-100 backdrop-blur-xl shadow-lg">
      <WifiOff className="h-3.5 w-3.5 text-amber-300 shrink-0" />
      <span>You&apos;re offline — showing cached data</span>
    </div>
  );
}
