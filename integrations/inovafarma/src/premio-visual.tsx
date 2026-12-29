import { ArrowRight } from "lucide-react";
import { Badge } from "@platform/ui/components/badge";
import { Stack, Text } from "@platform/ui/components/layout";
import { formatarValor, indicadorPorId, porcentagem, reais, valorNoAtingimento } from "./indicadores";
import { faixasPorValor, indicadorDoTipo, temLista, type TipoMeta } from "./tipos-meta";

type TipoDoPremio = Pick<TipoMeta, "indicador" | "regra" | "alvoPadrao" | "lista">;

/** O Prêmio em blocos curtos: onde começa e o que paga (`ponto` ausente quando não há), e o que não cabe num bloco em `notas`. */
export function blocosDoPremio(t: TipoDoPremio): { blocos: { ponto?: string; paga: string }[]; notas: string[] } {
  const indicador = indicadorDoTipo(t);
  const { regra: r, alvoPadrao: alvo } = t;
  const naUnidade = (v: number) => `${indicador.direcao === "menor" ? "até " : ""}${formatarValor(indicador, v)}`;
  /** Com Alvo, o ponto na unidade do Indicador; sem ele, em % Atingido. */
  const noAtingimento = (pct: number) => (alvo === null ? porcentagem(pct) : naUnidade(valorNoAtingimento(indicador, alvo, pct)));
  const aoAtingir = alvo === null ? "Atingir" : noAtingimento(100);
  switch (r.tipo) {
    case "fixo":
      return { blocos: [{ ponto: aoAtingir, paga: reais(r.valorCentavos) }], notas: [] };
    case "faixas":
    case "faixasPercentuais": {
      const porValor = faixasPorValor(r);
      const faixas = r.tipo === "faixas" ? r.faixas.map((f) => ({ inicio: f.atingimento, centavos: f.valorCentavos })) : r.faixas.map((f) => ({ inicio: f.atingimento, centavos: Math.round((r.valorCentavos * f.percentual) / 100) }));
      return {
        blocos: faixas.sort((a, b) => a.inicio - b.inicio).map((f) => ({ ponto: porValor ? naUnidade(f.inicio) : noAtingimento(f.inicio), paga: reais(f.centavos) })),
        notas: !porValor && alvo === null ? ["por % Atingido"] : [],
      };
    }
    case "proporcional":
      return {
        blocos: [{ ponto: noAtingimento(100), paga: reais(r.valorCentavos) }],
        notas: [
          "proporcional",
          ...(r.gatilho === null ? [] : [`mínimo ${noAtingimento(r.gatilho)}`]),
          ...(r.teto === null ? [] : [`máximo ${reais(Math.round((r.valorCentavos * r.teto) / 100))}`]),
        ],
      };
    case "percentual":
      return { blocos: [{ paga: `${porcentagem(r.percentual)} · ${temLista(r.indicadorBase) ? "Lista de Produtos" : indicadorPorId(r.indicadorBase).nome}` }], notas: r.soSeAtingir ? ["se atingir"] : [] };
    case "descritivo":
      return { blocos: [{ ponto: aoAtingir, paga: r.descricao }], notas: [] };
    case "saldo":
      return { blocos: [{ paga: alvo === null ? "Saldo" : `Saldo de ${reais(alvo)}` }], notas: [] };
  }
}

/** Prêmio de um Tipo de Meta nas listas: um bloco por Faixa, em vez de uma frase. */
export function PremioVisual({ tipo }: { tipo: TipoDoPremio }) {
  const { blocos, notas } = blocosDoPremio(tipo);
  return (
    <Stack direction="row" gap="tight" align="center" wrap>
      {blocos.map((b) => (
        <Badge key={`${b.ponto}|${b.paga}`} variant="outline">
          {b.ponto && (
            <>
              {b.ponto}
              <ArrowRight aria-label="paga" />
            </>
          )}
          <Text weight="semibold">{b.paga}</Text>
        </Badge>
      ))}
      {notas.length > 0 && (
        <Text variant="caption" tone="muted">
          {notas.join(" · ")}
        </Text>
      )}
    </Stack>
  );
}
