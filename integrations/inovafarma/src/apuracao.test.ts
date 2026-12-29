import { describe, expect, it } from "vitest";
import { apurarParticipante, totaisPorColaborador, type DadosColaborador } from "./apuracao";
import type { DadosTipoMeta } from "./tipos-meta";

const tipo = (dados: Partial<DadosTipoMeta>): DadosTipoMeta => ({
  nome: "Meta",
  indicador: "vendas-cadastro-qtd",
  exibicao: "progresso",
  mostrarPremio: true,
  semAlvo: false,
  regra: { tipo: "fixo", valorCentavos: 10000 },
  alvoPadrao: null,
  lista: null,
  ativo: true,
  ...dados,
});

const dados = (d: Partial<DadosColaborador> = {}): DadosColaborador => ({ indicadores: {}, descontosCentavos: 0, ...d });
const ana = (alvo: number | null) => ({ codigoColaborador: 1, nome: "ANA", alvo });

describe("Apuração de um Participante", () => {
  it("em que maior é melhor, mostra quanto falta e não paga o Fixo abaixo do Alvo", () => {
    const r = apurarParticipante(tipo({}), ana(100), dados({ indicadores: { "vendas-cadastro-qtd": 80 } }));
    expect(r).toMatchObject({ realizado: 80, atingimento: 80, atingida: false, premioCentavos: 0 });
    expect(r.resultado).toBe("Qtd. de Vendas com Cadastro 80 de 100 un. · faltam 20");
  });

  it("em que menor é melhor, o % Atingido é Alvo ÷ Realizado e o resultado fala em p.p. abaixo", () => {
    const r = apurarParticipante(tipo({ indicador: "cmv", exibicao: "atingida" }), ana(30), dados({ indicadores: { cmv: 25 } }));
    expect(r).toMatchObject({ atingimento: 120, atingida: true, premioCentavos: 10000 });
    expect(r.resultado).toBe("CMV 25% · Meta: até 30% · ✓ 5 p.p. abaixo");
  });

  it("nas Faixas em % do Prêmio, paga o % da maior Faixa atingida sobre o Prêmio a 100%", () => {
    const regra = { tipo: "faixasPercentuais" as const, valorCentavos: 100000, faixas: [{ atingimento: 100, percentual: 100 }, { atingimento: 80, percentual: 80 }, { atingimento: 90, percentual: 90 }] };
    const premio = (realizado: number) => apurarParticipante(tipo({ regra }), ana(100), dados({ indicadores: { "vendas-cadastro-qtd": realizado } })).premioCentavos;
    expect([premio(79), premio(87), premio(90), premio(130)]).toEqual([0, 80000, 90000, 100000]);
  });

  it("em que menor é melhor, sem vendas no Período não é Atingida nem paga", () => {
    const semVendas = (d: DadosColaborador) => apurarParticipante(tipo({ indicador: "cmv", regra: { tipo: "proporcional", valorCentavos: 10000, gatilho: null, teto: null } }), ana(30), d);
    for (const d of [dados(), dados({ indicadores: { cmv: 0 } })]) {
      expect(semVendas(d)).toMatchObject({ atingimento: 0, atingida: false, premioCentavos: 0 });
      expect(semVendas(d).resultado).toBe("CMV sem vendas · Meta: até 30%");
    }
  });

  it("Desconto zero com vendas é o melhor resultado; sem vendas não paga", () => {
    const desconto = (d: DadosColaborador) => apurarParticipante(tipo({ indicador: "desconto-percent", exibicao: "atingida" }), ana(5), d);
    expect(desconto(dados({ indicadores: { "desconto-percent": 0 } }))).toMatchObject({ atingida: true, premioCentavos: 10000 });
    expect(desconto(dados({ indicadores: { "desconto-percent": 4 } }))).toMatchObject({ atingida: true, premioCentavos: 10000 });
    expect(desconto(dados({ indicadores: { "desconto-percent": 6 } }))).toMatchObject({ atingida: false, premioCentavos: 0 });
    expect(desconto(dados())).toMatchObject({ atingida: false, premioCentavos: 0 });
  });

  it("Venda Líquida em R$ paga o Fixo ao chegar no Alvo", () => {
    const r = apurarParticipante(tipo({ indicador: "venda-liquida" }), ana(5_000_000), dados({ indicadores: { "venda-liquida": 6_000_000 } }));
    expect(r).toMatchObject({ atingida: true, premioCentavos: 10000 });
  });

  it("Pré-vencidos sem Baixas no Período têm Realizado zero", () => {
    const r = apurarParticipante(tipo({ indicador: "pre-vencidos" }), ana(50), dados());
    expect(r).toMatchObject({ realizado: 0, atingida: false, premioCentavos: 0, resultado: "Pré-vencidos vendidos 0 de 50 un. · faltam 50" });
  });

  it("usa o Prêmio próprio do Participante quando é do mesmo tipo de regra do Tipo de Meta", () => {
    const fixo = tipo({});
    const comProprio = { ...ana(100), premio: { tipo: "fixo" as const, valorCentavos: 15000 } };
    expect(apurarParticipante(fixo, comProprio, dados({ indicadores: { "vendas-cadastro-qtd": 120 } })).premioCentavos).toBe(15000);
    const outroTipo = { ...ana(100), premio: { tipo: "percentual" as const, percentual: 1, indicadorBase: "venda-liquida" as const, soSeAtingir: true } };
    expect(apurarParticipante(fixo, outroTipo, dados({ indicadores: { "vendas-cadastro-qtd": 120 } })).premioCentavos).toBe(10000);
  });

  it("paga a maior Faixa alcançada", () => {
    const faixas = tipo({ regra: { tipo: "faixas", faixas: [{ atingimento: 100, valorCentavos: 10000 }, { atingimento: 80, valorCentavos: 5000 }, { atingimento: 120, valorCentavos: 15000 }] } });
    expect(apurarParticipante(faixas, ana(100), dados({ indicadores: { "vendas-cadastro-qtd": 110 } })).premioCentavos).toBe(10000);
    expect(apurarParticipante(faixas, ana(100), dados({ indicadores: { "vendas-cadastro-qtd": 70 } })).premioCentavos).toBe(0);
  });

  it("no Proporcional, nada abaixo do Gatilho e no máximo o Teto", () => {
    const prop = tipo({ regra: { tipo: "proporcional", valorCentavos: 10000, gatilho: 80, teto: 120 } });
    expect(apurarParticipante(prop, ana(100), dados({ indicadores: { "vendas-cadastro-qtd": 79 } })).premioCentavos).toBe(0);
    expect(apurarParticipante(prop, ana(100), dados({ indicadores: { "vendas-cadastro-qtd": 90 } })).premioCentavos).toBe(9000);
    expect(apurarParticipante(prop, ana(100), dados({ indicadores: { "vendas-cadastro-qtd": 150 } })).premioCentavos).toBe(12000);
  });

  it("no Percentual, paga a parte do Indicador em R$, só se atingir quando marcado", () => {
    const pct = (soSeAtingir: boolean) => tipo({ regra: { tipo: "percentual", percentual: 2, indicadorBase: "venda-liquida", soSeAtingir } });
    const vendas = dados({ indicadores: { "vendas-cadastro-qtd": 50, "venda-liquida": 500000 } });
    expect(apurarParticipante(pct(true), ana(100), vendas).premioCentavos).toBe(0);
    expect(apurarParticipante(pct(false), ana(100), vendas).premioCentavos).toBe(10000);
  });

  it("sem Alvo, paga a comissão sem falar em Atingida", () => {
    const comissao = tipo({ semAlvo: true, indicador: "venda-liquida", regra: { tipo: "percentual", percentual: 1, indicadorBase: "venda-liquida", soSeAtingir: false } });
    const r = apurarParticipante(comissao, ana(null), dados({ indicadores: { "venda-liquida": 300000 } }));
    expect(r).toMatchObject({ atingimento: null, atingida: null, premioCentavos: 3000, resultado: "Venda Líquida R$ 3.000,00" });
  });

  it("com o Alvo pendente, não paga e avisa", () => {
    const r = apurarParticipante(tipo({}), ana(null), dados({ indicadores: { "vendas-cadastro-qtd": 80 } }));
    expect(r).toMatchObject({ atingimento: null, atingida: false, premioCentavos: 0, resultado: "Qtd. de Vendas com Cadastro 80 un. · Alvo pendente" });
  });

  it("na Meta de Avaliações, o Saldo é o valor inicial menos os descontos, nunca negativo, e é o Prêmio", () => {
    const av = tipo({ indicador: "avaliacoes", regra: { tipo: "saldo" } });
    expect(apurarParticipante(av, ana(20000), dados({ descontosCentavos: 5000 }))).toMatchObject({ realizado: 15000, atingida: true, premioCentavos: 15000 });
    expect(apurarParticipante(av, ana(20000), dados({ descontosCentavos: 25000 }))).toMatchObject({ realizado: 0, atingida: false, premioCentavos: 0 });
  });

  it("aplica a regra descritiva quando atinge e permite descrição própria por Participante", () => {
    const descritivo: Tipo = { indicador: "vendas-cadastro-qtd", semAlvo: false, regra: { tipo: "descritivo", descricao: "Folga no sábado" } };
    expect(apurarParticipante(descritivo, ana(100), dados({ indicadores: { "vendas-cadastro-qtd": 100 } }))).toMatchObject({
      atingida: true,
      premioCentavos: 0,
      premioDescricao: "Folga no sábado",
    });
    const naoAtingiu = apurarParticipante(descritivo, ana(100), dados({ indicadores: { "vendas-cadastro-qtd": 80 } }));
    expect(naoAtingiu.atingida).toBe(false);
    expect(naoAtingiu.premioCentavos).toBe(0);
    expect(naoAtingiu.premioDescricao).toBeUndefined();

    const comProprio: ParticipanteMeta = { ...ana(100), premio: { tipo: "descritivo", descricao: "Vale-presente" } };
    expect(apurarParticipante(descritivo, comProprio, dados({ indicadores: { "vendas-cadastro-qtd": 100 } })).premioDescricao).toBe("Vale-presente");
  });
});

