import { coletaBlockedReason, lastBusinessDayUntil } from "@/lib/businessDays";
import { normalizeKey } from "@/lib/regionalTheme";
import {
  type EscalonadoServiceKey,
  type SchedulePlan,
  findSchedulePlan,
  formatDateKey,
} from "@/lib/serviceSchedule";
import type { FeatureRecord } from "@/lib/types";

/** Prazo de responsividade (h) informado pelo FLIP para os serviços emergenciais. */
const ANIMAL_HOURS = 12;
const COLETA_HOURS = 72;
/** Agendamos no máximo 2 dias após a entrada (antes, se cair em domingo ou feriado), para o fiscal não finalizar fora das 72h. */
export const COLETA_SCHEDULE_DAYS = 2;
/** Mutirão só procede se a próxima programação for antes deste limite. */
const MUTIRAO_MAX_DAYS = 30;
/** Bueiro pode ser agendado fora do cronograma; o FLIP aceita até 1 mês à frente. */
export const BUEIRO_MAX_DAYS = 30;
const HOUR_MS = 3_600_000;
const DAY_MS = 24 * HOUR_MS;

export type RouteStage = "animal" | "coleta" | "coleta-vencida" | "demais";
export type SuggestionKind = "procede" | "nao-procede" | "avaliar";
export type Suggestion = { kind: SuggestionKind; reason: string };

export type RouteInput = {
  regional: string;
  serviceRaw: string;
  syncDate: string;
  lat: number | null;
  lon: number | null;
};

export type RouteStop<T extends RouteInput> = {
  record: T;
  order: number;
  stage: RouteStage;
  deadline: Date | null;
  /** Último dia em que recomendamos agendar (só coleta). */
  scheduleBy: Date | null;
  plan: SchedulePlan | null;
  suggestion: Suggestion;
  /** Coordenada longe de todos os setores do lote: provável erro de endereço no FLIP. */
  outsideArea: boolean;
  /** Linha reta desde a parada anterior; null na primeira. */
  distanceMeters: number | null;
};

export type SubRoute<T extends RouteInput> = {
  regional: string;
  stops: RouteStop<T>[];
  totalMeters: number;
};

type Point = [number, number];
type PendingStop<T extends RouteInput> = Omit<RouteStop<T>, "order" | "distanceMeters"> & { point: Point; batch: string };
type ServiceFeatures = Partial<Record<EscalonadoServiceKey, FeatureRecord[]>>;
type RouteService = "animal" | "coleta" | EscalonadoServiceKey | "outro";

function classifyService(serviceRaw: string): RouteService {
  const key = normalizeKey(serviceRaw);
  if (key.includes("animais mortos") || key.includes("animal morto")) return "animal";
  if (key.includes("cata-bagulho") || key.includes("cata bagulho") || key.includes("volumosos")) return "GO";
  if (key.includes("coleta e transporte de entulho") || key.includes("grandes objetos")) return "coleta";
  if (key.includes("mutirao")) return "MT";
  if (key.includes("bueiro") || key.includes("boca de lobo") || key.includes("bocas de lobo")) return "BL";
  if (key.includes("varricao manual")) return "VJ_VL";
  return "outro";
}

export function parseFlipDateTime(value: string): Date | null {
  const match = value.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})(?:\s+(\d{1,2}):(\d{2}))?/);
  if (!match) return null;
  const [, day, month, year, hour = "0", minute = "0"] = match;
  return new Date(Number(year), Number(month) - 1, Number(day), Number(hour), Number(minute));
}

/** Diferença em dias de calendário (0 = mesmo dia). */
function calendarDays(from: Date, to: Date): number {
  const midnight = (date: Date) => new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime();
  return Math.round((midnight(to) - midnight(from)) / DAY_MS);
}

/** Limites da coleta: último dia para agendar e fim das 72h. */
export function coletaLimits(syncDate: string): { scheduleBy: Date; deadline: Date } | null {
  const sync = parseFlipDateTime(syncDate);
  if (!sync) return null;
  return {
    scheduleBy: lastBusinessDayUntil(
      new Date(sync.getFullYear(), sync.getMonth(), sync.getDate() + COLETA_SCHEDULE_DAYS),
      coletaBlockedReason,
    ),
    deadline: new Date(sync.getTime() + COLETA_HOURS * HOUR_MS),
  };
}

