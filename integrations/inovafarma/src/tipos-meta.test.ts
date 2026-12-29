import { describe, expect, it } from "vitest";
import { indicadorPorId } from "./indicadores";
import { ajustesFeriasPermitidos, descreverPremio, problemaDoTipo, regrasDoIndicador, type DadosTipoMeta } from "./tipos-meta";

const tipo = (dados: Partial<DadosTipoMeta>): DadosTipoMeta => ({
  nome: "CMV",
  indicador: "cmv",
  exibicao: "atingida",
  mostrarPremio: true,
  semAlvo: false,
  regra: { tipo: "fixo", valorCentavos: 10000 },
  alvoPadrao: null,
  lista: null,
  ativo: true,
  ...dados,
});

describe("prévia do Prêmio", () => {
  it("mostra as Faixas de um Indicador em que menor é melhor na unidade do Indicador", () => {
    const cmv = tipo({ alvoPadrao: 30, regra: { tipo: "faixas", faixas: [{ atingimento: 111.12, valorCentavos: 15000 }, { atingimento: 100, valorCentavos: 10000 }] } });
    expect(descreverPremio(cmv)).toBe("CMV % até 30% paga R$ 100,00 · até 27% paga R$ 150,00");
  });

  it("sem Alvo padrão, mostra as Faixas em % Atingido", () => {
    const ticket = tipo({ indicador: "ticket-medio", regra: { tipo: "faixas", faixas: [{ atingimento: 80, valorCentavos: 5000 }, { atingimento: 100, valorCentavos: 10000 }] } });
    expect(descreverPremio(ticket)).toBe("80% atingido paga R$ 50,00 · 100% atingido paga R$ 100,00");
  });

  it("mostra o Fixo de um Indicador em que maior é melhor a partir do Alvo padrão", () => {
    expect(descreverPremio(tipo({ indicador: "ticket-medio", alvoPadrao: 5000 }))).toBe("Ticket Médio a partir de R$ 50,00 paga R$ 100,00");
  });

  it("mostra o Proporcional com Gatilho e Teto", () => {
    const foco = tipo({ indicador: "vendas-cadastro-qtd", alvoPadrao: 200, regra: { tipo: "proporcional", valorCentavos: 10000, gatilho: 80, teto: 120 } });
    expect(descreverPremio(foco)).toBe("Qtd. de Vendas com Cadastro: R$ 100,00 ao chegar a 200, proporcional ao % Atingido · nada abaixo de 160 · no máximo R$ 120,00 a partir de 240");
  });

  it("mostra o Percentual de outro Indicador e se só paga ao atingir", () => {
    const percentual = tipo({ indicador: "vendas-cadastro-qtd", regra: { tipo: "percentual", percentual: 2.5, indicadorBase: "venda-liquida", soSeAtingir: true } });
    expect(descreverPremio(percentual)).toBe("Paga 2,5% do Venda Líquida, se atingir o Alvo");
  });

  it("mostra o Saldo da Meta de Avaliações com o valor inicial", () => {
    expect(descreverPremio(tipo({ indicador: "avaliacoes", regra: { tipo: "saldo" }, alvoPadrao: 20000 }))).toBe(
      "Começa com R$ 200,00, desconta as Avaliações do Período e paga o Saldo",
    );
  });
});

describe("opções que fazem sentido para o Indicador", () => {
  const pontual = (dados: Partial<DadosTipoMeta>) => tipo({ indicador: "pontualidade", ...dados });

  it("Pontualidade aceita Limite zero; os demais, não; e quantidade é um número inteiro", () => {
    expect(problemaDoTipo(pontual({ alvoPadrao: 0 }))).toBeNull();
    expect(problemaDoTipo(tipo({ alvoPadrao: 0 }))).toMatch(/maior que zero/);
    expect(problemaDoTipo(pontual({ alvoPadrao: 2.5 }))).toMatch(/inteiro/);
    expect(problemaDoTipo(tipo({ alvoPadrao: 130 }))).toMatch(/100%/);
  });

  it("Faixas pelo valor do Indicador não têm Alvo padrão, e são as únicas na Pontualidade", () => {
    const faixas = [{ atingimento: 1, valorCentavos: 5000 }, { atingimento: 0, valorCentavos: 10000 }];
    const ocorrencias = pontual({ regra: { tipo: "faixas", por: "valor", faixas } });
    expect(problemaDoTipo(ocorrencias)).toBeNull();
    expect(descreverPremio(ocorrencias)).toBe("Pontualidade (Ocorrências) até 0 paga R$ 100,00 · até 1 paga R$ 50,00");
    expect(problemaDoTipo({ ...ocorrencias, alvoPadrao: 1 })).toMatch(/não há Alvo padrão/);
    expect(problemaDoTipo(pontual({ regra: { tipo: "faixas", faixas: [{ atingimento: 100, valorCentavos: 5000 }] } }))).toMatch(/Ocorrências/);
    expect(problemaDoTipo(tipo({ indicador: "pre-vencidos", regra: { tipo: "faixas", por: "valor", faixas } }))).toMatch(/maior que zero/);
  });

  it("Meta em unidades não paga Percentual do valor vendido, mas um Tipo antigo assim ainda pode ser desativado", () => {
    const antigo = tipo({ indicador: "vendas-cadastro-qtd", regra: { tipo: "percentual", percentual: 1, indicadorBase: "venda-liquida", soSeAtingir: true } });
    expect(problemaDoTipo(antigo)).toMatch(/não se aplica/);
    expect(problemaDoTipo({ ...antigo, ativo: false })).toBeNull();
    expect(regrasDoIndicador(indicadorPorId("venda-liquida"), false)).toContain("percentual");
    expect(regrasDoIndicador(indicadorPorId("pontualidade"), false)).toEqual(["fixo", "faixas", "faixasPercentuais", "descritivo"]);
  });

  it("em Férias, o Alvo só diminui onde o Realizado acumula, e o Prêmio não diminui no Percentual nem no Descritivo", () => {
    expect(ajustesFeriasPermitidos(indicadorPorId("venda-liquida"), false, "fixo")).toEqual(["nenhum", "alvo", "premio", "ambos"]);
    expect(ajustesFeriasPermitidos(indicadorPorId("cmv"), false, "fixo")).toEqual(["nenhum", "premio"]);
    expect(ajustesFeriasPermitidos(indicadorPorId("ticket-medio"), false, "descritivo")).toEqual(["nenhum"]);
    expect(problemaDoTipo(tipo({ emFerias: "alvo" }))).toMatch(/Férias/);
  });
});

