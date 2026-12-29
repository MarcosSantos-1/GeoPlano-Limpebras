"use client";

import dynamic from "next/dynamic";

export type FlipSacMapPoint = {
  id: string;
  service: string;
  address: string;
  regional: string;
  color?: string;
  iconClass?: string;
  /** Texto no lugar do ícone (ex.: ordem no roteiro). */
  markerText?: string;
  lat: number;
  lon: number;
  statusLabel?: string;
  procedente?: string;
  origem?: string;
  registroDate?: string;
  lastUpdateDate?: string;
};

export type FlipSacMapLegendItem = {
  label: string;
  color: string;
  iconClass?: string;
};

const FlipSacMapClient = dynamic(() => import("./FlipSacMapInner"), {
  ssr: false,
  loading: () => (
    <div className="flex h-[560px] items-center justify-center rounded-lg border border-zinc-200 bg-zinc-100 text-sm text-zinc-500 dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-400">
      Carregando mapa dos SACs...
    </div>
  ),
});

export function FlipSacMap({
  points,
  legend,
  heightClass,
}: {
  points: FlipSacMapPoint[];
  legend?: FlipSacMapLegendItem[];
  heightClass?: string;
}) {
  return <FlipSacMapClient points={points} legend={legend} heightClass={heightClass} />;
}
