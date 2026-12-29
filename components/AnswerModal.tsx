"use client";

import { useEffect, useRef, useState } from "react";
import clsx from "clsx";
import { AnswerDateField, isAnswerDateMissing } from "@/components/AnswerDateField";
import type { FlipSacRecord } from "@/components/FlipSacPage";
import { copyToClipboard } from "@/lib/clipboard";
import {
  type AnswerTemplate,
  addScheduleSentence,
  defaultAnswerDate,
  shortTitle,
  suggestedTemplateCode,
  withAnswerDate,
} from "@/lib/sacAnswers";
import type { RouteStop } from "@/lib/sacRoute";

export type AnswerTone = "success" | "warning" | "danger";

const TONES: Record<AnswerTone, { header: string; option: string; code: string; action: string }> = {
  success: {
    header: "from-green-800 to-green-600",
    option: "border-green-700 bg-green-700 text-white",
    code: "bg-green-700",
    action: "bg-green-700 hover:bg-green-800",
  },
  warning: {
    header: "from-amber-800 to-amber-600",
    option: "border-amber-700 bg-amber-700 text-white",
    code: "bg-amber-700",
    action: "bg-amber-700 hover:bg-amber-800",
  },
  danger: {
    header: "from-red-800 to-red-600",
    option: "border-red-700 bg-red-700 text-white",
    code: "bg-red-700",
    action: "bg-red-700 hover:bg-red-800",
  },
};

