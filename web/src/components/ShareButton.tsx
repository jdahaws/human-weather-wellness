import { Check, Share2 } from "lucide-react";
import { useState } from "react";

interface ShareButtonProps {
  text: string;
  path: string;
  /** What is being shared, for screen readers. */
  subject: string;
}

/** Opens the phone's share sheet, or copies the sentence and link on a computer. */
export function ShareButton({ text, path, subject }: ShareButtonProps) {
  const [status, setStatus] = useState<"idle" | "copied" | "failed">("idle");

  const share = async () => {
    const url = `${window.location.origin}${path}`;
    if (navigator.share && window.matchMedia("(pointer: coarse)").matches) {
      try {
        await navigator.share({ text, url });
      } catch {
        // Closed without sharing
      }
      return;
    }
    try {
      await navigator.clipboard.writeText(`${text} ${url}`);
      setStatus("copied");
    } catch {
      setStatus("failed");
    }
    setTimeout(() => setStatus("idle"), 2000);
  };

  return (
    <button
      type="button"
      onClick={share}
      aria-label={status === "idle" ? `Share ${subject}` : undefined}
      className="inline-flex shrink-0 items-center gap-1.5 rounded-lg border border-[var(--color-border)] bg-[var(--color-surface)] px-3 py-1.5 text-xs font-semibold text-[var(--color-ink)] transition-colors hover:border-[var(--color-border-strong)]"
    >
      {status === "copied" ? <Check className="h-3.5 w-3.5" /> : <Share2 className="h-3.5 w-3.5" />}
      <span aria-live="polite">
        {status === "copied" ? "Copied" : status === "failed" ? "Couldn't copy" : "Share"}
      </span>
    </button>
  );
}
