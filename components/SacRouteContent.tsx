"use client";

import { Fragment, useMemo, useState } from "react";
import clsx from "clsx";
import * as XLSX from "xlsx";
import { CopyText } from "@/components/CopyText";
import { FlipSacMap, type FlipSacMapPoint } from "@/components/FlipSacMap";
import type { FlipSacRecord } from "@/components/FlipSacPage";
import { getRegionalSolid, getRegionalTheme } from "@/lib/regionalTheme";
import {
  STAGES,
  SUGGESTION_LABELS,
  copyColetasImage,
  downloadRoutePdf,
  formatDateTime,
  formatDistance,
  mapsUrl,
} from "@/lib/routeExport";
import { type SacFilter, matchesSacFilter } from "@/lib/sacFilter";
import { type RouteStop, type SubRoute, type SuggestionKind } from "@/lib/sacRoute";
import { formatDateKey } from "@/lib/serviceSchedule";

type Stop = RouteStop<FlipSacRecord>;

const SUGGESTIONS: Record<SuggestionKind, { icon: string; className: string }> = {
  procede: { icon: "fa-solid fa-check", className: "bg-green-700" },
  "nao-procede": { icon: "fa-solid fa-xmark", className: "bg-amber-700" },
  avaliar: { icon: "fa-solid fa-eye", className: "bg-slate-600" },
};

function downloadRoutes(routes: SubRoute<FlipSacRecord>[]) {
  const workbook = XLSX.utils.book_new();
  for (const { regional, stops } of routes) {
    const sheet = XLSX.utils.json_to_sheet(stops.map((stop) => ({
      Ordem: `${stop.order}°`,
      Prioridade: STAGES[stop.stage].label,
      "Nº Chamado": stop.record.chamado,
      Serviço: stop.record.service,
      Endereço: stop.record.address,
      "Data Sincronização": stop.record.syncDate,
      "Agendar até": stop.scheduleBy ? formatDateKey(stop.scheduleBy) : "",
      "Prazo final": formatDateTime(stop.deadline),
      "Distância da anterior": formatDistance(stop.distanceMeters),
      Sugestão: SUGGESTION_LABELS[stop.suggestion.kind],
      Motivo: stop.suggestion.reason,
      Alerta: stop.outsideArea ? "Coordenada fora da área do lote" : "",
      "Próxima programação": stop.plan ? (stop.plan.nextDate ? formatDateKey(stop.plan.nextDate) : stop.plan.noDateLabel) : "",
      Frequência: stop.plan?.frequency ?? "",
      Setor: stop.plan?.setor ?? "",
      Mapa: mapsUrl(stop.record),
    })));
    sheet["!cols"] = [7, 28, 14, 32, 48, 20, 14, 17, 14, 16, 40, 32, 20, 34, 16, 60].map((wch) => ({ wch }));
    // Excel limita o nome da aba a 31 caracteres e proíbe / \ ? * [ ] :
    XLSX.utils.book_append_sheet(workbook, sheet, regional.replace(/[\\/?*[\]:]/g, "-").slice(0, 31));
  }
  XLSX.writeFile(workbook, `roteiro-sacs-${formatDateKey(new Date()).replace(/\//g, "-")}.xlsx`);
}

