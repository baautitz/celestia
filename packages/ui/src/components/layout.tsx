import * as React from "react"

import { cn } from "../lib/utils"
import { Card, CardContent } from "./card"
import { Skeleton } from "./skeleton"
import { TrendLine, TrendTooltip, type Trend } from "./trend"

/**
 * Primitivos de layout e tipografia. Telas e Plugins compõem a interface
 * somente por estas props tipadas; `className`/`style` ficam restritos a `@platform/ui`
 * (ver `pnpm check:ui`).
 */

/**
 * Escala única de espaçamento. `section` e `card` valem o mesmo que o padding do `Card`
 * (`--card-spacing`), para que blocos da página, cards e conteúdo interno fiquem alinhados.
 */
const gaps = {
  none: "gap-0",
  /** 4px: rótulo ↔ valor, ações compactas. */
  tight: "gap-1",
  /** 8px: rótulo ↔ controle, ícone ↔ texto. */
  field: "gap-2",
  /** 12px: itens de uma lista ou grupo dentro de um card. */
  group: "gap-3",
  /** 16px: blocos da página e cards entre si. */
  section: "gap-4",
} as const
/** `gaps` para `Grid columns="masonry"`: `gap` vira o espaço entre colunas e o espaço vertical vem do padding inferior de cada bloco. */
const masonryGaps: Record<Gap, string> = {
  none: "gap-0",
  tight: "gap-1 *:pb-1",
  field: "gap-2 *:pb-2",
  group: "gap-3 *:pb-3",
  section: "gap-4 *:pb-4",
}
const paddings = {
  /** 8px: linhas de lista, pílulas. */
  compact: "p-2",
  /** 16px: igual ao padding do `Card`. */
  card: "p-4",
} as const
const aligns = { start: "items-start", center: "items-center", end: "items-end" } as const
const justifies = { center: "justify-center", end: "justify-end", between: "justify-between" } as const
/** `lgUp`: a partir de 56rem de largura do container (a área de conteúdo, não a tela); `belowLg`: abaixo dela. */
const visibility = {
  lgUp: "hidden @4xl:contents",
  belowLg: "contents @4xl:hidden",
} as const

type Gap = keyof typeof gaps

interface StackProps extends Omit<React.ComponentProps<"div">, "className" | "style"> {
  direction?: "column" | "row"
  gap?: Gap
  align?: keyof typeof aligns
  justify?: keyof typeof justifies
  wrap?: boolean
  grow?: boolean
  shrink?: boolean
  /** Tamanho dos ícones filhos diretos (padrão 16px; `sm` = 14px). */
  iconSize?: "sm"
  /** Cor dos ícones filhos diretos. */
  iconTone?: "primary"
  /** Altura de um controle de formulário (`h-8`), para alinhar com inputs e selects. */
  height?: "control"
  padding?: keyof typeof paddings
  /**
   * `card`: borda + fundo do card + padding de 16px. `muted`: borda + fundo suave + padding de 8px.
   * `banner`: faixa de título sem borda.
   */
  surface?: "card" | "muted" | "banner"
  divided?: boolean
  /** Largura máxima de leitura (`max-w-sm`). */
  narrow?: boolean
  /** Ocupa a altura visível da tela abaixo do cabeçalho (a partir de `@4xl`); abaixo disso, a página rola. `"modal"`: a altura de uma janela grande (90% da tela, sem o cabeçalho da janela). Filhos com `grow` dividem o espaço. */
  viewport?: boolean | "modal"
  /** Dentro de `Grid columns="workspace"`: ocupa as duas colunas a partir de `@4xl`. */
  span?: "full"
  /**
   * Dentro de `Grid columns="workspace"`, a partir de `@4xl`: `true` = o bloco rola por dentro quando passa da altura da linha;
   * `"clip"` = o bloco tem a altura da linha e não rola, para um filho com `grow` e `scroll` rolar sozinho (cabeçalho fixo).
   */
  scroll?: boolean | "clip"
}

