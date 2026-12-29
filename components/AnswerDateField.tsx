"use client";

import type { FlipSacRecord } from "@/components/FlipSacPage";
import {
  type AnswerStatus,
  BLANK_DATE,
  answerDateIn,
  answerDateOptions,
  hasAnswerDate,
  scheduleDateWarning,
  withAnswerDate,
} from "@/lib/sacAnswers";
import type { RouteStop } from "@/lib/sacRoute";

export function isAnswerDateMissing(message: string): boolean {
  return /XX\/XX\/XX/i.test(message);
}

/** Troca a data dentro do texto da resposta, com atalhos e aviso de dia não útil. */
export function AnswerDateField({
  stop,
  status,
  draft,
  onChange,
}: {
  stop: RouteStop<FlipSacRecord>;
  status: AnswerStatus;
  draft: string;
  onChange: (draft: string) => void;
}) {
  if (!hasAnswerDate(draft)) return null;
  const warning = isAnswerDateMissing(draft)
    ? `Falta preencher a data (${BLANK_DATE}).`
    : scheduleDateWarning(draft, status, stop.record.serviceRaw);
  return (
    <div>
      <div className="flex flex-wrap items-end gap-2">
        <label className="font-semibold text-slate-900 dark:text-slate-100">
          Data na resposta
          <input
            type="date"
            value={answerDateIn(draft).split("/").reverse().join("-").replace(/^X.*/i, "")}
            onChange={(event) => {
              const [year, month, day] = event.target.value.split("-");
              onChange(withAnswerDate(draft, day ? `${day}/${month}/${year}` : ""));
            }}
            className="mt-1 block rounded-lg border border-slate-400 bg-white px-3 py-2 text-base text-slate-950 outline-none focus:border-blue-700 focus:ring-2 focus:ring-blue-600 dark:border-slate-600 dark:bg-slate-950 dark:text-slate-100"
          />
        </label>
        {answerDateOptions(stop, status).map((option) => (
          <button
            key={option.label}
            type="button"
            onClick={() => onChange(withAnswerDate(draft, option.date))}
            className="rounded-lg bg-slate-200 px-3.5 py-2 font-semibold text-slate-900 transition-colors hover:bg-slate-300 dark:bg-slate-700 dark:text-white dark:hover:bg-slate-600"
          >
            {option.label}: {option.date.slice(0, 5)}
          </button>
        ))}
      </div>
      {warning ? (
        <p role="status" className="mt-2 w-fit rounded bg-amber-400 px-2 py-0.5 font-semibold text-slate-950">{warning}</p>
      ) : null}
    </div>
  );
}