function RouteTable({ stops }: { stops: Stop[] }) {
  return (
    <table className="block w-full table-fixed text-left text-[15px] leading-snug lg:table">
      <thead className="sticky top-0 z-10 hidden bg-slate-800 text-sm text-white lg:table-header-group">
        <tr>
          <th className="w-[92px] py-2.5 pl-4 pr-2 font-semibold">Ordem</th>
          <th className="w-[186px] px-2 py-2.5 font-semibold">Chamado</th>
          <th className="px-2 py-2.5 font-semibold">Endereço</th>
          <th className="w-[176px] px-2 py-2.5 font-semibold">Entrada e prazo</th>
          <th className="w-[172px] px-2 py-2.5 font-semibold">Próxima programação</th>
          <th className="w-[216px] py-2.5 pl-2 pr-4 font-semibold">Sugestão</th>
        </tr>
      </thead>
      <tbody className="block lg:table-row-group">
        {stops.map((stop, index) => {
          const { record, plan, suggestion } = stop;
          const stage = STAGES[stop.stage];
          const startsStage = stops[index - 1]?.stage !== stop.stage;
          return (
            <Fragment key={`${record.rowNumber}-${record.chamado}`}>
              {startsStage ? (
                <tr className="block lg:table-row">
                  <th
                    colSpan={6}
                    scope="colgroup"
                    className="block px-4 py-2 text-base font-bold text-white lg:table-cell"
                    style={{ background: `linear-gradient(100deg, ${stage.color}, color-mix(in srgb, ${stage.color} 72%, black))` }}
                  >
                    <i className={clsx(stage.icon, "mr-2.5")} aria-hidden />
                    {stage.label} ({stops.filter((item) => item.stage === stop.stage).length})
                  </th>
                </tr>
              ) : null}
              <tr className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-2 border-t border-slate-300 p-4 align-top odd:bg-slate-100/80 hover:bg-blue-100 dark:border-slate-700 dark:odd:bg-slate-800/50 dark:hover:bg-blue-950 lg:table-row lg:p-0">
                <td className="lg:py-3 lg:pl-4 lg:pr-2">
                  <p
                    className="inline-flex h-10 min-w-10 items-center justify-center rounded-lg px-1.5 text-xl font-bold tabular-nums text-white"
                    style={{ backgroundColor: stage.color }}
                  >
                    {stop.order}°
                  </p>
                  <p className="mt-1 text-[13px] text-slate-600 dark:text-slate-400">{formatDistance(stop.distanceMeters)}</p>
                </td>
                <td className="break-words lg:px-2 lg:py-3">
                  <CopyText text={record.chamado} label="o número" className="text-base font-semibold text-slate-950 dark:text-white" />
                  <p>{record.service}</p>
                </td>
                <td className="col-span-2 break-words lg:px-2 lg:py-3">
                  <CopyText text={record.address} label="o endereço" />
                  {stop.outsideArea ? (
                    <p className="mt-1 w-fit rounded bg-amber-400 px-2 py-0.5 text-[13px] font-semibold text-slate-950">
                      Coordenada fora da área do lote: confira o endereço
                    </p>
                  ) : null}
                  <a
                    href={mapsUrl(record)}
                    target="_blank"
                    rel="noreferrer"
                    className="mt-1 block w-fit text-sm font-semibold text-blue-700 underline-offset-4 hover:underline dark:text-sky-300"
                  >
                    <i className="fa-solid fa-diamond-turn-right mr-1.5" aria-hidden />
                    Traçar rota
                  </a>
                </td>
                <td className="col-span-2 lg:px-2 lg:py-3">
                  {stop.scheduleBy ? <p className="font-semibold">Agendar até {formatDateKey(stop.scheduleBy)}</p> : null}
                  <p>Entrou {record.syncDate.slice(0, 16) || "sem data"}</p>
                  {stop.deadline ? (
                    <p className="text-[13px] text-slate-600 dark:text-slate-400">
                      {stop.stage === "animal" ? "12h" : "72h"} até {formatDateTime(stop.deadline)}
                    </p>
                  ) : null}
                </td>
                <td className={clsx("col-span-2 break-words lg:table-cell lg:px-2 lg:py-3", !plan && "hidden")}>
                  {plan ? (
                    <>
                      <p className="font-semibold">{plan.nextDate ? formatDateKey(plan.nextDate) : plan.noDateLabel}</p>
                      <p>{plan.frequency}</p>
                      <p className="text-[13px] text-slate-600 dark:text-slate-400">{plan.setor}</p>
                    </>
                  ) : null}
                </td>
                <td className="col-span-2 lg:py-3 lg:pl-2 lg:pr-4">
                  <span className={clsx("inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 text-sm font-bold text-white", SUGGESTIONS[suggestion.kind].className)}>
                    <i className={SUGGESTIONS[suggestion.kind].icon} aria-hidden />
                    {SUGGESTION_LABELS[suggestion.kind]}
                  </span>
                  <p className="mt-1">{suggestion.reason}</p>
                </td>
              </tr>
            </Fragment>
          );
        })}
      </tbody>
    </table>
  );
}

/** Exporta a sub inteira, mesmo com filtro de serviço ou busca ligado. */
function ExportButtons({ route }: { route: SubRoute<FlipSacRecord> }) {
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const { accent } = getRegionalTheme(route.regional);
  const hasColeta = route.stops.some(({ stage }) => stage === "coleta" || stage === "coleta-vencida");

  const run = async (action: () => Promise<string>) => {
    setBusy(true);
    try {
      setMessage(await action());
    } catch {
      setMessage("Não foi possível gerar. Tente de novo.");
    } finally {
      setBusy(false);
      window.setTimeout(() => setMessage(""), 4000);
    }
  };
  const className =
    "rounded-lg bg-slate-950 px-3.5 py-2 font-semibold text-white shadow-sm transition-colors hover:bg-slate-700 disabled:opacity-60";

  return (
    <div className="flex flex-wrap items-center gap-2">
      <p role="status" className="font-semibold">{message}</p>
      <button
        type="button"
        disabled={busy}
        className={className}
        onClick={() => void run(async () => {
          await downloadRoutePdf(route, accent);
          return "PDF baixado";
        })}
      >
        <i className="fa-solid fa-file-pdf mr-2" aria-hidden />
        Baixar PDF
      </button>
      {hasColeta ? (
        <button
          type="button"
          disabled={busy}
          className={className}
          onClick={(event) => {
            const { fontFamily } = getComputedStyle(event.currentTarget);
            void run(async () => (
              (await copyColetasImage(route, accent, fontFamily)) === "copied" ? "Imagem copiada" : "Imagem baixada"
            ));
          }}
        >
          <i className="fa-solid fa-camera mr-2" aria-hidden />
          Copiar foto das coletas
        </button>
      ) : null}
    </div>
  );
}

