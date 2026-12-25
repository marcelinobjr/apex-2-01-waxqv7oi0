import React, { useState, useEffect } from 'react'
import type {
  InteractiveDriverRuntimeState,
  PhysicalTyreSet,
  PitStopRecord,
  TyreCompoundExtended,
} from '@/services/raceInteractiveModel'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import {
  CheckCircle2,
  AlertTriangle,
  Timer,
  Disc3,
  ShieldAlert,
  ArrowRight,
  Users,
} from 'lucide-react'
import { selectBestAvailableTyreSet } from '@/services/tyreBoxService'
import pitBackground from '@/assets/base-parada-de-formula-1-no-pit-lane-032cd.jpg'
import tyreWetImg from '@/assets/pneus/tyre-wet.jpg'
import tyreHardImg from '@/assets/pneus/tyre-hard.jpg'
import tyreIntermediateImg from '@/assets/pneus/tyre-intermediate.jpg'
import tyreSoftImg from '@/assets/pneus/tyre-soft.jpg'
import tyreMediumImg from '@/assets/pneus/tyre-medium.jpg'

export const TYRE_COMPOUND_IMAGES: Record<TyreCompoundExtended, string> = {
  WET: tyreWetImg,
  HARD: tyreHardImg,
  INTERMEDIATE: tyreIntermediateImg,
  SOFT: tyreSoftImg,
  MEDIUM: tyreMediumImg,
}

export interface InteractivePitStopModalProps {
  isOpen: boolean
  driver: InteractiveDriverRuntimeState
  teamName: string
  currentLap: number
  availableInventory: PhysicalTyreSet[]
  pitStopRecord?: PitStopRecord | null
  otherDriverCurrentSetId?: string
  onConfirmChoice: (compound: TyreCompoundExtended, tyreSetId?: string) => void
  onContinueRace: () => void
}

interface CompoundConfig {
  id: TyreCompoundExtended
  label: string
  ptName: string
  color: string
  textColor: string
  borderColor: string
  ringColor: string
  description: string
}

const ALL_COMPOUNDS: CompoundConfig[] = [
  {
    id: 'WET',
    label: 'WET',
    ptName: 'Chuva',
    color: '#2563eb',
    textColor: 'text-blue-400',
    borderColor: 'border-blue-500',
    ringColor: '#3b82f6',
    description: 'Banda com sulcos profundos para drenagem máxima em pista alagada.',
  },
  {
    id: 'HARD',
    label: 'HARD',
    ptName: 'Duro',
    color: '#ffffff',
    textColor: 'text-slate-100',
    borderColor: 'border-slate-300',
    ringColor: '#ffffff',
    description: 'Composto mais durável, menor degradação térmica para stints longos.',
  },
  {
    id: 'INTERMEDIATE',
    label: 'INTERMEDIATE',
    ptName: 'Intermediário',
    color: '#16a34a',
    textColor: 'text-emerald-400',
    borderColor: 'border-emerald-500',
    ringColor: '#22c55e',
    description: 'Ideal para asfalto úmido ou chuva fraca sem poças profundas.',
  },
  {
    id: 'SOFT',
    label: 'SOFT',
    ptName: 'Macio',
    color: '#dc2626',
    textColor: 'text-red-400',
    borderColor: 'border-red-500',
    ringColor: '#ef4444',
    description: 'Aderência e velocidade máximas, com taxa de desgaste acelerada.',
  },
  {
    id: 'MEDIUM',
    label: 'MÉDIO',
    ptName: 'Médio',
    color: '#eab308',
    textColor: 'text-amber-400',
    borderColor: 'border-amber-400',
    ringColor: '#facc15',
    description: 'Equilíbrio ideal entre desempenho puro e durabilidade no stint.',
  },
]

