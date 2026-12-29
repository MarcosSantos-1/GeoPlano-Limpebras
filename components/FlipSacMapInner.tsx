"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { MapContainer, Marker, Popup, TileLayer, useMap } from "react-leaflet";
import "leaflet/dist/leaflet.css";
import type { LatLngExpression } from "leaflet";
import L from "leaflet";
import type { FlipSacMapLegendItem, FlipSacMapPoint } from "@/components/FlipSacMap";

const DEFAULT_CENTER: LatLngExpression = [-23.535, -46.575];
const DEFAULT_ZOOM = 12;
const DEFAULT_POINT_COLOR = "#0ea5e9";
const DEFAULT_ICON_CLASS = "fa-solid fa-location-dot";

type AddressSuggestion = {
  logradouro: string;
  name: string;
  placeId?: string;
  centroid?: [number, number];
  source: "local" | "google" | "google_geocode";
};

function ResizeMap() {
  const map = useMap();

  useEffect(() => {
    const resize = () => map.invalidateSize({ animate: false });
    const frame = window.requestAnimationFrame(resize);
    const timer = window.setTimeout(resize, 260);
    window.addEventListener("resize", resize);
    return () => {
      window.cancelAnimationFrame(frame);
      window.clearTimeout(timer);
      window.removeEventListener("resize", resize);
    };
  }, [map]);

  return null;
}

/** Enquadra uma vez na carga inicial; filtros posteriores não mexem no zoom. */
function FitOnceOnLoad({ points }: { points: FlipSacMapPoint[] }) {
  const map = useMap();
  const doneRef = useRef(false);

  useEffect(() => {
    if (doneRef.current || points.length === 0) return;
    doneRef.current = true;
    const timer = window.setTimeout(() => {
      map.invalidateSize({ animate: false });
      const bounds = L.latLngBounds(points.map((point) => [point.lat, point.lon]));
      if (!bounds.isValid()) return;
      map.fitBounds(bounds, {
        animate: false,
        maxZoom: 14,
        padding: [48, 48],
      });
    }, 80);
    return () => window.clearTimeout(timer);
  }, [map, points]);

  return null;
}

function FlyToAddress({
  target,
}: {
  target: { lat: number; lon: number; zoom?: number } | null;
}) {
  const map = useMap();

  useEffect(() => {
    if (!target) return;
    map.setView([target.lat, target.lon], target.zoom ?? 18, {
      animate: true,
      duration: 0.75,
    });
  }, [map, target]);

  return null;
}

function buildMarkerIcon(color: string, iconClass: string, text?: string): L.DivIcon {
  return L.divIcon({
    className: "flip-sac-marker",
    html: `
      <div style="
        display:flex;
        align-items:center;
        justify-content:center;
        width:28px;
        height:28px;
        border-radius:9999px;
        background:${color};
        border:2px solid #fff;
        box-shadow:0 2px 8px rgba(15,23,42,0.35);
        color:#fff;
        font-size:12px;
        line-height:1;
      ">
        ${text ? `<b>${text}</b>` : `<i class="${iconClass}" aria-hidden="true"></i>`}
      </div>
    `,
    iconSize: [28, 28],
    iconAnchor: [14, 14],
    popupAnchor: [0, -14],
  });
}

function buildSearchIcon(): L.DivIcon {
  return L.divIcon({
    className: "flip-sac-search-marker",
    html: `
      <div style="
        display:flex;
        align-items:center;
        justify-content:center;
        width:34px;
        height:34px;
        border-radius:9999px;
        background:#0ea5e9;
        border:3px solid #fff;
        box-shadow:0 3px 10px rgba(14,165,233,0.55);
        color:#fff;
        font-size:14px;
        line-height:1;
      ">
        <i class="fa-solid fa-location-dot" aria-hidden="true"></i>
      </div>
    `,
    iconSize: [34, 34],
    iconAnchor: [17, 34],
    popupAnchor: [0, -30],
  });
}

