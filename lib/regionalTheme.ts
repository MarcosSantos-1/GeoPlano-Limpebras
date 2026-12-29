export type RegionalTheme = {
  accent: string;
  bg: string;
  text: string;
  ring: string;
};

const DEFAULT_REGIONAL_THEME: RegionalTheme = {
  accent: "#64748b",
  bg: "#f8fafc",
  text: "#334155",
  ring: "#cbd5e1",
};

const REGIONAL_THEMES: Array<{ matches: string[]; theme: RegionalTheme }> = [
  {
    matches: ["casa verde", "cachoeirinha"],
    theme: {
      accent: "#84cc16",
      bg: "#f7fee7",
      text: "#365314",
      ring: "#bef264",
    },
  },
  {
    matches: ["jacana", "tremembe"],
    theme: {
      accent: "#1d4ed8",
      bg: "#eff6ff",
      text: "#1e3a8a",
      ring: "#93c5fd",
    },
  },
  {
    matches: ["jacana", "tucuruvi"],
    theme: {
      accent: "#1d4ed8",
      bg: "#eff6ff",
      text: "#1e3a8a",
      ring: "#93c5fd",
    },
  },
  {
    matches: ["vila maria", "vila guilherme"],
    theme: {
      accent: "#06b6d4",
      bg: "#ecfeff",
      text: "#155e75",
      ring: "#67e8f9",
    },
  },
  {
    matches: ["santana", "tucuruvi"],
    theme: {
      accent: "#eab308",
      bg: "#fefce8",
      text: "#713f12",
      ring: "#fde047",
    },
  },
];

export function normalizeText(value: unknown): string {
  return String(value ?? "").replace(/\s+/g, " ").trim();
}

export function normalizeKey(value: string): string {
  return normalizeText(value)
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLocaleLowerCase("pt-BR");
}

export function getRegionalTheme(regional: string): RegionalTheme {
  const key = normalizeKey(regional);
  return REGIONAL_THEMES.find(({ matches }) => matches.every((match) => key.includes(match)))?.theme ?? DEFAULT_REGIONAL_THEME;
}

export function getRegionalInitials(regional: string): string {
  const key = normalizeKey(regional);
  if (key.includes("casa verde") || key.includes("cachoeirinha")) return "CV";
  if (key.includes("jacana") || key.includes("tremembe")) return "JT";
  if (key.includes("vila maria") || key.includes("vila guilherme")) return "MG";
  if (key.includes("santana") || key.includes("tucuruvi")) return "ST";
  return regional.split(/\s+/).map((part) => part[0]).join("").slice(0, 3).toLocaleUpperCase("pt-BR") || "-";
}

/** Faixa em cor cheia da sub, com texto legível sobre ela. */
export function getRegionalSolid(regional: string): { background: string; color: string } {
  const { accent } = getRegionalTheme(regional);
  const darkInk: Record<string, string> = { "#84cc16": "#1a2e05", "#06b6d4": "#083344", "#eab308": "#422006" };
  return {
    background: `linear-gradient(100deg, ${accent}, color-mix(in srgb, ${accent} 84%, black))`,
    color: darkInk[accent] ?? "#ffffff",
  };
}
