"use client";

import { useRef, useState } from "react";
import clsx from "clsx";
import { EMPTY_FILTER, type SacFilter } from "@/lib/sacFilter";

const SELECT =
  "mt-1 block w-full rounded-lg border border-slate-400 bg-white px-3 py-2 text-base font-medium text-slate-950 outline-none focus:border-blue-700 focus:ring-2 focus:ring-blue-600 dark:border-slate-600 dark:bg-slate-950 dark:text-slate-100";

/** Busca e filtros que valem para as duas abas. */
export function SacSearchBar({
  filter,
  onChange,
  services,
  subs,
  found,
  total,
}: {
  filter: SacFilter;
  onChange: (filter: SacFilter) => void;
  services: string[];
  subs: string[];
  found: number;
  total: number;
}) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [open, setOpen] = useState(false);
  const [pasteFailed, setPasteFailed] = useState(false);
  const activeFilters = [filter.service, filter.sub].filter(Boolean).length;
  const filtering = activeFilters > 0 || filter.query.trim() !== "";

  const paste = async () => {
    try {
      const text = await navigator.clipboard.readText();
      onChange({ ...filter, query: text.replace(/\s+/g, " ").trim() });
      setPasteFailed(false);
    } catch {
      setPasteFailed(true);
    }
    inputRef.current?.focus();
  };

  return (
    <section className="mx-auto w-full max-w-[1600px] px-4 pt-3" aria-label="Busca e filtros">
      <div className="flex gap-2">
        <div className="relative min-w-0 flex-1">
          <i className="fa-solid fa-magnifying-glass pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 text-slate-600 dark:text-slate-400" aria-hidden />
          <input
            ref={inputRef}
            type="text"
            value={filter.query}
            onChange={(event) => {
              setPasteFailed(false);
              onChange({ ...filter, query: event.target.value });
            }}
            placeholder="Protocolo ou endereço"
            aria-label="Buscar por protocolo ou endereço"
            className="h-12 w-full rounded-lg border-2 border-slate-400 bg-white pl-11 pr-36 text-lg font-medium text-slate-950 shadow-sm outline-none transition-colors placeholder:text-slate-500 focus:border-blue-700 dark:border-slate-600 dark:bg-slate-900 dark:text-white dark:placeholder:text-slate-400 dark:focus:border-sky-400"
          />
          <div className="absolute inset-y-1.5 right-1.5 flex gap-1">
            {filter.query ? (
              <button
                type="button"
                onClick={() => {
                  onChange({ ...filter, query: "" });
                  inputRef.current?.focus();
                }}
                aria-label="Limpar busca"
                title="Limpar busca"
                className="w-9 rounded-md text-slate-600 transition-colors hover:bg-slate-200 hover:text-slate-950 dark:text-slate-300 dark:hover:bg-slate-700"
              >
                <i className="fa-solid fa-xmark" aria-hidden />
              </button>
            ) : null}
            <button
              type="button"
              onClick={() => void paste()}
              className="rounded-md bg-slate-800 px-3.5 font-semibold text-white transition-colors hover:bg-slate-950 dark:bg-slate-600 dark:hover:bg-slate-500"
            >
              <i className="fa-solid fa-paste mr-2" aria-hidden />
              Colar
            </button>
          </div>
        </div>
        <button
          type="button"
          aria-expanded={open}
          onClick={() => setOpen(!open)}
          className={clsx(
            "h-12 shrink-0 rounded-lg px-4 font-semibold shadow-sm transition-colors",
            activeFilters > 0
              ? "bg-amber-400 text-slate-950 hover:bg-amber-300"
              : "bg-slate-800 text-white hover:bg-slate-950 dark:bg-slate-700 dark:hover:bg-slate-600",
          )}
        >
          <i className="fa-solid fa-filter mr-2" aria-hidden />
          Filtros{activeFilters > 0 ? ` (${activeFilters})` : ""}
        </button>
      </div>
      {open ? (
        <div className="mt-2 grid gap-3 rounded-lg border border-slate-300 bg-white p-4 shadow-md dark:border-slate-700 dark:bg-slate-900 sm:grid-cols-2">
          <label className="font-semibold">
            Tipo de serviço
            <select value={filter.service} onChange={(event) => onChange({ ...filter, service: event.target.value })} className={SELECT}>
              <option value="">Todos os serviços</option>
              {services.map((service) => <option key={service}>{service}</option>)}
            </select>
          </label>
          <label className="font-semibold">
            Subprefeitura
            <select value={filter.sub} onChange={(event) => onChange({ ...filter, sub: event.target.value })} className={SELECT}>
              <option value="">Todas as subs</option>
              {subs.map((sub) => <option key={sub}>{sub}</option>)}
            </select>
          </label>
        </div>
      ) : null}
      <div role="status" className="font-medium text-slate-800 dark:text-slate-200">
        {pasteFailed ? <p className="pt-2">O navegador não liberou a colagem. Use Ctrl+V no campo de busca.</p> : null}
        {filtering ? (
          <p className="pt-2">
            {found} de {total} SACs{filter.service ? ` · ${filter.service}` : ""}{filter.sub ? ` · ${filter.sub}` : ""}
            <button
              type="button"
              onClick={() => onChange(EMPTY_FILTER)}
              className="ml-3 font-semibold text-blue-800 underline underline-offset-4 dark:text-sky-300"
            >
              Limpar tudo
            </button>
          </p>
        ) : null}
      </div>
    </section>
  );
}
