"use client";

import { useRouter } from "next/navigation";
import { useRef, useState } from "react";

type Props = {
  groupId: string;
  groupName: string;
  canSend: boolean; // WhatsApp is linked right now
  blocked?: string; // why not, when canSend is false
  compact?: boolean; // the small version used on a dashboard card
  autoFocus?: boolean;
  onDone?: () => void;
};

// Sends a WhatsApp message to a group from inside Lookout.
// The dashboard queues it; the connector sends it and WhatsApp echoes it back,
// so the message appears in the thread as a normal team reply a few seconds later.
export function ReplyBox({ groupId, groupName, canSend, blocked, compact, autoFocus, onDone }: Props) {
  const [text, setText] = useState("");
  const [state, setState] = useState<"idle" | "sending" | "sent">("idle");
  const [error, setError] = useState<string | null>(null);
  const box = useRef<HTMLTextAreaElement>(null);
  const router = useRouter();

  const send = async () => {
    const body = text.trim();
    if (!body || state === "sending") return;
    setState("sending");
    setError(null);
    try {
      const res = await fetch("/api/connector", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "reply", groupId, text: body }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error ?? `Couldn't send (${res.status})`);
      setText("");
      setState("sent");
      onDone?.();
      // The sent message arrives through WhatsApp a moment later.
      setTimeout(() => router.refresh(), 2500);
      setTimeout(() => setState("idle"), 6000);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
      setState("idle");
    }
  };

  if (!canSend) {
    return (
      <p className={`text-xs text-slate-500 ${compact ? "" : "rounded-xl bg-slate-100 px-4 py-3"}`}>
        {blocked ?? "Link WhatsApp to reply from here."}
      </p>
    );
  }

  return (
    <div className={compact ? "" : "rounded-2xl bg-white p-3 ring-1 ring-slate-200"}>
      <div className="flex items-end gap-2">
        <textarea
          ref={box}
          value={text}
          autoFocus={autoFocus}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) {
              e.preventDefault();
              void send();
            }
          }}
          rows={compact ? 2 : 3}
          maxLength={4000}
          placeholder={`Reply in ${groupName}…`}
          className="min-h-[44px] flex-1 resize-y rounded-xl border-0 bg-slate-100 px-3 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:bg-white focus:ring-2 focus:ring-indigo-400 focus:outline-none"
        />
        <button
          onClick={send}
          disabled={!text.trim() || state === "sending"}
          className="shrink-0 rounded-xl bg-indigo-600 px-4 py-2.5 text-sm font-medium text-white transition hover:bg-indigo-500 disabled:bg-slate-200 disabled:text-slate-400"
        >
          {state === "sending" ? "Sending…" : "Send"}
        </button>
      </div>
      <div className="mt-1.5 flex items-center justify-between gap-3">
        <span className="text-xs text-slate-400">
          {error ? (
            <span className="text-rose-600">{error}</span>
          ) : state === "sent" ? (
            <span className="text-emerald-600">Sent — it shows in the thread in a few seconds.</span>
          ) : (
            "Goes to the whole group from the linked company number. ⌘↵ to send."
          )}
        </span>
        {text.length > 3500 && <span className="text-xs text-slate-400">{4000 - text.length}</span>}
      </div>
    </div>
  );
}
