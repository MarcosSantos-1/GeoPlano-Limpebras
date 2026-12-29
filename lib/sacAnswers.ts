import { coletaBlockedReason, lastBusinessDayUntil, nonBusinessReason } from "@/lib/businessDays";
import { normalizeKey } from "@/lib/regionalTheme";
import { BUEIRO_MAX_DAYS, type RouteInput, type RouteStop, coletaLimits } from "@/lib/sacRoute";
import { formatDateKey, normalizeToday } from "@/lib/serviceSchedule";

export type AnswerStatus = "procede" | "executado" | "nao-procede" | "fora-escopo" | "outro";

export type AnswerTemplate = {
  code: string;
  title: string;
  status: AnswerStatus;
  message: string;
};

export type AnswerService = {
  number: string;
  title: string;
  templates: AnswerTemplate[];
};

export const BLANK_DATE = "XX/XX/XXXX";
const DATE_IN_TEXT = /XX\/XX\/(?:XXXX|XX)|\b\d{2}\/\d{2}\/\d{2,4}\b/i;

/** Número do serviço em data/respostas-flip.md. A ordem importa: nomes do FLIP citam mais de um serviço. */
export function detectAnswerServiceNumber(serviceRaw: string): string | null {
  const key = normalizeKey(serviceRaw);
  if (key.includes("animais mortos") || key.includes("animal morto")) return "1";
  if (key.includes("residuos de varricao") || key.includes("coleta de varricao")) return "10";
  if (key.includes("feiras livres") || key.includes("feira livre")) return "4";
  if (key.includes("situacao de rua") || key.includes("asseio")) return "13";
  if (key.includes("monumento")) return "12";
  if (key.includes("mutirao") || key.includes("zeladoria")) return "2";
  if (key.includes("bueiro") || key.includes("boca de lobo") || key.includes("boca de leao")) return "3";
  if (key.includes("varricao manual")) return "5";
  if (key.includes("varricao") && key.includes("praca")) return "6";
  if (key.includes("lixeira") || key.includes("papeleira")) return "7";
  if (key.includes("coleta e transporte de entulho") || key.includes("grandes objetos depositados")) return "8";
  if (key.includes("cata-bagulho") || key.includes("cata bagulho") || key.includes("volumosos")) return "9";
  if (key.includes("lavagem")) return "11";
  return null;
}

/** Os modelos trazem datas de exemplo: sem data válida, fica em branco para preencher antes de enviar. */
export function withAnswerDate(message: string, date?: string | null): string {
  return message.replace(DATE_IN_TEXT, date || BLANK_DATE);
}

export function hasAnswerDate(message: string): boolean {
  return DATE_IN_TEXT.test(message);
}

export function answerDateIn(message: string): string {
  return message.match(DATE_IN_TEXT)?.[0] ?? "";
}

function daysFromToday(days: number): Date {
  const date = normalizeToday();
  date.setDate(date.getDate() + days);
  return date;
}

/** Coleta só não é agendada em domingo e feriado; os demais, só em dia útil. */
function blockedReason(serviceNumber: string | null, date: Date): string | null {
  return serviceNumber === "8" ? coletaBlockedReason(date) : nonBusinessReason(date);
}

/** Data que pode ir na resposta: nunca passada, em dia permitido para o serviço e, para bueiro, dentro do limite do FLIP. */
function usableAnswerDate(serviceNumber: string | null, date: Date | null): string {
  if (!date || date.getTime() < normalizeToday().getTime()) return "";
  if (blockedReason(serviceNumber, date)) return "";
  if (serviceNumber === "3" && date.getTime() > daysFromToday(BUEIRO_MAX_DAYS).getTime()) return "";
  return formatDateKey(date);
}

/** Resposta usada quando a coleta passou do limite para agendar. */
export const COLETA_EXPIRED_CODE = "8.2b";

/** Datas possíveis para agendar uma coleta; passado o limite, só hoje, se for dia permitido e ainda couber nas 72h. */
export function coletaDateOptions(syncDate: string): DateOption[] {
  const limits = coletaLimits(syncDate);
  if (!limits) return [];
  const today = formatDateKey(normalizeToday());
  const limit = usableAnswerDate("8", limits.scheduleBy);
  const options = limit ? [{ label: "Último dia", date: limit }] : [];
  if (limit !== today && limits.deadline.getTime() > Date.now() && !coletaBlockedReason(normalizeToday())) options.push({ label: "Hoje", date: today });
  return options;
}

