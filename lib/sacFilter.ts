import { normalizeKey } from "@/lib/regionalTheme";

export type SacFilter = { query: string; service: string; sub: string };

export const EMPTY_FILTER: SacFilter = { query: "", service: "", sub: "" };

type Filterable = { chamado: string; address: string; addressRaw: string; service: string; regional: string };

/**
 * Aceita trecho do protocolo ou do endereço e também o endereço completo colado do FLIP:
 * nesse caso cada palavra digitada precisa iniciar alguma palavra do registro.
 */
export function matchesSacFilter(record: Filterable, { query, service, sub }: SacFilter): boolean {
  if (sub && record.regional !== sub) return false;
  if (service && record.service !== service) return false;
  const needle = normalizeKey(query).trim();
  if (!needle) return true;
  const text = normalizeKey(`${record.chamado} ${record.address} ${record.addressRaw} ${record.service}`);
  if (text.includes(needle)) return true;
  const split = (value: string) => value.split(/[^a-z0-9]+/).filter(Boolean);
  const words = split(text);
  const terms = split(needle);
  return terms.length > 0 && terms.every((term) => words.some((word) => word.startsWith(term)));
}
