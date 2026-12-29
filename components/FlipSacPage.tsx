"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import clsx from "clsx";
import * as XLSX from "xlsx";
import { AnalysisTable } from "@/components/AnalysisTable";
import { AppHeader } from "@/components/AppHeader";
import { FlipSacMap, type FlipSacMapPoint } from "@/components/FlipSacMap";
import { SacRouteContent } from "@/components/SacRouteContent";
import { SacSearchBar } from "@/components/SacSearchBar";
import { parseFeaturesJson } from "@/lib/parseFeaturesJson";
import { getRegionalTheme, normalizeKey, normalizeText } from "@/lib/regionalTheme";
import { type AnswerService } from "@/lib/sacAnswers";
import { EMPTY_FILTER, type SacFilter, matchesSacFilter } from "@/lib/sacFilter";
import { buildSubRoutes } from "@/lib/sacRoute";
import { ESCALONADO_SERVICES, type EscalonadoServiceKey } from "@/lib/serviceSchedule";
import type { FeatureRecord } from "@/lib/types";

type FlipMode = "execution" | "analysis";
type ParseKind = FlipMode | "finalized";

type FinalizationKind = "procede" | "nao-procede" | "fora-escopo" | "nao-vistoriado";

export type FlipSacRecord = {
  rowNumber: number;
  chamado: string;
  origem: string;
  status: string;
  regional: string;
  serviceRaw: string;
  service: string;
  addressRaw: string;
  address: string;
  syncDate: string;
  scheduleDate: string;
  registroDate?: string;
  lastUpdateDate?: string;
  coordinates: string;
  lat: number | null;
  lon: number | null;
  issues: string[];
  procedente?: string;
  procedentePorStatus?: string;
  foraEscopo?: string;
  finalizationKind?: FinalizationKind;
  finalizationLabel?: string;
};

type AnswerPatternPayload = {
  services: Record<string, AnswerService>;
};

type ParseResult = {
  fileName: string;
  kind: ParseKind;
  records: FlipSacRecord[];
  valid: FlipSacRecord[];
  isolated: FlipSacRecord[];
};

const EXPECTED_STATUS: Record<FlipMode, string> = {
  execution: "Em Execução",
  analysis: "Aguardando Análise",
};

const FINALIZATION_META: Record<FinalizationKind, { label: string; color: string; icon: string }> = {
  procede: { label: "PROCEDE", color: "#16a34a", icon: "fa-solid fa-check" },
  "nao-procede": { label: "NÃO PROCEDE", color: "#dc2626", icon: "fa-solid fa-xmark" },
  "fora-escopo": { label: "Fora de escopo", color: "#d97706", icon: "fa-solid fa-ban" },
  "nao-vistoriado": { label: "Não vistoriado", color: "#64748b", icon: "fa-solid fa-eye-slash" },
};

const SERVICE_LABELS: Record<string, string> = {
  "Equipe de Mutirão de Zeladoria de Vias e Logradouros Públicos": "Equipe de Mutirão",
  "Limpeza e desobstrução de bueiros, bocas de lobo e bocas de leão": "Limpeza de Bueiros",
  "Coleta programada e transporte de objetos volumosos e de entulho (Cata-Bagulho)": "Cata-Bagulho",
  "Limpeza e conservação de monumentos públicos": "Limpeza de Monumentos",
  "Lavagem especial de equipamentos públicos": "Lavagem Especial",
  "Coleta manual de resíduos de varrição e de feiras-livres com compactador": "Coleta de Varrição",
  "Varrição manual de vias e logradouros públicos": "Varrição Manual",
  "Remoção de animais mortos de proprietários não identificados em vias e logradouros públicos": "Animal Morto",
  "Coleta e transporte de entulho e grandes objetos depositados irregularmente nas vias, logradouros e áreas públicas": "Coleta e transporte de entulho e G.O.",
};

const COLS = {
  chamado: 2,
  origem: 3,
  status: 4,
  regional: 9,
  service: 11,
  address: 16,
  syncDate: 17,
  scheduleDate: 20,
  coordinates: 26,
} as const;

function formatCell(value: unknown): string {
  if (value instanceof Date) {
    return new Intl.DateTimeFormat("pt-BR").format(value);
  }
  return normalizeText(value);
}

function shortService(value: string): string {
  const clean = normalizeText(value);
  return SERVICE_LABELS[clean] ?? clean;
}

function shortAddress(value: string): string {
  return normalizeText(value)
    .replace(/,\s*\d{5}-?\d{3},\s*São Paulo,\s*SP,\s*Brasil$/i, "")
    .replace(/,\s*São Paulo,\s*SP,\s*Brasil$/i, "")
    .replace(/,\s*Brasil$/i, "");
}

function parseCoordinates(value: string): { lat: number | null; lon: number | null } {
  const match = value.match(/(-?\d+(?:[.,]\d+)?)\s*[;,]\s*(-?\d+(?:[.,]\d+)?)/);
  if (!match) return { lat: null, lon: null };
  const lat = Number(match[1].replace(",", "."));
  const lon = Number(match[2].replace(",", "."));
  return {
    lat: Number.isFinite(lat) ? lat : null,
    lon: Number.isFinite(lon) ? lon : null,
  };
}

function findColumn(headers: string[], ...needles: string[]): number {
  const normalized = headers.map((header) => normalizeKey(header).replace(/\s+/g, "_"));
  for (const needle of needles) {
    const target = normalizeKey(needle).replace(/\s+/g, "_");
    const exact = normalized.findIndex((header) => header === target);
    if (exact >= 0) return exact;
  }
  for (const needle of needles) {
    const target = normalizeKey(needle).replace(/\s+/g, "_");
    const partial = normalized.findIndex((header) => header.includes(target) || target.includes(header));
    if (partial >= 0) return partial;
  }
  return -1;
}

function cellAt(row: unknown[], index: number): string {
  if (index < 0) return "";
  return formatCell(row[index]);
}

function classifyFinalization(input: {
  status: string;
  procedente: string;
  procedentePorStatus: string;
  foraEscopo: string;
}): FinalizationKind {
  const status = normalizeKey(input.status);
  const procedente = normalizeKey(input.procedente);
  const porStatus = normalizeKey(input.procedentePorStatus);
  const fora = normalizeKey(input.foraEscopo);

  if (status.includes("fora escopo") || fora === "sim") return "fora-escopo";
  if (procedente.includes("nao vistoriado")) return "nao-vistoriado";
  if (porStatus.includes("nao procede")) return "nao-procede";
  if (porStatus === "procede" || procedente === "sim") return "procede";
  if (procedente === "nao") return "nao-procede";
  return "nao-procede";
}

/** Status ainda abertos — não entram na vista de finalizados. */
function isOpenFlipStatus(status: string): boolean {
  const key = normalizeKey(status);
  if (!key) return false;
  return (
    key.includes("em execucao") ||
    key.includes("aguardando") ||
    key.includes("em andamento") ||
    key.includes("aberto") ||
    key.includes("em analise") ||
    key.includes("triagem")
  );
}

/** Status de encerramento no FLIP (SAC/Ouvidoria) e situações CNC. */
function isClosedFlipStatus(status: string, origem = ""): boolean {
  const key = normalizeKey(status);
  const origin = normalizeKey(origem);
  if (isOpenFlipStatus(key)) return false;
  if (
    key.includes("finalizado") ||
    key.includes("encerrad") ||
    key.includes("conclu") ||
    key.includes("atendid") ||
    key.includes("resolvid") ||
    key.includes("fechado") ||
    key.includes("indeferid") ||
    key.includes("arquivad") ||
    key.includes("regulariz") ||
    key.includes("respondid")
  ) {
    return true;
  }
  // CNC / Ouvidoria: canal já indica registro do FLIP; aceita se não estiver aberto.
  if (origin.includes("cnc") || origin.includes("ouvidoria")) {
    return true;
  }
  return false;
}

