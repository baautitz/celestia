import { Component, useEffect, useState, type ReactNode } from "react";
import { useLocation } from "react-router-dom";
import { Button } from "@platform/ui/components/button";
import { CenteredNotice, Stack, Text } from "@platform/ui/components/layout";
import { isScreenLoadError, reloadForMissingScreen } from "@/lib/app-version";

/** Tenta recarregar sozinho, sem mostrar nada; o aviso só aparece quando a recarga não pode ou não vai resolver. */
function MissingScreen({ onLeave }: { onLeave: () => void }) {
  const { pathname } = useLocation();
  const [failedPath] = useState(pathname);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    void reloadForMissingScreen().then((reloading) => setFailed(!reloading));
  }, []);

  // O usuário abriu outra página: ela merece a própria tentativa.
  useEffect(() => {
    if (pathname !== failedPath) onLeave();
  }, [pathname, failedPath, onLeave]);

  if (!failed) return null;
  return (
    <CenteredNotice>
      <Stack align="center" gap="section">
        <Stack align="center" gap="field">
          <Text as="h2" weight="bold">
            Não foi possível abrir esta tela
          </Text>
          <Text as="p" variant="small" tone="muted">
            Recarregue a página para continuar. Se o problema persistir, verifique sua conexão.
          </Text>
        </Stack>
        <Button onClick={() => window.location.reload()}>Recarregar</Button>
      </Stack>
    </CenteredNotice>
  );
}

interface State {
  error: unknown;
}

/** Cuida da tela cujo código não baixou. Um erro da própria tela segue para quem estiver acima. */
export class ScreenLoadBoundary extends Component<{ children: ReactNode }, State> {
  state: State = { error: null };

  static getDerivedStateFromError(error: unknown): State {
    return { error };
  }

  private readonly reset = () => this.setState({ error: null });

  render() {
    const { error } = this.state;
    if (error === null) return this.props.children;
    if (!isScreenLoadError(error)) throw error;
    return <MissingScreen onLeave={this.reset} />;
  }
}
