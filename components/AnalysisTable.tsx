"use client";

import { useMemo, useState } from "react";
import clsx from "clsx";
import { AnswerModal, type AnswerTone } from "@/components/AnswerModal";
import { CopyText } from "@/components/CopyText";
import type { FlipSacRecord } from "@/components/FlipSacPage";
import { getRegionalInitials, getRegionalSolid } from "@/lib/regionalTheme";
import { type AnswerService, type AnswerStatus, type AnswerTemplate, detectAnswerServiceNumber } from "@/lib/sacAnswers";
import { type RouteStop } from "@/lib/sacRoute";
import { formatDateKey, normalizeToday } from "@/lib/serviceSchedule";

type Stop = RouteStop<FlipSacRecord>;
type SortKey = "regional" | "service" | "address";
type Sort = { key: SortKey; descending: boolean } | null;

const SORT_LABELS: Record<SortKey, string> = { regional: "Sub", service: "Serviço", address: "Endereço" };

const ACTIONS: Array<{ title: string; statuses: AnswerStatus[]; tone: AnswerTone; className: string }> = [
  { title: "Não procede", statuses: ["nao-procede"], tone: "warning", className: "bg-amber-700 hover:bg-amber-800" },
  { title: "Procede", statuses: ["procede", "executado"], tone: "success", className: "bg-green-700 hover:bg-green-800" },
  { title: "Fora de escopo", statuses: ["fora-escopo"], tone: "danger", className: "bg-red-700 hover:bg-red-800" },
];

function ScheduleCell({ stop: { scheduleBy, stage, plan } }: { stop: Stop }) {
  if (stage === "coleta" || stage === "coleta-vencida") {
    const late = !!scheduleBy && scheduleBy.getTime() < normalizeToday().getTime();
    return (
      <p className={clsx("font-semibold", late && "text-red-700 dark:text-red-400")}>
        {late ? "Passou do prazo" : "Agendar até"} {scheduleBy ? formatDateKey(scheduleBy) : "sem data"}
      </p>
    );
  }
  if (!plan) return <span className="text-slate-600 dark:text-slate-400">Sem data de cronograma</span>;
  return (
    <>
      <p className="font-semibold">{plan.nextDate ? `Próxima ${formatDateKey(plan.nextDate)}` : plan.noDateLabel}</p>
      {plan.laterDate ? <p>Depois {formatDateKey(plan.laterDate)}</p> : null}
      <p className="text-[13px] text-slate-600 dark:text-slate-400">{plan.setor}</p>
    </>
  );
}

