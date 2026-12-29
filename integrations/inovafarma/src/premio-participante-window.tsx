import { useState, type ReactNode } from "react";
import { Button } from "@platform/ui/components/button";
import { Input } from "@platform/ui/components/input";
import { Label } from "@platform/ui/components/label";
import { Grid, Stack, Text } from "@platform/ui/components/layout";
import { MoneyInput } from "@platform/ui/components/money-input";
import { useUi } from "@platform/ui/imperative/provider";
import { WindowActions, WindowCancelButton, useWindow } from "@platform/ui/imperative/use-window";
import { apiFetch } from "@platform/ui/lib/api";
import { AlvoInput } from "./alvo-input";
import { premioProprio, regraDoParticipante } from "./apuracao";
import { formatarValor, porcentagem, reais, type Indicador } from "./indicadores";
import type { ParticipanteMeta } from "./metas-store";
import { faixasPorValor, indicadorDoTipo, nomeFaixaPorValor, problemaNasFaixas, type RegraPremio, type TipoMeta } from "./tipos-meta";
import { API } from "./inovafarma-api";

/** Onde cada Faixa começa (ex.: "50", "até 1", "100%") e o que paga; vazio nas outras regras. */
export function resumoFaixas(regra: RegraPremio, indicador: Indicador): { ponto: string; paga: string }[] {
  if (regra.tipo !== "faixas" && regra.tipo !== "faixasPercentuais") return [];
  const ponto = (v: number) => (faixasPorValor(regra) ? `${indicador.direcao === "menor" ? "até " : ""}${formatarValor(indicador, v)}` : porcentagem(v));
  return regra.tipo === "faixas"
    ? regra.faixas.map((f) => ({ ponto: ponto(f.atingimento), paga: reais(f.valorCentavos) }))
    : regra.faixas.map((f) => ({ ponto: ponto(f.atingimento), paga: reais(Math.round((regra.valorCentavos * f.percentual) / 100)) }));
}

/** O Prêmio em poucas palavras, para a coluna dos Participantes. */
export function resumoPremio(regra: RegraPremio, indicador: Indicador): string {
  switch (regra.tipo) {
    case "fixo":
      return reais(regra.valorCentavos);
    case "proporcional":
      return `${reais(regra.valorCentavos)} a 100%`;
    case "faixas":
    case "faixasPercentuais":
      return resumoFaixas(regra, indicador).map((f) => `${f.ponto}: ${f.paga}`).join(" · ");
    case "percentual":
      return porcentagem(regra.percentual);
    case "descritivo":
      return regra.descricao;
    case "saldo":
      return "Saldo";
  }
}

/** O máximo que o Prêmio paga, para a impressão resumida; o Proporcional sem teto e o Percentual não têm máximo. */
export function maximoPremio(regra: RegraPremio): string {
  switch (regra.tipo) {
    case "fixo":
      return reais(regra.valorCentavos);
    case "proporcional":
      return regra.teto === null ? `${reais(regra.valorCentavos)} a 100%` : reais(Math.round((regra.valorCentavos * Math.max(regra.teto, 100)) / 100));
    case "faixas":
      return reais(Math.max(...regra.faixas.map((f) => f.valorCentavos)));
    case "faixasPercentuais":
      return reais(Math.round((regra.valorCentavos * Math.max(...regra.faixas.map((f) => f.percentual))) / 100));
    case "percentual":
      return porcentagem(regra.percentual);
    case "descritivo":
      return regra.descricao;
    case "saldo":
      return "Saldo";
  }
}

interface MetaDoPremio {
  id: string;
  version: number;
  tipo: TipoMeta;
}

/**
 * Prêmio de um Participante: edita os valores da regra do Tipo de Meta (o tipo de regra não muda).
 * Resolve com a Meta gravada.
 */
