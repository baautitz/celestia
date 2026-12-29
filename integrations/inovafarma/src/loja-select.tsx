import { Alert, AlertDescription, AlertTitle } from "@platform/ui/components/alert";
import { Label } from "@platform/ui/components/label";
import { Stack } from "@platform/ui/components/layout";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@platform/ui/components/select";
import type { LojaOpcao } from "./loja-opcao";

const nomeDaLoja = (l: LojaOpcao) => l.nome || `Filial ${l.codigo}`;

/** Valor da opção que junta todas as Filiais da lista. */
export const TODAS_AS_LOJAS = "all";

/**
 * Escolha da Filial (pelo código, como texto) entre as Filiais da lista. Com `todas`, a primeira opção (valor
 * `TODAS_AS_LOJAS`) junta todas, com esse rótulo.
 */
export function LojaSelect({ lojas, value, onChange, todas }: { lojas: LojaOpcao[]; value: string; onChange: (codigo: string) => void; todas?: string }) {
  return (
    <Stack gap="field">
      <Label>Filial</Label>
      <Select value={value} onValueChange={(v) => v && onChange(v)}>
        <SelectTrigger aria-label="Filial">
          <SelectValue>{(v: string) => (v === TODAS_AS_LOJAS && todas ? todas : lojas.find((l) => String(l.codigo) === v)?.nome || `Filial ${v}`)}</SelectValue>
        </SelectTrigger>
        <SelectContent>
          {todas && <SelectItem value={TODAS_AS_LOJAS}>{todas}</SelectItem>}
          {lojas.map((l) => (
            <SelectItem key={l.codigo} value={String(l.codigo)}>
              {nomeDaLoja(l)}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </Stack>
  );
}

/** Aviso de quem não tem Filiais no Vínculo. */
export function SemLojas() {
  return (
    <Alert variant="destructive">
      <AlertTitle>Sem Filiais</AlertTitle>
      <AlertDescription>Seu Usuário não está vinculado a um Colaborador com Filiais. Peça o vínculo a quem administra os Colaboradores.</AlertDescription>
    </Alert>
  );
}
