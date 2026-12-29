import type React from "react";
import { useEffect } from "react";
import { confirmLeave } from "@platform/ui/adapters/leave-guard";
import { Link, useLocation, useNavigate, Outlet } from "react-router-dom";
import { useAuth } from "@/context/AuthContext";
import { useHeaderActions } from "@/context/HeaderActionsContext";
import { isEntryActive } from "@/lib/nav-match";
import { useUi } from "@platform/ui/imperative/provider";
import {
  SidebarProvider,
  Sidebar,
  SidebarHeader,
  SidebarContent,
  SidebarGroup,
  SidebarGroupLabel,
  SidebarMenu,
  SidebarMenuItem,
  SidebarMenuButton,
  SidebarFooter,
  SidebarInset,
  SidebarTrigger,
  useSidebar,
} from "@platform/ui/components/sidebar";
import {
  Breadcrumb,
  BreadcrumbList,
  BreadcrumbItem,
  BreadcrumbLink,
  BreadcrumbPage,
  BreadcrumbSeparator,
} from "@platform/ui/components/breadcrumb";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuGroup,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@platform/ui/components/dropdown-menu";
import { Avatar, AvatarFallback } from "@platform/ui/components/avatar";
import { Badge } from "@platform/ui/components/badge";
import { Button } from "@platform/ui/components/button";
import { Separator } from "@platform/ui/components/separator";
import { AppHeader, AppMain, BrandMark, Show, Stack, Text } from "@platform/ui/components/layout";
import { LogOut, ChevronDown, ArrowLeft, Building2 } from "lucide-react";
import { menuSections } from "@/modules";

const SidebarAutoClose: React.FC = () => {
  const { setOpenMobile } = useSidebar();
  const location = useLocation();

  // biome-ignore lint/correctness/useExhaustiveDependencies: `location.pathname` não é lido no efeito, mas cada navegação deve fechar o menu.
  useEffect(() => {
    setOpenMobile(false);
  }, [location.pathname, setOpenMobile]);

  return null;
};

function getInitials(name: string) {
  return name
    .split(" ")
    .map((n) => n[0])
    .join("")
    .substring(0, 2)
    .toUpperCase();
}

/** Avatar com nome e uma linha de apoio (usuário/e-mail); filhos diretos do contêiner flex. */
function UserSummary({ fullname, subtitle }: { fullname: string; subtitle: string }) {
  return (
    <>
      <Avatar>
        <AvatarFallback>{getInitials(fullname)}</AvatarFallback>
      </Avatar>
      <Stack grow>
        <Text variant="small" weight="semibold" truncate>
          {fullname}
        </Text>
        <Text variant="caption" tone="muted" truncate>
          {subtitle}
        </Text>
      </Stack>
    </>
  );
}

/** Seta de voltar que a página registrou. */
function BackButton() {
  const { backTo } = useHeaderActions();
  if (!backTo) return null;
  return (
    <Button variant="ghost" size="icon" nativeButton={false} render={<Link to={backTo} />} title="Voltar" aria-label="Voltar">
      <ArrowLeft />
    </Button>
  );
}

/** Controles e ações da página. À parte do AppLayout: mudam a cada tecla em algumas telas, e o menu não deve redesenhar junto. */
function PageActions() {
  const { actions, toolbar } = useHeaderActions();
  if (!toolbar && !actions) return null;
  return (
    <Stack direction="row" align="center" gap="field" shrink={false}>
      {toolbar}
      {actions}
    </Stack>
  );
}

