import { describe, expect, it } from "vitest";
import { alvoComFerias, diasFeriasNoPeriodo, diasInclusivos } from "./ferias";
import { indicadorPorId } from "./indicadores";

describe("ferias", () => {
  it("calcula dias inclusivos entre datas YYYY-MM-DD", () => {
    expect(diasInclusivos("2026-11-01", "2026-11-30")).toBe(30);
    expect(diasInclusivos("2026-11-15", "2026-11-15")).toBe(1);
    expect(diasInclusivos("2026-11-20", "2026-11-10")).toBe(0);
  });

  it("recorta férias que atravessam mais de um Período e une sobreposições", () => {
    const registros = [
      { dataInicio: "2026-10-20", dataFim: "2026-11-10" }, // 10 dias em novembro
      { dataInicio: "2026-11-08", dataFim: "2026-11-15" }, // sobrepõe 08..10, acrescenta 11..15 (5 dias)
    ];
    expect(diasFeriasNoPeriodo(registros, "2026-10-01", "2026-10-31")).toBe(12);
    expect(diasFeriasNoPeriodo(registros, "2026-11-01", "2026-11-30")).toBe(15);
    expect(diasFeriasNoPeriodo(registros, "2026-12-01", "2026-12-31")).toBe(0);
  });

  it("reduz o Alvo proporcionalmente aos dias trabalhados", () => {
    const venda = indicadorPorId("venda-liquida");
    expect(alvoComFerias(300000, venda, 15, 30)).toBe(150000);
    expect(alvoComFerias(300000, venda, 0, 30)).toBe(300000);
    expect(alvoComFerias(300000, venda, 30, 30)).toBe(0);

    const qtd = indicadorPorId("pre-vencidos");
    expect(alvoComFerias(10, qtd, 10, 30)).toBe(7); // 10 * 20 / 30 = 6.666 -> 7
  });
});