export type DateOption = { label: string; date: string };

/** Datas prontas para a resposta; a primeira é a que já vem preenchida, exceto o limite do bueiro. */
export function answerDateOptions(stop: RouteStop<RouteInput>, status: AnswerStatus): DateOption[] {
  if (status === "executado") {
    return [
      { label: "Hoje", date: formatDateKey(normalizeToday()) },
      { label: "Ontem", date: formatDateKey(daysFromToday(-1)) },
    ];
  }
  const number = detectAnswerServiceNumber(stop.record.serviceRaw);
  if (number === "8") return coletaDateOptions(stop.record.syncDate);
  const options: DateOption[] = [
    { label: "Cronograma", date: usableAnswerDate(number, stop.plan?.nextDate ?? null) },
  ];
  if (number === "3") options.push({ label: "Limite do FLIP", date: formatDateKey(lastBusinessDayUntil(daysFromToday(BUEIRO_MAX_DAYS))) });
  return options.filter((option) => option.date);
}

export function defaultAnswerDate(stop: RouteStop<RouteInput>, status: AnswerStatus): string {
  const [first] = answerDateOptions(stop, status);
  return first && first.label !== "Limite do FLIP" ? first.date : "";
}

/**
 * Só pré-seleciona quando a regra já define a resposta. Modelos que afirmam o resultado
 * da vistoria ("local limpo" etc.) dependem do retorno do fiscal.
 */
export function suggestedTemplateCode(stop: RouteStop<RouteInput>): string | null {
  const number = detectAnswerServiceNumber(stop.record.serviceRaw);
  const procede = stop.suggestion.kind === "procede";
  if (number === "2") return procede ? "2.2" : stop.suggestion.kind === "nao-procede" ? "2.3" : null;
  if (number === "3") return "3.2";
  if (number === "8") return procede ? "8.2" : stop.suggestion.kind === "nao-procede" ? COLETA_EXPIRED_CODE : null;
  return null;
}

/** Frase opcional com a frequência e a próxima programação, antes da despedida do modelo. */
export function addScheduleSentence(message: string, stop: RouteStop<RouteInput>): string {
  const next = stop.plan?.nextDate;
  if (!stop.plan || !next) return message;
  const sentence = `A frequência deste serviço no local é ${stop.plan.frequency.split(" · ").pop()}, com próxima programação em ${formatDateKey(next)}.`;
  if (message.includes(sentence)) return message;
  const closing = message.search(/\s*(?:Agradecemos o contato|Atenciosamente|Equipe LIMP)/);
  if (closing < 0) return `${message.trimEnd()} ${sentence}`;
  return `${message.slice(0, closing).trimEnd()} ${sentence} ${message.slice(closing).trimStart()}`;
}

/** Aviso quando a data de um agendamento cai em dia bloqueado para o serviço. Serviço executado não entra. */
export function scheduleDateWarning(message: string, status: AnswerStatus, serviceRaw: string): string | null {
  if (status !== "procede") return null;
  const number = detectAnswerServiceNumber(serviceRaw);
  const match = answerDateIn(message).match(/^(\d{2})\/(\d{2})\/(\d{4})$/);
  if (!match) return null;
  const reason = blockedReason(number, new Date(Number(match[3]), Number(match[2]) - 1, Number(match[1])));
  if (!reason) return null;
  const rule = number === "8" ? "Coleta não é agendada em domingo nem feriado." : "Este serviço só é agendado em dia útil.";
  return `${match[0]} é ${reason}. ${rule}`;
}

/** "NÃO PROCEDE – LOCAL LIMPO" vira "Local limpo": o grupo já diz se procede. */
export function shortTitle(template: AnswerTemplate): string {
  const clean = template.title
    .replace(/^(?:NÃO PROCEDE|FORA DE ESCOPO|FORA DO ESCOPO|PROCEDE)[\s–-]*/i, "")
    .replace(/^PROCEDE\s+/i, "")
    .trim();
  const text = clean || template.title;
  return text.charAt(0).toLocaleUpperCase("pt-BR") + text.slice(1).toLocaleLowerCase("pt-BR").replace("sabesp", "SABESP");
}