describe("Faixas pelo valor do Indicador e Férias", () => {
  const quantidade = tipo({ regra: { tipo: "faixas", por: "valor", faixas: [{ atingimento: 20, valorCentavos: 12000 }, { atingimento: 10, valorCentavos: 5000 }] } });
  const vendas = (n: number) => dados({ indicadores: { "vendas-cadastro-qtd": n } });

  it("paga só a melhor Faixa alcançada, sem Alvo do Participante", () => {
    expect([9, 10, 19, 25].map((n) => apurarParticipante(quantidade, ana(null), vendas(n)).premioCentavos)).toEqual([0, 5000, 5000, 12000]);
    expect(apurarParticipante(quantidade, ana(null), vendas(9))).toMatchObject({ alvo: 10, atingida: false });
    expect(apurarParticipante(quantidade, ana(null), vendas(10)).atingida).toBe(true);
  });

  it("por ocorrência, zero paga a melhor Faixa e passar da última não paga", () => {
    const pontual = tipo({ indicador: "pontualidade", regra: { tipo: "faixas", por: "valor", faixas: [{ atingimento: 0, valorCentavos: 10000 }, { atingimento: 1, valorCentavos: 5000 }] } });
    const com = (n: number) => apurarParticipante(pontual, ana(null), dados(n ? { indicadores: { pontualidade: n } } : {})).premioCentavos;
    expect([com(0), com(1), com(2)]).toEqual([10000, 5000, 0]);
  });

  it("CMV por Faixa em %, sem vendas, não paga", () => {
    const cmv = tipo({ indicador: "cmv", regra: { tipo: "faixas", por: "valor", faixas: [{ atingimento: 30, valorCentavos: 10000 }, { atingimento: 32, valorCentavos: 5000 }] } });
    const com = (d: DadosColaborador) => apurarParticipante(cmv, ana(null), d).premioCentavos;
    expect([com(dados()), com(dados({ indicadores: { cmv: 31 } })), com(dados({ indicadores: { cmv: 33 } }))]).toEqual([0, 5000, 0]);
  });

  it("Limite zero na Pontualidade: nenhuma ocorrência atinge, uma não", () => {
    const pontual = tipo({ indicador: "pontualidade" });
    expect(apurarParticipante(pontual, ana(0), dados())).toMatchObject({ atingida: true, premioCentavos: 10000 });
    expect(apurarParticipante(pontual, ana(0), dados({ indicadores: { pontualidade: 1 } }))).toMatchObject({ atingida: false, premioCentavos: 0 });
  });

  it("em Férias, reduz o início das Faixas ou o Prêmio; o Período todo de Férias não paga", () => {
    const metade = { dias: 15, diasPeriodo: 30 };
    const inteiro = { dias: 30, diasPeriodo: 30 };
    expect(apurarParticipante({ ...quantidade, emFerias: "alvo" }, ana(null), vendas(10), metade).premioCentavos).toBe(12000);
    expect(apurarParticipante({ ...quantidade, emFerias: "alvo" }, ana(null), vendas(0), inteiro).premioCentavos).toBe(0);
    // Os dois juntos: a Faixa de 20 começa em 10 e o Prêmio dela cai pela metade.
    expect(apurarParticipante({ ...quantidade, emFerias: "ambos" }, ana(null), vendas(10), metade).premioCentavos).toBe(6000);
    const pontual = tipo({ indicador: "pontualidade", emFerias: "premio" });
    expect(apurarParticipante(pontual, ana(0), dados(), metade)).toMatchObject({ alvo: 0, premioCentavos: 5000 });
    expect(apurarParticipante(pontual, ana(0), dados(), inteiro).premioCentavos).toBe(0);
    expect(apurarParticipante(tipo({ indicador: "pontualidade" }), ana(0), dados(), metade).premioCentavos).toBe(10000);
  });
});

