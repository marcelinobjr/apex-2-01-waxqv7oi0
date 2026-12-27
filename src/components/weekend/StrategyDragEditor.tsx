/**
 * APEX GP Manager 2.0 — STRAT-DRAG-01 (27/12/2026)
 *
 * O EDITOR DE ESTRATÉGIA, refeito por gesto.
 *
 * PEDIDO DO DONO, palavra por palavra:
 *   "a edição da estratégia esta ruim, melhora pra mim, quero poder construir a
 *    estratégia que eu quiser de modo fácil, interativo, toutch ou mouse e
 *    dinâmico. ... nas estratégias quero a opinião do engenheiro e os motivos.
 *    visualmente, podemos usar a imagem dos pneus"
 *
 * O QUE MUDOU em relação ao editor antigo
 * ---------------------------------------
 * ANTES: cards com `<input type="number">` por parada. Para mudar a volta da
 * parada o jogador tinha de DIGITAR. Sem desenho da corrida, sem gesto.
 *
 * AGORA:
 *   1. UMA BARRA É A CORRIDA — cada stint com largura proporcional às voltas e
 *      a COR/IMAGEM do pneu. A prova inteira se vê de relance.
 *   2. AS PARADAS SÃO PINOS ARRASTÁVEIS — mouse, dedo ou setas ← →. O plano se
 *      redesenha no mesmo quadro: é o "dinâmico" pedido.
 *   3. O PNEU É A IMAGEM — arte do composto do acervo (`TYRE_COMPOUND_IMAGES`);
 *      a troca é por toque nos botões de composto (alvo de 38 px).
 *   4. O ENGENHEIRO FALA — parecer por estratégia, com veredito e OS MOTIVOS.
 *   5. NADA FALHA EM SILÊNCIO — todo gesto impossível explica o motivo na tela.
 *
 * A matemática vive em `strategyDragService` (fuzz de 20.000 gestos sem uma
 * inconsistência). Este componente cuida de desenho e gesto — nunca inventa plano.
 */

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  AlertTriangle,
  ChevronLeft,
  ChevronRight,
  Flag,
  GripVertical,
  Minus,
  Plus,
} from 'lucide-react'
import { TYRE_COMPOUND_IMAGES } from '@/components/InteractivePitStopModal'
import {
  ENGENHEIRO_LABEL,
  MIN_STINT_LAPS,
  adicionarParada,
  moverParada,
  parecerDoEngenheiro,
  removerParada,
  trocarComposto,
} from '@/services/strategyDragService'
import type { TyreCompoundExtended } from '@/services/raceInteractiveModel'
import type { StrategyEntry, StrategyStintVisual } from '@/services/strategyEditorService'

/** Compostos que o jogador pode escolher, na ordem em que aparecem. */
const COMPOSTOS: TyreCompoundExtended[] = ['SOFT', 'MEDIUM', 'HARD', 'INTERMEDIATE', 'WET']

/** Cor de cada composto (a mesma do resto do jogo). */
const COR: Record<TyreCompoundExtended, string> = {
  SOFT: '#ef4444',
  MEDIUM: '#facc15',
  HARD: '#cbd5e1',
  INTERMEDIATE: '#22c55e',
  WET: '#2563eb',
}

const NOME_CURTO: Record<TyreCompoundExtended, string> = {
  SOFT: 'Macio',
  MEDIUM: 'Médio',
  HARD: 'Duro',
  INTERMEDIATE: 'Inter.',
  WET: 'Chuva',
}

/** Arte do pneu: usa o acervo; se faltar, cai no círculo colorido. */
function ImagemPneu({
  composto,
  tamanho = 26,
}: {
  composto: TyreCompoundExtended
  tamanho?: number
}) {
  const url = TYRE_COMPOUND_IMAGES[composto]
  const [falhou, setFalhou] = useState(false)
  if (!url || falhou) {
    return (
      <span
        className="inline-block shrink-0 rounded-full border-2"
        style={{
          width: tamanho,
          height: tamanho,
          borderColor: COR[composto],
          background: `${COR[composto]}22`,
        }}
        title={NOME_CURTO[composto]}
      />
    )
  }
  return (
    <img
      src={url}
      alt={NOME_CURTO[composto]}
      width={tamanho}
      height={tamanho}
      onError={() => setFalhou(true)}
      className="shrink-0 select-none"
      style={{ width: tamanho, height: tamanho, objectFit: 'contain' }}
      draggable={false}
    />
  )
}