function Stack({
  direction = "column",
  gap = "none",
  align,
  justify,
  wrap,
  grow,
  shrink = true,
  iconSize,
  iconTone,
  height,
  padding,
  surface,
  divided,
  narrow,
  viewport,
  span,
  scroll,
  ...props
}: StackProps) {
  return (
    <div
      className={cn(
        "flex min-w-0 [&>svg]:shrink-0",
        iconSize === "sm" ? "[&>svg]:size-3.5" : "[&>svg:not([class*='size-'])]:size-4",
        iconTone === "primary" && "[&>svg]:text-primary",
        direction === "column" ? "flex-col" : "flex-row",
        gaps[gap],
        align && aligns[align],
        justify && justifies[justify],
        wrap && "flex-wrap",
        grow && "min-h-0 flex-1",
        viewport === true && "@4xl:h-[calc(100svh-var(--spacing)*35)]",
        viewport === "modal" && "@4xl:h-[calc(90svh-var(--spacing)*46)]",
        span === "full" && "@4xl:col-span-2",
        scroll === true && "@4xl:min-h-0 @4xl:overflow-y-auto",
        scroll === "clip" && "@4xl:min-h-0 @4xl:overflow-hidden",
        !shrink && "shrink-0",
        height === "control" && "h-8",
        (surface === "card" || surface === "muted") && "border border-foreground/10",
        surface === "card" && "bg-card p-4 text-card-foreground",
        surface === "muted" && "bg-muted/30 p-2",
        padding !== undefined && paddings[padding],
        surface === "banner" && "bg-muted/60 py-0.5",
        divided && "divide-y divide-border/40",
        narrow && "max-w-sm"
      )}
      {...props}
    />
  )
}

interface GridProps extends Omit<React.ComponentProps<"div">, "className" | "style"> {
  /** `2` = duas colunas fixas; `split` = uma coluna abaixo de `lg` e duas a partir dele; `cards` = 1/2/3/4 colunas responsivas;
   * `workspace` = como `split`, mas preenche a altura do pai (`grow`) a partir de `@4xl`, com duas linhas: a primeira (duas colunas iguais) ocupa o que sobra; a segunda tem metade da altura (passando disso, o `Stack span="full" scroll` rola); use `Stack span="full"` no bloco da segunda linha e `DataTable scroll="fill"` nas tabelas.
   * `masonry` = como `split`, mas cada bloco segue logo abaixo do anterior na coluna, sem alinhar linhas (blocos de alturas diferentes). */
  columns: 2 | "split" | "cards" | "masonry" | "workspace"
  gap?: Gap
}

function Grid({ columns, gap = "section", ...props }: GridProps) {
  if (columns === "masonry") {
    return <div className={cn("@4xl:columns-2 *:break-inside-avoid", masonryGaps[gap])} {...props} />
  }
  return (
    <div
      className={cn(
        "grid",
        columns === "workspace" && "min-h-0 flex-1 @4xl:grid-rows-[minmax(0,1fr)_minmax(0,1fr)]",
        columns === 2 ? "grid-cols-2" : columns === "split" || columns === "workspace" ? "grid-cols-1 @4xl:grid-cols-2" : "grid-cols-1 @xl:grid-cols-2 @4xl:grid-cols-3 @6xl:grid-cols-4",
        gaps[gap]
      )}
      {...props}
    />
  )
}

/** Linhas com grades `skipOffscreen`: `data-far` marca as que estão longe da tela na vertical. */
const watchedRows = new Map<Element, number>()
let rowObserver: IntersectionObserver | null = null

/** Observa a linha (não a grade, que também sai da tela na rolagem lateral) enquanto a grade existir. */
function watchRow(grid: HTMLElement | null) {
  const row = grid?.closest("tr")
  if (!row || typeof IntersectionObserver === "undefined") return
  rowObserver ??= new IntersectionObserver(
    (entries) => {
      for (const entry of entries) entry.target.toggleAttribute("data-far", !entry.isIntersecting)
    },
    { rootMargin: "800px 0px" },
  )
  const count = watchedRows.get(row) ?? 0
  watchedRows.set(row, count + 1)
  if (count === 0) rowObserver.observe(row)
  return () => {
    const left = (watchedRows.get(row) ?? 1) - 1
    if (left > 0) {
      watchedRows.set(row, left)
      return
    }
    watchedRows.delete(row)
    rowObserver?.unobserve(row)
  }
}

/**
 * Pares rótulo/valor em linhas, com os rótulos e os valores alinhados em colunas (ex.: numa célula de tabela,
 * "Meta anterior 50 · Atingido 45" em cima e "Nova meta [ ] · Prêmio [ ]" embaixo). Cada par é um `label` e um `value`.
 */
