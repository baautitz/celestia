import type { Indicador } from "./indicadores.js";

const MS_POR_DIA = 86_400_000;

/** Converte `YYYY-MM-DD` em número de dias UTC desde a época Unix, sem depender do fuso horário local. */
function diaUtc(iso: string): number {
  const [ano, mes, dia] = iso.slice(0, 10).split("-").map(Number);
  return Math.floor(Date.UTC(ano, mes - 1, dia) / MS_POR_DIA);
}

/** Quantos dias inclusivos tem o intervalo `[inicio, fim]`; zero se `fim < inicio`. */
export function diasInclusivos(inicio: string, fim: string): number {
  const diff = diaUtc(fim) - diaUtc(inicio);
  return diff >= 0 ? diff + 1 : 0;
}

/**
 * Total de dias únicos de férias que caem dentro do Período `[periodoInicio, periodoFim]` (inclusivo).
 * Intervalos sobrepostos do mesmo Colaborador são unidos para não contar o mesmo dia duas vezes.
 */
export function diasFeriasNoPeriodo(
  registros: readonly { dataInicio: string; dataFim: string }[],
  periodoInicio: string,
  periodoFim: string,
): number {
  const pIni = diaUtc(periodoInicio);
  const pFim = diaUtc(periodoFim);
  if (pFim < pIni || registros.length === 0) return 0;

  const intervalos: [number, number][] = [];
  for (const r of registros) {
    const ini = Math.max(diaUtc(r.dataInicio), pIni);
    const fim = Math.min(diaUtc(r.dataFim), pFim);
    if (fim >= ini) intervalos.push([ini, fim]);
  }
  if (intervalos.length === 0) return 0;

  intervalos.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const primeiro = intervalos[0];
  if (!primeiro) return 0;
  let total = 0;
  let [atualIni, atualFim] = primeiro;
  for (const [ini, fim] of intervalos.slice(1)) {
    if (ini <= atualFim + 1) {
      atualFim = Math.max(atualFim, fim);
    } else {
      total += atualFim - atualIni + 1;
      atualIni = ini;
      atualFim = fim;
    }
  }
  return total + (atualFim - atualIni + 1);
}

/**
 * Reduz o Alvo proporcionalmente aos dias trabalhados no Período: `alvo * (diasPeriodo - diasFerias) / diasPeriodo`.
 * Arredonda para inteiro quando a unidade é `quantidade` ou `reais` (em centavos); só chega a zero com Férias o Período todo.
 */
export function alvoComFerias(alvo: number, indicador: Pick<Indicador, "unidade">, diasFerias: number, diasPeriodo: number): number {
  if (alvo <= 0 || diasFerias <= 0 || diasPeriodo <= 0) return alvo;
  if (diasFerias >= diasPeriodo) return 0;
  const bruto = (alvo * (diasPeriodo - diasFerias)) / diasPeriodo;
  return indicador.unidade === "percentual" ? Math.round(bruto * 100) / 100 : Math.max(1, Math.round(bruto));
}
