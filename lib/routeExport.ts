import { type RouteInput, type RouteStage, type RouteStop, type SubRoute, type SuggestionKind } from "@/lib/sacRoute";
import { formatDateKey } from "@/lib/serviceSchedule";

export type ExportRecord = RouteInput & { chamado: string; service: string; address: string };
type Stop = RouteStop<ExportRecord>;

export const STAGES: Record<RouteStage, { label: string; icon: string; color: string }> = {
  animal: { label: "Animal morto", icon: "fa-solid fa-paw", color: "#b91c1c" },
  coleta: { label: "Coleta para agendar", icon: "fa-solid fa-truck", color: "#0f766e" },
  "coleta-vencida": { label: "Coleta que passou do prazo para agendar", icon: "fa-solid fa-clock", color: "#57534e" },
  demais: { label: "Demais e escalonados", icon: "fa-solid fa-list-check", color: "#0369a1" },
};

export const SUGGESTION_LABELS: Record<SuggestionKind, string> = {
  procede: "Procede",
  "nao-procede": "Não procede",
  avaliar: "Avaliar no local",
};

const SUGGESTION_COLORS: Record<SuggestionKind, string> = {
  procede: "#15803d",
  "nao-procede": "#b45309",
  avaliar: "#475569",
};

export function formatDistance(meters: number | null): string {
  if (meters === null) return "Início";
  if (meters < 1000) return `${Math.round(meters)} m`;
  return `${(meters / 1000).toLocaleString("pt-BR", { maximumFractionDigits: 1 })} km`;
}

export function formatDateTime(date: Date | null): string {
  if (!date) return "";
  return `${formatDateKey(date)} ${date.toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" })}`;
}

export function mapsUrl({ lat, lon }: { lat: number | null; lon: number | null }): string {
  return `https://www.google.com/maps/dir/?api=1&destination=${lat},${lon}`;
}

function fileName(regional: string, prefix: string, extension: string): string {
  const slug = regional.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "-");
  return `${prefix}-${slug}-${formatDateKey(new Date()).replace(/\//g, "-")}.${extension}`;
}

/** Roteiro completo da sub em A4 paisagem; o endereço abre a rota no Google Maps. */
export async function downloadRoutePdf({ regional, stops, totalMeters }: SubRoute<ExportRecord>, accent: string): Promise<void> {
  const [{ jsPDF }, { default: autoTable }] = await Promise.all([import("jspdf"), import("jspdf-autotable")]);
  const doc = new jsPDF({ orientation: "landscape", unit: "mm", format: "a4" });
  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();

  doc.setFillColor("#172554").rect(0, 0, pageWidth, 20, "F");
  doc.setFillColor(accent).rect(0, 20, pageWidth, 1.5, "F");
  doc.setTextColor("#ffffff").setFont("helvetica", "bold").setFontSize(16).text(`Roteiro ${regional}`, 10, 12.5);
  doc.setFontSize(10).text(
    `${formatDateKey(new Date())}  |  ${stops.length} SACs  |  ${formatDistance(totalMeters)} em linha reta`,
    pageWidth - 10,
    12.5,
    { align: "right" },
  );

  const rows = stops.flatMap((stop, index) => {
    const { record, plan, suggestion } = stop;
    const stage = STAGES[stop.stage];
    const heading = stops[index - 1]?.stage === stop.stage ? [] : [[{
      content: `${stage.label} (${stops.filter((item) => item.stage === stop.stage).length})`,
      colSpan: 6,
      styles: { fillColor: stage.color, textColor: "#ffffff", fontStyle: "bold" as const, fontSize: 10 },
    }]];
    return [
      ...heading,
      [
        { content: `${stop.order}°`, styles: { fontStyle: "bold" as const, fontSize: 12 } },
        `${record.chamado}\n${record.service}`,
        `${record.address}${stop.outsideArea ? "\nConferir endereço: fora da área do lote" : ""}`,
        [
          stop.scheduleBy ? `Agendar até ${formatDateKey(stop.scheduleBy)}` : "",
          `Entrou ${record.syncDate.slice(0, 16) || "sem data"}`,
          stop.deadline ? `Prazo ${formatDateTime(stop.deadline)}` : "",
        ].filter(Boolean).join("\n"),
        plan ? `${plan.nextDate ? formatDateKey(plan.nextDate) : plan.noDateLabel}\n${plan.setor}` : "",
        `${SUGGESTION_LABELS[suggestion.kind]}\n${suggestion.reason}`,
      ],
    ];
  });
  const rowStops = stops.flatMap((stop, index) => (stops[index - 1]?.stage === stop.stage ? [stop] : [null, stop]));

  autoTable(doc, {
    startY: 25,
    margin: { left: 10, right: 10, top: 10, bottom: 12 },
    head: [["Ordem", "Chamado", "Endereço", "Entrada e prazo", "Próxima programação", "Sugestão"]],
    body: rows,
    rowPageBreak: "avoid",
    styles: { font: "helvetica", fontSize: 8.5, cellPadding: 1.8, textColor: "#0f172a", lineColor: "#cbd5e1", lineWidth: 0.15, valign: "middle" },
    headStyles: { fillColor: "#1e293b", textColor: "#ffffff" },
    columnStyles: { 0: { cellWidth: 17 }, 1: { cellWidth: 52 }, 3: { cellWidth: 45 }, 4: { cellWidth: 40 }, 5: { cellWidth: 54 } },
    didDrawCell: ({ section, column, row, cell }) => {
      const stop = section === "body" && column.index === 2 ? rowStops[row.index] : null;
      if (stop) doc.link(cell.x, cell.y, cell.width, cell.height, { url: mapsUrl(stop.record) });
    },
  });

  const pages = doc.getNumberOfPages();
  for (let page = 1; page <= pages; page += 1) {
    doc.setPage(page).setTextColor("#475569").setFont("helvetica", "normal").setFontSize(8);
    doc.text(`${regional}  |  página ${page} de ${pages}`, pageWidth - 10, pageHeight - 5, { align: "right" });
  }
  doc.save(fileName(regional, "roteiro", "pdf"));
}