export const AppLayout: React.FC = () => {
  const { user, logout, hasPermission } = useAuth();
  const location = useLocation();
  const navigate = useNavigate();
  const ui = useUi();


  const handleLogout = async () => {
    if (!(await confirmLeave())) return;
    try {
      await logout();
    } catch (err: unknown) {
      // O cliente já esqueceu a sessão: avisa da falha no servidor, mas sai do mesmo jeito.
      ui.feedback.notify({ type: "error", title: err instanceof Error ? err.message : "Falha ao encerrar a sessão no servidor." });
    }
    navigate("/login");
  };

  const sections = menuSections(hasPermission);
  const entries = sections.flatMap((s) => s.entries);
  const current = entries.find((e) => isEntryActive(location.pathname, e.path));
  const pageTitle = current ? (current.title ?? current.label) : "Painel de Controle";

  return (
    <SidebarProvider>
      <SidebarAutoClose />
      <Sidebar variant="inset" collapsible="icon">
        <SidebarHeader>
          <SidebarMenu>
            <SidebarMenuItem>
              <SidebarMenuButton render={<Link to="/" />}>
                <BrandMark>
                  <Building2 />
                </BrandMark>
                <Stack grow>
                  <Text variant="small" weight="semibold" truncate>
                    Celestia
                  </Text>
                </Stack>
              </SidebarMenuButton>
            </SidebarMenuItem>
          </SidebarMenu>
        </SidebarHeader>

        <SidebarContent>
          {sections.map((section) => (
            <SidebarGroup key={section.id}>
              <SidebarGroupLabel>{section.label}</SidebarGroupLabel>
              <SidebarMenu>
                {section.entries.map((entry) => (
                  <SidebarMenuItem key={entry.id}>
                    <SidebarMenuButton
                      isActive={isEntryActive(location.pathname, entry.path)}
                      tooltip={entry.label}
                      render={<Link to={entry.path} />}
                    >
                      <entry.icon />
                      <Text>{entry.label}</Text>
                    </SidebarMenuButton>
                    {entry.badge && <entry.badge />}
                  </SidebarMenuItem>
                ))}
              </SidebarMenu>
            </SidebarGroup>
          ))}
        </SidebarContent>

        <SidebarFooter>
          {user && (
            <SidebarMenu>
              <SidebarMenuItem>
                <DropdownMenu>
                  <DropdownMenuTrigger
                    render={
                      <SidebarMenuButton>
                        <UserSummary fullname={user.fullname} subtitle={user.username} />
                        <ChevronDown />
                      </SidebarMenuButton>
                    }
                  />
                  <DropdownMenuContent side="bottom" align="end" sideOffset={4}>
                    <DropdownMenuGroup>
                      <DropdownMenuLabel>
                        <Stack direction="row" align="center" gap="field">
                          <UserSummary fullname={user.fullname} subtitle={user.email || user.username} />
                        </Stack>
                      </DropdownMenuLabel>
                    </DropdownMenuGroup>
                    <DropdownMenuSeparator />
                    <DropdownMenuGroup>
                      <Stack direction="row" align="center" justify="between" padding="compact">
                        <Text variant="caption" tone="muted">
                          Grupo / Perfil
                        </Text>
                        <Badge variant="secondary">{user.role}</Badge>
                      </Stack>
                    </DropdownMenuGroup>
                    <DropdownMenuSeparator />
                    <DropdownMenuItem onClick={handleLogout} variant="destructive">
                      <LogOut />
                      Sair da Plataforma
                    </DropdownMenuItem>
                  </DropdownMenuContent>
                </DropdownMenu>
              </SidebarMenuItem>
            </SidebarMenu>
          )}
        </SidebarFooter>
      </Sidebar>

      <SidebarInset>
        <AppHeader>
          <Stack direction="row" align="center" gap="field" grow>
            <SidebarTrigger />
            <BackButton />
            <Show on="lgUp">
              <Separator orientation="vertical" />
            </Show>
            <Breadcrumb>
              <BreadcrumbList>
                <Show on="lgUp">
                  <BreadcrumbItem>
                    <BreadcrumbLink render={<Link to="/" />}>Início</BreadcrumbLink>
                  </BreadcrumbItem>
                  <BreadcrumbSeparator />
                </Show>
                <BreadcrumbItem>
                  <BreadcrumbPage>{pageTitle}</BreadcrumbPage>
                </BreadcrumbItem>
              </BreadcrumbList>
            </Breadcrumb>
          </Stack>

          <PageActions />
        </AppHeader>

        <AppMain>
          <Outlet />
        </AppMain>
      </SidebarInset>
    </SidebarProvider>
  );
};
