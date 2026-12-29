/**
 * Busca por palavras, sem diferenciar acentos nem maiúsculas, com pontuação de relevância. Não tolera erro de digitação:
 * "alessandra" não traz "Alekssandra". Cada palavra da consulta precisa ser uma palavra de algum campo ou o começo dela;
 * a pontuação é a soma da melhor forma de cada palavra.
 */

/** Pontos de cada forma de casar, da mais forte à mais fraca. */
const WHOLE_WORD = 4;
const WORD_PREFIX = 3;
const SUBSTRING = 2;

const normalize = (text: string) => text.normalize("NFD").replace(/\p{Diacritic}/gu, "").toLowerCase();
const tokenize = (text: string) => text.split(/[^\p{L}\p{N}]+/u).filter(Boolean);

/** Só letras: casa a partir do começo da palavra ("ana" não traz "Juliana"). Códigos e ids casam em qualquer parte. */
const ONLY_LETTERS = /^\p{L}+$/u;

interface Field {
  text: string;
  tokens: string[];
}

function wordScore(word: string, fields: Field[]): number {
  const anywhere = !ONLY_LETTERS.test(word);
  let best = 0;
  for (const { text, tokens } of fields) {
    for (const token of tokens) {
      if (token === word) return WHOLE_WORD;
      if (token.startsWith(word)) best = Math.max(best, WORD_PREFIX);
    }
    if (anywhere && best < SUBSTRING && text.includes(word)) best = SUBSTRING;
  }
  return best;
}

/** Pontuação de `query` nos campos; `null` quando alguma palavra não casa. Consulta vazia casa tudo com 0. */
export function searchScore(query: string, fields: string[]): number | null {
  const words = tokenizeQuery(query);
  if (words.length === 0) return 0;
  const prepared = fields.map((f) => {
    const text = normalize(f);
    return { text, tokens: tokenize(text) };
  });
  let total = 0;
  for (const word of words) {
    const score = wordScore(word, prepared);
    if (score === 0) return null;
    total += score;
  }
  return total;
}

const tokenizeQuery = (query: string) => normalize(query).split(/\s+/).filter(Boolean);

/** Filtra as linhas que casam com `query` e as ordena da mais relevante à menos; o empate mantém a ordem original. */
export function rankBySearch<T>(rows: T[], query: string, fields: (row: T) => string[]): T[] {
  if (tokenizeQuery(query).length === 0) return rows;
  return rows
    .map((row, index) => ({ row, index, score: searchScore(query, fields(row)) }))
    .filter((r): r is { row: T; index: number; score: number } => r.score !== null)
    .sort((a, b) => b.score - a.score || a.index - b.index)
    .map((r) => r.row);
}