function wrapText(context: CanvasRenderingContext2D, text: string, width: number): string[] {
  const lines: string[] = [];
  for (const word of text.split(" ")) {
    const candidate = lines.length > 0 ? `${lines[lines.length - 1]} ${word}` : word;
    if (lines.length === 0 || context.measureText(candidate).width > width) lines.push(word);
    else lines[lines.length - 1] = candidate;
  }
  return lines;
}

/** Desenha só as coletas da sub, com a mesma numeração do roteiro. */
function drawColetas(regional: string, stops: Stop[], accent: string, fontFamily: string): HTMLCanvasElement {
  const WIDTH = 1000;
  const SCALE = 2;
  const HEADER = 84;
  const BAND = 40;
  const ADDRESS_X = 230;
  const ADDRESS_WIDTH = 420;
  const canvas = document.createElement("canvas");
  const context = canvas.getContext("2d");
  if (!context) throw new Error("Canvas indisponível");
  const font = (weight: number, size: number) => { context.font = `${weight} ${size}px ${fontFamily}`; };

  font(600, 19);
  const rows = stops.map((stop, index) => {
    const lines = wrapText(context, stop.record.address, ADDRESS_WIDTH);
    return { stop, lines, height: Math.max(58, lines.length * 24 + 18), band: stops[index - 1]?.stage !== stop.stage };
  });
  canvas.width = WIDTH * SCALE;
  canvas.height = (HEADER + rows.reduce((sum, row) => sum + row.height + (row.band ? BAND : 0), 0)) * SCALE;
  context.scale(SCALE, SCALE);
  context.textBaseline = "middle";

  const rect = (color: string, x: number, y: number, width: number, height: number) => {
    context.fillStyle = color;
    context.fillRect(x, y, width, height);
  };
  const text = (value: string, x: number, y: number, color: string) => {
    context.fillStyle = color;
    context.fillText(value, x, y);
  };

  rect("#ffffff", 0, 0, WIDTH, canvas.height / SCALE);
  rect("#172554", 0, 0, WIDTH, HEADER - 6);
  rect(accent, 0, HEADER - 6, WIDTH, 6);
  font(700, 30);
  text(`Coletas ${regional}`, 24, 40, "#ffffff");
  font(600, 20);
  context.textAlign = "right";
  text(`${stops.length} SACs · ${formatDateKey(new Date())}`, WIDTH - 24, 40, "#ffffff");
  context.textAlign = "left";

  let y = HEADER;
  rows.forEach(({ stop, lines, height, band }, index) => {
    const stage = STAGES[stop.stage];
    if (band) {
      rect(stage.color, 0, y, WIDTH, BAND);
      font(700, 20);
      text(`${stage.label} (${stops.filter((item) => item.stage === stop.stage).length})`, 24, y + BAND / 2, "#ffffff");
      y += BAND;
    }
    const middle = y + height / 2;
    rect(index % 2 ? "#f1f5f9" : "#ffffff", 0, y, WIDTH, height);
    rect("#cbd5e1", 0, y + height - 1, WIDTH, 1);
    font(700, 26);
    text(`${stop.order}°`, 24, middle, stage.color);
    font(700, 20);
    text(stop.record.chamado, 100, middle, "#0f172a");
    font(600, 19);
    lines.forEach((line, lineIndex) => text(line, ADDRESS_X, middle + (lineIndex - (lines.length - 1) / 2) * 24, "#0f172a"));
    font(700, 19);
    text(SUGGESTION_LABELS[stop.suggestion.kind], 676, middle, SUGGESTION_COLORS[stop.suggestion.kind]);
    font(600, 19);
    context.textAlign = "right";
    text(
      stop.scheduleBy ? `${stop.stage === "coleta" ? "Agendar até" : "Venceu em"} ${formatDateKey(stop.scheduleBy).slice(0, 5)}` : "Sem data",
      WIDTH - 24,
      middle,
      "#0f172a",
    );
    context.textAlign = "left";
    y += height;
  });
  return canvas;
}

/** Copia a imagem das coletas; se o navegador não deixar, baixa o PNG. */
export async function copyColetasImage(
  { regional, stops }: SubRoute<ExportRecord>,
  accent: string,
  fontFamily: string,
): Promise<"copied" | "downloaded"> {
  const coletas = stops.filter(({ stage }) => stage === "coleta" || stage === "coleta-vencida");
  const canvas = drawColetas(regional, coletas, accent, fontFamily);
  const blob = new Promise<Blob>((resolve, reject) => {
    canvas.toBlob((result) => (result ? resolve(result) : reject(new Error("Falha ao gerar a imagem"))), "image/png");
  });
  try {
    // A promessa vai direto no ClipboardItem para não perder a permissão do clique.
    await navigator.clipboard.write([new ClipboardItem({ "image/png": blob })]);
    return "copied";
  } catch {
    const url = URL.createObjectURL(await blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = fileName(regional, "coletas", "png");
    link.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 10_000);
    return "downloaded";
  }
}
