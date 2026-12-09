"use client";

import { useEffect, useState } from "react";
import Link from "next/link";

const STORAGE_KEY = "zerohold_cookie_notice";

/**
 * Inform-only notice: the site uses strictly necessary storage only (no analytics/ads),
 * so no consent choices are required — the user just acknowledges.
 */
export function CookieNotice() {
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    try {
      if (!window.localStorage.getItem(STORAGE_KEY)) setVisible(true);
    } catch {
      // Storage blocked: show nothing rather than nag on every page.
    }
  }, []);

  if (!visible) return null;

  const dismiss = () => {
    try {
      window.localStorage.setItem(STORAGE_KEY, new Date().toISOString());
    } catch {
      /* ignore */
    }
    setVisible(false);
  };

  return (
    <div
      role="region"
      aria-label="Cookie notice"
      className="fixed z-[60] bottom-5 inset-x-0 px-4 flex justify-center pointer-events-none"
    >
      <div className="pointer-events-auto w-full max-w-[860px] rounded-full bg-white/92 backdrop-blur-xl border border-zh-border shadow-[0_12px_40px_rgba(10,15,28,0.12)] pl-6 pr-2 py-2 flex flex-col sm:flex-row items-center gap-3 sm:gap-6 max-sm:rounded-[22px] max-sm:p-4">
        <p className="flex-1 text-[13.5px] leading-[1.5] text-zh-slate text-center sm:text-left">
          No ads or tracking cookies — only essential storage to keep the console working.{" "}
          <Link href="/legal/cookies" className="text-zh-obsidian underline underline-offset-2 hover:text-zh-emeraldDark">
            Cookie Policy
          </Link>
          <span className="text-slate-300"> · </span>
          <Link href="/legal/privacy" className="text-zh-obsidian underline underline-offset-2 hover:text-zh-emeraldDark">
            Privacy
          </Link>
        </p>
        <button
          type="button"
          onClick={dismiss}
          className="shrink-0 rounded-full bg-zh-obsidian hover:bg-zh-emeraldDark px-6 py-2.5 text-[13.5px] font-medium text-white transition"
        >
          Got it
        </button>
      </div>
    </div>
  );
}
