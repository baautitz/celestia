# Convenções de UI

Regras de interface do `@platform/ui` e do `@platform/web`. Resumo em [AGENTS.md](../../AGENTS.md).

## Primitivos

- Todo elemento vem de `@platform/ui/components/*` (shadcn/ui sobre Base UI). Nada de HTML cru estilizado.
- Proibido criar componentes ou wrappers com `<div>` customizado sem aprovação explícita.
  - Exceção: os primitivos de layout de `packages/ui/src/components/layout.tsx` (`Stack`, `Grid`, `Show`, `Text`, `Spin`, `IconBadge`, `KpiCard`, `BrandMark`, `AppHeader`, `AppMain`, `CenteredScreen`, `CenteredNotice`, `LoadingScreen`, `PageHeader`) envolvem `<div>` por dentro, com props tipadas. Telas e Plugins os compõem e não criam novos `<div>`; um primitivo novo precisa de aprovação.
- Layout e tipografia fora de `packages/ui` usam `Stack`, `Grid`, `Show`, `Text`, `PageHeader`, `KpiCard` etc. de `@platform/ui/components/layout` (props tipadas). `pnpm check:ui` também inspeciona `integrations/*` e rejeita elementos HTML intrínsecos de layout/texto (`div`, `span`, `p`, `h1`–`h6`, `section`, `main`, ...), `className`/`style` em JSX e `Button` com `size` diferente de `"default"`/`"icon"`.
- Espaçamento: `gap` e `padding` aceitam só tokens semânticos, nunca números. `gap`: `tight` (4px, rótulo ↔ valor), `field` (8px, rótulo ↔ controle, ícone ↔ texto), `group` (12px, itens de um grupo dentro de um card), `section` (16px, blocos da página e cards entre si; padrão do `Grid` e do `AppMain`). `padding`: `compact` (8px, linhas e pílulas) e `card` (16px, igual ao padding do `Card`). Página = `<Stack gap="section">`.
- Bordas: `surface="card"` e `surface="muted"` do `Stack` já trazem borda (mesma cor do `Card`, `foreground/10`) e padding, para que barras de filtro e cards fiquem iguais. `Show` usa `on="lgUp"`/`"belowLg"` (breakpoint `lg`).
- Props aprovadas de layout e primitivos:
  - `CardHeader centered`: cabeçalho de card com título e descrição centralizados (telas de login e avisos).
  - `CardHeader compact`: reduz o espaçamento inferior do cabeçalho quando o conteúdo vem logo abaixo.
  - `Button tone="destructive" | "success"`: ação com semântica de perigo ou de confirmação sem trocar o `variant`.
  - `Stack iconTone="primary"`: colore em `primary` o ícone filho direto (ex.: ícone ao lado de um título).
  - `Stack surface="banner"`: faixa de título sem borda, com fundo suave.
  - `Stack narrow`: limita a largura a `max-w-sm` para formulários e blocos estreitos.
  - `Grid columns="split"`: duas colunas a partir de `lg` e uma embaixo da outra abaixo dele (ex.: formulário em duas colunas num diálogo `size: "full"`, que ocupa a tela toda no celular e rola quando passa da altura).
  - `MultiValueButton`: botão de seleção múltipla que mostra um valor por linha, como o seletor de Filiais em célula de tabela.
  - `ComboboxInput inTableCell`: fixa a largura do combobox para edição dentro de uma célula de tabela (no celular, ocupa a largura toda).
  - `CenteredNotice`: aviso centralizado dentro da área autenticada (ex.: acesso negado); `CenteredScreen` é para telas cheias fora dela.
- Tema: somente claro (sem theme provider).
- Fronteira: fora de `packages/ui`, `pnpm check:ui` proíbe importar `sonner`, `@base-ui/react/*` e `@/components/ui`, e `open=`/`onOpenChange=` declarativos em Dialog/Sheet/AlertDialog/Popover.

## Listas de opções

