import { type RefObject, useEffect, useState } from "react";
import { Tooltip, TooltipContent } from "../components/tooltip";

/** Marca a raiz de cada tabela: a de fora ignora o que acontece nas tabelas das linhas expandidas. */
export const TABLE_ROOT_ATTRIBUTE = "data-table-root";
const REST_MS = 500;
/** O que já tem tooltip próprio, campo ou outra tabela dentro não ganha o texto inteiro da célula. */
const SKIP = `[${TABLE_ROOT_ATTRIBUTE}], input, textarea, select, [data-slot="tooltip-trigger"], [data-own-tooltip]`;

/** Cortado de verdade: escondido pela largura e não por ser texto só para leitores de tela (1px). */
const isClipped = (el: HTMLElement) => el.clientWidth > 4 && el.scrollWidth > el.clientWidth && getComputedStyle(el).overflowX !== "visible";

/** O texto que a largura da célula cortou; `null` se ela mostra tudo. */
function clippedText(cell: HTMLElement): string | null {
  if (cell.matches(SKIP) || cell.querySelector(SKIP)) return null;
  const el = [cell, ...cell.querySelectorAll<HTMLElement>("*")].reverse().find(isClipped);
  return el?.textContent?.trim() || null;
}

/** Tooltip do app com o texto inteiro da célula (ou cabeçalho) cortada, quando o mouse para em cima dela. */
export function ClippedTextTooltip({ rootRef }: { rootRef: RefObject<HTMLElement | null> }) {
  const [shown, setShown] = useState<{ anchor: HTMLElement; text: string } | null>(null);
  useEffect(() => {
    const root = rootRef.current;
    if (!root) return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let current: HTMLElement | null = null;
    const hide = () => {
      clearTimeout(timer);
      current = null;
      setShown(null);
    };
    const over = (e: MouseEvent) => {
      const cell = (e.target as Element).closest<HTMLElement>("td, th");
      if (cell === current) return;
      hide();
      if (!cell || cell.closest(`[${TABLE_ROOT_ATTRIBUTE}]`) !== root) return;
      current = cell;
      // Mede só com o mouse parado: durante a rolagem, medir cada célula que passa sob ele travaria a tela.
      timer = setTimeout(() => {
        const text = cell.isConnected ? clippedText(cell) : null;
        if (text) setShown({ anchor: cell, text });
      }, REST_MS);
    };
    root.addEventListener("mouseover", over);
    root.addEventListener("mouseleave", hide);
    root.addEventListener("pointerdown", hide);
    root.addEventListener("keydown", hide);
    window.addEventListener("scroll", hide, { capture: true, passive: true });
    return () => {
      clearTimeout(timer);
      root.removeEventListener("mouseover", over);
      root.removeEventListener("mouseleave", hide);
      root.removeEventListener("pointerdown", hide);
      root.removeEventListener("keydown", hide);
      window.removeEventListener("scroll", hide, { capture: true });
    };
  }, [rootRef]);
  if (!shown) return null;
  return (
    <Tooltip open onOpenChange={(open) => !open && setShown(null)}>
      <TooltipContent anchor={shown.anchor} className="wrap-anywhere">
        {shown.text}
      </TooltipContent>
    </Tooltip>
  );
}