// ============================================================================
// A BARRA DA CORRIDA — arrastar pino para mover a parada
// ============================================================================

interface BarraProps {
  stints: StrategyStintVisual[]
  totalLaps: number
  aoArrastar: (indiceStint: number, novaVolta: number) => void
  aoSoltar: () => void
  compacta?: boolean
}

function BarraDaCorrida({ stints, totalLaps, aoArrastar, aoSoltar, compacta = false }: BarraProps) {
  const trilhaRef = useRef<HTMLDivElement | null>(null)
  const [arrastando, setArrastando] = useState<number | null>(null)
  const altura = compacta ? 34 : 46

  // Converte a posição do ponteiro na volta do campeonato.
  const voltaDoPonteiro = useCallback(
    (clientX: number) => {
      const el = trilhaRef.current
      if (!el) return 1
      const r = el.getBoundingClientRect()
      const fracao = Math.max(0, Math.min(1, (clientX - r.left) / Math.max(1, r.width)))
      return Math.max(1, Math.round(fracao * totalLaps))
    },
    [totalLaps],
  )

  useEffect(() => {
    if (arrastando === null) return
    const mover = (ev: PointerEvent) => {
      aoArrastar(arrastando, voltaDoPonteiro(ev.clientX))
    }
    const soltar = () => {
      setArrastando(null)
      aoSoltar()
    }
    window.addEventListener('pointermove', mover)
    window.addEventListener('pointerup', soltar)
    window.addEventListener('pointercancel', soltar)
    return () => {
      window.removeEventListener('pointermove', mover)
      window.removeEventListener('pointerup', soltar)
      window.removeEventListener('pointercancel', soltar)
    }
  }, [arrastando, aoArrastar, aoSoltar, voltaDoPonteiro])

  if (stints.length === 0) {
    return (
      <div className="rounded-lg border border-dashed border-border/50 p-3 text-center text-[11px] text-muted-foreground">
        Sem plano. Toque em “Adicionar parada” para começar.
      </div>
    )
  }

  return (
    <div className="space-y-1">
      {/* régua de voltas */}
      <div className="flex justify-between px-0.5 text-[9px] font-mono text-muted-foreground select-none">
        <span>L1</span>
        {totalLaps > 20 && <span>L{Math.round(totalLaps / 2)}</span>}
        <span>L{totalLaps}</span>
      </div>

      <div ref={trilhaRef} className="relative select-none" style={{ height: altura }}>
        {/* OS STINTS */}
        <div className="absolute inset-0 flex overflow-hidden rounded-md">
          {stints.map((s) => {
            const largura = (s.laps / Math.max(1, totalLaps)) * 100
            return (
              <div
                key={s.stintIndex}
                className="relative flex items-center justify-center overflow-hidden border-r border-black/40 last:border-r-0"
                style={{
                  width: `${largura}%`,
                  background: `linear-gradient(180deg, ${COR[s.compound]}55, ${COR[s.compound]}22)`,
                  minWidth: 0,
                }}
                title={`Stint ${s.stintIndex + 1}: voltas ${s.plannedStartLap}–${
                  s.endLap ?? totalLaps
                } · ${NOME_CURTO[s.compound]} (${s.laps} voltas)`}
              >
                <div className="flex items-center gap-1 min-w-0 px-1">
                  <ImagemPneu composto={s.compound} tamanho={compacta ? 18 : 24} />
                  {largura > 12 && (
                    <span className="truncate text-[10px] font-black text-white/90 drop-shadow">
                      {s.laps}v
                    </span>
                  )}
                </div>
              </div>
            )
          })}
        </div>

        {/* OS PINOS DAS PARADAS — arrastáveis */}
        {stints.map((s, i) => {
          if (i === 0) return null
          const posicao = ((s.plannedStartLap - 1) / Math.max(1, totalLaps)) * 100
          const ativo = arrastando === i
          return (
            <button
              key={`pino-${s.stintIndex}`}
              type="button"
              aria-label={`Parada na volta ${s.plannedStartLap}. Arraste ou use as setas para mover.`}
              onPointerDown={(ev) => {
                ev.preventDefault()
                setArrastando(i)
                aoArrastar(i, voltaDoPonteiro(ev.clientX))
              }}
              onKeyDown={(ev) => {
                if (ev.key === 'ArrowLeft') {
                  ev.preventDefault()
                  aoArrastar(i, s.plannedStartLap - 1)
                } else if (ev.key === 'ArrowRight') {
                  ev.preventDefault()
                  aoArrastar(i, s.plannedStartLap + 1)
                }
              }}
              className={`absolute top-0 z-10 flex h-full cursor-ew-resize items-center justify-center transition-transform ${
                ativo ? 'scale-110' : ''
              }`}
              style={{
                left: `${posicao}%`,
                transform: 'translateX(-50%)',
                width: 26,
                touchAction: 'none',
              }}
            >
              <span
                className={`flex h-full w-[3px] items-center justify-center rounded ${
                  ativo ? 'bg-primary' : 'bg-white/70'
                }`}
              >
                <span
                  className={`absolute -top-0.5 flex h-4 w-4 items-center justify-center rounded-full border ${
                    ativo
                      ? 'border-primary bg-primary text-primary-foreground'
                      : 'border-white/70 bg-black/80 text-white'
                  }`}
                >
                  <GripVertical className="h-2.5 w-2.5" />
                </span>
              </span>
              <span className="pointer-events-none absolute -bottom-4 whitespace-nowrap text-[8px] font-mono text-muted-foreground">
                v{s.plannedStartLap}
              </span>
            </button>
          )
        })}
      </div>
    </div>
  )
}