describe("total de Prêmios por Colaborador", () => {
  it("soma os Prêmios de todas as Metas e lista os descritivos ganhos", () => {
    const linhas = [
      { codigoColaborador: 1, nome: "ANA", premioCentavos: 100 },
      { codigoColaborador: 2, nome: "BIA", premioCentavos: 50, premioDescricao: "Folga no sábado" },
      { codigoColaborador: 1, nome: "ANA", premioCentavos: 30 },
    ];
    expect(totaisPorColaborador(linhas)).toEqual([
      { codigoColaborador: 1, nome: "ANA", premioCentavos: 130, comissaoCentavos: 0, incentivoCentavos: 0 },
      { codigoColaborador: 2, nome: "BIA", premioCentavos: 50, premiosDescritivos: ["Folga no sábado"], comissaoCentavos: 0, incentivoCentavos: 0 },
    ]);
  });

  it("soma a Comissão e o Incentivo do ERP ao Total e inclui quem não tem Meta", () => {
    const linhas = [{ codigoColaborador: 1, nome: "ANA", premioCentavos: 100 }];
    const comissoes = {
      "1": { nome: "ANA", comissaoCentavos: 1637, incentivoCentavos: 500 },
      "3": { nome: "CAIO", comissaoCentavos: 200, incentivoCentavos: 0 },
      "4": { nome: "DUDA", comissaoCentavos: 0, incentivoCentavos: 0 },
    };
    expect(totaisPorColaborador(linhas, comissoes)).toEqual([
      { codigoColaborador: 1, nome: "ANA", premioCentavos: 2237, comissaoCentavos: 1637, incentivoCentavos: 500 },
      { codigoColaborador: 3, nome: "CAIO", premioCentavos: 200, comissaoCentavos: 200, incentivoCentavos: 0 },
    ]);
  });
});
