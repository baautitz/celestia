/** Formatação das datas do ERP e do Plugin, igual no servidor e na tela, sem conversão de fuso. */

/** `AAAA-MM-DD` como `DD/MM/AAAA` (e `AAAA-MM` como `MM/AAAA`). */
export const dataBr = (data: string) => data.split("-").reverse().join("/");

/** `AAAA-MM-DD HH:MM:SS` (hora do ERP) como `DD/MM/AAAA HH:MM`. */
export const dataHora = (data: string) => {
  const [dia = "", hora = ""] = data.split(" ");
  return `${dataBr(dia)} ${hora.slice(0, 5)}`.trim();
};

/** Converte `AAAA-MM-DD` para `Date` local (meia-noite) para o `DatePicker`. */
export const paraDia = (iso: string): Date | undefined => (iso ? new Date(`${iso}T00:00:00`) : undefined);

/** Converte `Date` local para `AAAA-MM-DD`; vazio se `undefined`. */
export const paraIso = (d: Date | undefined): string =>
  d ? `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}` : "";