function classifyCncSituation(situacao: string): FinalizationKind {
  const key = normalizeKey(situacao);
  if (key.includes("nao regulariz") || key.includes("irregular") || key.includes("pendente")) {
    return "nao-procede";
  }
  if (key.includes("regulariz") || key.includes("respondid") || key.includes("conclu")) {
    return "procede";
  }
  return "procede";
}

function looksLikeFinalizedFlipCsv(fileName: string, headers: string[]): boolean {
  if (!fileName.toLocaleLowerCase("pt-BR").endsWith(".csv")) return false;
  const chamadoIdx = findColumn(headers, "Numero_Chamado", "Nº Chamado", "Numero Chamado");
  const statusIdx = findColumn(headers, "Status");
  const coordsIdx = findColumn(headers, "Coordenadas", "Coordenada");
  const procedenteIdx = findColumn(headers, "Procedente", "Procedente_por_status");
  return chamadoIdx >= 0 && statusIdx >= 0 && coordsIdx >= 0 && procedenteIdx >= 0;
}

function looksLikeCncFlipCsv(fileName: string, headers: string[]): boolean {
  if (!fileName.toLocaleLowerCase("pt-BR").endsWith(".csv")) return false;
  const byName = normalizeKey(fileName).includes("cnc");
  const nCnc = findColumn(headers, "N_CNC", "N CNC", "Numero_CNC");
  const situacao = findColumn(headers, "Situacao_CNC", "Situação_CNC", "Situacao CNC");
  const coord = findColumn(headers, "Coordenada", "Coordenadas");
  return (byName || nCnc >= 0) && situacao >= 0 && coord >= 0;
}

function shortDateTime(value: string): string {
  const clean = normalizeText(value);
  if (!clean) return "—";
  // Mantém dd/mm/aaaa e hora se existir (corta segundos se vier completo).
  const match = clean.match(/^(\d{2}\/\d{2}\/\d{4})(?:\s+(\d{2}:\d{2})(?::\d{2})?)?/);
  if (!match) return clean;
  return match[2] ? `${match[1]} ${match[2]}` : match[1];
}

function parseFlipCsvText(fileName: string, text: string): ParseResult {
  const workbook = XLSX.read(text, { type: "string", FS: ";", raw: false });
  const sheet = workbook.Sheets[workbook.SheetNames[0]];
  const rows = XLSX.utils.sheet_to_json<unknown[]>(sheet, {
    header: 1,
    blankrows: false,
    defval: "",
    raw: false,
  });
  if (rows.length < 2) {
    return { fileName, kind: "finalized", records: [], valid: [], isolated: [] };
  }

  const headers = (rows[0] ?? []).map((cell) => formatCell(cell));
  const idx = {
    chamado: findColumn(headers, "Numero_Chamado", "Nº Chamado"),
    origem: findColumn(headers, "Origem"),
    status: findColumn(headers, "Status"),
    regional: findColumn(headers, "Regional"),
    service: findColumn(headers, "Serviço", "Servico"),
    address: findColumn(headers, "Endereço", "Endereco"),
    syncDate: findColumn(headers, "Data_Sincronização", "Data_Sincronizacao", "Data Sincronização"),
    scheduleDate: findColumn(headers, "Data_Acionamento_Agendamento", "Data Acionamento Agendamento"),
    registroDate: findColumn(headers, "Data_Registro", "Data Registro"),
    lastUpdateDate: findColumn(
      headers,
      "Data_Última_Atualização",
      "Data_Ultima_Atualizacao",
      "Data Última Atualização",
      "Data_Ultima_Atualização",
    ),
    coordinates: findColumn(headers, "Coordenadas"),
    procedente: findColumn(headers, "Procedente"),
    procedentePorStatus: findColumn(headers, "Procedente_por_status", "Procedente por status"),
    foraEscopo: findColumn(headers, "Finalizado_como_fora_de_escopo", "Finalizado como fora de escopo"),
  };

  const records = rows.slice(1).map((row, index) => {
    const coordinates = cellAt(row, idx.coordinates);
    const parsedCoords = parseCoordinates(coordinates);
    const origem = cellAt(row, idx.origem) || "Sem origem";
    const status = cellAt(row, idx.status);
    const serviceRaw = cellAt(row, idx.service);
    const procedente = cellAt(row, idx.procedente);
    const procedentePorStatus = cellAt(row, idx.procedentePorStatus);
    const foraEscopo = cellAt(row, idx.foraEscopo);
    const finalizationKind = classifyFinalization({
      status,
      procedente,
      procedentePorStatus,
      foraEscopo,
    });
    const issues: string[] = [];
    // Finalizados: aceita SAC, Ouvidoria, CNC e demais origens do FLIP.
    if (!isClosedFlipStatus(status, origem)) {
      issues.push(`Status não encerrado: ${status || "vazio"}`);
    }
    if (parsedCoords.lat === null || parsedCoords.lon === null) {
      issues.push("Coordenadas ausentes ou inválidas");
    }
    return {
      rowNumber: index + 2,
      chamado: cellAt(row, idx.chamado),
      origem,
      status,
      regional: cellAt(row, idx.regional) || "Sem regional",
      serviceRaw,
      service: shortService(serviceRaw),
      addressRaw: cellAt(row, idx.address),
      address: shortAddress(cellAt(row, idx.address)),
      syncDate: cellAt(row, idx.syncDate),
      scheduleDate: cellAt(row, idx.scheduleDate),
      registroDate: cellAt(row, idx.registroDate),
      lastUpdateDate: cellAt(row, idx.lastUpdateDate),
      coordinates,
      lat: parsedCoords.lat,
      lon: parsedCoords.lon,
      issues,
      procedente,
      procedentePorStatus,
      foraEscopo,
      finalizationKind,
      finalizationLabel: FINALIZATION_META[finalizationKind].label,
    } satisfies FlipSacRecord;
  }).filter((record) => record.chamado || record.address || record.status);

  return {
    fileName,
    kind: "finalized",
    records,
    valid: records.filter((record) => record.issues.length === 0),
    isolated: records.filter((record) => record.issues.length > 0),
  };
}

function parseWorkbook(fileName: string, buffer: ArrayBuffer, mode: FlipMode): ParseResult {
  const workbook = XLSX.read(buffer, { cellDates: true });
  const sheet = workbook.Sheets[workbook.SheetNames[0]];
  const rows = XLSX.utils.sheet_to_json<unknown[]>(sheet, {
    header: 1,
    blankrows: false,
    defval: "",
    raw: false,
  });
  const expectedStatus = EXPECTED_STATUS[mode];
  const records = rows.slice(2).map((row, index) => {
    const coordinates = formatCell(row[COLS.coordinates]);
    const parsedCoords = parseCoordinates(coordinates);
    const origem = formatCell(row[COLS.origem]);
    const status = formatCell(row[COLS.status]);
    const serviceRaw = formatCell(row[COLS.service]);
    const scheduleDate = formatCell(row[COLS.scheduleDate]);
    const issues: string[] = [];
    if (origem !== "SAC") issues.push(`Origem diferente de SAC: ${origem || "vazio"}`);
    if (status !== expectedStatus) issues.push(`Status diferente de ${expectedStatus}: ${status || "vazio"}`);
    if (mode === "execution" && !scheduleDate) issues.push("Sem Data Acionamento Agendamento");
    if (parsedCoords.lat === null || parsedCoords.lon === null) issues.push("Coordenadas ausentes ou inválidas");
    return {
      rowNumber: index + 3,
      chamado: formatCell(row[COLS.chamado]),
      origem,
      status,
      regional: formatCell(row[COLS.regional]) || "Sem regional",
      serviceRaw,
      service: shortService(serviceRaw),
      addressRaw: formatCell(row[COLS.address]),
      address: shortAddress(formatCell(row[COLS.address])),
      syncDate: formatCell(row[COLS.syncDate]),
      scheduleDate,
      coordinates,
      lat: parsedCoords.lat,
      lon: parsedCoords.lon,
      issues,
    };
  }).filter((record) => record.chamado || record.address || record.status);

  return {
    fileName,
    kind: mode,
    records,
    valid: records.filter((record) => record.issues.length === 0),
    isolated: records.filter((record) => record.issues.length > 0),
  };
}

