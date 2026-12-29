// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { UiProvider } from "@platform/ui/imperative/provider";
import { setApiFetch } from "@platform/ui/lib/api";
import { OlhoAvaliacoes } from "./avaliacoes-do-colaborador";

let contextoFalha = false;
beforeEach(() => {
  contextoFalha = false;
  vi.stubGlobal("matchMedia", (media: string) => ({ matches: false, media, addEventListener: () => {}, removeEventListener: () => {} }));
  setApiFetch((async (url: string) => {
    if (url.endsWith("/avaliacoes/contexto")) {
      if (contextoFalha) throw new Error("fora do ar");
      return { lojas: [{ codigo: 1, nome: "Centro" }] };
    }
    return [{ id: "av1", codigoLoja: 1, tipo: "Organização", descricao: "celular", valor: 5, criadoEm: "2026-12-28T12:00:00.000Z", lancadoPor: "Gestor" }];
  }) as Parameters<typeof setApiFetch>[0]);
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const abrir = () => {
  render(
    <UiProvider>
      <OlhoAvaliacoes periodoId="p" codigoColaborador={7} nome="Ana" acesso="gerenciar" />
    </UiProvider>,
  );
  fireEvent.click(screen.getByRole("button", { name: "Ver as Avaliações de Ana" }));
};

it("mostra o nome da Filial, não o código", async () => {
  abrir();
  expect(await screen.findByText("Centro")).toBeDefined();
  expect(screen.queryByText("Filial 1")).toBeNull();
});

it("sem os nomes das Filiais, ainda lista as Avaliações com o código", async () => {
  contextoFalha = true;
  abrir();
  expect(await screen.findByText("celular")).toBeDefined();
  expect(screen.getByText("Filial 1")).toBeDefined();
});
