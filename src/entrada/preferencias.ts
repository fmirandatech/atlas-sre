/**
 * O papel e a Ponte de cada pessoa, por pacote: o papel geral (das boas-vindas) vale onde a pessoa não
 * escolheu outro; num pacote, o papel e a Ponte dela vencem. Puras.
 */
export interface DoPacote { funcao?: string | null; ponte?: string[] | null }
/** tema: o tema que a conta escolheu (id), o mesmo em todos os pacotes; null = o padrão da instalação. */
export interface PreferenciasConta { funcao: string | null; ponte: string[] | null; pacotes: Record<string, DoPacote>; tema?: string | null }
export interface Efetiva { funcao: string | null; ponte: string[] | null; funcao_geral: string | null; do_pacote: boolean }

/** O que vale num pacote. A Ponte geral só vale quando o papel é o geral (uma Ponte de DevOps não serve ao Dev). */
export function preferenciaEfetiva(p: PreferenciasConta, pacote: string | null | undefined): Efetiva {
  const doP = pacote ? p.pacotes?.[pacote] : undefined;
  const temPapel = !!doP?.funcao, temPonte = !!doP?.ponte?.length;
  return {
    funcao: doP?.funcao || p.funcao,
    ponte: temPonte ? doP!.ponte! : temPapel && doP!.funcao !== p.funcao ? null : p.ponte,
    funcao_geral: p.funcao,
    do_pacote: temPapel || temPonte,
  };
}

/** Grava a mudança de um pacote no mapa. Trocar o papel sem mandar a Ponte zera a Ponte dele; "limpar" tira o pacote. */
export function aplicarNoPacote(mapa: Record<string, DoPacote>, pacote: string, m: DoPacote & { limpar?: boolean }): Record<string, DoPacote> {
  const { [pacote]: atual, ...resto } = mapa ?? {};
  if (m.limpar) return resto;
  const novo: DoPacote = { ...(atual ?? {}) };
  if (m.funcao !== undefined) { if (m.funcao !== novo.funcao && m.ponte === undefined) delete novo.ponte; novo.funcao = m.funcao; }
  if (m.ponte !== undefined) novo.ponte = m.ponte;
  for (const k of Object.keys(novo) as (keyof DoPacote)[]) if (novo[k] === null || novo[k] === undefined) delete novo[k];
  return Object.keys(novo).length ? { ...resto, [pacote]: novo } : resto;
}