describe("regras do Tipo de Meta", () => {
  it("não aceita o Proporcional em Indicador em que menor é melhor", () => {
    expect(problemaDoTipo(tipo({ regra: { tipo: "proporcional", valorCentavos: 100, gatilho: null, teto: null } }))).toMatch(/menor é melhor/);
  });

  it("sem Alvo só aceita o Percentual que não depende de atingir", () => {
    expect(problemaDoTipo(tipo({ indicador: "venda-liquida", semAlvo: true, exibicao: "progresso" }))).toMatch(/sem Alvo/);
    const comissao = tipo({ indicador: "venda-liquida", semAlvo: true, exibicao: "progresso", regra: { tipo: "percentual", percentual: 1, indicadorBase: "venda-liquida", soSeAtingir: false } });
    expect(problemaDoTipo(comissao)).toBeNull();
    expect(problemaDoTipo({ ...comissao, exibicao: "atingida" })).toMatch(/Atingida/);
  });

  it("a Meta de Avaliações paga o Saldo, e só ela", () => {
    expect(problemaDoTipo(tipo({ indicador: "avaliacoes" }))).toMatch(/Saldo/);
    expect(problemaDoTipo(tipo({ regra: { tipo: "saldo" } }))).toMatch(/Saldo/);
    expect(problemaDoTipo(tipo({ indicador: "avaliacoes", regra: { tipo: "saldo" }, alvoPadrao: 20000 }))).toMatch(/Tipo de Avaliação/);
    expect(problemaDoTipo(tipo({ indicador: "avaliacoes", regra: { tipo: "saldo" }, alvoPadrao: 20000, tipoAvaliacaoId: "tav_padrao" }))).toBeNull();
  });

  it("o Percentual se aplica a um Indicador em R$", () => {
    expect(problemaDoTipo(tipo({ indicador: "vendas-cadastro-qtd", regra: { tipo: "percentual", percentual: 1, indicadorBase: "vendas-cadastro-qtd", soSeAtingir: true } }))).toMatch(/R\$/);
  });

  it("a Lista é obrigatória no Indicador Lista de Produtos e proibida nos outros", () => {
    const lista = { entradas: [{ tipo: "produto" as const, id: "8F14E45F-CEEA-467F-A8F4-5E1D2C3B4A01", nome: "DIPIRONA" }], unidade: "unidades" as const };
    expect(problemaDoTipo(tipo({ indicador: "lista-produtos" }))).toMatch(/entrada à Lista/);
    expect(problemaDoTipo(tipo({ lista }))).toMatch(/Só o Indicador Lista de Produtos/);
    expect(problemaDoTipo(tipo({ indicador: "lista-produtos", lista }))).toBeNull();
  });

  it("descreve o Prêmio descritivo e não o aceita sem Alvo", () => {
    const regra = { tipo: "descritivo" as const, descricao: "Folga no sábado" };
    expect(descreverPremio(tipo({ regra, alvoPadrao: 30 }))).toBe("CMV % até 30% ganha Folga no sábado");
    expect(descreverPremio(tipo({ regra, alvoPadrao: null }))).toBe("Atingir o Alvo ganha Folga no sábado");
    expect(problemaDoTipo(tipo({ indicador: "venda-liquida", semAlvo: true, exibicao: "progresso", regra }))).toMatch(/sem Alvo/);
  });
});
