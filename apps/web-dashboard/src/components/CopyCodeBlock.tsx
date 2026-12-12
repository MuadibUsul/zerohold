"use client";

import { useState } from "react";

export function CopyCodeBlock({
  title,
  code,
}: {
  title: string;
  code: string;
}) {
  const [copied, setCopied] = useState(false);

  async function handleCopy() {
    await navigator.clipboard.writeText(code);
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  }

  return (
    <div className="rounded-2xl bg-zh-obsidian text-slate-100 overflow-hidden border border-slate-800">
      <div className="flex items-center justify-between px-4 py-2.5 bg-black/35 border-b border-white/10">
        <span className="font-mono text-[11.5px] text-slate-300">{title}</span>
        <button
          type="button"
          onClick={handleCopy}
          className="rounded-full bg-white/10 hover:bg-white/20 px-3 py-1 font-mono text-[11px] text-emerald-300 transition"
        >
          {copied ? "✓ Copied" : "Copy"}
        </button>
      </div>
      <pre className="p-4 sm:p-5 font-mono text-[12.5px] leading-[1.68] overflow-x-auto text-emerald-50">
        <code>{code}</code>
      </pre>
    </div>
  );
}