function suggest(service: RouteService, limits: ReturnType<typeof coletaLimits>, plan: SchedulePlan | null, hasSchedule: boolean, now: Date): Suggestion {
  const next = plan?.nextDate ?? null;
  const missing = !hasSchedule
    ? "Cronograma não carregado"
    : !plan
      ? "Nenhum setor encontrado neste ponto"
      : plan.noDateLabel;

  switch (service) {
    case "animal":
      return { kind: "avaliar", reason: "Prioridade máxima: vistoriar primeiro" };
    case "coleta": {
      if (!limits) return { kind: "avaliar", reason: "Sem data de entrada para calcular o prazo" };
      const days = calendarDays(now, limits.scheduleBy);
      if (days > 0) return { kind: "procede", reason: `Agendar até ${formatDateKey(limits.scheduleBy)}` };
      if (days === 0) return { kind: "procede", reason: "Agendar para hoje, último dia" };
      if (limits.deadline.getTime() <= now.getTime()) return { kind: "nao-procede", reason: "72h vencidas" };
      const blocked = coletaBlockedReason(now);
      if (blocked) return { kind: "nao-procede", reason: `Passou do prazo para agendar e hoje é ${blocked}` };
      const time = limits.deadline.toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" });
      return {
        kind: "nao-procede",
        reason: calendarDays(now, limits.deadline) === 0
          ? `Passou do prazo para agendar. Se agendar, só para hoje até ${time}`
          : "Passou do prazo para agendar. Se agendar, só para hoje",
      };
    }
    case "MT": {
      if (!hasSchedule) return { kind: "avaliar", reason: missing };
      if (!next) return { kind: "nao-procede", reason: missing };
      const days = calendarDays(now, next);
      return days < MUTIRAO_MAX_DAYS
        ? { kind: "procede", reason: days === 0 ? "Programado para hoje" : `Programação em ${days} dia(s)` }
        : { kind: "nao-procede", reason: `Próxima programação só em ${days} dias` };
    }
    case "BL": {
      const limit = lastBusinessDayUntil(new Date(now.getFullYear(), now.getMonth(), now.getDate() + BUEIRO_MAX_DAYS));
      const when = next && next.getTime() <= limit.getTime()
        ? `Agendar para ${formatDateKey(next)}, data do cronograma`
        : `Agendar fora do cronograma, em dia útil até ${formatDateKey(limit)}`;
      return { kind: "procede", reason: `${when}. Conferir se está entupido, lacrado etc.` };
    }
    case "VJ_VL":
      return { kind: "nao-procede", reason: next ? "Informar frequência e próxima varrição" : missing };
    default:
      return { kind: "avaliar", reason: "Fiscal define na vistoria" };
  }
}

export function distanceMeters(a: Point, b: Point): number {
  const rad = Math.PI / 180;
  const h =
    Math.sin(((b[0] - a[0]) * rad) / 2) ** 2 +
    Math.cos(a[0] * rad) * Math.cos(b[0] * rad) * Math.sin(((b[1] - a[1]) * rad) / 2) ** 2;
  return 2 * 6_371_000 * Math.asin(Math.sqrt(h));
}

function pathLength(path: Point[]): number {
  return path.reduce((sum, point, index) => (index === 0 ? 0 : sum + distanceMeters(path[index - 1], point)), 0);
}

function nearestNeighbor<S extends { point: Point }>(items: S[], start: Point): S[] {
  const pending = [...items];
  const path: S[] = [];
  let current = start;
  while (pending.length > 0) {
    let best = 0;
    for (let i = 1; i < pending.length; i += 1) {
      if (distanceMeters(current, pending[i].point) < distanceMeters(current, pending[best].point)) best = i;
    }
    const [picked] = pending.splice(best, 1);
    path.push(picked);
    current = picked.point;
  }
  return path;
}

