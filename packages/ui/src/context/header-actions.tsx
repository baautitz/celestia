import type React from "react";
import { createContext, useContext, useMemo, useState, useEffect } from "react";

interface HeaderActionsValues {
  actions: React.ReactNode | null;
  /** Controles de contexto da página (ex.: um seletor), exibidos na barra antes das ações. */
  toolbar: React.ReactNode | null;
  /** Destino da seta de voltar exibida ao lado do botão da sidebar. */
  backTo: string | null;
}

interface HeaderActionsSetters {
  setActions: (actions: React.ReactNode | null) => void;
  setToolbar: (toolbar: React.ReactNode | null) => void;
  setBackTo: (to: string | null) => void;
}

const HeaderActionsContext = createContext<HeaderActionsValues | undefined>(undefined);
/** À parte dos valores: quem só registra ações não redesenha quando elas mudam. */
const HeaderActionsSettersContext = createContext<HeaderActionsSetters | undefined>(undefined);

export const HeaderActionsProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [actions, setActions] = useState<React.ReactNode | null>(null);
  const [toolbar, setToolbar] = useState<React.ReactNode | null>(null);
  const [backTo, setBackTo] = useState<string | null>(null);

  const values = useMemo(() => ({ actions, toolbar, backTo }), [actions, toolbar, backTo]);
  const setters = useMemo(() => ({ setActions, setToolbar, setBackTo }), []);

  return (
    <HeaderActionsSettersContext.Provider value={setters}>
      <HeaderActionsContext.Provider value={values}>{children}</HeaderActionsContext.Provider>
    </HeaderActionsSettersContext.Provider>
  );
};

/** O que a página registrou na barra. Leia num componente pequeno: ele redesenha a cada mudança das ações. */
export const useHeaderActions = (): HeaderActionsValues => {
  const context = useContext(HeaderActionsContext);
  if (!context) {
    throw new Error("useHeaderActions must be used within HeaderActionsProvider");
  }
  return context;
};

const useHeaderActionsSetters = (): HeaderActionsSetters => {
  const context = useContext(HeaderActionsSettersContext);
  if (!context) {
    throw new Error("HeaderActions must be used within HeaderActionsProvider");
  }
  return context;
};

export const HeaderActions: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { setActions } = useHeaderActionsSetters();

  useEffect(() => {
    setActions(children);
    return () => {
      setActions(null);
    };
  }, [children, setActions]);

  return null;
};

/** Coloca controles de contexto na barra global (antes das ações) enquanto a página estiver montada. */
export const HeaderToolbar: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { setToolbar } = useHeaderActionsSetters();

  useEffect(() => {
    setToolbar(children);
    return () => {
      setToolbar(null);
    };
  }, [children, setToolbar]);

  return null;
};

/** Registra a seta de voltar do cabeçalho global (ao lado do botão da sidebar) enquanto a página estiver montada. */
export const HeaderBack: React.FC<{ to: string }> = ({ to }) => {
  const { setBackTo } = useHeaderActionsSetters();

  useEffect(() => {
    setBackTo(to);
    return () => {
      setBackTo(null);
    };
  }, [to, setBackTo]);

  return null;
};