export default function FlipSacMapInner({
  points,
  legend,
  heightClass = "h-[640px]",
}: {
  points: FlipSacMapPoint[];
  legend?: FlipSacMapLegendItem[];
  heightClass?: string;
}) {
  const [isDark, setIsDark] = useState(false);
  const [query, setQuery] = useState("");
  const [suggestions, setSuggestions] = useState<AddressSuggestion[]>([]);
  const [showSuggestions, setShowSuggestions] = useState(false);
  const [selectedIndex, setSelectedIndex] = useState(-1);
  const [isSearching, setIsSearching] = useState(false);
  const [searchTarget, setSearchTarget] = useState<{
    lat: number;
    lon: number;
    label: string;
    zoom?: number;
  } | null>(null);

  const iconCache = useRef(new Map<string, L.DivIcon>());
  const searchIcon = useMemo(() => buildSearchIcon(), []);
  const suppressSuggestionsRef = useRef(false);
  const inputRef = useRef<HTMLInputElement>(null);

  const getIcon = (color: string, iconClass: string, text?: string) => {
    const key = `${color}|${iconClass}|${text ?? ""}`;
    const cached = iconCache.current.get(key);
    if (cached) return cached;
    const icon = buildMarkerIcon(color, iconClass, text);
    iconCache.current.set(key, icon);
    return icon;
  };

  useEffect(() => {
    const syncTheme = () => {
      setIsDark(document.documentElement.classList.contains("dark"));
    };
    syncTheme();
    window.addEventListener("themechange", syncTheme);
    return () => window.removeEventListener("themechange", syncTheme);
  }, []);

  useEffect(() => {
    const q = query.trim();
    if (suppressSuggestionsRef.current) {
      setIsSearching(false);
      setShowSuggestions(false);
      return;
    }
    if (q.length < 2) {
      setSuggestions([]);
      setShowSuggestions(false);
      setIsSearching(false);
      return;
    }

    const timeoutId = window.setTimeout(async () => {
      try {
        setIsSearching(true);
        const signal = AbortSignal.timeout(8000);
        const [localRes, placesRes] = await Promise.all([
          fetch(`/api/search?q=${encodeURIComponent(q)}`, { signal }),
          fetch(`/api/places-autocomplete?q=${encodeURIComponent(q)}`, { signal }),
        ]);
        const localJson = localRes.ok ? await localRes.json() : { results: [] };
        const placesJson = placesRes.ok ? await placesRes.json() : { results: [] };
        if (suppressSuggestionsRef.current) return;

        const localList: AddressSuggestion[] = (localJson.results || []).map(
          (r: { logradouro: string; centroid: [number, number]; name: string }) => ({
            logradouro: r.logradouro,
            name: r.name || r.logradouro,
            centroid: r.centroid,
            source: "local" as const,
          }),
        );
        const googleList: AddressSuggestion[] = (placesJson.results || []).map(
          (r: { logradouro: string; name: string; placeId: string }) => ({
            logradouro: r.logradouro,
            name: r.name,
            placeId: r.placeId,
            source: "google" as const,
          }),
        );
        const merged = [...localList, ...googleList].slice(0, 12);
        setSuggestions(merged);
        setShowSuggestions(merged.length > 0);
        setSelectedIndex(-1);
      } catch (error) {
        if (error instanceof Error && error.name === "AbortError") return;
        console.warn("Erro ao buscar endereço:", error);
        setSuggestions([]);
        setShowSuggestions(false);
      } finally {
        setIsSearching(false);
      }
    }, 300);

    return () => {
      window.clearTimeout(timeoutId);
      setIsSearching(false);
    };
  }, [query]);

  const selectAddress = useCallback(async (address: AddressSuggestion) => {
    let lat: number;
    let lon: number;
    let label = address.logradouro || address.name;

    if (address.placeId) {
      try {
        const res = await fetch(
          `/api/places-details?placeId=${encodeURIComponent(address.placeId)}`,
          { signal: AbortSignal.timeout(10000) },
        );
        if (!res.ok) throw new Error("details");
        const d = (await res.json()) as { lat?: number; lng?: number; formattedAddress?: string };
        if (typeof d.lat !== "number" || typeof d.lng !== "number") throw new Error("coords");
        lat = d.lat;
        lon = d.lng;
        if (d.formattedAddress) label = d.formattedAddress;
      } catch {
        alert("Não foi possível obter a localização deste endereço.");
        return;
      }
    } else if (address.centroid) {
      lat = address.centroid[0];
      lon = address.centroid[1];
    } else {
      return;
    }

    setQuery(address.logradouro || label);
    setSearchTarget({ lat, lon, label, zoom: 18 });
    suppressSuggestionsRef.current = true;
    setShowSuggestions(false);
    setSuggestions([]);
    setSelectedIndex(-1);
  }, []);

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    const q = query.trim();
    if (!q) return;

    if (selectedIndex >= 0 && selectedIndex < suggestions.length) {
      await selectAddress(suggestions[selectedIndex]);
      return;
    }
    if (suggestions.length > 0) {
      await selectAddress(suggestions[0]);
      return;
    }

    setIsSearching(true);
    try {
      const googleRes = await fetch(`/api/google-geocode?q=${encodeURIComponent(q)}`, {
        signal: AbortSignal.timeout(10000),
      });
      const googleJson = googleRes.ok ? await googleRes.json() : { results: [] };
      const hits = (googleJson.results || []) as Array<{
        logradouro: string;
        name: string;
        centroid?: [number, number];
      }>;
      if (hits.length > 0 && hits[0].centroid) {
        await selectAddress({
          logradouro: hits[0].logradouro || hits[0].name || q,
          name: hits[0].name || hits[0].logradouro || q,
          centroid: hits[0].centroid,
          source: "google_geocode",
        });
        return;
      }
      alert("Endereço não encontrado.");
    } catch {
      alert("Não foi possível realizar a busca agora.");
    } finally {
      setIsSearching(false);
    }
  };

  const clearSearch = () => {
    setQuery("");
    setSearchTarget(null);
    setSuggestions([]);
    setShowSuggestions(false);
    setSelectedIndex(-1);
    suppressSuggestionsRef.current = false;
    inputRef.current?.focus();
  };

  return (
    <div className={`relative ${heightClass} overflow-hidden rounded-lg border border-zinc-200 bg-zinc-100 dark:border-zinc-700 dark:bg-zinc-950`}>
      {points.length === 0 ? (
        <div className="flex h-full flex-col items-center justify-center px-6 text-center text-zinc-500 dark:text-zinc-400">
          <i className="fa-solid fa-location-dot text-3xl text-zinc-300 dark:text-zinc-600" aria-hidden />
          <p className="mt-3 text-sm font-semibold">Nenhuma coordenada válida para mostrar no mapa.</p>
          <p className="mt-1 text-xs">Confira se a planilha possui latitude/longitude na coluna de coordenadas.</p>
        </div>
      ) : (
        <>
          <div className="pointer-events-none absolute left-4 right-4 top-4 z-[500] sm:left-5 sm:right-auto sm:w-[440px]">
            <form
              onSubmit={handleSubmit}
              className="pointer-events-auto relative rounded-lg border border-zinc-200 bg-white/95 shadow-lg backdrop-blur-md dark:border-zinc-700 dark:bg-zinc-950/95"
            >
              <label className="flex h-12 items-center gap-3 px-4 text-sm text-zinc-900 dark:text-zinc-100">
                <i className={`fa-solid ${isSearching ? "fa-spinner fa-spin" : "fa-magnifying-glass"} text-zinc-400`} aria-hidden />
                <input
                  ref={inputRef}
                  type="search"
                  value={query}
                  onChange={(event) => {
                    suppressSuggestionsRef.current = false;
                    setQuery(event.target.value);
                  }}
                  onFocus={() => {
                    if (suggestions.length > 0 && !suppressSuggestionsRef.current) {
                      setShowSuggestions(true);
                    }
                  }}
                  onKeyDown={(event) => {
                    if (!showSuggestions || suggestions.length === 0) return;
                    if (event.key === "ArrowDown") {
                      event.preventDefault();
                      setSelectedIndex((prev) => (prev + 1) % suggestions.length);
                    } else if (event.key === "ArrowUp") {
                      event.preventDefault();
                      setSelectedIndex((prev) => (prev <= 0 ? suggestions.length - 1 : prev - 1));
                    } else if (event.key === "Escape") {
                      setShowSuggestions(false);
                    }
                  }}
                  placeholder="Buscar endereço (ex.: Rua Dom Aquino, 309)"
                  className="min-w-0 flex-1 bg-transparent outline-none placeholder:text-zinc-400"
                  autoComplete="off"
                />
                {query ? (
                  <button
                    type="button"
                    onClick={clearSearch}
                    className="flex h-7 w-7 items-center justify-center rounded-full text-zinc-500 transition hover:bg-zinc-100 dark:text-zinc-300 dark:hover:bg-zinc-800"
                    aria-label="Limpar busca"
                  >
                    <i className="fa-solid fa-xmark" aria-hidden />
                  </button>
                ) : null}
              </label>
              {showSuggestions && suggestions.length > 0 ? (
                <ul className="max-h-64 overflow-auto border-t border-zinc-100 py-1 dark:border-zinc-800">
                  {suggestions.map((item, index) => (
                    <li key={`${item.source}-${item.placeId ?? item.logradouro}-${index}`}>
                      <button
                        type="button"
                        onMouseDown={(event) => event.preventDefault()}
                        onClick={() => void selectAddress(item)}
                        className={`flex w-full items-start gap-2 px-4 py-2.5 text-left text-sm transition ${
                          index === selectedIndex
                            ? "bg-sky-50 text-sky-950 dark:bg-sky-500/15 dark:text-sky-100"
                            : "text-zinc-800 hover:bg-zinc-50 dark:text-zinc-100 dark:hover:bg-zinc-800/70"
                        }`}
                      >
                        <i className="fa-solid fa-location-dot mt-0.5 text-xs text-sky-600" aria-hidden />
                        <span className="min-w-0">
                          <span className="block font-medium leading-snug">{item.logradouro || item.name}</span>
                          <span className="mt-0.5 block text-[11px] uppercase tracking-wide text-zinc-400">
                            {item.source === "local" ? "Índice local" : "Google"}
                          </span>
                        </span>
                      </button>
                    </li>
                  ))}
                </ul>
              ) : null}
            </form>
            <div className="pointer-events-auto mt-2 inline-flex rounded-full bg-white/95 px-3 py-1 text-xs font-semibold text-zinc-600 shadow-md backdrop-blur-md dark:bg-zinc-950/95 dark:text-zinc-300">
              {points.length} pontos no mapa
            </div>
          </div>
          {legend && legend.length > 0 ? (
            <div className="pointer-events-none absolute bottom-4 left-4 z-[500] sm:left-5">
              <div className="pointer-events-auto rounded-lg border border-zinc-200 bg-white/95 px-3 py-2 text-xs shadow-lg backdrop-blur-md dark:border-zinc-700 dark:bg-zinc-950/95">
                <p className="mb-1.5 font-bold uppercase tracking-wide text-zinc-500 dark:text-zinc-400">Status</p>
                <ul className="space-y-1.5">
                  {legend.map((item) => (
                    <li key={item.label} className="flex items-center gap-2 text-zinc-700 dark:text-zinc-200">
                      <span
                        className="inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-[10px] text-white"
                        style={{ backgroundColor: item.color }}
                      >
                        <i className={item.iconClass ?? DEFAULT_ICON_CLASS} aria-hidden />
                      </span>
                      {item.label}
                    </li>
                  ))}
                </ul>
              </div>
            </div>
          ) : null}
          <MapContainer
            center={DEFAULT_CENTER}
            zoom={DEFAULT_ZOOM}
            className="h-full w-full"
            scrollWheelZoom
          >
            <TileLayer
              key={isDark ? "osm-standard-dark-key" : "osm-standard-light-key"}
              attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'
              url="https://tile.openstreetmap.org/{z}/{x}/{y}.png"
              maxZoom={19}
              updateWhenIdle={false}
              keepBuffer={4}
            />
            <ResizeMap />
            <FitOnceOnLoad points={points} />
            <FlyToAddress target={searchTarget} />
            {searchTarget ? (
              <Marker position={[searchTarget.lat, searchTarget.lon]} icon={searchIcon} zIndexOffset={1000}>
                <Popup>
                  <div className="min-w-[200px] space-y-1 text-sm">
                    <p className="text-[11px] font-bold uppercase tracking-wide text-slate-500">Endereço buscado</p>
                    <p className="font-semibold text-slate-950">{searchTarget.label}</p>
                  </div>
                </Popup>
              </Marker>
            ) : null}
            {points.map((point) => {
              const color = point.color ?? DEFAULT_POINT_COLOR;
              const iconClass = point.iconClass ?? DEFAULT_ICON_CLASS;
              return (
                <Marker
                  key={`${point.id}-${point.lat}-${point.lon}`}
                  position={[point.lat, point.lon]}
                  icon={getIcon(color, iconClass, point.markerText)}
                >
                  <Popup>
                    <div className="min-w-[220px] space-y-2 text-sm">
                      <div>
                        <p className="text-[11px] font-bold uppercase tracking-wide text-slate-500">Chamado</p>
                        <p className="font-semibold text-slate-950">{point.id}</p>
                      </div>
                      {point.origem ? (
                        <div>
                          <p className="text-[11px] font-bold uppercase tracking-wide text-slate-500">Origem</p>
                          <p className="text-slate-800">{point.origem}</p>
                        </div>
                      ) : null}
                      <div>
                        <p className="text-[11px] font-bold uppercase tracking-wide text-slate-500">Serviço</p>
                        <p className="text-slate-800">{point.service}</p>
                      </div>
                      <div>
                        <p className="text-[11px] font-bold uppercase tracking-wide text-slate-500">Endereço</p>
                        <p className="text-slate-800">{point.address}</p>
                      </div>
                      {point.statusLabel ? (
                        <div>
                          <p className="text-[11px] font-bold uppercase tracking-wide text-slate-500">Finalização</p>
                          <p className="inline-flex items-center gap-1.5 font-semibold" style={{ color }}>
                            <i className={iconClass} aria-hidden />
                            {point.statusLabel}
                          </p>
                          {point.procedente ? (
                            <p className="text-xs text-slate-500">Procedente: {point.procedente}</p>
                          ) : null}
                        </div>
                      ) : null}
                      <div className="grid grid-cols-1 gap-1 text-xs text-slate-600">
                        <p><span className="font-semibold text-slate-500">Registro:</span> {point.registroDate || "—"}</p>
                        <p><span className="font-semibold text-slate-500">Últ. atualização:</span> {point.lastUpdateDate || "—"}</p>
                      </div>
                      <p className="text-xs font-medium text-slate-500">{point.regional}</p>
                    </div>
                  </Popup>
                </Marker>
              );
            })}
          </MapContainer>
        </>
      )}
    </div>
  );
}
