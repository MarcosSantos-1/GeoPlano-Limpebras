import { formatDateKey } from "@/lib/serviceSchedule";

const FIXED_HOLIDAYS: Record<string, string> = {
  "01/01": "Confraternização Universal",
  "25/01": "Aniversário de São Paulo",
  "21/04": "Tiradentes",
  "01/05": "Dia do Trabalho",
  "09/07": "Revolução Constitucionalista",
  "07/09": "Independência",
  "12/10": "Nossa Senhora Aparecida",
  "02/11": "Finados",
  "15/11": "Proclamação da República",
  "20/11": "Consciência Negra",
  "25/12": "Natal",
};

/** Domingo de Páscoa (algoritmo gregoriano anônimo). */
function easter(year: number): Date {
  const a = year % 19;
  const b = Math.floor(year / 100);
  const c = year % 100;
  const d = Math.floor(b / 4);
  const e = b % 4;
  const g = Math.floor((8 * b + 13) / 25);
  const h = (19 * a + b - d - g + 15) % 30;
  const i = Math.floor(c / 4);
  const k = c % 4;
  const l = (32 + 2 * e + 2 * i - h - k) % 7;
  const m = Math.floor((a + 11 * h + 22 * l) / 451);
  const month = Math.floor((h + l - 7 * m + 114) / 31);
  const day = ((h + l - 7 * m + 114) % 31) + 1;
  return new Date(year, month - 1, day);
}

/** Feriado na cidade de São Paulo. Carnaval é ponto facultativo e não entra. */
function holidayName(date: Date): string | null {
  const fixed = FIXED_HOLIDAYS[formatDateKey(date).slice(0, 5)];
  if (fixed) return fixed;
  const sunday = easter(date.getFullYear());
  const isOffset = (days: number) =>
    new Date(sunday.getFullYear(), sunday.getMonth(), sunday.getDate() + days).toDateString() === date.toDateString();
  if (isOffset(-2)) return "Sexta-feira Santa";
  if (isOffset(60)) return "Corpus Christi";
  return null;
}

/** Motivo para não agendar nesta data (sábado, domingo ou feriado); null se for dia útil. */
export function nonBusinessReason(date: Date): string | null {
  if (date.getDay() === 6) return "sábado";
  if (date.getDay() === 0) return "domingo";
  const holiday = holidayName(date);
  return holiday ? `feriado (${holiday})` : null;
}

/** Coleta de entulho pode ser agendada para sábado, mas não para domingo nem feriado. */
export function coletaBlockedReason(date: Date): string | null {
  const holiday = holidayName(date);
  if (holiday) return `feriado (${holiday})`;
  return date.getDay() === 0 ? "domingo" : null;
}

/** A própria data ou a anterior mais próxima que não esteja bloqueada (por padrão, dia útil). */
export function lastBusinessDayUntil(date: Date, blockedReason = nonBusinessReason): Date {
  const day = new Date(date.getFullYear(), date.getMonth(), date.getDate());
  while (blockedReason(day)) day.setDate(day.getDate() - 1);
  return day;
}