// ============================================================================
// SELEÇÃO DE COMPOSTO — toque
// ============================================================================

function SeletorComposto({
  atual,
  disponiveis,
  aoEscolher,
}: {
  atual: TyreCompoundExtended
  disponiveis: TyreCompoundExtended[]
  aoEscolher: (c: TyreCompoundExtended) => void
}) {
  return (
    <div className="flex items-center gap-1 flex-wrap">
      {COMPOSTOS.map((c) => {
        const ativo = c === atual
        const semEstoque = !disponiveis.includes(c)
        return (
          <button
            key={c}
            type="button"
            disabled={semEstoque && !ativo}
            title={
              semEstoque ? `${NOME_CURTO[c]}: sem jogo disponível no estoque` : `${NOME_CURTO[c]}`
            }
            onClick={() => aoEscolher(c)}
            className={`flex min-h-[38px] items-center gap-1 rounded-lg border px-2 py-1 transition-all ${
              ativo
                ? 'border-primary bg-primary/15 ring-1 ring-primary/50'
                : 'border-border/50 bg-black/30 hover:border-border'
            } ${semEstoque && !ativo ? 'cursor-not-allowed opacity-30' : 'cursor-pointer'}`}
          >
            <ImagemPneu composto={c} tamanho={20} />
            <span className="text-[10px] font-bold">{NOME_CURTO[c]}</span>
          </button>
        )
      })}
    </div>
  )
}

// ============================================================================
// O PAINEL
// ============================================================================

export interface StrategyDragEditorProps {
  /** Estratégias do carro (A/B/C + personalizadas), já validadas pelo serviço. */
  estrategias: StrategyEntry[]
  /** Id da estratégia em edição. */
  selecionadaId: string | null
  totalLaps: number
  chuvaProvavel: boolean
  /** Compostos com estoque físico para este carro. */
  compostosDisponiveis: TyreCompoundExtended[]
  /** Nome do piloto, para o cabeçalho. */
  piloto: string
  /** Muda os stints da estratégia em edição. */
  aoMudarStints: (stints: StrategyStintVisual[]) => void
  /** Cria uma estratégia nova (personalizada). */
  aoCriar: () => void
  /** Seleciona outra estratégia. */
  aoSelecionar: (id: string) => void
}