function parseCncFlipCsvText(fileName: string, text: string): ParseResult {
  const workbook = XLSX.read(text, { type: "string", FS: ";", raw: false });
  const sheet = workbook.Sheets[workbook.SheetNames[0]];
  const rows = XLSX.utils.sheet_to_json<unknown[]>(sheet, {
    header: 1,
    blankrows: false,
    defval: "",
    raw: false,
  });
  if (rows.length < 2) {
    return { fileName, kind: "finalized", records: [], valid: [], isolated: [] };
  }

  const headers = (rows[0] ?? []).map((cell) => formatCell(cell));
  const idx = {
    nCnc: findColumn(headers, "N_CNC", "N CNC", "Numero_CNC"),
    nBfs: findColumn(headers, "N_BFS", "N BFS", "Numero_BFS"),
    situacao: findColumn(headers, "Situacao_CNC", "Situação_CNC", "Situacao CNC"),
    syncDate: findColumn(headers, "Data_Sincronizacao", "Data_Sincronização", "Data Sincronizacao"),
    fiscalizacao: findColumn(headers, "Data_Fiscalizacao", "Data_Fiscalização", "Data Fiscalizacao"),
    execucao: findColumn(headers, "Data_Execução", "Data_Execucao", "Data Execução"),
    regional: findColumn(headers, "Regional"),
    service: findColumn(headers, "Servico", "Serviço", "Tipo_Servico"),
    address: findColumn(headers, "Endereco", "Endereço"),
    coordinates: findColumn(headers, "Coordenada", "Coordenadas"),
    fiscal: findColumn(headers, "Fiscal"),
  };

  const records = rows.slice(1).map((row, index) => {
    const coordinates = cellAt(row, idx.coordinates);
    const parsedCoords = parseCoordinates(coordinates);
    const nCnc = cellAt(row, idx.nCnc);
    const nBfs = cellAt(row, idx.nBfs);
    const situacao = cellAt(row, idx.situacao);
    const serviceRaw = cellAt(row, idx.service);
    const finalizationKind = classifyCncSituation(situacao);
    const issues: string[] = [];
    if (!nCnc && !nBfs) issues.push("Sem número CNC/BFS");
    if (!situacao) issues.push("Sem Situacao_CNC");
    if (parsedCoords.lat === null || parsedCoords.lon === null) {
      issues.push("Coordenadas ausentes ou inválidas");
    }
    const chamado = nCnc || nBfs || `CNC-${index + 2}`;
    return {
      rowNumber: index + 2,
      chamado,
      origem: "CNC",
      status: situacao || "CNC",
      regional: cellAt(row, idx.regional) || "Sem regional",
      serviceRaw,
      service: shortService(serviceRaw),
      addressRaw: cellAt(row, idx.address),
      address: shortAddress(cellAt(row, idx.address)),
      syncDate: cellAt(row, idx.syncDate),
      scheduleDate: "",
      registroDate: cellAt(row, idx.fiscalizacao) || cellAt(row, idx.syncDate),
      lastUpdateDate: cellAt(row, idx.execucao) || cellAt(row, idx.syncDate),
      coordinates,
      lat: parsedCoords.lat,
      lon: parsedCoords.lon,
      issues,
      procedente: situacao,
      procedentePorStatus: situacao,
      foraEscopo: "NÃO",
      finalizationKind,
      finalizationLabel: situacao || FINALIZATION_META[finalizationKind].label,
    } satisfies FlipSacRecord;
  }).filter((record) => record.chamado || record.address || record.status);

  return {
    fileName,
    kind: "finalized",
    records,
    valid: records.filter((record) => record.issues.length === 0),
    isolated: records.filter((record) => record.issues.length > 0),
  };
}

/** Export CSV do FLIP traz todos os status: aqui ficam só os SACs Aguardando Análise. */
function parseAnalysisCsvText(fileName: string, text: string): ParseResult {
  // raw: true preserva dd/mm/aaaa hh:mm; sem isso o xlsx lê como mm/dd e perde a hora.
  const workbook = XLSX.read(text, { type: "string", FS: ";", raw: true });
  const rows = XLSX.utils.sheet_to_json<unknown[]>(workbook.Sheets[workbook.SheetNames[0]], {
    header: 1,
    blankrows: false,
    defval: "",
    raw: false,
  });
  const headers = (rows[0] ?? []).map((cell) => formatCell(cell));
  const idx = {
    chamado: findColumn(headers, "Numero_Chamado", "Nº Chamado"),
    origem: findColumn(headers, "Origem"),
    status: findColumn(headers, "Status"),
    regional: findColumn(headers, "Regional"),
    service: findColumn(headers, "Serviço"),
    address: findColumn(headers, "Endereço"),
    syncDate: findColumn(headers, "Data_Sincronização"),
    scheduleDate: findColumn(headers, "Data_Acionamento_Agendamento"),
    coordinates: findColumn(headers, "Coordenadas"),
  };
  if (Object.values(idx).some((index) => index < 0)) throw new Error("CSV sem as colunas do FLIP");

  const records = rows.slice(1).flatMap((row, index): FlipSacRecord[] => {
    const status = cellAt(row, idx.status);
    if (status !== EXPECTED_STATUS.analysis) return [];
    const origem = cellAt(row, idx.origem);
    const coordinates = cellAt(row, idx.coordinates);
    const { lat, lon } = parseCoordinates(coordinates);
    const serviceRaw = cellAt(row, idx.service);
    const addressRaw = cellAt(row, idx.address);
    const issues: string[] = [];
    if (origem !== "SAC") issues.push(`Origem diferente de SAC: ${origem || "vazio"}`);
    if (lat === null || lon === null) issues.push("Coordenadas ausentes ou inválidas");
    return [{
      rowNumber: index + 2,
      chamado: cellAt(row, idx.chamado),
      origem,
      status,
      regional: cellAt(row, idx.regional) || "Sem regional",
      serviceRaw,
      service: shortService(serviceRaw),
      addressRaw,
      address: shortAddress(addressRaw),
      syncDate: cellAt(row, idx.syncDate),
      scheduleDate: cellAt(row, idx.scheduleDate),
      coordinates,
      lat,
      lon,
      issues,
    }];
  });

  return {
    fileName,
    kind: "analysis",
    records,
    valid: records.filter((record) => record.issues.length === 0),
    isolated: records.filter((record) => record.issues.length > 0),
  };
}

async function parseUploadedFile(file: File, mode: FlipMode): Promise<ParseResult> {
  const buffer = await file.arrayBuffer();
  if (file.name.toLocaleLowerCase("pt-BR").endsWith(".csv")) {
    const bytes = new Uint8Array(buffer);
    const offset = bytes.length >= 3 && bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf ? 3 : 0;
    const text = new TextDecoder("utf-8").decode(bytes.subarray(offset));
    if (mode === "analysis") return parseAnalysisCsvText(file.name, text);
    const firstLine = text.split(/\r?\n/, 1)[0] ?? "";
    const headers = firstLine.split(";").map((cell) => cell.replace(/^"|"$/g, "").trim());
    if (looksLikeCncFlipCsv(file.name, headers)) {
      return parseCncFlipCsvText(file.name, text);
    }
    if (looksLikeFinalizedFlipCsv(file.name, headers)) {
      return parseFlipCsvText(file.name, text);
    }
  }
  return parseWorkbook(file.name, buffer, mode);
}

