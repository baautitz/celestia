import { describe, expect, it } from "vitest";
import { indicadorPorId } from "./indicadores";
import { projetar } from "./projecao";
import { defined } from "./test/defined";

const periodo = { startDate: "2026-10-01", endDate: "2026-10-30", status: "open" as const };

describe("Projeção", () => {
  it("Indicador que acumula segue o ritmo diário e diz quanto precisa por dia", () => {
    // 10 de 30 dias, R$ 1.000,00 vendidos: no ritmo, R$ 3.000,00; faltam R$ 3.000,00 em 20 dias.
    const p = defined(projetar(indicadorPorId("venda-liquida"), 100_000, 400_000, periodo, "2026-10-10"), "the projection");
    expect(p.valor).toBe(300_000);
    expect(p.atinge).toBe(false);
    expect(p.dica).toContain("R$ 150,00 por dia nos 20 dias restantes");
  });

  it("não projeta onde só repetiria o Realizado: Indicador que não acumula e Período que já terminou", () => {
    for (const id of ["cmv", "ticket-medio", "vendas-cadastro-percent", "avaliacoes", "pontualidade"] as const)
      expect(projetar(indicadorPorId(id), 1, 2, periodo, "2026-10-10")).toBeNull();
    const vendas = indicadorPorId("venda-liquida");
    expect(projetar(vendas, 100_000, 50_000, { ...periodo, status: "closed" }, "2026-10-10")).toBeNull();
    expect(projetar(vendas, 100_000, 50_000, periodo, "2026-11-05")).toBeNull();
  });

  it("Indicador de quantidade arredonda a projeção para inteiro", () => {
    // 7 de 30 dias, 100 un.: no ritmo, 428.57 -> 429 un.
    const p = defined(projetar(indicadorPorId("vendas-cadastro-qtd"), 100, 500, periodo, "2026-10-07"), "the projection");
    expect(p.valor).toBe(429);
  });
});
