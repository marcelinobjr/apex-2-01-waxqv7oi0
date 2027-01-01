/**
 * DYN-UX01 — SEMÁFORO DE LARGADA EM FAIXA PRÓPRIA (01/01/2027)
 *
 * O QUE ESTAVA ERRADO: o semáforo era desenhado DENTRO do canvas, no centro-alto
 * da pista. No celular ele descia para y=118 e ocupava 96 px de altura sobre a
 * área da disputa — e no desktop ficava em cima do traçado. O dono pediu:
 * "remover o semáforo sobreposto ao centro da pista; criar uma faixa horizontal
 * exclusiva acima do canvas".
 *
 * O QUE ESTE COMPONENTE FAZ: é a faixa. Ele NÃO tem relógio próprio e NÃO
 * simula nada — recebe `fase` e `luzes` da máquina que já existe em
 * `largada.ts` (`APRESENTACAO -> GRADE -> LUZES -> CORRIDA`) e só desenha.
 *
 * Por que receber de fora, e não ter relógio próprio:
 *   - a contagem tem de rodar em TEMPO REAL em 1x/2x/4x, e isso já está em
 *     `avancarLargada` (divide o passo pela velocidade nas fases da contagem);
 *   - um segundo relógio aqui criaria duas contagens para a mesma largada — o
 *     mesmo defeito dos dois relógios da corrida ao vivo (DYN-00A H1).
 *
 * O QUE ELE MOSTRA, por fase:
 *   APRESENTACAO -> indicação compacta ("VOLTA DE APRESENTAÇÃO · mm:ss")
 *   GRADE        -> 5 colunas apagadas, "NA GRADE"
 *   LUZES        -> as colunas acendendo uma a uma, 2 luzes por coluna
 *   CORRIDA      -> desaparece (a faixa devolve a área para a pista)
 *
 * A PRIMEIRA LUZ E O GRID COMPLETO (UX-T04): `gridCompleto` vem de fora. Se a
 * lógica atual não permitir confirmar que todos os participantes válidos estão
 * posicionados, o pai passa `null` — e a faixa mostra "POSICIONANDO" sem acender
 * nada. Nada aqui inventa uma confirmação que o motor não deu.
 */

import type { FaseDaLargada } from '@/services/largada'

export interface SemaforoLargadaProps {
  fase: FaseDaLargada
  /** Quantas colunas estão acesas (0..5), vindo de `EstadoDaLargada.luzes`. */
  luzes: number
  /**
   * `true` = todos os participantes válidos estão posicionados.
   * `false` = ainda há carro se posicionando -> não acende.
   * `null` = o motor não informa -> mostra "POSICIONANDO", não acende.
   */
  gridCompleto: boolean | null
  /** Segundos que faltam para a volta de apresentação terminar, se houver. */
  faltaApresentacaoS?: number | null
  /** Etapa da volta de apresentação, para o texto compacto. */
  etapaApresentacao?: string | null
  /** Nome do circuito, para a faixa não ficar vazia na apresentação. */
  circuitoNome?: string
  className?: string
}

/** 5 colunas, 2 luzes empilhadas em cada — como o pórtico real. */
const COLUNAS = 5
const LUZES_POR_COLUNA = 2

function formatarFalta(segundos: number): string {
  const s = Math.max(0, Math.floor(segundos))
  const mm = Math.floor(s / 60)
  const ss = s - mm * 60
  return `${mm}:${String(ss).padStart(2, '0')}`
}

/**
 * A faixa. Altura fixa e pequena, para não roubar a pista no celular:
 * no celular ela ocupa ~44 px; no desktop, ~52 px.
 */
export function SemaforoLargada({
  fase,
  luzes,
  gridCompleto,
  faltaApresentacaoS = null,
  etapaApresentacao = null,
  circuitoNome,
  className = '',
}: SemaforoLargadaProps) {
  // Depois da largada a faixa some e a área volta para a pista (UX-T06/T07).
  if (fase === 'CORRIDA') return null

  const naApresentacao = fase === 'APRESENTACAO'
  const naGrade = fase === 'GRADE'
  const naContagem = fase === 'LUZES'

  // REGRA DO GRID COMPLETO: só acende quando o pai CONFIRMA.
  // `null` (não sei) e `false` (ainda posicionando) não acendem nada.
  const podeAcender = gridCompleto === true
  const acesas = podeAcender ? Math.max(0, Math.min(COLUNAS, luzes)) : 0

  const rotulo = naApresentacao
    ? 'VOLTA DE APRESENTAÇÃO'
    : naGrade
      ? podeAcender
        ? 'NA GRADE'
        : 'POSICIONANDO NO GRID'
      : podeAcender
        ? acesas >= COLUNAS
          ? 'LARGADA IMINENTE'
          : `LUZES ${acesas}/${COLUNAS}`
        : 'POSICIONANDO NO GRID'

  const corRotulo = naApresentacao
    ? 'text-amber-300'
    : naGrade || !podeAcender
      ? 'text-slate-300'
      : 'text-red-300'

  return (
    <div
      className={`flex items-center gap-2 rounded-xl border border-border/60 bg-black/70 px-2 py-1 backdrop-blur ${className}`}
      role="status"
      aria-live="polite"
      aria-label={`Semáforo de largada: ${rotulo}`}
    >
      {/* Identificação esportiva compacta */}
      <div className="min-w-0 flex-1">
        <div
          className={`text-[9px] font-black uppercase tracking-widest leading-none ${corRotulo}`}
        >
          {rotulo}
        </div>
        <div className="text-[9px] font-mono text-muted-foreground truncate leading-tight mt-0.5">
          {naApresentacao && faltaApresentacaoS != null
            ? `${etapaApresentacao || 'AQUECENDO'} · ${formatarFalta(faltaApresentacaoS)}`
            : circuitoNome || ''}
        </div>
      </div>

      {/*
        AS CINCO COLUNAS.
        Na apresentação elas NÃO aparecem (a faixa mostra só o texto compacto),
        porque ainda não há contagem — e um pórtico apagado por 100 s não informa
        nada. Na GRADE aparecem apagadas, o que já sinaliza "vai começar".
      */}
      {!naApresentacao && (
        <div className="flex items-center gap-1 shrink-0" aria-hidden="true">
          {Array.from({ length: COLUNAS }).map((_, coluna) => {
            const acesa = coluna < acesas
            return (
              <div key={coluna} className="flex flex-col gap-[2px]">
                {Array.from({ length: LUZES_POR_COLUNA }).map((__, luz) => (
                  <span
                    key={luz}
                    className={`block rounded-full transition-colors duration-100 ${
                      acesa ? 'bg-red-500 shadow-[0_0_6px_2px_rgba(239,68,68,0.55)]' : 'bg-white/12'
                    }`}
                    style={{ width: 9, height: 9 }}
                  />
                ))}
              </div>
            )
          })}
        </div>
      )}

      {/* Contagem regressiva só na apresentação, como pedido: "indicação compacta" */}
      {naApresentacao && (
        <div className="shrink-0 font-mono text-[11px] font-bold text-amber-300 tabular-nums">
          {faltaApresentacaoS != null ? formatarFalta(faltaApresentacaoS) : '—'}
        </div>
      )}

      {/* Marca do APEX: monograma, na cor primária */}
      {!naApresentacao && naContagem && (
        <span className="shrink-0 font-mono text-[9px] font-black text-cyan-400">AX</span>
      )}
    </div>
  )
}

export default SemaforoLargada
