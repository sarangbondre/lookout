"use client";

import { useState } from "react";
import { initials, avatarColor } from "@/lib/severity";

// A group's WhatsApp picture, with its initials underneath. The image is fetched
// from WhatsApp only when the browser renders it, and plenty of groups have none —
// so a failure here is ordinary, and simply leaves the initials showing.
export function GroupAvatar({
  id,
  name,
  className = "h-11 w-11",
  rounded = "rounded-xl",
}: {
  id: string;
  name: string;
  className?: string;
  rounded?: string;
}) {
  const [failed, setFailed] = useState(false);
  return (
    <div
      className={`relative flex shrink-0 items-center justify-center overflow-hidden ${rounded} ${className} ${avatarColor(id)} text-sm font-semibold`}
      aria-hidden="true"
    >
      <span>{initials(name)}</span>
      {!failed && (
        /* Streamed from the connector at request time, so there is no static file
           for next/image to optimise. */
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={`/api/icon/${encodeURIComponent(id)}`}
          alt=""
          loading="lazy"
          onError={() => setFailed(true)}
          className="absolute inset-0 h-full w-full object-cover"
        />
      )}
    </div>
  );
}