function PairGrid({
  pairs,
  rows,
  valueWidths = [],
  skipOffscreen = false,
}: {
  pairs: number
  rows: { label: React.ReactNode; value: React.ReactNode }[][]
  /** Largura fixa de cada coluna de valor (padrão `7rem`): a mesma em todas as linhas da tabela, que ficam alinhadas. */
  valueWidths?: string[]
  /**
   * Em tabela longa com campos: o navegador não desenha as grades fora da tela, senão cada tecla refaz as camadas de todas.
   * A pintura isolada (`contain`) evita remontar as camadas de todos os campos a cada quadro da rolagem.
   * Vale só para linhas longe da tela na vertical: na rolagem lateral, a grade já está pronta e não pisca ao aparecer.
   * A primeira linha é sempre desenhada, para a largura das colunas não mudar ao rolar. Não use na impressão.
   */
  skipOffscreen?: boolean
}) {
  const template = Array.from({ length: pairs }, (_, j) => `max-content ${valueWidths[j] ?? "7rem"}`).join(" ")
  return (
    // Rótulos na largura do texto (iguais em todas as linhas) e valores em largura fixa: a grade não entorta entre linhas.
    <div
      ref={skipOffscreen ? watchRow : undefined}
      className={cn(
        "mx-auto grid w-max items-center gap-x-2 gap-y-1 text-left",
        // A folga de 4px (compensada na altura) deixa o anel de foco dos campos inteiro: o conteúdo é cortado na borda da grade.
        skipOffscreen && "-my-1 p-1 [contain:paint_layout_style] [tr[data-far]:not(:first-child)_&]:[contain-intrinsic-size:auto_28rem_auto_3.75rem] [tr[data-far]:not(:first-child)_&]:[content-visibility:hidden]",
      )}
      style={{ gridTemplateColumns: template }}
    >
      {rows.flatMap((row, i) =>
        Array.from({ length: pairs }, (_, j) => {
          const pair = row[j];
          return [
            <span key={`${i}-${j}-l`} className={cn("text-xs text-muted-foreground whitespace-nowrap", j > 0 && "pl-4")}>
              {pair?.label}
            </span>,
            <div key={`${i}-${j}-v`} className="whitespace-nowrap">
              {pair?.value}
            </div>,
          ];
        }).flat(),
      )}
    </div>
  )
}

/** Exibe o conteúdo apenas a partir de `lg` (`lgUp`) ou apenas abaixo dele (`belowLg`), sem afetar o layout do pai. */
function Show({ on, ...props }: Omit<React.ComponentProps<"div">, "className" | "style"> & { on: keyof typeof visibility }) {
  return <div className={visibility[on]} {...props} />
}

const textVariants = {
  body: "",
  small: "text-sm",
  large: "text-lg leading-snug",
  caption: "text-xs",
  tiny: "text-[11px] leading-normal",
  mono: "font-mono text-xs",
  title: "text-2xl font-bold tracking-tight",
  eyebrow: "text-xs font-bold uppercase tracking-wider",
  kpi: "text-2xl font-bold font-mono",
} as const

const toneText = {
  success: "text-emerald-600",
  warning: "text-amber-600",
} as const

const tones = {
  default: "",
  muted: "text-muted-foreground",
  destructive: "text-destructive",
  ...toneText,
} as const

interface TextProps extends Omit<React.HTMLAttributes<HTMLElement>, "className" | "style" | "title"> {
  as?: "span" | "p" | "h1" | "h2" | "strong"
  variant?: keyof typeof textVariants
  tone?: keyof typeof tones
  weight?: "medium" | "semibold" | "bold"
  truncate?: boolean
  breakAll?: boolean
}

function Text({ as: Tag = "span", variant = "body", tone = "default", weight, truncate, breakAll, ...props }: TextProps) {
  return (
    <Tag
      className={cn(
        textVariants[variant],
        tones[tone],
        weight === "medium" && "font-medium",
        weight === "semibold" && "font-semibold",
        weight === "bold" && "font-bold",
        truncate && "truncate",
        breakAll && "break-all"
      )}
      {...props}
    />
  )
}

/** Gira o ícone filho enquanto `active`. */
function Spin({ active, children }: { active: boolean; children: React.ReactNode }) {
  return <span className={cn("inline-flex", active && "animate-spin")}>{children}</span>
}

const kpiTones = {
  primary: "bg-primary/10 text-primary",
  success: `bg-emerald-500/10 ${toneText.success}`,
  warning: `bg-amber-500/10 ${toneText.warning}`,
  info: "bg-sky-500/10 text-sky-600",
} as const

/** Ícone circular colorido usado em cartões de indicador. */
function IconBadge({ tone = "primary", children }: { tone?: keyof typeof kpiTones; children: React.ReactNode }) {
  return (
    <span className={cn("flex size-11 shrink-0 items-center justify-center rounded-full [&_svg]:size-5", kpiTones[tone])}>
      {children}
    </span>
  )
}