export function PremioParticipanteWindow<M extends MetaDoPremio>({ meta, participante }: { meta: M; participante: ParticipanteMeta }) {
  const { resolve } = useWindow<M>();
  const { feedback } = useUi();
  const proprio = premioProprio(meta.tipo.regra, participante) !== null;
  const indicador = indicadorDoTipo(meta.tipo);
  const [regra, setRegra] = useState<RegraPremio>(() => regraDoParticipante(meta.tipo.regra, participante));
  const [percentual, setPercentual] = useState(regra.tipo === "percentual" ? String(regra.percentual).replace(".", ",") : "");
  const [percentuaisFaixas, setPercentuaisFaixas] = useState(regra.tipo === "faixasPercentuais" ? regra.faixas.map((f) => String(f.percentual).replace(".", ",")) : []);
  const porValor = faixasPorValor(regra);
  const problema = problemaNasFaixas(indicador, regra);
  /** Com Faixas pelo valor do Indicador, o Participante também pode ter os próprios pontos; em branco (-1) não salva. */
  const mudarPonto = (i: number, ponto: number | null) => {
    const novo = <F extends { atingimento: number }>(f: F, j: number): F => (j === i ? { ...f, atingimento: ponto ?? -1 } : f);
    if (regra.tipo === "faixas") setRegra({ ...regra, faixas: regra.faixas.map(novo) });
    if (regra.tipo === "faixasPercentuais") setRegra({ ...regra, faixas: regra.faixas.map(novo) });
  };
  /** A Faixa numa linha: onde começa à esquerda e o que paga à direita. */
  const faixaCampo = (i: number, ponto: number, rotuloPaga: string, paga: ReactNode) => (
    <Grid key={i} columns={2} gap="field">
      <Stack gap="field">
        <Label>{`Faixa ${i + 1}: ${indicador.direcao === "menor" && porValor ? "até" : "a partir de"}`}</Label>
        {porValor ? (
          <AlvoInput indicador={indicador} valor={ponto < 0 ? null : ponto} onChange={(v) => mudarPonto(i, v)} label={`${nomeFaixaPorValor(indicador)} da Faixa ${i + 1}`} />
        ) : (
          <Input readOnly tabIndex={-1} value={`${porcentagem(ponto)} atingido`} aria-label={`% Atingido da Faixa ${i + 1}`} />
        )}
      </Stack>
      <Stack gap="field">
        <Label>{rotuloPaga}</Label>
        {paga}
      </Stack>
    </Grid>
  );
  const [enviando, setEnviando] = useState(false);

  const gravar = async (premio: RegraPremio | null) => {
    setEnviando(true);
    try {
      resolve(
        await apiFetch<M>(`${API}/metas/${meta.id}/participantes/${participante.codigoColaborador}/premio`, {
          method: "PUT",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ version: meta.version, premio }),
        }),
      );
    } catch (err: unknown) {
      feedback.notifyError(err instanceof Error ? err : new Error("Erro ao alterar o Prêmio."));
    } finally {
      setEnviando(false);
    }
  };

  const centavos = (reais: number) => Math.round(reais * 100);
  return (
    <>
      <Stack gap="section">
        {(regra.tipo === "fixo" || regra.tipo === "proporcional" || regra.tipo === "faixasPercentuais") && (
          <Stack gap="field">
            <Label>{regra.tipo === "fixo" ? "Prêmio se atingir" : porValor ? "Prêmio cheio" : "Prêmio a 100% atingido"}</Label>
            <MoneyInput autoFocus value={regra.valorCentavos / 100} onValueChange={(v) => setRegra({ ...regra, valorCentavos: centavos(v) })} aria-label="Valor do Prêmio" />
          </Stack>
        )}
        {regra.tipo === "faixas" &&
          regra.faixas.map((f, i) =>
            faixaCampo(
              i,
              f.atingimento,
              "Prêmio",
              <MoneyInput
                value={f.valorCentavos / 100}
                onValueChange={(v) => setRegra({ ...regra, faixas: regra.faixas.map((x, j) => (j === i ? { ...x, valorCentavos: centavos(v) } : x)) })}
                aria-label={`Prêmio da Faixa ${i + 1}`}
              />,
            ),
          )}
        {regra.tipo === "faixasPercentuais" &&
          regra.faixas.map((f, i) =>
            faixaCampo(
              i,
              f.atingimento,
              "% do Prêmio",
              <Input
                inputMode="decimal"
                value={percentuaisFaixas[i] ?? ""}
                aria-label={`% do Prêmio da Faixa ${i + 1}`}
                onChange={(e) => {
                  setPercentuaisFaixas((atuais) => atuais.map((x, j) => (j === i ? e.target.value : x)));
                  const n = Number(e.target.value.replace(",", "."));
                  if (Number.isFinite(n) && n > 0) setRegra({ ...regra, faixas: regra.faixas.map((x, j) => (j === i ? { ...x, percentual: n } : x)) });
                }}
              />,
            ),
          )}
        {regra.tipo === "percentual" && (
          <Stack gap="field">
            <Label>Percentual (%)</Label>
            <Input
              autoFocus
              inputMode="decimal"
              value={percentual}
              aria-label="Percentual (%)"
              onChange={(e) => {
                setPercentual(e.target.value);
                const n = Number(e.target.value.replace(",", "."));
                if (Number.isFinite(n) && n > 0) setRegra({ ...regra, percentual: n });
              }}
            />
          </Stack>
        )}
        {regra.tipo === "descritivo" && (
          <Stack gap="field">
            <Label>Descrição do Prêmio</Label>
            <Input
              autoFocus
              maxLength={120}
              value={regra.descricao}
              placeholder="Ex.: Folga no sábado"
              aria-label="Descrição do Prêmio"
              onChange={(e) => setRegra({ ...regra, descricao: e.target.value })}
            />
          </Stack>
        )}
        {problema && (
          <Text variant="small" tone="destructive" role="alert">
            {problema}
          </Text>
        )}
      </Stack>
      <WindowActions>
        {proprio && (
          <Button type="button" variant="outline" disabled={enviando} onClick={() => void gravar(null)}>
            Usar o do Tipo de Meta
          </Button>
        )}
        <WindowCancelButton />
        <Button type="button" disabled={enviando || problema !== null || (regra.tipo === "descritivo" && regra.descricao.trim().length === 0)} onClick={() => void gravar(regra.tipo === "descritivo" ? { ...regra, descricao: regra.descricao.trim() } : regra)}>
          Salvar
        </Button>
      </WindowActions>
    </>
  );
}