export function SacRouteContent({
  routes,
  filter,
  onFilterChange,
}: {
  routes: SubRoute<FlipSacRecord>[];
  filter: SacFilter;
  onFilterChange: (filter: SacFilter) => void;
}) {
  const activeSub = filter.sub;
  const subRoutes = useMemo(() => routes.filter((route) => !activeSub || route.regional === activeSub), [activeSub, routes]);
  const visible = useMemo(
    () => subRoutes
      .map((route) => ({ route, stops: route.stops.filter((stop) => matchesSacFilter(stop.record, filter)) }))
      .filter(({ stops }) => stops.length > 0),
    [filter, subRoutes],
  );
  const mapPoints = useMemo<FlipSacMapPoint[]>(
    () => visible.flatMap(({ stops }) => stops.flatMap(({ record, order, stage }) => (
      record.lat === null || record.lon === null ? [] : [{
        id: record.chamado,
        service: record.service,
        address: record.address,
        regional: record.regional,
        color: activeSub ? STAGES[stage].color : getRegionalTheme(record.regional).accent,
        markerText: String(order),
        lat: record.lat,
        lon: record.lon,
        registroDate: record.syncDate.slice(0, 16),
      }]
    ))),
    [activeSub, visible],
  );

  if (routes.length === 0) {
    return (
      <p className="mx-auto mt-4 w-full max-w-[1600px] px-4 font-medium text-slate-700 dark:text-slate-300">
        Nenhum SAC aguardando análise com coordenadas válidas nesta planilha.
      </p>
    );
  }

  return (
    <div className="mx-auto mt-4 w-full max-w-[1600px] space-y-5 px-4 pb-12">
      <div className="flex flex-wrap items-center gap-2">
        <div className="flex flex-1 flex-wrap gap-2" role="group" aria-label="Filtrar por subprefeitura">
          {["", ...routes.map((route) => route.regional)].map((sub) => (
            <button
              key={sub || "todas"}
              type="button"
              aria-pressed={activeSub === sub}
              onClick={() => onFilterChange({ ...filter, sub })}
              className={clsx(
                "rounded-lg px-3.5 py-2 font-semibold transition-colors",
                activeSub !== sub
                  ? "bg-white text-slate-800 shadow-sm hover:bg-blue-100 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
                  : !sub && "bg-slate-900 text-white dark:bg-white dark:text-slate-950",
              )}
              style={activeSub === sub && sub ? getRegionalSolid(sub) : undefined}
            >
              {sub || "Todas as subs"}
            </button>
          ))}
        </div>
        <button
          type="button"
          onClick={() => downloadRoutes(subRoutes)}
          className="rounded-lg bg-green-700 px-4 py-2 font-semibold text-white shadow-sm transition-colors hover:bg-green-800"
        >
          <i className="fa-solid fa-file-excel mr-2" aria-hidden />
          {activeSub ? "Baixar Excel desta sub" : "Baixar Excel por sub"}
        </button>
      </div>

      <p className="max-w-[90ch] text-slate-700 dark:text-slate-300">
        Animal morto primeiro, depois coletas pelo último dia para agendar e, por fim, os demais.
        Em cada etapa, a próxima parada é a mais próxima em linha reta.
      </p>

      {/* A key remonta o mapa para enquadrar a sub escolhida. */}
      <FlipSacMap key={activeSub} points={mapPoints} heightClass="h-[420px]" />

      {visible.length === 0 ? <p className="py-6 text-center text-lg font-semibold">Nenhum SAC com essa busca ou filtro.</p> : null}
      {visible.map(({ route, stops }) => {
        const { regional, totalMeters } = route;
        return (
          <section key={regional} className="rounded-xl border border-slate-300 bg-white shadow-md dark:border-slate-700 dark:bg-slate-900">
            <div
              className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 rounded-t-[11px] px-4 py-3"
              style={getRegionalSolid(regional)}
            >
              <div>
                <h3 className="text-xl font-bold">{regional}</h3>
                <p className="font-semibold">
                  {stops.length < route.stops.length ? `${stops.length} de ` : ""}{route.stops.length} SACs · {formatDistance(totalMeters)} em linha reta
                </p>
              </div>
              <ExportButtons route={route} />
            </div>
            <RouteTable stops={stops} />
          </section>
        );
      })}
    </div>
  );
}