export const InteractivePitStopModal: React.FC<InteractivePitStopModalProps> = ({
  isOpen,
  driver,
  teamName,
  currentLap,
  availableInventory,
  pitStopRecord,
  otherDriverCurrentSetId,
  onConfirmChoice,
  onContinueRace,
}) => {
  const [selectedCompound, setSelectedCompound] = useState<TyreCompoundExtended>(
    driver.pendingPitStop?.targetCompound || 'MEDIUM',
  )
  const [selectedSetId, setSelectedSetId] = useState<string | null>(null)
  const [keepCurrentTyres, setKeepCurrentTyres] = useState<boolean>(false)
  const [isServingAnimation, setIsServingAnimation] = useState(false)
  const [liveStopwatch, setLiveStopwatch] = useState<number>(0)
  const [stopwatchFinished, setStopwatchFinished] = useState(false)

  // TYRE-BOX-01: Avaliação dos conjuntos físicos de pneus
  const evaluatedSets = availableInventory.map((tyreSet) => {
    // 1. Montado atualmente neste carro
    if (tyreSet.id === driver.currentTyreSetId) {
      return {
        set: tyreSet,
        status: 'MONTADO',
        statusLabel: 'Montado Neste Carro',
        isEligible: false,
        rejectionReason: 'Jogo atualmente em uso no carro.',
      }
    }

    // 2. Esgotado / Inoperante
    if (tyreSet.lifePct <= 0 || tyreSet.wearPct >= 100) {
      return {
        set: tyreSet,
        status: 'ESGOTADO',
        statusLabel: 'Esgotado (100% Desgaste)',
        isEligible: false,
        rejectionReason: 'Vida útil esgotada.',
      }
    }

    // 3. Montado ou alocado no outro carro
    if (
      otherDriverCurrentSetId === tyreSet.id ||
      (tyreSet.allocatedToCarIndex &&
        driver.carIndex &&
        tyreSet.allocatedToCarIndex !== driver.carIndex) ||
      (tyreSet.allocatedToDriverId && tyreSet.allocatedToDriverId !== driver.driverId)
    ) {
      return {
        set: tyreSet,
        status: 'MONTADO_OUTRO_CARRO',
        statusLabel: 'Outro Carro',
        isEligible: false,
        rejectionReason: `Alocado ao Carro #${tyreSet.allocatedToCarIndex || 'outro'}. Compartilhamento proibido.`,
      }
    }

    // 4. Devolvido à FIA
    if ((tyreSet as { isReturnedToFia?: boolean }).isReturnedToFia) {
      return {
        set: tyreSet,
        status: 'DEVOLVIDO',
        statusLabel: 'Devolvido à FIA',
        isEligible: false,
        rejectionReason: 'Jogo devolvido à FIA.',
      }
    }

    // 5. Indisponível genérico
    if (!tyreSet.isAvailable) {
      return {
        set: tyreSet,
        status: 'INDISPONIVEL',
        statusLabel: 'Indisponível',
        isEligible: false,
        rejectionReason: 'Indisponível.',
      }
    }

    // 6. Disponível
    return {
      set: tyreSet,
      status: 'DISPONIVEL',
      statusLabel: 'Disponível',
      isEligible: true,
      rejectionReason: undefined,
    }
  })

  // Conjuntos avaliados do composto atualmente selecionado
  const setsForSelectedCompound = evaluatedSets.filter(
    (item) => item.set.compound === selectedCompound,
  )

  // Auto-selecionar o conjunto canônico elegível quando mudar composto se nenhum estiver selecionado
  // TYRE-PIT-SELECTION-01: Usa selectBestAvailableTyreSet para priorizar menor desgaste e maior condição
  useEffect(() => {
    if (keepCurrentTyres) return
    const eligible = setsForSelectedCompound.filter((s) => s.isEligible)
    if (eligible.length > 0) {
      if (
        !selectedSetId ||
        !setsForSelectedCompound.some((s) => s.set.id === selectedSetId && s.isEligible)
      ) {
        const eligibleSets = eligible.map((item) => item.set)
        const best = selectBestAvailableTyreSet(driver.carIndex, selectedCompound, eligibleSets, {
          activeDriverId: driver.driverId,
          activeCarIndex: driver.carIndex,
          otherDriverCurrentSetId: otherDriverCurrentSetId,
          currentMountedSetId: driver.currentTyreSetId,
        })
        setSelectedSetId(best ? best.id : eligible[0].set.id)
      }
    } else {
      setSelectedSetId(null)
    }
  }, [selectedCompound, availableInventory, keepCurrentTyres, driver, otherDriverCurrentSetId])

  // Se já houver um registro de pit concluído ou em andamento
  useEffect(() => {
    if (pitStopRecord) {
      setIsServingAnimation(true)
      let elapsed = 0
      const targetTime = pitStopRecord.crewTimeS
      const interval = setInterval(() => {
        elapsed += 0.05
        if (elapsed >= targetTime) {
          setLiveStopwatch(targetTime)
          setStopwatchFinished(true)
          clearInterval(interval)
        } else {
          setLiveStopwatch(Math.round(elapsed * 100) / 100)
        }
      }, 50)
      return () => clearInterval(interval)
    } else {
      setIsServingAnimation(false)
      setLiveStopwatch(0)
      setStopwatchFinished(false)
    }
  }, [pitStopRecord])

  // PIT-EXIT-ALWAYS-01 — ESC FECHA O BOX.
  // Vale para celular com teclado externo e para o desktop. No celular puro o
  // botão visível (adicionado acima) é o caminho; aqui é a segunda rede.
  useEffect(() => {
    if (!isOpen) return
    const onKey = (ev: KeyboardEvent) => {
      if (ev.key === 'Escape') onContinueRace()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [isOpen, onContinueRace])

  if (!isOpen) return null

  const activeCompoundCfg = ALL_COMPOUNDS.find((c) => c.id === selectedCompound) || ALL_COMPOUNDS[4]

  const handleConfirm = () => {
    if (keepCurrentTyres) {
      onConfirmChoice(driver.currentCompound, 'KEEP_CURRENT')
    } else {
      onConfirmChoice(selectedCompound, selectedSetId || undefined)
    }
  }

  const renderTyreIcon = (compound: TyreCompoundExtended, size = 56) => {
    const cfg = ALL_COMPOUNDS.find((c) => c.id === compound) || ALL_COMPOUNDS[4]
    const imgSrc = TYRE_COMPOUND_IMAGES[compound]
    return (
      <div
        className="relative flex items-center justify-center shrink-0 rounded-full bg-slate-900 border-2 shadow-md overflow-hidden group"
        style={{
          width: size,
          height: size,
          borderColor: cfg.ringColor,
          boxShadow: `0 0 12px ${cfg.ringColor}44`,
        }}
      >
        <img
          src={imgSrc}
          alt={cfg.label}
          className="w-full h-full object-cover transition-transform duration-300 group-hover:scale-110"
        />
        {/* Indicador de acento colorido na borda */}
        <span
          className="absolute inset-0 rounded-full pointer-events-none"
          style={{ border: `2px solid ${cfg.ringColor}` }}
        />
      </div>
    )
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-3 md:p-6 bg-black/85 backdrop-blur-md animate-in fade-in duration-200">
      <div className="relative w-full max-w-5xl rounded-2xl overflow-hidden border border-amber-500/40 bg-slate-950 shadow-2xl flex flex-col max-h-[94vh]">
        {/* Fundo fotográfico canônico de F1 sem pneus nos suportes */}
        {/* PIT-IMAGE-CROP-01 (25/12/2026) — A FOTO DO BOX ESTAVA SENDO CORTADA.
            MEDIDO: a arte é 1672×941 (16:9, razão 1,78). O contêiner era
            `h-[300px]` numa largura de 1024 — razão 3,41. Com `bg-cover` isso
            descarta ~48% da altura da foto: sumiam os pés dos mecânicos, a base
            do carro e o assoalho, que é justamente o que dá a leitura da cena.

            Correção em duas camadas, sem reduzir a arte:
              1. `bg-contain` mostra a FOTO INTEIRA — contain nunca corta;
              2. uma cópia borrada atrás (`scale-110 blur-xl`) preenche as
                 laterais que sobram, então não aparecem faixas vazias.
            Vale em qualquer largura, porque contain independe da proporção. */}
        <div className="relative w-full h-[42vh] min-h-[170px] max-h-[380px] shrink-0 overflow-hidden border-b border-border/40 bg-slate-950">
          {/* Camada de preenchimento: a mesma foto, ampliada e desfocada */}
          <div
            className="absolute inset-0 scale-110 bg-cover bg-center opacity-70 blur-xl"
            style={{ backgroundImage: `url(${pitBackground})` }}
            aria-hidden
          />
          {/* A foto, inteira e sem corte */}
          <div
            className="absolute inset-0 bg-contain bg-center bg-no-repeat"
            style={{ backgroundImage: `url(${pitBackground})` }}
          />
          {/* Overlay gradiente escurecendo a foto para legibilidade */}
          <div className="absolute inset-0 bg-gradient-to-t from-slate-950 via-slate-950/70 to-black/60" />

          {/* Cabeçalho do Pit-Stop */}
          <div className="absolute top-4 left-5 right-5 flex items-start justify-between">
            <div>
              <div className="flex items-center gap-2">
                <span className="text-amber-400 font-black text-xl md:text-2xl tracking-wider font-mono">
                  // PIT STOP
                </span>
                <span className="text-xs uppercase font-mono tracking-widest text-slate-300 px-2 py-0.5 rounded bg-black/60 border border-slate-700">
                  {driver.isServingPitStop ? 'OPERAÇÃO EM ANDAMENTO' : 'ESCOLHA O COMPOSTO'}
                </span>
              </div>
              <p className="text-sm md:text-base font-bold text-white mt-1 flex items-center gap-2">
                <span>{driver.driverName}</span>
                <span className="text-xs font-mono text-amber-400">
                  ({driver.driverShort} · Carro #{driver.carIndex})
                </span>
                <span className="text-xs text-muted-foreground font-normal">| {teamName}</span>
              </p>
            </div>

            <div className="text-right font-mono">
              <Badge
                variant="outline"
                className="border-amber-400/60 bg-black/70 text-amber-400 font-bold text-xs"
              >
                Volta {currentLap}
              </Badge>
              <div className="text-[11px] text-slate-300 mt-1">
                Pneu Atual:{' '}
                <span className="font-bold text-white">
                  {driver.currentCompound} ({Math.round(driver.tyreWearPct)}% dsg)
                </span>
              </div>
            </div>
          </div>

          {/* Cronômetro e Painel de Execução se estiver servindo a parada */}
          {pitStopRecord && (
            <div className="absolute bottom-4 left-5 right-5 bg-black/85 border border-amber-500/60 rounded-xl p-4 backdrop-blur flex flex-wrap items-center justify-between gap-4">
              <div className="flex items-center gap-3">
                <div className="w-12 h-12 rounded-xl bg-amber-500/20 border border-amber-500 flex items-center justify-center text-amber-400">
                  <Timer className="w-6 h-6 animate-pulse" />
                </div>
                <div>
                  <span className="text-[10px] font-mono uppercase text-muted-foreground block">
                    Cronômetro da Troca
                  </span>
                  <div className="font-mono text-2xl md:text-3xl font-black text-amber-400">
                    {liveStopwatch.toFixed(2)}s
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-4 font-mono text-xs border-l border-slate-700 pl-4">
                <div>
                  <span className="text-muted-foreground block text-[10px]">Tempo de Troca:</span>
                  <span className="text-emerald-400 font-bold text-sm">
                    {pitStopRecord.crewTimeS.toFixed(2)}s
                  </span>
                  {pitStopRecord.isDoubleStack && (
                    <span className="text-[9px] text-amber-400 block">+Double Stack</span>
                  )}
                </div>
                <div>
                  <span className="text-muted-foreground block text-[10px]">
                    Perda no Pit Lane:
                  </span>
                  <span className="text-slate-200 font-bold text-sm">
                    {pitStopRecord.totalLossS.toFixed(2)}s
                  </span>
                </div>
              </div>

              {/*
                DOUBLE-STACK-VISIBLE-01 (25/12/2026) — A ESPERA DO COMPANHEIRO
                PASSA A SER EXPLÍCITA.

                PEDIDO DO DONO: "a parada dupla, um carro tem que esperar o outro".

                O motor JÁ cobrava o atraso (`doubleStackDelayForLevel`: 3,80s no
                nível 1 caindo para 2,48s no nível 5, somado ao tempo de troca).
                O que faltava era o jogador VER de onde vinha aquele tempo: a tela
                só escrevia "+Double Stack", sem dizer quantos segundos foram de
                espera nem por quê.

                Aqui a conta fica aberta: tempo de troca + espera do companheiro =
                o que efetivamente custou. É o mesmo número que o motor usou em
                `waitingTimeS`, não uma estimativa da tela.
              */}
              {pitStopRecord.isDoubleStack && (
                <div className="rounded-lg border border-amber-500/50 bg-amber-500/10 p-2.5 mt-1">
                  <p className="text-[10px] font-bold text-amber-300 flex items-center gap-1.5">
                    <Users className="w-3 h-3" /> Parada dupla — o companheiro estava no box
                  </p>
                  <div className="mt-1.5 font-mono text-[11px] text-slate-200 space-y-0.5">
                    <div className="flex justify-between">
                      <span className="text-slate-400">Tempo de troca</span>
                      <span>{pitStopRecord.crewTimeS.toFixed(2)}s</span>
                    </div>
                    <div className="flex justify-between text-amber-200">
                      <span>Espera do companheiro</span>
                      <span>+{(pitStopRecord.waitingTimeS ?? 0).toFixed(2)}s</span>
                    </div>
                    <div className="flex justify-between border-t border-amber-500/30 pt-0.5 font-bold">
                      <span>Total no box</span>
                      <span>
                        {(pitStopRecord.crewTimeS + (pitStopRecord.waitingTimeS ?? 0)).toFixed(2)}s
                      </span>
                    </div>
                  </div>
                  <p className="text-[9px] text-amber-200/70 mt-1 leading-snug">
                    Dois carros da mesma equipe na mesma volta: a equipe atende um de cada vez.
                    Investir no Centro de Pit-Stop reduz essa espera.
                  </p>
                </div>
              )}

              {/*
                PIT-EXIT-ALWAYS-01 (22/11/2026) — SAÍDA DE EMERGÊNCIA DO BOX.

                RELATO DO DONO: "a tela preta nao me deixa avançar". Ele ficou preso
                no modal de pit-stop, sem nenhum botão, e perdeu a corrida.

                DEFEITO MEDIDO: o único botão que fecha esta camada estava dentro de
                `stopwatchFinished && (...)`. Ou seja, o jogador só conseguia sair
                DEPOIS que o cronômetro da parada terminasse. Se o cronômetro não
                terminasse — pit interrompido, estado salvo com parada pendente, aba
                em segundo plano, celular que suspendeu o timer — o modal ficava
                aberto sobre a pista PARA SEMPRE, sem saída. Era a "máscara preta":
                `fixed inset-0 bg-black/85` cobrindo o painel da corrida.

                CORREÇÃO: o botão de continuar passa a existir SEMPRE. Enquanto o
                cronômetro roda, ele aparece como saída secundária/neutra ("Continuar
                sem esperar") para não incentivar sair no meio da parada; quando o
                cronômetro termina, vira o botão verde de destaque como antes.
              */}
              <Button
                onClick={onContinueRace}
                variant={stopwatchFinished ? 'default' : 'outline'}
                className={
                  stopwatchFinished
                    ? 'bg-emerald-600 hover:bg-emerald-500 text-white font-bold gap-2 px-5 ml-auto'
                    : 'border-slate-600 text-slate-200 hover:bg-slate-800 font-medium gap-2 px-4 ml-auto text-xs'
                }
              >
                <CheckCircle2 className="w-4 h-4" />
                {stopwatchFinished ? 'Liberar Saída & Continuar' : 'Continuar sem esperar'}
              </Button>
            </div>
          )}
        </div>

        {/* Painel Inferior: Escolha de Pneus e Conjuntos */}
        {!pitStopRecord && (
          <div className="p-4 md:p-6 bg-slate-950 flex-1 overflow-y-auto space-y-5">
            {/* Linha de Composto Selecionado e Conjuntos Físicos */}
            <div className="grid grid-cols-1 lg:grid-cols-[300px_1fr] gap-4 p-4 rounded-xl border border-slate-800 bg-slate-900/60">
              {/* Resumo do Composto */}
              <div className="flex items-center gap-4">
                {renderTyreIcon(activeCompoundCfg.id, 68)}
                <div>
                  <span className="text-[10px] uppercase font-mono tracking-wider text-muted-foreground block">
                    Composto Selecionado
                  </span>
                  <h3
                    className="text-2xl font-black tracking-tight"
                    style={{ color: activeCompoundCfg.color }}
                  >
                    {activeCompoundCfg.ptName.toUpperCase()}
                  </h3>
                  <p className="text-xs text-muted-foreground mt-0.5 leading-snug">
                    {activeCompoundCfg.description}
                  </p>
                </div>
              </div>

              {/* Lista dos Conjuntos Físicos Disponíveis */}
              <div className="border-t lg:border-t-0 lg:border-l border-slate-800 lg:pl-4">
                <div className="flex items-center justify-between mb-2">
                  <span className="text-xs font-mono font-bold uppercase text-slate-300">
                    Jogos Físicos de {activeCompoundCfg.label} (
                    {setsForSelectedCompound.filter((s) => s.isEligible).length} Elegíveis)
                  </span>
                  <span className="text-[10px] font-mono text-muted-foreground">
                    VIDA / VOLTAS / ID FÍSICO
                  </span>
                </div>

                {setsForSelectedCompound.length === 0 ? (
                  <div className="p-4 text-center rounded-lg border border-dashed border-slate-800 text-xs text-muted-foreground font-mono">
                    Nenhum jogo deste composto alocado para este carro.
                  </div>
                ) : (
                  <div className="grid grid-cols-2 sm:grid-cols-3 xl:grid-cols-4 gap-2.5">
                    {setsForSelectedCompound.map((item) => {
                      const tyreSet = item.set
                      const isSelected = !keepCurrentTyres && selectedSetId === tyreSet.id
                      const isAvail = item.isEligible

                      const wearColor =
                        tyreSet.lifePct >= 90
                          ? 'bg-emerald-500'
                          : tyreSet.lifePct >= 75
                            ? 'bg-amber-400'
                            : tyreSet.lifePct >= 50
                              ? 'bg-orange-500'
                              : 'bg-red-500'

                      return (
                        <button
                          key={tyreSet.id}
                          type="button"
                          disabled={!isAvail || keepCurrentTyres}
                          onClick={() => {
                            setSelectedSetId(tyreSet.id)
                            setKeepCurrentTyres(false)
                          }}
                          className={`p-2.5 rounded-lg border text-left transition-all relative flex flex-col justify-between ${
                            isSelected
                              ? 'border-amber-400 bg-amber-400/10 shadow-md ring-2 ring-amber-400/50'
                              : isAvail
                                ? 'border-slate-800 bg-slate-900/80 hover:border-slate-700'
                                : 'border-slate-900 bg-slate-950/40 opacity-40 cursor-not-allowed'
                          }`}
                        >
                          <div>
                            <div className="flex items-center justify-between gap-1 mb-1">
                              <span className="text-xs font-mono font-bold text-slate-200">
                                Jogo #{tyreSet.setNumber}
                              </span>
                              <span className="text-[11px] font-mono font-black text-white">
                                {tyreSet.lifePct}%
                              </span>
                            </div>

                            {/* Barra de Vida Útil */}
                            <div className="w-full h-1.5 rounded-full bg-slate-800 overflow-hidden mb-1.5">
                              <div
                                className={`h-full ${wearColor}`}
                                style={{ width: `${tyreSet.lifePct}%` }}
                              />
                            </div>

                            <div className="text-[10px] font-mono text-muted-foreground mb-1.5">
                              {tyreSet.lapsUsed
                                ? `${tyreSet.lapsUsed} voltas rodadas`
                                : 'Sem voltas (Novo)'}
                            </div>
                          </div>

                          {/* Etiqueta de Status e Elegibilidade */}
                          <div className="flex flex-col gap-1 text-[9px] font-mono mt-1 pt-1 border-t border-slate-800/60">
                            <div className="flex items-center justify-between">
                              <span
                                className={`px-1.5 py-0.5 rounded font-bold ${
                                  tyreSet.condition === 'NOVO'
                                    ? 'bg-emerald-500/20 text-emerald-400 border border-emerald-500/40'
                                    : tyreSet.condition === 'POUCO_USO'
                                      ? 'bg-amber-500/20 text-amber-400 border border-amber-500/40'
                                      : tyreSet.condition === 'USADO'
                                        ? 'bg-orange-500/20 text-orange-400 border border-orange-500/40'
                                        : 'bg-red-500/20 text-red-400 border border-red-500/40'
                                }`}
                              >
                                {tyreSet.condition}
                              </span>
                              <span
                                className={`font-bold ${
                                  isAvail ? 'text-emerald-400' : 'text-rose-400'
                                }`}
                              >
                                {item.statusLabel}
                              </span>
                            </div>
                            {item.rejectionReason && (
                              <span className="text-[8px] text-rose-300/80 leading-tight">
                                {item.rejectionReason}
                              </span>
                            )}
                            <span className="text-[8px] text-slate-500 truncate" title={tyreSet.id}>
                              ID: {tyreSet.id}
                            </span>
                          </div>
                        </button>
                      )
                    })}
                  </div>
                )}
              </div>
            </div>

            {/* Fileira dos Cinco Compostos (WET, HARD, INTERMEDIATE, SOFT, MÉDIO) */}
            <div>
              <span className="text-xs font-mono uppercase text-muted-foreground block mb-2">
                Selecione o Composto Regulamentar
              </span>
              <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
                {ALL_COMPOUNDS.map((comp) => {
                  const isSelected = selectedCompound === comp.id
                  const availableCount = availableInventory.filter(
                    (s) =>
                      s.compound === comp.id &&
                      s.allocatedToDriverId === driver.driverId &&
                      s.isAvailable,
                  ).length

                  return (
                    <button
                      key={comp.id}
                      type="button"
                      onClick={() => setSelectedCompound(comp.id)}
                      className={`p-3 rounded-xl border flex flex-col justify-between transition-all ${
                        isSelected
                          ? `border-amber-400 bg-amber-400/10 shadow-lg ring-2 ring-amber-400/40`
                          : `border-slate-800 bg-slate-900/60 hover:border-slate-700 hover:bg-slate-900`
                      }`}
                    >
                      <div className="flex items-center gap-2.5 mb-2">
                        {renderTyreIcon(comp.id, 44)}
                        <div className="text-left">
                          <span className="font-black text-sm block" style={{ color: comp.color }}>
                            {comp.label}
                          </span>
                          <span className="text-[10px] text-muted-foreground block">
                            {availableCount} conjuntos
                          </span>
                        </div>
                      </div>

                      <div className="flex items-center justify-between mt-auto pt-2 border-t border-slate-800/80 font-mono text-[10px]">
                        <span className="text-muted-foreground">Disponíveis</span>
                        <span
                          className="font-bold text-xs px-1.5 rounded"
                          style={{
                            color: comp.color,
                            backgroundColor: `${comp.color}15`,
                          }}
                        >
                          {availableCount}
                        </span>
                      </div>
                    </button>
                  )
                })}
              </div>
            </div>

            {/* Ações de Confirmação e Fechamento */}
            <div className="flex flex-wrap items-center justify-between gap-3 pt-3 border-t border-slate-800">
              <div className="flex items-center gap-4">
                {/* Opção de Manter Pneus Atuais */}
                <button
                  type="button"
                  onClick={() => {
                    setKeepCurrentTyres(!keepCurrentTyres)
                  }}
                  className={`px-3 py-2 rounded-lg text-xs font-mono font-bold flex items-center gap-2 border transition-all ${
                    keepCurrentTyres
                      ? 'border-blue-500 bg-blue-500/20 text-blue-300 ring-2 ring-blue-500/40'
                      : 'border-slate-800 bg-slate-900/60 text-slate-300 hover:border-slate-700'
                  }`}
                >
                  <Disc3 className="w-3.5 h-3.5" />
                  <span>
                    Manter pneus atuais ({driver.currentCompound} {Math.round(driver.tyreWearPct)}%
                    dsg)
                  </span>
                </button>

                <div className="flex items-center gap-2 text-xs font-mono text-muted-foreground hidden md:flex">
                  <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0" />
                  <span>
                    {keepCurrentTyres
                      ? 'Parada nos boxes sem troca de pneus (ex: asa/reparo ou reabastecimento regulamentar).'
                      : 'A confirmação instalará exatamente o conjunto físico de pneus selecionado.'}
                  </span>
                </div>
              </div>

              <div className="flex items-center gap-2">
                {/*
                  PIT-EXIT-ALWAYS-01 (22/11/2026) — SAÍDA TAMBÉM NO PAINEL DE ESCOLHA.
                  Sem este botão, quem abria a escolha de composto e não queria trocar
                  (ou não tinha jogo elegível) ficava preso: o "Confirmar" fica
                  desabilitado quando não há conjunto selecionado, e não existia
                  nenhuma outra ação. A camada `fixed inset-0 bg-black/85` cobria o
                  painel da corrida sem saída — a máscara preta.
                */}
                <Button
                  onClick={onContinueRace}
                  variant="outline"
                  className="border-slate-600 text-slate-200 hover:bg-slate-800 font-medium gap-2 px-4 text-xs"
                >
                  Voltar à corrida
                </Button>
                <Button
                  onClick={handleConfirm}
                  disabled={!keepCurrentTyres && !selectedSetId}
                  className="bg-amber-500 hover:bg-amber-400 text-black font-extrabold gap-2 px-6 shadow-md"
                >
                  {keepCurrentTyres
                    ? 'Confirmar Parada (Manter Pneus)'
                    : 'Confirmar Jogo Selecionado & Parar'}{' '}
                  <ArrowRight className="w-4 h-4" />
                </Button>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  )
}
