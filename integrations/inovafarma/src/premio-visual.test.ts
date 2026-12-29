import { describe, expect, it } from "vitest";
import { blocosDoPremio } from "./premio-visual";

describe("Prêmio em blocos", () => {
  it("mostra um bloco por Faixa, da menor para a maior, com o que cada uma paga em R$", () => {
    const regra = { tipo: "faixasPercentuais", valorCentavos: 10000, faixas: [{ atingimento: 100, percentual: 100 }, { atingimento: 60, percentual: 50 }] } as const;
    const tipo = { indicador: "venda-liquida", lista: null, regra: { ...regra, faixas: [...regra.faixas] } } as const;
    expect(blocosDoPremio({ ...tipo, alvoPadrao: null })).toEqual({ blocos: [{ ponto: "60%", paga: "R$ 50,00" }, { ponto: "100%", paga: "R$ 100,00" }], notas: ["por % Atingido"] });
    // Com Alvo padrão, na unidade do Indicador.
    expect(blocosDoPremio({ ...tipo, alvoPadrao: 100000 }).blocos.map((b) => b.ponto)).toEqual(["R$ 600,00", "R$ 1.000,00"]);
  });

  it("diz até onde vale quando menor é melhor, inclusive com limite zero, e resume o Saldo", () => {
    expect(blocosDoPremio({ indicador: "pontualidade", lista: null, regra: { tipo: "fixo", valorCentavos: 10000 }, alvoPadrao: 0 }).blocos).toEqual([{ ponto: "até 0", paga: "R$ 100,00" }]);
    expect(blocosDoPremio({ indicador: "avaliacoes", lista: null, regra: { tipo: "saldo" }, alvoPadrao: 5000 }).blocos).toEqual([{ paga: "Saldo de R$ 50,00" }]);
  });
});