- `Select`: a lista abre com no mínimo a largura do campo e cresce até o espaço disponível na tela; opções longas quebram em mais de uma linha, nunca são cortadas. Não limite a largura da lista por `className`.
- Escolha entre resultados de uma busca (produto, usuário, cadastro grande) usa `Combobox`, não `Select`. Quando os resultados vêm do servidor, o campo é um só: `filter={null}`, `inputValue`/`onInputValueChange` controlados, busca com espera curta (cerca de 300 ms) a partir do mínimo de caracteres, e um único resultado já fica escolhido. Sem botão "Buscar" nem segundo campo. Exemplo: `integrations/inovafarma/src/produto-busca.tsx`.
- Abas (`Tabs`): `Tabs` com só a `TabsList`, controlada por `value`/`onValueChange`; o conteúdo da aba ativa vem logo abaixo, os dois dentro de `<Stack gap="section">`. Não use `Stack padding` em volta do conteúdo (a largura estoura) nem `TabsContent`, que cola o conteúdo na lista de abas. Aba ativa na URL com `useTabParam` (`@platform/ui/hooks/use-tab-param`): recebe as abas visíveis em ordem (a primeira é a padrão e fica fora da URL), grava `?tab=` com `replace` e o setter vai direto no `onValueChange`.
- Toda troca de visão (agrupamento, modo, visualização) usa o mesmo `Tabs`, mesmo dentro de uma janela. Não há botões segmentados: o `check:ui` recusa se um `ToggleGroup` voltar. Marcar várias opções ao mesmo tempo é `Checkbox`.
- Estado de sucesso em etiqueta: `Badge variant="success"` (verde), com `destructive` para o oposto.

## Revalidar depois de gravar

- Toda tela que lista dados do servidor e grava (criar, editar, excluir, salvar em lote) busca a lista de novo quando a gravação termina, **deu certo ou não**. O estado local não é a verdade: status, avisos, sugestões, totais e as outras linhas dependem do que o servidor tem agora (outra pessoa pode ter gravado, e uma gravação pode afetar outras linhas).
- Depois de uma falha, a revalidação não apaga o rascunho de quem falhou: ele continua com a `version` de quando a edição começou, e o conflito (409) segue aparecendo.
- Atualizar só a linha gravada com a resposta do `PUT` é um adiantamento para a tela responder na hora; não substitui a revalidação. Quem carrega por `useEffect` mantém uma consulta por vez (só a última resposta vale) para que uma resposta atrasada não sobrescreva a mais nova.
- Teste: depois da gravação, a lista volta do servidor com uma mudança que só a revalidação traz (por exemplo, outra linha que passou a Confirmada) e o teste espera ver isso na tela. Um teste com `UiProvider` real cobre a ida e volta de uma janela (`integrations/inovafarma/src/estoque-pre-vencidos-tab.test.tsx`).

## Botões

- Com texto: `size="default"` (ou omitir). Nunca `sm`, `xs` ou `lg`.
- Só ícone: `size="icon"`. Nunca `icon-sm` ou `icon-xs`.
- Exceção: o `X` interno do `SheetContent` (`icon-sm`), que é parte do primitivo.

## Formulários

- `<Form>`, `<FormField>`, `<FormItem>`, `<FormLabel>`, `<FormControl>`, `<FormMessage>` com `react-hook-form` e `zodResolver`.
- Rótulos sempre com `<Label>`, nunca `<label>`.
- Datas: `<DatePicker />` (dia), `<DateRangePicker />` (intervalo) e `<MonthPicker />` (mês e ano, valor `AAAA-MM`) de `@platform/ui/components/*`. Nunca `<Input type="date" | "month" | "week" | "time" | "datetime-local" />`, que abre o seletor nativo do navegador; `pnpm check:ui` rejeita. Falta um tipo de campo? Crie o componente na biblioteca em vez de usar o nativo.
- Dinheiro: `<MoneyInput />` (máscara em centavos, `R$ 0,00`). Nunca `<Input type="number" step="0.01" />`.
- Senha: `<PasswordInput />` (olho para mostrar e esconder). Nunca `<Input type="password" />`; `pnpm check:ui` rejeita.
- Busca e inputs com ícone: `InputGroup`, `InputGroupAddon`, `InputGroupInput`. Nunca `<div className="relative">` com ícone absoluto.