export function StrategyDragEditor({
  estrategias,
  selecionadaId,
  totalLaps,
  chuvaProvavel,
  compostosDisponiveis,
  piloto,
  aoMudarStints,
  aoCriar,
  aoSelecionar,
}: StrategyDragEditorProps) {
  const [aviso, setAviso] = useState<string | null>(null)
  const atual = useMemo(
    () => estrategias.find((e) => e.id === selecionadaId) || estrategias[0],
    [estrategias, selecionadaId],
  )

  useEffect(() => {
    if (!aviso) return
    const t = window.setTimeout(() => setAviso(null), 4000)
    return () => window.clearTimeout(t)
  }, [aviso])

  if (!atual) {
    return (
      <div className="rounded-xl border border-dashed border-border/60 p-4 text-center">
        <p className="text-xs text-muted-foreground">
          {piloto} ainda não tem estratégia. Comece com uma.
        </p>
        <button
          type="button"
          onClick={aoCriar}
          className="mt-2 rounded-lg border border-primary/60 bg-primary/15 px-3 py-2 text-xs font-bold text-primary"
        >
          <Plus className="mr-1 inline h-3.5 w-3.5" /> Criar estratégia
        </button>
      </div>
    )
  }

  const aplicar = (stints: StrategyStintVisual[]) => {
    aoMudarStints(stints)
    setAviso(null)
  }

  const mover = (indiceStint: number, novaVolta: number) => {
    const r = moverParada({ stints: atual.stints, indiceStint, novaVolta, totalLaps })
    if (!r.ok) setAviso(r.motivo)
    else aplicar(r.stints)
  }

  const trocar = (indiceStint: number, composto: TyreCompoundExtended) => {
    const r = trocarComposto({ stints: atual.stints, indiceStint, composto, totalLaps })
    if (!r.ok) setAviso(r.motivo)
    else aplicar(r.stints)
  }

  const adicionar = () => {
    const r = adicionarParada({ stints: atual.stints, totalLaps })
    if (!r.ok) setAviso(r.motivo)
    else aplicar(r.stints)
  }

  const remover = (indiceStint: number) => {
    const r = removerParada({ stints: atual.stints, indiceStint, totalLaps })
    if (!r.ok) setAviso(r.motivo)
    else aplicar(r.stints)
  }

  const parecer = parecerDoEngenheiro({
    entrada: atual,
    todas: estrategias,
    totalLaps,
    chuvaProvavel,
    compostosDisponiveis,
  })

  const corDoVeredito =
    parecer.veredito === 'RECOMENDADA'
      ? 'border-emerald-500/50 bg-emerald-500/10 text-emerald-300'
      : parecer.veredito === 'INVALIDA'
        ? 'border-red-500/50 bg-red-500/10 text-red-300'
        : parecer.veredito === 'ARRISCADA'
          ? 'border-amber-500/50 bg-amber-500/10 text-amber-300'
          : 'border-cyan-500/50 bg-cyan-500/10 text-cyan-300'

  return (
    <div className="space-y-3">
      {/* ---- Seletor de estratégia ---- */}
      <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
        {estrategias.map((e) => {
          const ativa = e.id === atual.id
          return (
            <button
              key={e.id}
              type="button"
              onClick={() => aoSelecionar(e.id)}
              className={`flex min-h-[40px] shrink-0 items-center gap-1.5 rounded-lg border px-2.5 py-1.5 transition-colors ${
                ativa
                  ? 'border-primary bg-primary/10 text-primary'
                  : 'border-border/50 bg-black/20 text-muted-foreground hover:border-border'
              }`}
            >
              <span className="text-[11px] font-black">{e.letter}</span>
              <span className="text-[11px] font-semibold">{e.name}</span>
              <span className="text-[9px] font-mono opacity-70">{e.stints.length - 1}P</span>
            </button>
          )
        })}
        <button
          type="button"
          onClick={aoCriar}
          title="Criar estratégia personalizada"
          className="flex min-h-[40px] shrink-0 items-center gap-1 rounded-lg border border-dashed border-border/60 px-2.5 py-1.5 text-[11px] font-bold text-muted-foreground hover:border-primary/60 hover:text-primary"
        >
          <Plus className="h-3.5 w-3.5" /> Nova
        </button>
      </div>

      {/* ---- A BARRA: a corrida inteira, com as paradas arrastáveis ---- */}
      <div className="rounded-xl border border-border/50 bg-black/30 p-2.5">
        <div className="mb-1.5 flex items-center justify-between gap-2">
          <p className="text-[10px] font-black uppercase tracking-wider text-muted-foreground">
            <Flag className="mr-1 inline h-3 w-3" />
            Arraste as paradas · {totalLaps} voltas
          </p>
          <button
            type="button"
            onClick={adicionar}
            title="Acrescentar uma parada"
            className="flex min-h-[32px] items-center gap-0.5 rounded-md border border-border/60 px-2 text-[10px] font-bold hover:border-primary/60"
          >
            <Plus className="h-3 w-3" /> Parada
          </button>
        </div>

        <BarraDaCorrida
          stints={atual.stints}
          totalLaps={totalLaps}
          aoArrastar={mover}
          aoSoltar={() => setAviso(null)}
        />

        {/* ---- Stints: imagem do pneu + troca por toque ---- */}
        <div className="mt-4 space-y-1.5">
          {atual.stints.map((s) => (
            <div
              key={s.stintIndex}
              className="flex flex-wrap items-center gap-2 rounded-lg border border-border/40 bg-black/20 px-2 py-1.5"
            >
              <span className="w-4 text-[10px] font-black text-muted-foreground">
                {s.stintIndex + 1}
              </span>
              <span className="min-w-[64px] text-[10px] font-mono text-muted-foreground">
                v{s.plannedStartLap}–{s.endLap ?? totalLaps}
              </span>
              <span className="min-w-[38px] text-[10px] font-bold text-foreground">{s.laps}v</span>

              <SeletorComposto
                atual={s.compound}
                disponiveis={compostosDisponiveis}
                aoEscolher={(c) => trocar(s.stintIndex, c)}
              />

              {s.stintIndex > 0 && (
                <button
                  type="button"
                  onClick={() => remover(s.stintIndex)}
                  title="Remover esta parada"
                  className="ml-auto flex h-7 w-7 items-center justify-center rounded-md border border-border/50 text-red-400 hover:border-red-500/60"
                >
                  <Minus className="h-3 w-3" />
                </button>
              )}
            </div>
          ))}
        </div>
      </div>

      {/* ---- AVISO: nada falha em silêncio ---- */}
      {aviso && (
        <div className="flex items-start gap-1.5 rounded-lg border border-amber-500/50 bg-amber-500/10 p-2">
          <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-400" />
          <p className="text-[11px] text-amber-200">{aviso}</p>
        </div>
      )}

      {/* ---- O ENGENHEIRO ---- */}
      <div className={`rounded-xl border p-2.5 ${corDoVeredito}`}>
        <div className="flex items-center gap-1.5">
          <span className="flex h-6 w-6 items-center justify-center rounded-full bg-white/10 text-[11px] font-black">
            E
          </span>
          <div className="min-w-0">
            <p className="text-[9px] font-black uppercase tracking-wider opacity-80">
              Engenheiro · {ENGENHEIRO_LABEL[parecer.veredito]}
            </p>
            <p className="text-[11.5px] font-bold leading-snug">{parecer.titulo}</p>
          </div>
        </div>
        {parecer.motivos.length > 0 && (
          <ul className="mt-1.5 space-y-1 pl-1">
            {parecer.motivos.map((m, i) => (
              <li key={i} className="flex gap-1.5 text-[10.5px] leading-snug opacity-90">
                <span className="mt-[3px] h-1 w-1 shrink-0 rounded-full bg-current" />
                <span>{m}</span>
              </li>
            ))}
          </ul>
        )}
      </div>

      {/* ---- Dica de gesto ---- */}
      <p className="text-center text-[9px] text-muted-foreground">
        <ChevronLeft className="mr-0.5 inline h-2.5 w-2.5" />
        <ChevronRight className="mr-1 inline h-2.5 w-2.5" />
        Cada pino aceita seta esquerda/direita · mínimo de {MIN_STINT_LAPS} voltas por stint
      </p>
    </div>
  )
}

export default StrategyDragEditor