/** Cartão de indicador (KPI) com ícone. Com `onSelect`, ganha um botão alternável (`aria-pressed`) sobre o cartão, útil como filtro. */
function KpiCard({
  label,
  value,
  hint,
  icon,
  tone = "primary",
  highlight,
  loading,
  trend,
  selected,
  onSelect,
}: {
  label: string
  value: React.ReactNode
  hint?: React.ReactNode
  icon: React.ReactNode
  tone?: keyof typeof kpiTones
  highlight?: boolean
  /** Troca valor e dica por skeletons enquanto os dados carregam. */
  loading?: boolean
  /** Comparação com um valor anterior: linha abaixo do valor e detalhe ao passar o mouse. */
  trend?: Trend
  /** Destaca o cartão como escolhido; só tem efeito junto com `onSelect`. */
  selected?: boolean
  onSelect?: () => void
}) {
  const descricao = React.useId()
  return (
    <Card
      className={cn(
        onSelect && "relative transition-colors has-[>button:hover]:bg-[color-mix(in_oklab,var(--primary)_5%,var(--card))] has-[>button:hover]:ring-foreground/25",
        selected && "bg-[color-mix(in_oklab,var(--primary)_15%,var(--card))]! ring-2 ring-primary has-[>button:hover]:ring-primary",
      )}
    >
      <CardContent>
        <Stack gap="tight">
          <Stack direction="row" align="center" justify="between" gap="section">
            <Stack gap="tight">
              <Text variant="caption" tone="muted" weight="medium">
                {label}
              </Text>
              {loading ? (
                <Skeleton className="h-8 w-32" />
              ) : (
                <Text id={`${descricao}-valor`} variant="kpi" tone={highlight ? "success" : "default"}>
                  {value}
                </Text>
              )}
              {trend && !loading && (
                <TrendTooltip trend={trend} title={label}>
                  <TrendLine trend={trend} className="relative z-10 cursor-help" />
                </TrendTooltip>
              )}
            </Stack>
            <IconBadge tone={tone}>{icon}</IconBadge>
          </Stack>
          {hint &&
            (loading ? (
              <Skeleton className="h-4 w-24" />
            ) : (
              <Text id={`${descricao}-dica`} variant="caption" tone="muted">
                {hint}
              </Text>
            ))}
        </Stack>
      </CardContent>
      {onSelect && (
        <button
          type="button"
          aria-label={label}
          aria-describedby={loading ? undefined : [`${descricao}-valor`, hint ? `${descricao}-dica` : ""].filter(Boolean).join(" ")}
          aria-pressed={!!selected}
          onClick={onSelect}
          className="absolute inset-0 cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
        />
      )}
    </Card>
  )
}

/** Marca quadrada da plataforma (sidebar). */
function BrandMark({ children }: { children: React.ReactNode }) {
  return (
    <span data-slot="brand-mark" className="flex aspect-square size-8 items-center justify-center rounded-none bg-primary text-primary-foreground">
      {children}
    </span>
  )
}

/** Barra superior fixa da área autenticada. */
function AppHeader(props: Omit<React.ComponentProps<"header">, "className" | "style">) {
  return (
    <header
      className="@container sticky top-0 z-50 flex h-14 shrink-0 items-center border-b border-border/50 bg-background/95 px-3 backdrop-blur supports-backdrop-filter:bg-background/60 md:px-6"
      {...props}
    />
  )
}

/** Área de conteúdo das páginas autenticadas. `--table-sticky-top`: altura do `AppHeader`, onde o cabeçalho das tabelas gruda ao rolar a página. */
function AppMain(props: Omit<React.ComponentProps<"main">, "className" | "style">) {
  return <main className="@container flex min-w-0 flex-1 flex-col gap-4 p-4 md:p-6 lg:p-8 [--table-sticky-top:--spacing(14)]" {...props} />
}

/** Tela central cheia (login). */
function CenteredScreen({ children }: { children: React.ReactNode }) {
  return (
    <main className="flex min-h-screen items-center justify-center bg-muted/20 p-4">
      <div className="w-full max-w-md">{children}</div>
    </main>
  )
}

/** Aviso centralizado dentro da área autenticada (ex.: acesso negado). */
function CenteredNotice({ children }: { children: React.ReactNode }) {
  return <main className="flex items-center justify-center p-12">{children}</main>
}

/** Tela de carregamento da área autenticada. */
function LoadingScreen() {
  return (
    <main className="flex min-h-screen items-center justify-center bg-background p-6">
      <div className="flex w-full max-w-sm flex-col items-center gap-4">
        <Skeleton className="h-10 w-10 rounded-full" />
        <Skeleton className="h-4 w-48" />
        <Skeleton className="h-4 w-32" />
      </div>
    </main>
  )
}

/** Título e descrição de uma página. */
function PageHeader({ title, description }: { title: string; description?: React.ReactNode }) {
  return (
    <div>
      <Text as="h1" variant="title">
        {title}
      </Text>
      {description && (
        <Text as="p" variant="small" tone="muted">
          {description}
        </Text>
      )}
    </div>
  )
}

export { Stack, Grid, PairGrid, Show, Text, Spin, IconBadge, KpiCard, BrandMark, AppHeader, AppMain, CenteredScreen, CenteredNotice, LoadingScreen, PageHeader }