## UI imperativa (`useUi()`)

- Janelas (dialog/sheet), confirmações e toasts via `useUi()` de `@platform/ui/imperative/provider`, montado uma vez pelo `UiProvider` em `main.tsx`.
- Conteúdo de janela usa `useWindow()` e `WindowActions` (ações do rodapé) de `@platform/ui/imperative/use-window`.

## Sheets

- Abertos pela superfície `"sheet"` de `useUi().windows.open`. O host implementa o layout; a janela renderiza só o corpo e publica as ações com `<WindowActions>`.
- Host: `SheetContent side="right" className="flex flex-col p-0 sm:max-w-xl"`; `SheetHeader className="p-6 border-b shrink-0"`; `ScrollArea className="flex-1 min-h-0"` > `<div className="p-6 flex flex-col gap-6">`; `SheetFooter className="p-6 border-t shrink-0 flex flex-row justify-end gap-2 bg-popover"`.
- Drawer: a superfície `"drawer"` usa o mesmo layout, mas sobe de baixo (`side="bottom"`, até 85% da altura). É para ações no celular, como os filtros de um relatório.
- Submit: o botão usa `form="<id>"` e o corpo renderiza `<form id="<id>">`.
- Conteúdo longo: `ScrollArea`; strings técnicas longas (chaves de permissão) com `break-all`; controles (switches/botões) com `shrink-0`.

## Tabelas