/** Vizinho mais próximo refinado com 2-opt; sem `start`, escolhe o melhor ponto inicial. */
export function orderByDistance<S extends { point: Point }>(items: S[], start: Point | null): S[] {
  if (items.length === 0) return [];
  let path = nearestNeighbor(items, start ?? items[0].point);
  if (!start) {
    for (const item of items) {
      const candidate = nearestNeighbor(items, item.point);
      if (pathLength(candidate.map((s) => s.point)) < pathLength(path.map((s) => s.point))) path = candidate;
    }
  }

  let improved = true;
  while (improved) {
    improved = false;
    for (let i = 0; i < path.length - 1; i += 1) {
      for (let j = i + 1; j < path.length; j += 1) {
        const before = i > 0 ? path[i - 1].point : start;
        const after = path[j + 1]?.point ?? null;
        const first = path[i].point;
        const last = path[j].point;
        const delta =
          (before ? distanceMeters(before, last) - distanceMeters(before, first) : 0) +
          (after ? distanceMeters(first, after) - distanceMeters(last, after) : 0);
        if (delta < -0.01) {
          path = [...path.slice(0, i), ...path.slice(i, j + 1).reverse(), ...path.slice(j + 1)];
          improved = true;
        }
      }
    }
  }
  return path;
}

/** Retângulo que cobre os setores carregados, com folga de ~1 km. */
function isOutsideArea(features: ServiceFeatures): (point: Point) => boolean {
  const centroids = Object.values(features).flatMap((list) => list.map((feature) => feature.centroid));
  if (centroids.length === 0) return () => false;
  const margin = 0.01;
  const [minLat, maxLat, minLon, maxLon] = [
    Math.min(...centroids.map(([lat]) => lat)) - margin,
    Math.max(...centroids.map(([lat]) => lat)) + margin,
    Math.min(...centroids.map(([, lon]) => lon)) - margin,
    Math.max(...centroids.map(([, lon]) => lon)) + margin,
  ];
  return ([lat, lon]) => lat < minLat || lat > maxLat || lon < minLon || lon > maxLon;
}

/**
 * Um roteiro numerado por sub: animal morto, coletas no prazo (as que vencem antes primeiro),
 * coletas vencidas e, por fim, os demais. Dentro de cada etapa a ordem é por distância,
 * sempre partindo da última parada da etapa anterior.
 */
export function buildSubRoutes<T extends RouteInput>(records: T[], features: ServiceFeatures, now: Date): SubRoute<T>[] {
  const bySub = new Map<string, PendingStop<T>[]>();

  const outside = isOutsideArea(features);

  for (const record of records) {
    if (record.lat === null || record.lon === null) continue;
    const point: Point = [record.lat, record.lon];
    const service = classifyService(record.serviceRaw);
    const limits = service === "coleta" ? coletaLimits(record.syncDate) : null;
    const sync = service === "animal" ? parseFlipDateTime(record.syncDate) : null;
    const deadline = limits?.deadline ?? (sync ? new Date(sync.getTime() + ANIMAL_HOURS * HOUR_MS) : null);
    const scheduleBy = limits?.scheduleBy ?? null;
    const scheduled = service !== "animal" && service !== "coleta" && service !== "outro" ? features[service] ?? [] : [];
    const plan = findSchedulePlan(scheduled, point, { skipToday: service === "VJ_VL" });
    const suggestion = suggest(service, limits, plan, scheduled.length > 0, now);

    let stage: RouteStage = "demais";
    if (service === "animal") stage = "animal";
    if (service === "coleta") stage = suggestion.kind === "nao-procede" ? "coleta-vencida" : "coleta";

    // Chave ordenável: etapa e, para coletas no prazo, o último dia para agendar.
    const rank = { animal: 0, coleta: 1, "coleta-vencida": 2, demais: 3 }[stage];
    const day = stage === "coleta" && scheduleBy ? calendarDays(now, scheduleBy) : 0;
    const batch = `${rank}-${String(day).padStart(4, "0")}`;

    const list = bySub.get(record.regional) ?? [];
    list.push({ record, stage, deadline, scheduleBy, plan, suggestion, outsideArea: outside(point), point, batch });
    bySub.set(record.regional, list);
  }

  return Array.from(bySub.entries())
    .sort(([a], [b]) => a.localeCompare(b, "pt-BR"))
    .map(([regional, items]) => {
      const stops: RouteStop<T>[] = [];
      let last: Point | null = null;
      let totalMeters = 0;
      for (const batch of Array.from(new Set(items.map((item) => item.batch))).sort()) {
        const ordered: PendingStop<T>[] = orderByDistance(items.filter((item) => item.batch === batch), last);
        for (const { point, batch: _batch, ...stop } of ordered) {
          const distance: number | null = last ? distanceMeters(last, point) : null;
          totalMeters += distance ?? 0;
          stops.push({ ...stop, order: stops.length + 1, distanceMeters: distance });
          last = point;
        }
      }
      return { regional, stops, totalMeters };
    });
}
