"use client";

import { useState } from "react";
import { GroupSettings, type SettingsGroup } from "./group-settings";

// The gear in a group's header: same controls as the dashboard card, tucked away
// until asked for, so the thread stays the point of the page.
export function ThreadSettings({ group }: { group: SettingsGroup }) {
  const [open, setOpen] = useState(false);
  return (
    <div className="relative">
      <button
        onClick={() => setOpen(!open)}
        aria-label="Group settings"
        aria-expanded={open}
        className={`rounded-lg px-2.5 py-2 transition ${
          open ? "bg-slate-900 text-white" : "text-slate-400 hover:bg-slate-100 hover:text-slate-900"
        }`}
      >
        <svg viewBox="0 0 20 20" className="h-4 w-4" fill="none" aria-hidden="true">
          <circle cx="10" cy="10" r="2.6" stroke="currentColor" strokeWidth="1.6" />
          <path
            d="M10 2.6v1.6M10 15.8v1.6M17.4 10h-1.6M4.2 10H2.6M15.2 4.8l-1.1 1.1M5.9 14.1l-1.1 1.1M15.2 15.2l-1.1-1.1M5.9 5.9 4.8 4.8"
            stroke="currentColor"
            strokeWidth="1.6"
            strokeLinecap="round"
          />
        </svg>
      </button>
      {open && (
        <div className="absolute top-full right-0 z-10 mt-2 w-80 rounded-2xl bg-white p-4 shadow-lg ring-1 ring-slate-200">
          <GroupSettings group={group} />
        </div>
      )}
    </div>
  );
}