- `DataTable` de `@platform/ui/data-table/data-table`: desktop renderiza `<Table>`, mobile renderiza `<MobileCard>` via `useIsMobile()`.
- Busca (`search`): procura nas colunas `searchable` por palavras, em qualquer ordem, sem diferenciar maiúsculas e acentos. Cada palavra digitada precisa ser exatamente uma palavra do texto ou o começo dela, sem tolerar erro de digitação (nomes parecidos não se misturam); só códigos e ids casam também no meio. Os resultados vêm do mais relevante ao menos relevante (palavra inteira, começo de palavra, meio de um código), e o empate mantém a ordem original. Uma ordenação escolhida no cabeçalho prevalece, e a relevância desempata. A lógica fica em `@platform/ui/lib/word-search`.
- Coluna com controle editável (combobox, seletor de Filiais) usa `mobileWide: true`: no `MobileCard` ocupa a linha inteira em vez de meia coluna. No celular, a busca ocupa a largura do card.
- Campos de texto têm 16px no celular (12px do `md` para cima): abaixo disso o Safari do iPhone dá zoom ao focar. Não reduza a fonte de `Input`/`Textarea` por `className`. O E2E `packages/e2e/tests/mobile.e2e.ts` confere isso e que nenhuma página fica mais larga que a tela.
- Tooltip: nunca o do navegador (`title` em elemento HTML). O `title` do `Button` já abre o tooltip do app; em outros elementos, use `<WithTooltip text={...}>`. Texto cortado pela largura da célula aparece inteiro num tooltip do `DataTable`, sem nada a configurar.
- Impressão: a prop opcional `print={{ orientation?, description? }}` liga o botão "Imprimir". Use em relatórios e registros (ex.: relatório InovaFarma, Audit Log), não em cadastros. O papel traz todas as linhas da busca e da ordenação atuais, sem paginação, sempre como tabela, com fundos, cabeçalho repetido por folha e rodapé "Emitido em" / "Página X de Y" (este só no Chrome/Edge). A escala reduz a tabela até caber na largura da folha A4. `orientation` padrão é `"portrait"`; use `"landscape"` para tabelas largas. `description` substitui a descrição no papel, por exemplo com os filtros ativos que a tela mostra fora da tabela. O botão fica desabilitado durante o carregamento, sem linhas ou com paginação no servidor.
- Comparação: a prop opcional `compare` da coluna devolve `{ previous, label, favorable? }` (ex.: o mesmo Colaborador no Período de Fechamento anterior). Requer `value` numérico e `format` numérico. No desktop, a célula inteira abre um tooltip compartilhado pela tabela (atual, anterior e variação), que não captura o mouse. No `MobileCard`, aparece uma linha abaixo do valor (`▲ 8,1% · 381`). Na impressão, nada aparece. Valores em `percent` comparam em p.p.; os demais, em variação percentual. Sem base (anterior zero), a comparação some.
- Totalizador: a prop opcional `totals` do `DataTable` exibe uma linha final com totais que **quem usa a tabela calcula**; o `DataTable` nunca soma. É um objeto `{ [key da coluna]: valor }` (modo `manual` ou tabela sem busca; recalcule a cada resposta do servidor) ou uma função `(linhasFiltradas) => objeto` (modo local: recebe as linhas da busca atual, de todas as páginas, então o total acompanha a busca; em `manual` ela só vê a página recebida). Cada valor usa o `format` da própria coluna; colunas sem entrada ficam em branco. A primeira coluna sempre mostra o rótulo "Total" (um valor dela em `totals` é ignorado). A linha vem logo após a última linha, em negrito e com borda superior destacada, sem ficar fixa na rolagem. Some com a tabela carregando ou vazia. No papel, aparece no fim da tabela impressa; no `MobileCard`, vira um card final "Total" só com as colunas que têm valor. A prop opcional `totalsCompare` (`{ [key da coluna]: { previous, label, favorable? } }`, o mesmo formato do `compare` da coluna) compara cada total com o anterior (ex.: o total do Período anterior): tooltip na célula do desktop e linha abaixo do valor no card "Total" do `MobileCard`; na impressão, nada aparece. Veja o termo Totalizador em `packages/ui/GLOSSARY.md`.
- `rowActions` são filtradas pelas permissões do usuário; sem ação permitida, omitir o botão `...` e a coluna de ações. Nunca exibir slug técnico como fallback.

## KPIs

- `KpiCard` aceita `trend={{ current, previous, label, format, favorable? }}`: uma linha `▲ 12,2%` abaixo do valor e, ao passar o mouse, o mesmo detalhe do tooltip da tabela. `favorable` define a cor: `up` (padrão) pinta a alta de verde, `down` de vermelho (ex.: Descontos, CMV %) e `neutral` não pinta.
- `KpiCard` é selecionável ou não: sem `onSelect` é só um cartão de leitura; com `onSelect` e `selected` vira filtro: um botão alternável (`aria-pressed`, nome = `label`) sobre o cartão. O cartão escolhido tem borda `primary` e o mesmo fundo da linha selecionada da `DataTable` (`primary` a 15%); no hover, o fundo da linha em hover (5%). Use esse padrão em todo cartão que funciona como filtro. Clicar no cartão ativo de novo limpa o filtro; quem usa decide o que o filtro faz.

## Cabeçalho

- Ações primárias da página (`Atualizar`, `+ Novo...`) vão para a barra superior via `<HeaderActions>` (`@platform/ui/context/header-actions`, usável também por Plugins), liberando espaço vertical para as tabelas.

## Menus

- `DropdownMenu`: largura `w-auto min-w-48` e `whitespace-nowrap` nos itens.

## Atualização do SPA

- Uma versão nova entra sozinha, sem aviso (`packages/web/src/lib/app-version.ts`): com ela no servidor, mudar de página carrega o documento inteiro, e uma tela cujo arquivo sumiu recarrega a página uma vez. Nada recarrega com janela aberta ou com `useLeaveGuard` armado: tela com edição fora de janela precisa dele.
