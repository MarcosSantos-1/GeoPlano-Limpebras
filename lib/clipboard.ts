/** Copia texto; usa execCommand quando a Clipboard API falta (http fora do localhost) ou é negada. */
export async function copyToClipboard(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    const focused = document.activeElement as HTMLElement | null;
    const area = document.createElement("textarea");
    area.value = text;
    area.readOnly = true;
    area.style.position = "fixed";
    area.style.opacity = "0";
    // Com um modal aberto, o resto da página fica inerte e não aceita seleção.
    (document.querySelector("dialog[open]") ?? document.body).appendChild(area);
    area.select();
    const copied = document.execCommand("copy");
    area.remove();
    focused?.focus({ preventScroll: true });
    return copied;
  }
}
