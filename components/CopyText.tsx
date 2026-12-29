"use client";

import { useState } from "react";
import clsx from "clsx";
import { copyToClipboard } from "@/lib/clipboard";

/** Texto que destaca no hover e copia ao clicar. `label` completa "Copiar ...". */
export function CopyText({ text, label, className }: { text: string; label: string; className?: string }) {
  const [state, setState] = useState<"idle" | "copied" | "error">("idle");
  return (
    <button
      type="button"
      aria-label={`Copiar ${label}: ${text}`}
      onClick={async () => {
        setState((await copyToClipboard(text)) ? "copied" : "error");
        window.setTimeout(() => setState("idle"), 1500);
      }}
      className={clsx(
        "group/copy relative max-w-full cursor-copy rounded text-left underline-offset-4 transition-colors hover:text-blue-700 hover:underline focus-visible:text-blue-700 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600 dark:hover:text-sky-300 dark:focus-visible:text-sky-300",
        className,
      )}
    >
      {/* A cópia invisível em negrito reserva o espaço: a linha não pula no hover. */}
      <span
        data-text={text}
        className="grid break-words after:invisible after:col-start-1 after:row-start-1 after:h-full after:font-bold after:content-[attr(data-text)]"
      >
        <span className="col-start-1 row-start-1 min-w-0 group-hover/copy:font-bold group-focus-visible/copy:font-bold">{text}</span>
      </span>
      <span
        role="status"
        className={clsx(
          "pointer-events-none absolute bottom-full left-0 z-30 mb-1.5 whitespace-nowrap rounded-md px-2.5 py-1 text-xs font-semibold text-white shadow-lg transition-opacity",
          state === "idle" && "bg-slate-900 opacity-0 group-hover/copy:opacity-100 group-focus-visible/copy:opacity-100 dark:bg-slate-700",
          state === "copied" && "bg-green-700 opacity-100",
          state === "error" && "bg-red-700 opacity-100",
        )}
      >
        {{ idle: `Clique para copiar ${label}`, copied: "Copiado", error: "Não foi possível copiar" }[state]}
      </span>
    </button>
  );
}