function csvEscape(value: string): string {
  return `"${value.replace(/"/g, '""')}"`;
}

function downloadCsv(records: FlipSacRecord[], mode: FlipMode) {
  const headers = ["Nº Chamado", "Regional", "Serviço", "Endereço", "Data Sincronização", "Data Agendamento", "Coordenadas"];
  const lines = [
    headers.map(csvEscape).join(";"),
    ...records.map((record) => [
      record.chamado,
      record.regional,
      record.service,
      record.address,
      record.syncDate,
      record.scheduleDate,
      record.coordinates,
    ].map(csvEscape).join(";")),
  ];
  const blob = new Blob([`\uFEFF${lines.join("\n")}`], { type: "text/csv;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = mode === "execution" ? "sacs-em-execucao-tratados.csv" : "sacs-aguardando-analise-tratados.csv";
  anchor.click();
  URL.revokeObjectURL(url);
}

function groupBy<T>(items: T[], getKey: (item: T) => string): Array<[string, T[]]> {
  const map = new Map<string, T[]>();
  for (const item of items) {
    const key = getKey(item);
    map.set(key, [...(map.get(key) ?? []), item]);
  }
  return Array.from(map.entries()).sort(([a], [b]) => a.localeCompare(b, "pt-BR"));
}

async function loadEscalonadoFeatures(): Promise<Partial<Record<EscalonadoServiceKey, FeatureRecord[]>>> {
  const entries = await Promise.all(
    ESCALONADO_SERVICES.map(async (service) => {
      const response = await fetch(`/api/features?service=${encodeURIComponent(service)}`);
      if (!response.ok) return [service, [] as FeatureRecord[]] as const;
      const parsed = (await parseFeaturesJson(await response.text())) as { features?: FeatureRecord[] };
      return [service, parsed.features ?? []] as const;
    }),
  );
  return Object.fromEntries(entries) as Partial<Record<EscalonadoServiceKey, FeatureRecord[]>>;
}

async function loadAnswerPatterns(): Promise<Record<string, AnswerService>> {
  const response = await fetch("/api/answer-patterns", { cache: "no-store" });
  if (!response.ok) return {};
  const payload = (await response.json()) as AnswerPatternPayload;
  return payload.services ?? {};
}

function sortRecordsByService(records: FlipSacRecord[]): FlipSacRecord[] {
  return [...records].sort((a, b) => (
    a.service.localeCompare(b.service, "pt-BR", { sensitivity: "base" }) ||
    a.chamado.localeCompare(b.chamado, "pt-BR", { numeric: true, sensitivity: "base" })
  ));
}

function dateKeyToTime(value: string): number {
  const match = value.match(/^(\d{2})\/(\d{2})\/(\d{4})$/);
  if (!match) return Number.MAX_SAFE_INTEGER;
  const [, day, month, year] = match;
  return new Date(Number(year), Number(month) - 1, Number(day)).getTime();
}

function dateKeyToInput(value: string): string {
  const match = value.match(/^(\d{2})\/(\d{2})\/(\d{4})$/);
  if (!match) return "";
  const [, day, month, year] = match;
  return `${year}-${month}-${day}`;
}

function inputToDateKey(value: string): string {
  const match = value.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!match) return "";
  const [, year, month, day] = match;
  return `${day}/${month}/${year}`;
}

function getImportHealth(result: ParseResult, mode: FlipMode) {
  if (result.kind === "finalized") {
    const withCoords = result.records.filter((record) => record.lat !== null && record.lon !== null).length;
    if (result.isolated.length > 0) {
      return {
        tone: "warning" as const,
        icon: "fa-solid fa-circle-exclamation",
        title: "Finalizados carregados com pendências",
        message: `${result.records.length} registros · ${withCoords} com coordenadas · ${result.isolated.length} isolados.`,
      };
    }
    return {
      tone: "ok" as const,
      icon: "fa-solid fa-circle-check",
      title: "Finalizados carregados",
      message: `${result.records.length} registros finalizados · ${withCoords} no mapa.`,
    };
  }

  const expectedStatus = EXPECTED_STATUS[mode];
  const wrongOrigin = result.records.filter((record) => record.origem !== "SAC").length;
  const wrongStatus = result.records.filter((record) => record.status !== expectedStatus).length;

  if (wrongOrigin > 0) {
    return {
      tone: "danger" as const,
      icon: "fa-solid fa-circle-xmark",
      title: "Arquivo fora do padrão SAC",
      message: `${wrongOrigin} linha(s) não vieram como origem SAC. Confira os detalhes isolados abaixo.`,
    };
  }

  if (wrongStatus > 0) {
    return {
      tone: "warning" as const,
      icon: "fa-solid fa-triangle-exclamation",
      title: `SACs fora de ${expectedStatus}`,
      message: `${wrongStatus} linha(s) estão com status diferente de ${expectedStatus}.`,
    };
  }

  if (result.isolated.length > 0) {
    return {
      tone: "warning" as const,
      icon: "fa-solid fa-circle-exclamation",
      title: "Arquivo carregado com pendências",
      message: `${result.isolated.length} linha(s) precisam de conferência antes do encaminhamento.`,
    };
  }

  return {
    tone: "ok" as const,
    icon: "fa-solid fa-circle-check",
    title: "Arquivo validado",
    message: `${result.records.length} linhas carregadas para validação de ${expectedStatus}.`,
  };
}

function Dropzone({
  mode,
  result,
  processing,
  progress,
  onFile,
}: {
  mode: FlipMode;
  result: ParseResult | null;
  processing: boolean;
  progress: number;
  onFile: (file: File) => void;
}) {
  const [dragActive, setDragActive] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const expectedStatus = EXPECTED_STATUS[mode];
  const health = result ? getImportHealth(result, mode) : null;
  const dropHint =
    mode === "execution"
      ? "Excel de SACs Em Execução, ou CSV FLIP (SAC, Ouvidoria, CNC…)."
      : `Excel ou CSV do FLIP. São usados os SACs com status ${expectedStatus}; a leitura acontece no navegador.`;
  return (
    <div
      onDragOver={(event) => {
        event.preventDefault();
        setDragActive(true);
      }}
      onDragLeave={() => setDragActive(false)}
      onDrop={(event) => {
        event.preventDefault();
        setDragActive(false);
        const file = event.dataTransfer.files?.[0];
        if (file) onFile(file);
      }}
      className={clsx(
        "mx-auto w-[calc(100%-2rem)] max-w-7xl rounded-lg border border-dashed bg-white p-6 text-center shadow-sm transition dark:bg-zinc-900 sm:p-8",
        health?.tone === "danger"
          ? "border-red-300 bg-red-50/70 dark:border-red-500/50 dark:bg-red-500/10"
          : health?.tone === "warning"
            ? "border-amber-300 bg-amber-50/70 dark:border-amber-500/50 dark:bg-amber-500/10"
            : dragActive
          ? "border-emerald-400 ring-4 ring-emerald-100 dark:ring-emerald-500/20"
          : "border-zinc-300 dark:border-zinc-700",
      )}
    >
      <input
        ref={inputRef}
        type="file"
        accept=".xlsx,.xls,.csv"
        className="hidden"
        onChange={(event) => {
          const file = event.target.files?.[0];
          if (file) onFile(file);
          event.currentTarget.value = "";
        }}
      />
      {result ? (
        <div
          className={clsx(
            "rounded-md border px-4 py-3 text-left text-sm",
            health?.tone === "danger"
              ? "border-red-200 bg-red-50 text-red-900 dark:border-red-500/40 dark:bg-red-500/10 dark:text-red-100"
              : health?.tone === "warning"
                ? "border-amber-200 bg-amber-50 text-amber-950 dark:border-amber-500/40 dark:bg-amber-500/10 dark:text-amber-100"
                : "border-emerald-200 bg-emerald-50 text-emerald-900 dark:border-emerald-500/40 dark:bg-emerald-500/10 dark:text-emerald-100",
          )}
        >
          <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
            <div className="flex min-w-0 items-center gap-3">
              <i className={clsx(health?.icon, "shrink-0 text-lg")} aria-hidden />
              <div className="min-w-0">
                <p className="truncate font-semibold">{result.fileName}</p>
                <p className="text-xs opacity-80">{health?.title} · {health?.message}</p>
              </div>
            </div>
            <div className="flex flex-wrap gap-2 lg:justify-end">
              <span className="inline-flex items-center gap-2 rounded-full bg-white/75 px-3 py-1 text-xs font-semibold shadow-sm dark:bg-black/20">
                <i className="fa-solid fa-file-lines" aria-hidden />
                Total {result.records.length}
              </span>
              <span className="inline-flex items-center gap-2 rounded-full bg-white/75 px-3 py-1 text-xs font-semibold shadow-sm dark:bg-black/20">
                <i className="fa-solid fa-circle-check" aria-hidden />
                Válidos {result.valid.length}
              </span>
              {result.isolated.length > 0 ? (
                <span className="inline-flex items-center gap-2 rounded-full bg-white/75 px-3 py-1 text-xs font-semibold shadow-sm dark:bg-black/20">
                  <i className="fa-solid fa-triangle-exclamation" aria-hidden />
                  Isolados {result.isolated.length}
                </span>
              ) : null}
            </div>
          </div>
        </div>
      ) : (
        <>
          <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-lg bg-sky-50 text-2xl text-sky-700 dark:bg-sky-500/10 dark:text-sky-300">
            <i className="fa-solid fa-file-excel" aria-hidden />
          </div>
          <h2 className="mt-5 text-xl font-semibold text-zinc-950 dark:text-white">
            Solte a planilha FLIP aqui
          </h2>
          <p className="mx-auto mt-2 max-w-xl text-sm leading-6 text-zinc-600 dark:text-zinc-400">
            {dropHint}
          </p>
        </>
      )}
      {processing ? (
        <div className="mt-5 h-2 overflow-hidden rounded-full bg-zinc-100 dark:bg-zinc-800">
          <div className="h-full rounded-full bg-emerald-500 transition-all" style={{ width: `${progress}%` }} />
        </div>
      ) : null}
      <button
        type="button"
        onClick={() => inputRef.current?.click()}
        className="mt-5 rounded-full bg-sky-600 px-5 py-2.5 text-sm font-semibold text-white transition hover:bg-sky-700"
      >
        Selecionar arquivo
      </button>
    </div>
  );
}

function SummaryCard({ label, value, icon }: { label: string; value: string | number; icon: string }) {
  return (
    <div className="rounded-lg border border-zinc-200 bg-white p-4 shadow-sm dark:border-zinc-700 dark:bg-zinc-900">
      <div className="flex items-center justify-between">
        <p className="text-xs font-semibold uppercase tracking-wide text-zinc-500 dark:text-zinc-400">{label}</p>
        <i className={clsx(icon, "text-sky-600 dark:text-sky-300")} aria-hidden />
      </div>
      <p className="mt-3 text-2xl font-semibold text-zinc-950 dark:text-white">{value}</p>
    </div>
  );
}

function RecordsTable({ records, compact = false }: { records: FlipSacRecord[]; compact?: boolean }) {
  return (
    <div className="overflow-hidden rounded-lg border border-zinc-200 bg-white shadow-sm dark:border-zinc-700 dark:bg-zinc-900">
      <table className="w-full table-fixed text-left text-sm">
        <thead className="bg-zinc-50 text-xs uppercase tracking-wide text-zinc-500 dark:bg-zinc-800 dark:text-zinc-400">
          <tr>
            <th className="w-[16%] px-4 py-3">Nº Chamado</th>
            <th className="w-[20%] px-4 py-3">Serviço</th>
            <th className="px-4 py-3">Endereço</th>
            {!compact ? <th className="w-[16%] px-4 py-3">Data Sincronização</th> : null}
            <th className="w-[14%] px-4 py-3">Agendamento</th>
            {compact ? <th className="w-[30%] px-4 py-3">Motivo</th> : null}
          </tr>
        </thead>
        <tbody className="divide-y divide-zinc-100 dark:divide-zinc-800">
          {records.map((record) => {
            const theme = getRegionalTheme(record.regional);
            return (
              <tr
                key={`${record.rowNumber}-${record.chamado}`}
                className="text-zinc-700 transition hover:bg-zinc-50 dark:text-zinc-200 dark:hover:bg-zinc-800/60"
                style={{ boxShadow: `inset 4px 0 0 ${theme.accent}` }}
              >
                <td className="break-words px-4 py-3 font-semibold text-zinc-950 dark:text-white">
                  <span className="inline-flex items-center gap-2">
                    <i className="fa-solid fa-hashtag text-xs text-zinc-400" aria-hidden />
                    {record.chamado}
                  </span>
                </td>
                <td className="break-words px-4 py-3">
                  <span className="inline-flex items-start gap-2">
                    <i className="fa-solid fa-screwdriver-wrench mt-1 text-xs" style={{ color: theme.accent }} aria-hidden />
                    {record.service}
                  </span>
                </td>
                <td className="break-words px-4 py-3">
                  <span className="inline-flex items-start gap-2">
                    <i className="fa-solid fa-location-dot mt-1 text-xs text-zinc-400" aria-hidden />
                    {record.address}
                  </span>
                </td>
                {!compact ? <td className="break-words px-4 py-3">{record.syncDate}</td> : null}
                <td className="break-words px-4 py-3">
                  <span
                    className="inline-flex items-center gap-2 rounded-full px-3 py-1 text-xs font-semibold"
                    style={{ backgroundColor: theme.bg, color: theme.text, boxShadow: `inset 0 0 0 1px ${theme.ring}` }}
                  >
                    <i className="fa-solid fa-calendar-day" aria-hidden />
                    {record.scheduleDate || "-"}
                  </span>
                </td>
                {compact ? <td className="break-words px-4 py-3 text-amber-700 dark:text-amber-300">{record.issues.join(" | ")}</td> : null}
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

function FinalizedContent({ result }: { result: ParseResult }) {
  const [query, setQuery] = useState("");
  const [kindFilter, setKindFilter] = useState<FinalizationKind | "all">("all");
  const [serviceFilter, setServiceFilter] = useState<string>("all");
  const [origemFilter, setOrigemFilter] = useState<string>("all");

  const serviceOptions = useMemo(
    () => Array.from(new Set(result.records.map((record) => record.service).filter(Boolean)))
      .sort((a, b) => a.localeCompare(b, "pt-BR", { sensitivity: "base" })),
    [result.records],
  );

  const origemOptions = useMemo(
    () => Array.from(new Set(result.records.map((record) => record.origem).filter(Boolean)))
      .sort((a, b) => a.localeCompare(b, "pt-BR", { sensitivity: "base" })),
    [result.records],
  );

  const filteredRecords = useMemo(() => {
    const needle = normalizeKey(query);
    return result.records.filter((record) => {
      if (kindFilter !== "all" && record.finalizationKind !== kindFilter) return false;
      if (serviceFilter !== "all" && record.service !== serviceFilter) return false;
      if (origemFilter !== "all" && record.origem !== origemFilter) return false;
      if (!needle) return true;
      const haystack = normalizeKey(
        `${record.chamado} ${record.origem} ${record.service} ${record.address} ${record.regional} ${record.status} ${record.procedente ?? ""} ${record.finalizationLabel ?? ""} ${record.registroDate ?? ""} ${record.lastUpdateDate ?? ""}`,
      );
      return haystack.includes(needle);
    });
  }, [kindFilter, origemFilter, query, result.records, serviceFilter]);

  const statusCounts = useMemo(() => {
    const counts: Record<FinalizationKind, number> = {
      procede: 0,
      "nao-procede": 0,
      "fora-escopo": 0,
      "nao-vistoriado": 0,
    };
    for (const record of result.records) {
      if (record.finalizationKind) counts[record.finalizationKind] += 1;
    }
    return counts;
  }, [result.records]);

  const mapPoints = useMemo<FlipSacMapPoint[]>(
    () => filteredRecords.flatMap((record) => {
      if (record.lat === null || record.lon === null) return [];
      const kind = record.finalizationKind ?? "nao-procede";
      const meta = FINALIZATION_META[kind];
      return [{
        id: record.chamado,
        service: record.service,
        address: record.address,
        regional: record.regional,
        color: meta.color,
        iconClass: meta.icon,
        lat: record.lat,
        lon: record.lon,
        statusLabel: record.finalizationLabel || meta.label,
        procedente: record.procedente,
        origem: record.origem,
        registroDate: shortDateTime(record.registroDate ?? ""),
        lastUpdateDate: shortDateTime(record.lastUpdateDate ?? ""),
      }];
    }),
    [filteredRecords],
  );

  const legend = useMemo(
    () => (Object.keys(FINALIZATION_META) as FinalizationKind[]).map((kind) => ({
      label: `${FINALIZATION_META[kind].label} (${statusCounts[kind]})`,
      color: FINALIZATION_META[kind].color,
      iconClass: FINALIZATION_META[kind].icon,
    })),
    [statusCounts],
  );

  return (
    <div className="mx-auto mt-8 w-full max-w-7xl space-y-8 px-5 pb-12 sm:px-8">
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <SummaryCard label="Total" value={result.records.length} icon="fa-solid fa-file-lines" />
        <SummaryCard label="No mapa" value={mapPoints.length} icon="fa-solid fa-map-location-dot" />
        <SummaryCard label="PROCEDE" value={statusCounts.procede} icon="fa-solid fa-circle-check" />
        <SummaryCard label="NÃO PROCEDE" value={statusCounts["nao-procede"]} icon="fa-solid fa-circle-xmark" />
      </div>

      <section className="space-y-3">
        <div className="flex flex-col justify-between gap-3 lg:flex-row lg:items-end">
          <div>
            <h2 className="text-lg font-semibold text-zinc-950 dark:text-white">Mapa de finalizados</h2>
            <p className="mt-1 text-sm text-zinc-500 dark:text-zinc-400">
              Aceita SAC, Ouvidoria, CNC e outras origens. Busque o endereço no mapa; filtros não alteram o zoom.
            </p>
          </div>
          <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-end">
            <label className="text-left text-sm font-semibold text-zinc-700 dark:text-zinc-200">
              Origem
              <select
                value={origemFilter}
                onChange={(event) => setOrigemFilter(event.target.value)}
                className="mt-1 block min-w-[160px] rounded-lg border border-zinc-300 bg-white px-3 py-2 text-sm text-zinc-900 shadow-sm outline-none transition focus:border-sky-500 focus:ring-2 focus:ring-sky-200 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-100"
              >
                <option value="all">Todas</option>
                {origemOptions.map((origem) => (
                  <option key={origem} value={origem}>{origem}</option>
                ))}
              </select>
            </label>
            <label className="text-left text-sm font-semibold text-zinc-700 dark:text-zinc-200">
              Serviço
              <select
                value={serviceFilter}
                onChange={(event) => setServiceFilter(event.target.value)}
                className="mt-1 block min-w-[220px] max-w-[320px] rounded-lg border border-zinc-300 bg-white px-3 py-2 text-sm text-zinc-900 shadow-sm outline-none transition focus:border-sky-500 focus:ring-2 focus:ring-sky-200 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-100"
              >
                <option value="all">Todos os serviços</option>
                {serviceOptions.map((service) => (
                  <option key={service} value={service}>{service}</option>
                ))}
              </select>
            </label>
            <label className="text-left text-sm font-semibold text-zinc-700 dark:text-zinc-200">
              Status
              <select
                value={kindFilter}
                onChange={(event) => setKindFilter(event.target.value as FinalizationKind | "all")}
                className="mt-1 block min-w-[180px] rounded-lg border border-zinc-300 bg-white px-3 py-2 text-sm text-zinc-900 shadow-sm outline-none transition focus:border-sky-500 focus:ring-2 focus:ring-sky-200 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-100"
              >
                <option value="all">Todos</option>
                {(Object.keys(FINALIZATION_META) as FinalizationKind[]).map((kind) => (
                  <option key={kind} value={kind}>{FINALIZATION_META[kind].label}</option>
                ))}
              </select>
            </label>
            <label className="text-left text-sm font-semibold text-zinc-700 dark:text-zinc-200">
              Filtrar lista
              <input
                type="search"
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                placeholder="Chamado, endereço, serviço..."
                className="mt-1 block min-w-[240px] rounded-lg border border-zinc-300 bg-white px-3 py-2 text-sm text-zinc-900 shadow-sm outline-none transition focus:border-sky-500 focus:ring-2 focus:ring-sky-200 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-100"
              />
            </label>
          </div>
        </div>
        <FlipSacMap points={mapPoints} legend={legend} />
      </section>

      {result.isolated.length > 0 ? (
        <section className="space-y-3">
          <h3 className="text-base font-semibold text-zinc-950 dark:text-white">Itens isolados para conferência</h3>
          <RecordsTable records={result.isolated} compact />
        </section>
      ) : null}

      <section className="space-y-3">
        <div className="flex items-center justify-between gap-3">
          <h3 className="text-base font-semibold text-zinc-950 dark:text-white">Lista filtrada</h3>
          <span className="rounded-full bg-zinc-100 px-3 py-1 text-xs font-semibold text-zinc-600 dark:bg-zinc-800 dark:text-zinc-300">
            {filteredRecords.length} registros
          </span>
        </div>
        <div className="overflow-hidden rounded-lg border border-zinc-200 bg-white shadow-sm dark:border-zinc-700 dark:bg-zinc-900">
          <div className="overflow-x-auto">
            <table className="w-full min-w-[1100px] table-fixed text-left text-sm">
              <thead className="bg-zinc-50 text-xs uppercase tracking-wide text-zinc-500 dark:bg-zinc-800 dark:text-zinc-400">
                <tr>
                  <th className="w-[10%] px-4 py-3">Nº Chamado</th>
                  <th className="w-[8%] px-4 py-3">Origem</th>
                  <th className="w-[14%] px-4 py-3">Serviço</th>
                  <th className="px-4 py-3">Endereço</th>
                  <th className="w-[11%] px-4 py-3">Registro</th>
                  <th className="w-[11%] px-4 py-3">Últ. atualização</th>
                  <th className="w-[12%] px-4 py-3">Finalização</th>
                  <th className="w-[10%] px-4 py-3">Procedente</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-100 dark:divide-zinc-800">
                {filteredRecords.slice(0, 500).map((record) => {
                  const kind = record.finalizationKind ?? "nao-procede";
                  const meta = FINALIZATION_META[kind];
                  return (
                    <tr
                      key={`${record.rowNumber}-${record.chamado}`}
                      className="text-zinc-700 transition hover:bg-zinc-50 dark:text-zinc-200 dark:hover:bg-zinc-800/60"
                      style={{ boxShadow: `inset 4px 0 0 ${meta.color}` }}
                    >
                      <td className="break-words px-4 py-3 font-semibold text-zinc-950 dark:text-white">{record.chamado}</td>
                      <td className="break-words px-4 py-3">{record.origem || "—"}</td>
                      <td className="break-words px-4 py-3">{record.service}</td>
                      <td className="break-words px-4 py-3">{record.address}</td>
                      <td className="break-words px-4 py-3 whitespace-nowrap">{shortDateTime(record.registroDate ?? "")}</td>
                      <td className="break-words px-4 py-3 whitespace-nowrap">{shortDateTime(record.lastUpdateDate ?? "")}</td>
                      <td className="break-words px-4 py-3">
                        <span className="inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-semibold text-white" style={{ backgroundColor: meta.color }}>
                          <i className={meta.icon} aria-hidden />
                          {record.finalizationLabel || meta.label}
                        </span>
                      </td>
                      <td className="break-words px-4 py-3">{record.procedente || "—"}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          {filteredRecords.length > 500 ? (
            <p className="border-t border-zinc-100 px-4 py-3 text-xs text-zinc-500 dark:border-zinc-800 dark:text-zinc-400">
              Mostrando os primeiros 500 de {filteredRecords.length}. Refine a busca para ver os demais.
            </p>
          ) : null}
          {filteredRecords.length === 0 ? (
            <p className="px-4 py-8 text-center text-sm text-zinc-500 dark:text-zinc-400">
              Nenhum registro corresponde ao filtro atual.
            </p>
          ) : null}
        </div>
      </section>
    </div>
  );
}

function ExecutionContent({ result }: { result: ParseResult }) {
  const scheduleDates = useMemo(
    () => Array.from(new Set(result.valid.map((record) => record.scheduleDate).filter(Boolean))).sort((a, b) => dateKeyToTime(a) - dateKeyToTime(b)),
    [result.valid],
  );
  const [selectedDate, setSelectedDate] = useState("");
  const activeDate = selectedDate || scheduleDates[0] || "";
  const dateFilteredRecords = useMemo(
    () => result.valid.filter((record) => !activeDate || record.scheduleDate === activeDate),
    [activeDate, result.valid],
  );
  const filteredByRegional = useMemo(
    () => groupBy(dateFilteredRecords, (record) => record.regional)
      .map(([regional, records]) => [regional, sortRecordsByService(records)] as [string, FlipSacRecord[]]),
    [dateFilteredRecords],
  );
  const mapPoints = useMemo<FlipSacMapPoint[]>(
    () => dateFilteredRecords.flatMap((record) => {
      if (record.lat === null || record.lon === null) return [];
      return [{
        id: record.chamado,
        service: record.service,
        address: record.address,
        regional: record.regional,
        color: getRegionalTheme(record.regional).accent,
        lat: record.lat,
        lon: record.lon,
      }];
    }),
    [dateFilteredRecords],
  );
  return (
    <div className="mx-auto mt-8 w-full max-w-7xl space-y-8 px-5 pb-12 sm:px-8">
      <div className="flex flex-col justify-between gap-3 rounded-lg border border-zinc-200 bg-white p-4 dark:border-zinc-700 dark:bg-zinc-900 sm:flex-row sm:items-center">
        <div>
          <h2 className="text-lg font-semibold text-zinc-950 dark:text-white">SACs tratados para encaminhamento</h2>
          <p className="text-sm text-zinc-500 dark:text-zinc-400">
            Colunas essenciais preservadas e nomes de serviço simplificados.
          </p>
        </div>
        <button
          type="button"
          onClick={() => downloadCsv(result.valid, "execution")}
          className="rounded-full bg-emerald-600 px-4 py-2 text-sm font-semibold text-white transition hover:bg-emerald-700"
        >
          Exportar CSV tratado
        </button>
      </div>

      {result.isolated.length > 0 ? (
        <section className="space-y-3">
          <h3 className="text-base font-semibold text-zinc-950 dark:text-white">Itens isolados para conferência</h3>
          <RecordsTable records={result.isolated} compact />
        </section>
      ) : null}

      <section className="space-y-3">
        <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-end">
          <div>
            <h3 className="text-base font-semibold text-zinc-950 dark:text-white">Tabela limpa por subprefeitura</h3>
            <p className="mt-1 text-sm text-zinc-500 dark:text-zinc-400">
              Filtre por data de agendamento para separar as orientações por subprefeitura.
            </p>
          </div>
          <label className="text-left text-sm font-semibold text-zinc-700 dark:text-zinc-200">
            Data
            <input
              type="date"
              value={dateKeyToInput(activeDate)}
              onChange={(event) => {
                const value = event.target.value;
                setSelectedDate(inputToDateKey(value));
              }}
              className="mt-1 block rounded-lg border border-zinc-300 bg-white px-3 py-2 text-sm text-zinc-900 shadow-sm outline-none transition focus:border-sky-500 focus:ring-2 focus:ring-sky-200 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-100 dark:focus:ring-sky-500/20"
            />
          </label>
        </div>
        <section className="space-y-3">
          <div className="flex items-center justify-between gap-3">
            <h3 className="text-base font-semibold text-zinc-950 dark:text-white">Mapa dos SACs</h3>
            <span className="rounded-full bg-zinc-100 px-3 py-1 text-xs font-semibold text-zinc-600 dark:bg-zinc-800 dark:text-zinc-300">
              {mapPoints.length} pontos
            </span>
          </div>
          <FlipSacMap points={mapPoints} />
        </section>
        <div className="space-y-5">
          {filteredByRegional.map(([regional, records]) => (
            <section key={regional} className="space-y-2">
              <div
                className="flex items-center justify-between rounded-lg border bg-white px-4 py-3 dark:bg-zinc-900"
                style={{ borderColor: getRegionalTheme(regional).ring, boxShadow: `inset 4px 0 0 ${getRegionalTheme(regional).accent}` }}
              >
                <h4 className="font-semibold text-zinc-950 dark:text-white">
                  {regional}
                </h4>
                <span
                  className="rounded-full px-3 py-1 text-xs font-semibold"
                  style={{ backgroundColor: getRegionalTheme(regional).bg, color: getRegionalTheme(regional).text }}
                >
                  {records.length} SACs
                </span>
              </div>
              <RecordsTable records={records} />
            </section>
          ))}
        </div>
      </section>
    </div>
  );
}

type AnalysisView = "roteiro" | "detalhada";

const ANALYSIS_VIEWS: Array<{ id: AnalysisView; label: string; icon: string }> = [
  { id: "detalhada", label: "Tabela completa", icon: "fa-solid fa-table-list" },
  { id: "roteiro", label: "Roteiro por subprefeitura", icon: "fa-solid fa-route" },
];

function AnalysisContent({ result }: { result: ParseResult }) {
  const [view, setView] = useState<AnalysisView>("detalhada");
  const [filter, setFilter] = useState<SacFilter>(EMPTY_FILTER);
  const [serviceFeatures, setServiceFeatures] = useState<Partial<Record<EscalonadoServiceKey, FeatureRecord[]>>>({});
  const [answerPatterns, setAnswerPatterns] = useState<Record<string, AnswerService>>({});
  const [loadingContext, setLoadingContext] = useState(true);

  useEffect(() => {
    let active = true;
    setLoadingContext(true);
    Promise.all([loadEscalonadoFeatures(), loadAnswerPatterns()])
      .then(([features, patterns]) => {
        if (!active) return;
        setServiceFeatures(features);
        setAnswerPatterns(patterns);
      })
      .finally(() => {
        if (active) setLoadingContext(false);
      });
    return () => {
      active = false;
    };
  }, []);

  // O roteiro é montado com todos os SACs: filtrar não muda a numeração.
  const routes = useMemo(
    () => (loadingContext ? [] : buildSubRoutes(result.valid, serviceFeatures, new Date())),
    [loadingContext, result.valid, serviceFeatures],
  );
  const options = useMemo(() => {
    const unique = (values: string[]) => Array.from(new Set(values)).sort((a, b) => a.localeCompare(b, "pt-BR"));
    return {
      services: unique(result.valid.map((record) => record.service)),
      subs: unique(result.valid.map((record) => record.regional)),
    };
  }, [result.valid]);
  const visibleStops = useMemo(
    () => routes.flatMap((route) => route.stops).filter((stop) => matchesSacFilter(stop.record, filter)),
    [filter, routes],
  );
  const tableStops = useMemo(
    () => [...visibleStops].sort((a, b) => a.record.rowNumber - b.record.rowNumber),
    [visibleStops],
  );

  return (
    <>
      <nav
        className="mx-auto grid w-full max-w-[1600px] grid-cols-2 gap-1.5 px-4 pt-4"
        aria-label="Visões de Aguardando Análise"
      >
        {ANALYSIS_VIEWS.map(({ id, label, icon }) => (
          <button
            key={id}
            type="button"
            aria-pressed={view === id}
            onClick={() => setView(id)}
            className={clsx(
              "flex min-w-0 flex-col items-center justify-center gap-1 rounded-lg px-2 py-2.5 text-center text-sm font-semibold leading-tight transition-colors sm:flex-row sm:gap-2.5 sm:text-base",
              view === id
                ? "bg-gradient-to-r from-blue-800 to-blue-600 text-white shadow-md"
                : "bg-slate-300 text-slate-800 hover:bg-slate-400/80 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700",
            )}
          >
            <i className={icon} aria-hidden />
            {label}
          </button>
        ))}
      </nav>
      <SacSearchBar
        filter={filter}
        onChange={setFilter}
        services={options.services}
        subs={options.subs}
        found={result.valid.filter((record) => matchesSacFilter(record, filter)).length}
        total={result.valid.length}
      />
      {loadingContext ? (
        <p role="status" className="mx-auto mt-4 w-full max-w-[1600px] px-4 font-medium text-slate-700 dark:text-slate-300">
          Carregando cronogramas e respostas...
        </p>
      ) : view === "roteiro" ? (
        <SacRouteContent routes={routes} filter={filter} onFilterChange={setFilter} />
      ) : (
        <div className="mx-auto mt-3 w-full max-w-[1600px] px-4 pb-12">
          <AnalysisTable stops={tableStops} answerPatterns={answerPatterns} />
        </div>
      )}
      {result.isolated.length > 0 ? (
        <section className="mx-auto w-full max-w-[1600px] space-y-3 px-4 pb-12">
          <h3 className="text-base font-semibold text-zinc-950 dark:text-white">Itens isolados para conferência</h3>
          <RecordsTable records={result.isolated} compact />
        </section>
      ) : null}
    </>
  );
}

/** Topo da análise com a planilha já carregada: resumo e troca de arquivo numa faixa só. */
function AnalysisBar({ result, processing, onFile }: { result: ParseResult; processing: boolean; onFile: (file: File) => void }) {
  const inputRef = useRef<HTMLInputElement>(null);
  const health = getImportHealth(result, "analysis");
  return (
    <section
      onDragOver={(event) => event.preventDefault()}
      onDrop={(event) => {
        event.preventDefault();
        const file = event.dataTransfer.files?.[0];
        if (file) onFile(file);
      }}
      className="mx-auto w-full max-w-[1600px] px-4"
    >
      <div className="flex flex-wrap items-center gap-x-8 gap-y-3 rounded-xl bg-gradient-to-r from-blue-950 via-blue-900 to-blue-700 px-5 py-3.5 text-white shadow-lg">
        <div className="min-w-0 flex-1 basis-64">
          <h1 className="text-2xl font-bold leading-tight">Aguardando Análise</h1>
          <p className="truncate text-sm text-blue-100" title={result.fileName}>{result.fileName}</p>
        </div>
        <dl className="flex gap-6">
          {[["SACs", result.valid.length], ["A conferir", result.isolated.length]].map(([label, value]) => (
            <div key={label} className="flex items-baseline gap-2">
              <dd className="text-3xl font-bold tabular-nums leading-none">{value}</dd>
              <dt className="text-sm text-blue-100">{label}</dt>
            </div>
          ))}
        </dl>
        <input
          ref={inputRef}
          type="file"
          accept=".xlsx,.xls,.csv"
          className="hidden"
          onChange={(event) => {
            const file = event.target.files?.[0];
            if (file) onFile(file);
            event.currentTarget.value = "";
          }}
        />
        <button
          type="button"
          disabled={processing}
          onClick={() => inputRef.current?.click()}
          className="rounded-lg bg-amber-400 px-4 py-2 font-semibold text-slate-950 transition-colors hover:bg-amber-300"
        >
          {processing ? "Lendo planilha..." : "Trocar planilha"}
        </button>
      </div>
      {health.tone !== "ok" ? (
        <p className="mt-2 rounded-lg bg-amber-400 px-4 py-2 font-medium text-slate-950">{health.title}. {health.message}</p>
      ) : null}
    </section>
  );
}

export function FlipSacPage({ mode }: { mode: FlipMode }) {
  const [result, setResult] = useState<ParseResult | null>(null);
  const [processing, setProcessing] = useState(false);
  const [progress, setProgress] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const isExecution = mode === "execution";

  const handleFile = async (file: File) => {
    setError(null);
    setProcessing(true);
    setProgress(18);
    try {
      setProgress(58);
      const parsed = await parseUploadedFile(file, mode);
      setProgress(100);
      setResult(parsed);
    } catch (err) {
      console.error(err);
      setError(
        isExecution
          ? "Não foi possível ler o arquivo. Use Excel de Em Execução ou CSV FLIP de finalizados."
          : "Não foi possível ler a planilha. Confirme se o arquivo veio do FLIP em formato Excel ou CSV.",
      );
    } finally {
      window.setTimeout(() => {
        setProcessing(false);
        setProgress(0);
      }, 400);
    }
  };

  return (
    <main
      className={clsx(
        "min-h-screen",
        isExecution
          ? "bg-zinc-50 text-zinc-950 dark:bg-zinc-900 dark:text-zinc-100"
          : "bg-gradient-to-b from-slate-300 to-slate-100 text-slate-950 dark:from-slate-950 dark:to-slate-900 dark:text-slate-100",
      )}
    >
      <AppHeader compact={!isExecution} />
      {!isExecution && result ? <AnalysisBar result={result} processing={processing} onFile={handleFile} /> : (
      <>
      <section className="mx-auto w-full max-w-6xl px-5 pb-6 pt-6 text-center sm:px-8 sm:pt-10">
        <p className="text-xs font-bold uppercase tracking-[0.2em] text-sky-700 dark:text-sky-300">FLIP</p>
        <h1 className="mt-3 text-3xl font-semibold tracking-normal text-zinc-950 dark:text-white sm:text-5xl">
          {isExecution ? "Acompanhamento de execução" : "Aguardando Análise"}
        </h1>
        <p className="mx-auto mt-3 max-w-3xl text-sm leading-6 text-zinc-600 dark:text-zinc-400">
          {isExecution
            ? "Carregue Excel de SACs em execução, ou CSV FLIP de finalizados (SAC, Ouvidoria, CNC e outras origens) para localizar no mapa."
            : "Carregue a planilha de entrada dos SACs para montar o roteiro dos fiscais por subprefeitura, com sugestão de finalização."}
        </p>
      </section>
      <Dropzone mode={mode} result={result} processing={processing} progress={progress} onFile={handleFile} />
      </>
      )}
      {error ? (
        <div className="mx-auto mt-4 max-w-3xl rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800 dark:border-red-500/40 dark:bg-red-500/10 dark:text-red-100">
          {error}
        </div>
      ) : null}
      {result ? (
        result.kind === "finalized" ? (
          <FinalizedContent result={result} />
        ) : isExecution ? (
          <ExecutionContent result={result} />
        ) : (
          <AnalysisContent result={result} />
        )
      ) : null}
    </main>
  );
}
