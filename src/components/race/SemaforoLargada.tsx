/**
 * DYN-UX01 — SEMÁFORO DE LARGADA EM FAIXA PRÓPRIA (01/01/2027)
 * DYN-UX01B — A LUZ PASSA A DEPENDER DO GRID MEDIDO (01/01/2027)
 *
 * O QUE ESTAVA ERRADO (UX01): o semáforo era desenhado DENTRO do canvas, no
 * centro-alto da pista. No celular descia para y=118 e ocupava 96 px de altura
 * sobre a área da disputa. O dono pediu uma faixa horizontal acima do canvas.
 *
 * O QUE ESTAVA ERRADO (UX01B): a faixa mostrava "POSICIONANDO" para sempre
 * porque eu passava `gridCompleto={null}` — ninguém media o grid. Agora a cena
 * mede (`medirGridDaCena` → `medirGrid`) e manda `posicionados/total` reais.
 * A primeira luz só acende com `todosPosicionados === true`, e a faixa DIZ
 * quantos ainda faltam.
 *
 * ESTE COMPONENTE NÃO TEM RELÓGIO E NÃO SIMULA NADA. Recebe `fase`, `luzes` e
 * `grid` da cena e só desenha. A contagem roda em `avancarLargada`, que já
 * defende o tempo real em 1x/2x/4x.
 */

import type { FaseDaLargada } from '@/services/largada'

export interface SemaforoLargadaProps {
  fase: FaseDaLargada
  /** Quantas colunas estão acesas (0..5), vindo de `EstadoDaLargada.luzes`. */
  luzes: number
  /**
   * Medição real do grid, vinda do estado físico da cena.
   * `null` = ainda não medido (primeiro quadro).
   */
  grid: { posicionados: number; total: number; todosPosicionados: boolean } | null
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

export function SemaforoLargada({
  fase,
  luzes,
  grid,
  faltaApresentacaoS = null,
  etapaApresentacao = null,
  circuitoNome,
  className = '',
}: SemaforoLargadaProps) {
  // Depois da largada a faixa some e a área volta para a pista (UXB-T12).
  if (fase === 'CORRIDA') return null

  const naApresentacao = fase === 'APRESENTACAO'
  const naGrade = fase === 'GRADE'
  const naContagem = fase === 'LUZES'

  // REGRA DO GRID: só acende com a medição CONFIRMANDO todos posicionados.
  // `null` (não medido) não acende. É a exigência do dono: nenhum temporizador
  // independente decide isto — a fonte é `medirGrid`, sobre os carros da cena.
  const podeAcender = grid != null && grid.todosPosicionados
  const acesas = podeAcender ? Math.max(0, Math.min(COLUNAS, luzes)) : 0
  const faltam = grid ? Math.max(0, grid.total - grid.posicionados) : 0

  const rotulo = naApresentacao
    ? 'VOLTA DE APRESENTAÇÃO'
    : naGrade
      ? podeAcender
        ? 'NA GRADE'
        : faltam > 0
          ? `POSICIONANDO · FALTAM ${faltam}`
          : 'POSICIONANDO NO GRID'
      : podeAcender
        ? acesas >= COLUNAS
          ? 'LARGADA IMINENTE'
          : `LUZES ${acesas}/${COLUNAS}`
        : `POSICIONANDO · FALTAM ${faltam}`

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
            : grid
              ? `${grid.posicionados}/${grid.total} no grid`
              : circuitoNome || ''}
        </div>
      </div>

      {/*
        AS CINCO COLUNAS.
        Na apresentação elas NÃO aparecem: um pórtico apagado por 100 s não
        informa nada, e o dono pediu "só uma indicação compacta dessa fase".
        Na GRADE aparecem apagadas, o que já sinaliza "vai começar".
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