export function AnalysisTable({ stops, answerPatterns }: { stops: Stop[]; answerPatterns: Record<string, AnswerService> }) {
  const [sort, setSort] = useState<Sort>(null);
  const [open, setOpen] = useState<{ stop: Stop; action: (typeof ACTIONS)[number]; templates: AnswerTemplate[] } | null>(null);

  const sorted = useMemo(() => {
    if (!sort) return stops;
    const direction = sort.descending ? -1 : 1;
    return [...stops].sort((a, b) =>
      direction * a.record[sort.key].localeCompare(b.record[sort.key], "pt-BR", { numeric: true, sensitivity: "base" }),
    );
  }, [sort, stops]);

  const sortHeader = (key: SortKey, className: string) => {
    const active = sort?.key === key ? sort : null;
    return (
      <th aria-sort={active ? (active.descending ? "descending" : "ascending") : "none"} className={className}>
        <button
          type="button"
          onClick={() => setSort({ key, descending: active ? !active.descending : false })}
          title={`Ordenar por ${SORT_LABELS[key].toLowerCase()}`}
          className={clsx("inline-flex items-center gap-1.5 rounded px-1.5 py-0.5 font-semibold transition-colors", active ? "bg-amber-400 text-slate-950" : "hover:bg-white/20")}
        >
          {SORT_LABELS[key]}
          <i className={active ? (active.descending ? "fa-solid fa-arrow-up-z-a" : "fa-solid fa-arrow-down-a-z") : "fa-solid fa-sort"} aria-hidden />
        </button>
      </th>
    );
  };

  if (stops.length === 0) {
    return <p className="py-10 text-center text-lg font-semibold">Nenhum SAC com essa busca ou filtro.</p>;
  }

  return (
    <>
      {/* Nos cartões não há cabeçalho para clicar. */}
      <label className="mb-3 flex items-center gap-2 font-semibold xl:hidden">
        Ordenar
        <select
          value={sort ? `${sort.key}-${sort.descending ? "za" : "az"}` : ""}
          onChange={(event) => {
            const [key, order] = event.target.value.split("-");
            setSort(key ? { key: key as SortKey, descending: order === "za" } : null);
          }}
          className="rounded-lg border border-slate-400 bg-white px-3 py-2 text-slate-950 dark:border-slate-600 dark:bg-slate-950 dark:text-white"
        >
          <option value="">Ordem da planilha</option>
          {(Object.keys(SORT_LABELS) as SortKey[]).flatMap((key) => [
            <option key={`${key}-az`} value={`${key}-az`}>{SORT_LABELS[key]} A-Z</option>,
            <option key={`${key}-za`} value={`${key}-za`}>{SORT_LABELS[key]} Z-A</option>,
          ])}
        </select>
      </label>
      <div className="xl:rounded-xl xl:border xl:border-slate-300 xl:bg-white xl:shadow-md xl:dark:border-slate-700 xl:dark:bg-slate-900">
        {/* Abaixo de 1280px cada linha vira um cartão: nunca há scroll horizontal. */}
        <table className="block w-full table-fixed text-left text-[15px] leading-snug xl:table">
          <thead className="sticky top-0 z-10 hidden bg-gradient-to-r from-blue-950 to-blue-800 text-sm text-white xl:table-header-group">
            <tr>
              {sortHeader("regional", "w-[82px] rounded-tl-xl py-3 pl-2.5 pr-1")}
              <th className="w-[100px] px-2 py-3 font-semibold">Chamado</th>
              {sortHeader("service", "w-[190px] px-0.5 py-3")}
              {sortHeader("address", "px-0.5 py-3")}
              <th className="w-[186px] px-2 py-3 font-semibold">Agendamento</th>
              <th className="w-[380px] rounded-tr-xl py-3 pl-2 pr-4 font-semibold">Responder</th>
            </tr>
          </thead>
          <tbody className="grid gap-3 md:grid-cols-2 xl:table-row-group">
            {sorted.map((stop) => {
              const { record } = stop;
              const templates = answerPatterns[detectAnswerServiceNumber(record.serviceRaw) ?? ""]?.templates ?? [];
              return (
                <tr
                  key={`${record.rowNumber}-${record.chamado}`}
                  className="grid grid-cols-[auto_minmax(0,1fr)] content-start gap-x-3 gap-y-2 rounded-xl border border-slate-300 bg-white p-4 align-middle text-slate-800 shadow-md dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100 xl:table-row xl:rounded-none xl:border-0 xl:border-t xl:bg-transparent xl:p-0 xl:shadow-none xl:odd:bg-slate-100/80 xl:hover:bg-blue-100 xl:dark:odd:bg-slate-800/50 xl:dark:hover:bg-blue-950"
                >
                  <td className="xl:py-2.5 xl:pl-4 xl:pr-2">
                    <span
                      title={record.regional}
                      className="inline-flex min-w-9 justify-center rounded-md px-2 py-1 text-sm font-bold"
                      style={getRegionalSolid(record.regional)}
                    >
                      {getRegionalInitials(record.regional)}
                    </span>
                  </td>
                  <td className="self-center xl:px-2 xl:py-2.5">
                    <CopyText text={record.chamado} label="o número" className="font-semibold text-slate-950 dark:text-white" />
                  </td>
                  <td className="col-span-2 break-words font-medium xl:px-2 xl:py-2.5">{record.service}</td>
                  <td className="col-span-2 xl:px-2 xl:py-2.5">
                    <CopyText text={record.address} label="o endereço" />
                  </td>
                  <td className="col-span-2 xl:px-2 xl:py-2.5"><ScheduleCell stop={stop} /></td>
                  <td className="col-span-2 xl:py-2.5 xl:pl-2 xl:pr-4">
                    {templates.length > 0 ? (
                      <div className="flex flex-wrap gap-2 xl:grid xl:grid-cols-[repeat(3,minmax(0,1fr))]">
                        {ACTIONS.map((action) => {
                          const options = templates.filter((template) => action.statuses.includes(template.status));
                          return options.length > 0 ? (
                            <button
                              key={action.title}
                              type="button"
                              aria-haspopup="dialog"
                              onClick={() => setOpen({ stop, action, templates: options })}
                              className={clsx("h-9 whitespace-nowrap rounded-md px-2 text-sm font-semibold text-white shadow-sm transition-colors", action.className)}
                            >
                              {action.title}
                            </button>
                          ) : null;
                        })}
                      </div>
                    ) : (
                      <span className="text-slate-600 dark:text-slate-400">Sem resposta padrão</span>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      {open ? (
        <AnswerModal
          title={open.action.title}
          tone={open.action.tone}
          stop={open.stop}
          templates={open.templates}
          onClose={() => setOpen(null)}
        />
      ) : null}
    </>
  );
}
