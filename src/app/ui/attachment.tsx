import type { ThreadMedia } from "@/lib/data";

const LABEL: Record<ThreadMedia["kind"], string> = {
  image: "Photo",
  video: "Video",
  audio: "Voice note",
  document: "File",
  sticker: "Sticker",
};

function size(bytes: number | null) {
  if (!bytes) return null;
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function Icon({ kind }: { kind: ThreadMedia["kind"] }) {
  const path =
    kind === "audio"
      ? "M10 4v12M6.5 7.5v5M13.5 6v8M17 8.5v3M3 9.5v3" // waveform
      : kind === "document"
        ? "M5 2.5h6l4 4v11h-10zM11 2.5v4h4" // page with a folded corner
        : "M3 5h14v10H3zM3 12.5l4-4 3.5 3.5 2.5-2.5 4 4"; // picture
  return (
    <svg viewBox="0 0 20 20" className="h-5 w-5 shrink-0" fill="none" aria-hidden="true">
      <path d={path} stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

// A file WhatsApp sent. Lookout never downloaded it — clicking fetches it from
// WhatsApp now and hands it to the browser, which saves it to this machine.
export function Attachment({ media, messageId }: { media: ThreadMedia; messageId: string }) {
  // With no file name the title already says what it is, so don't repeat it below.
  const bits = [media.name ? LABEL[media.kind] : null, size(media.bytes), "click to download"]
    .filter(Boolean)
    .join(" · ");
  return (
    <a
      href={`/api/media/${encodeURIComponent(messageId)}`}
      download
      title="Download to this computer"
      className="group mt-1 inline-flex max-w-full items-center gap-2.5 rounded-xl bg-white/70 px-3 py-2 text-left ring-1 ring-slate-200 transition hover:bg-white hover:ring-slate-300"
    >
      <span className="text-slate-400 transition group-hover:text-slate-600">
        <Icon kind={media.kind} />
      </span>
      <span className="min-w-0">
        <span className="block truncate text-sm font-medium text-slate-700">{media.name ?? LABEL[media.kind]}</span>
        <span className="block text-[11px] text-slate-400">{bits}</span>
      </span>
      <svg viewBox="0 0 20 20" className="h-4 w-4 shrink-0 text-slate-300 transition group-hover:text-slate-500" fill="none" aria-hidden="true">
        <path d="M10 3v10m0 0 3.5-3.5M10 13l-3.5-3.5M4 16h12" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    </a>
  );
}
