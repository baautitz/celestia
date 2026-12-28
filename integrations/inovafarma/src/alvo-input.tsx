import { useEffect, useState } from "react";
import { Input } from "@platform/ui/components/input";
import { MoneyInput } from "@platform/ui/components/money-input";
import { nomeDoAlvo, type Indicador } from "./indicadores";

/** Rótulo do valor do Participante: valor inicial na Meta de Avaliações, Limite quando menor é melhor, Alvo nas demais. */
export const rotuloAlvo = (indicador: Pick<Indicador, "id" | "unidade" | "direcao">): string =>
  indicador.id === "avaliacoes" ? "Valor inicial (em R$)" : `${nomeDoAlvo(indicador)} (${indicador.unidade === "percentual" ? "em %" : indicador.unidade === "reais" ? "em R$" : "quantidade"})`;

const numero = (texto: string, aceitaZero = false): number | null => {
  const n = Number(texto.trim().replace(/\./g, "").replace(",", "."));
  return texto.trim() && Number.isFinite(n) && (n > 0 || (aceitaZero && n === 0)) ? n : null;
};

/** Campo do Alvo na unidade do Indicador (R$ em centavos, como a API). null: em branco. */
export function AlvoInput({
  indicador,
  valor,
  onChange,
  label,
  autoFocus,
}: {
  indicador: Indicador;
  valor: number | null;
  onChange: (alvo: number | null) => void;
  label: string;
  autoFocus?: boolean;
}) {
  const [texto, setTexto] = useState(valor === null ? "" : String(valor).replace(".", ","));
  // O valor mudou por fora (p.ex. desligar o Participa desfaz a edição): o texto acompanha, sem atrapalhar a digitação.
  useEffect(() => {
    setTexto((t) => (numero(t, indicador.aceitaZero) === valor ? t : valor === null ? "" : String(valor).replace(".", ",")));
  }, [valor, indicador.aceitaZero]);
  if (indicador.unidade === "reais")
    return (
      <MoneyInput autoFocus={autoFocus} value={valor === null ? null : valor / 100} onValueChange={(v) => onChange(v > 0 ? Math.round(v * 100) : null)} aria-label={label} />
    );
  return (
    <Input
      autoFocus={autoFocus}
      inputMode="decimal"
      value={texto}
      aria-label={label}
      onChange={(e) => {
        setTexto(e.target.value);
        onChange(numero(e.target.value, indicador.aceitaZero));
      }}
    />
  );
}