/** Escolha da resposta: nada vem marcado, só a sugestão sinalizada. */
export function AnswerModal({
  title,
  tone,
  stop,
  templates,
  onClose,
}: {
  title: string;
  tone: AnswerTone;
  stop: RouteStop<FlipSacRecord>;
  templates: AnswerTemplate[];
  onClose: () => void;
}) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const [selected, setSelected] = useState<AnswerTemplate | null>(null);
  const [draft, setDraft] = useState("");
  const [copyState, setCopyState] = useState<"idle" | "copied" | "error">("idle");
  const { record } = stop;
  const colors = TONES[tone];
  const suggestedCode = suggestedTemplateCode(stop);
  const blocked = !draft.trim() || isAnswerDateMissing(draft);

  useEffect(() => {
    const dialog = dialogRef.current;
    dialog?.showModal();
    return () => dialog?.close();
  }, []);

  const copy = async (closeAfter: boolean) => {
    const ok = await copyToClipboard(draft.trim());
    if (ok && closeAfter) {
      onClose();
      return;
    }
    setCopyState(ok ? "copied" : "error");
    window.setTimeout(() => setCopyState("idle"), 1500);
  };

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby="answer-modal-title"
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
      className="m-auto w-[calc(100%-2rem)] max-w-6xl overflow-hidden rounded-2xl bg-white p-0 text-left text-slate-950 shadow-2xl backdrop:bg-slate-950/75 dark:bg-slate-900 dark:text-slate-100"
    >
      <div className="flex max-h-[calc(100dvh-2rem)] flex-col">
        <header className={clsx("flex items-start gap-4 bg-gradient-to-r px-6 py-4 text-white", colors.header)}>
          <div className="min-w-0 flex-1">
            <h2 id="answer-modal-title" className="text-3xl font-bold leading-tight">{title}</h2>
            <p className="mt-1 text-lg font-semibold leading-snug">{record.chamado} · {record.service}</p>
            <p className="text-base leading-snug">{record.address}</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Fechar"
            title="Fechar"
            className="h-11 w-11 shrink-0 rounded-lg bg-black/25 text-xl transition-colors hover:bg-black/45"
          >
            <i className="fa-solid fa-xmark" aria-hidden />
          </button>
        </header>

        <div className="grid min-h-0 flex-1 grid-cols-[minmax(0,1fr)] overflow-y-auto md:grid-cols-[minmax(0,5fr)_minmax(0,7fr)] md:overflow-hidden">
          <div role="group" aria-label="Escolha a resposta" className="space-y-2 bg-slate-200 p-4 dark:bg-slate-950 md:min-h-0 md:overflow-y-auto">
            <p className="text-lg font-bold">Escolha a resposta</p>
            {templates.map((template) => {
              const active = selected?.code === template.code;
              return (
                <button
                  key={template.code}
                  type="button"
                  aria-pressed={active}
                  onClick={() => {
                    setSelected(template);
                    setDraft(withAnswerDate(template.message, defaultAnswerDate(stop, template.status)));
                  }}
                  className={clsx(
                    "flex w-full items-center gap-3 rounded-lg border-2 px-3 py-2.5 text-left transition-colors",
                    active
                      ? colors.option
                      : "border-transparent bg-white hover:border-slate-500 dark:bg-slate-800 dark:hover:border-slate-400",
                  )}
                >
                  <span className={clsx("min-w-12 shrink-0 rounded-md px-1.5 py-1 text-center text-sm font-bold tabular-nums text-white", active ? "bg-black/30" : colors.code)}>
                    {template.code}
                  </span>
                  <span className="min-w-0 flex-1 break-words text-[17px] font-semibold leading-snug">{shortTitle(template)}</span>
                  {template.code === suggestedCode ? (
                    <span className="shrink-0 rounded-md bg-slate-900 px-2 py-0.5 text-sm font-semibold text-white">Sugerida</span>
                  ) : null}
                </button>
              );
            })}
          </div>

          <div className="flex min-h-0 flex-col gap-4 p-5 md:overflow-y-auto">
            {selected ? (
              <>
                <label className="flex min-h-[220px] flex-1 flex-col text-lg font-bold">
                  Resposta ao munícipe
                  <textarea
                    value={draft}
                    onChange={(event) => setDraft(event.target.value)}
                    className="mt-2 min-h-[180px] flex-1 resize-none rounded-lg border-2 border-slate-400 bg-white p-4 text-xl font-medium leading-relaxed text-slate-950 outline-none focus:border-blue-700 dark:border-slate-600 dark:bg-slate-950 dark:text-white dark:focus:border-sky-400"
                  />
                </label>
                <AnswerDateField stop={stop} status={selected.status} draft={draft} onChange={setDraft} />
                {stop.plan?.nextDate ? (
                  <button
                    type="button"
                    onClick={() => setDraft(addScheduleSentence(draft, stop))}
                    className="w-fit rounded-lg bg-slate-200 px-3.5 py-2 font-semibold text-slate-900 transition-colors hover:bg-slate-300 dark:bg-slate-700 dark:text-white dark:hover:bg-slate-600"
                  >
                    Incluir frequência e próxima programação
                  </button>
                ) : null}
              </>
            ) : (
              <p className="m-auto max-w-[32ch] py-10 text-center text-xl font-semibold text-slate-700 dark:text-slate-300">
                Escolha uma resposta na lista para ver e editar o texto.
              </p>
            )}
          </div>
        </div>

        <footer className="flex flex-wrap items-center justify-end gap-2 border-t border-slate-300 bg-slate-100 px-5 py-3 dark:border-slate-700 dark:bg-slate-800">
          <p role="status" className="mr-auto font-semibold">
            {copyState === "error" ? "Não foi possível copiar. Selecione o texto e use Ctrl+C." : ""}
          </p>
          <button
            type="button"
            disabled={blocked}
            onClick={() => void copy(false)}
            className="h-11 rounded-lg bg-slate-800 px-5 text-base font-semibold text-white transition-colors hover:bg-slate-950 disabled:cursor-not-allowed disabled:opacity-40 dark:bg-slate-600 dark:hover:bg-slate-500"
          >
            {copyState === "copied" ? "Copiado" : "Copiar"}
          </button>
          <button
            type="button"
            disabled={blocked}
            onClick={() => void copy(true)}
            className={clsx("h-11 rounded-lg px-5 text-base font-semibold text-white transition-colors disabled:cursor-not-allowed disabled:opacity-40", colors.action)}
          >
            <i className="fa-regular fa-copy mr-2" aria-hidden />
            Copiar e fechar
          </button>
        </footer>
      </div>
    </dialog>
  );
}
