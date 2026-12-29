import * as React from "react"
import { Tooltip as TooltipPrimitive } from "@base-ui/react/tooltip"

import { cn } from "../lib/utils"
import { formatCurrency, formatDecimal, formatNumber, formatPercent } from "../lib/format"
import { Tooltip, TooltipContent, TooltipTrigger } from "./tooltip"

export type TrendFormat = "currency" | "decimal" | "number" | "percent"

/** Valor atual comparado a um anterior (ex.: o Período de Fechamento anterior). */
export interface Trend {
  current: number
  previous: number
  /** Rótulo do valor anterior no detalhe (ex.: nome do Período). */
  label: string
  /** `percent` compara em pontos percentuais; os demais, em variação percentual. */
  format: TrendFormat
  /** Direção boa: `up` (padrão) pinta a alta de verde, `down` de vermelho, `neutral` não pinta. */
  favorable?: "up" | "down" | "neutral"
}

const oneDecimal = new Intl.NumberFormat("pt-BR", { minimumFractionDigits: 1, maximumFractionDigits: 1 })

function formatFull(value: number, format: TrendFormat): string {
  if (format === "currency") return formatCurrency(value)
  if (format === "decimal") return formatDecimal(value)
  if (format === "percent") return formatPercent(value)
  return formatNumber(value)
}

/** Valor anterior curto, sem centavos, para caber ao lado da variação no MobileCard. */
function formatShort(value: number, format: TrendFormat): string {
  if (format === "percent") return formatPercent(value)
  return formatNumber(format === "number" ? value : Math.round(value))
}

const toneClass = {
  favorable: "text-emerald-600",
  unfavorable: "text-destructive",
  neutral: "text-muted-foreground",
} as const

/**
 * Seta, variação e tom de uma tendência; `undefined` quando não há base de comparação
 * (anterior zero em variação percentual).
 */
function describeTrend({ current, previous, format, favorable = "up" }: Trend) {
  const points = format === "percent"
  if (!points && previous === 0) return undefined
  const delta = points ? current - previous : ((current - previous) / Math.abs(previous)) * 100
  const rounded = Math.round(delta * 10) / 10
  const amount = `${oneDecimal.format(Math.abs(rounded))}${points ? " p.p." : "%"}`
  if (rounded === 0) return { text: amount, tone: toneClass.neutral }
  const up = rounded > 0
  const tone =
    favorable === "neutral" ? toneClass.neutral : up === (favorable === "up") ? toneClass.favorable : toneClass.unfavorable
  return { text: `${up ? "▲" : "▼"} ${amount}`, tone }
}

interface TrendDetailProps {
  trend: Trend
  title: string
}

type TrendDetailSide = React.ComponentProps<typeof TooltipContent>["side"]

/** Cartão claro do detalhe; não captura o mouse. */
const detailClass =
  "pointer-events-none grid min-w-40 items-start gap-1.5 border border-border/50 bg-background text-foreground shadow-xl **:data-[side]:hidden"

function DetailRow({ label, value }: { label: string; value: string }) {
  return (
    <span className="flex justify-between gap-4">
      <span className="text-muted-foreground">{label}</span>
      <span className="font-mono font-medium tabular-nums">{value}</span>
    </span>
  )
}

/** Tooltip com título e linhas de rótulo e valor, no mesmo estilo do `TrendTooltip`, quando não há uma variação a mostrar. */
function DetailTooltip({ title, rows, children }: { title: string; rows: { label: string; value: string }[]; children: React.ReactElement }) {
  return (
    <Tooltip disableHoverablePopup>
      <TooltipTrigger closeOnClick={false} render={children} />
      <TooltipContent className={detailClass}>
        <span className="font-medium">{title}</span>
        {rows.map((r) => (
          <DetailRow key={r.label} {...r} />
        ))}
      </TooltipContent>
    </Tooltip>
  )
}

/**
 * Detalhe no estilo do `ChartTooltipContent`, sem a seta escura do primitivo. Não captura o mouse,
 * para ir de uma célula a outra sem o tooltip ficar no caminho.
 */
function TrendDetail({ trend, title, side }: TrendDetailProps & { side?: TrendDetailSide }) {
  const described = describeTrend(trend)
  if (!described) return null
  return (
    <TooltipContent side={side} className={detailClass}>
      <span className="font-medium">{title}</span>
      <DetailRow label="Atual" value={formatFull(trend.current, trend.format)} />
      <DetailRow label={trend.label} value={formatFull(trend.previous, trend.format)} />
      <span className={cn("font-medium", described.tone)}>{described.text}</span>
    </TooltipContent>
  )
}

/** Detalhe da tendência aberto ao passar o mouse sobre `children`. */
function TrendTooltip({ trend, title, children }: TrendDetailProps & { children: React.ReactElement }) {
  if (!describeTrend(trend)) return children
  return (
    <Tooltip disableHoverablePopup>
      <TooltipTrigger closeOnClick={false} render={children} />
      <TrendDetail trend={trend} title={title} />
    </Tooltip>
  )
}

type TrendTooltipHandle = TooltipPrimitive.Handle<TrendDetailProps>

/** Um tooltip para muitos gatilhos (ex.: todas as células de uma tabela), em vez de um por gatilho. */
function useTrendTooltipHandle(): TrendTooltipHandle {
  const [handle] = React.useState(() => TooltipPrimitive.createHandle<TrendDetailProps>())
  return handle
}

/**
 * Tooltip compartilhado pelos `TrendTooltipTrigger` do mesmo `handle` (células de tabela). Abre para baixo:
 * para cima, cobriria o cabeçalho grudado da tabela.
 */
function SharedTrendTooltip({ handle }: { handle: TrendTooltipHandle }) {
  return (
    <TooltipPrimitive.Root handle={handle} disableHoverablePopup>
      {({ payload }) => payload && <TrendDetail {...payload} side="bottom" />}
    </TooltipPrimitive.Root>
  )
}

/** Faz de `children` um gatilho do tooltip compartilhado; sem base de comparação, devolve `children`. */
function TrendTooltipTrigger({
  handle,
  trend,
  title,
  children,
}: TrendDetailProps & { handle: TrendTooltipHandle; children: React.ReactElement }) {
  if (!describeTrend(trend)) return children
  // `closeOnClick={false}`: clicar na célula (selecionar/expandir a linha) não fecha o detalhe.
  return <TooltipTrigger data-own-tooltip="" handle={handle} payload={{ trend, title }} closeOnClick={false} render={children} />
}

/**
 * Linha visível da tendência (ex.: "▲ 12,2%"); com `showPrevious`, acrescenta o valor anterior
 * curto (ex.: "▲ 12,2% · 11.000"). Não renderiza nada sem base de comparação.
 */
function TrendLine({ trend, showPrevious, ...props }: { trend: Trend; showPrevious?: boolean } & React.ComponentProps<"span">) {
  const described = describeTrend(trend)
  if (!described) return null
  return (
    <span {...props} className={cn("text-xs font-medium tabular-nums", described.tone, props.className)}>
      {showPrevious ? `${described.text} · ${formatShort(trend.previous, trend.format)}` : described.text}
    </span>
  )
}

export { DetailTooltip, TrendLine, TrendTooltip, SharedTrendTooltip, TrendTooltipTrigger, useTrendTooltipHandle }
