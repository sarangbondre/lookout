"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";

// Re-fetches the page's server data every `seconds` (and when the tab regains focus),
// so new messages and flags appear without reloading. Shows when it last updated.
export function AutoRefresh({ seconds = 20 }: { seconds?: number }) {
  const router = useRouter();
  const [updatedAt, setUpdatedAt] = useState(() => new Date());

  useEffect(() => {
    const refresh = () => {
      if (document.visibilityState !== "visible") return;
      router.refresh();
      setUpdatedAt(new Date());
    };
    const t = setInterval(refresh, seconds * 1000);
    document.addEventListener("visibilitychange", refresh);
    return () => {
      clearInterval(t);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, [router, seconds]);

  return (
    <span className="text-xs text-slate-400" suppressHydrationWarning>
      Updates every {seconds}s · last {updatedAt.toLocaleTimeString()}
    </span>
  );
}
