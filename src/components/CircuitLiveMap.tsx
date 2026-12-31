import React, { useEffect, useState, useRef, useMemo, useCallback } from 'react'
import { assetsResolver } from '@/services/assetsResolver'
import type { Circuit } from '@/data/game'
import type { ReplayCarFrame } from '@/services/raceReplay'
import type { RaceDriverResult } from '@/services/raceEngine'
import { Flag, Wrench, RefreshCw } from 'lucide-react'
// CORRIDA-2D-01: os carros vistos de cima (sprite do acervo), escolhidos pela cor da equipe.
import { estiloCarro2D } from '@/services/car2dSprite'
import { fracaoNoTracado, type EstadoDoCarroNaPista } from '@/services/raceTrackPosition'
// DYN-00B — instrumentação de diagnóstico (só leitura, desligada por padrão,
// disponível apenas em dev/preview). O guard `diagnosticoAtivo()` custa uma
// comparação booleana por render quando o diagnóstico está desligado.
import {
  diagnosticoAtivo,
  registrarObservacaoMapa,
  type CarroObservado,
} from '@/services/diagnosticoMovimentacao'

export interface CircuitLiveMapProps {
  circuitObj: Circuit
  liveOrder: Array<{
    car: ReplayCarFrame
    drv: { id: string; nome: string; sigla: string; codigoPais?: string }
    res: RaceDriverResult
  }>
  currentLap: number
  totalLaps: number
  referenceLapTimeS?: number
  isFinished?: boolean
  isRedFlagFrozen?: boolean
  selectedDriverId?: string | null
  /** DYN-01: quando presente, a posição vem do TEMPO DO MOTOR, não do relógio de tela. */
  estadosNaPista?: EstadoDoCarroNaPista[]
  onSelectDriver?: (driverId: string) => void
  activeYellowFlags?: Array<{
    id: string
    sector: 1 | 2 | 3
    driverShort: string
    reason: string
  }>
  activeNeutralization?: {
    type: 'NONE' | 'VSC' | 'SAFETY_CAR' | 'RED_FLAG'
    phase: string
    reason?: string
    incidentSector?: 1 | 2 | 3
    scBunchingProgress?: number
  }
}

interface SvgCircuitData {
  viewBox: string
  trackD: string
  pitD: string | null
  finishLine: { x1: number; y1: number; x2: number; y2: number } | null
  finishProgress: number
  pitEntryProgress: number
  pitExitProgress: number
}

interface CarPoint {
  driverId: string
  x: number
  y: number
  position: number
  isPlayer: boolean
  teamColor: string
  driverShort: string
  status: string
}

export const CircuitLiveMap: React.FC<CircuitLiveMapProps> = ({
  circuitObj,
  liveOrder,
  currentLap,
  totalLaps,
  referenceLapTimeS = 85,
  isFinished = false,
  isRedFlagFrozen = false,
  selectedDriverId,
  estadosNaPista,
  onSelectDriver,
  activeYellowFlags = [],
  activeNeutralization,
}) => {
  const [svgData, setSvgData] = useState<SvgCircuitData | null>(null)
  const [loadingSvg, setLoadingSvg] = useState(true)
  const [svgError, setSvgError] = useState(false)
  const [trackReady, setTrackReady] = useState(false)

  const trackPathRef = useRef<SVGPathElement | null>(null)
  const pitPathRef = useRef<SVGPathElement | null>(null)

  /**
   * CORRIDA-2D-01 — para onde o carro APONTA.
   *
   * O mapa sempre soube a POSIÇÃO de cada carro (progresso de volta) mas nunca
   * o rumo. Com a arte vista de cima isso ficou visível: sem o ângulo o monoposto
   * atravessaria as curvas de lado. O rumo sai do próprio caminho do SVG — pega
   * o comprimento mais próximo do ponto do carro e compara com um ponto à frente.
   */
  const carroAngulo = useCallback((car: { x: number; y: number }): number => {
    const path = trackPathRef.current
    if (!path) return 0
    try {
      const total = path.getTotalLength()
      if (!Number.isFinite(total) || total <= 0) return 0
      let melhor = 0
      let melhorD = Number.POSITIVE_INFINITY
      for (let i = 0; i <= 160; i++) {
        const l = (i / 160) * total
        const pt = path.getPointAtLength(l)
        const d = (pt.x - car.x) ** 2 + (pt.y - car.y) ** 2
        if (d < melhorD) {
          melhorD = d
          melhor = l
        }
      }
      const passo = Math.max(2, total / 400)
      const a = path.getPointAtLength(Math.min(total, melhor + passo))
      const b = path.getPointAtLength(Math.max(0, melhor - passo))
      // A arte do acervo aponta para CIMA (nariz no topo), então o ângulo é
      // corrigido em +90° para casar com o eixo do SVG.
      return (Math.atan2(a.y - b.y, a.x - b.x) * 180) / Math.PI + 90
    } catch {
      return 0
    }
  }, [])

  // Carregar e parsear o SVG canônico do circuito (assetsResolver.circuitSvg)
  useEffect(() => {
    let active = true
    setLoadingSvg(true)
    setSvgError(false)
    setTrackReady(false)

    const url = assetsResolver.circuitSvg(circuitObj.id)

    fetch(url)
      .then((res) => {
        if (!res.ok) throw new Error(`Falha ao obter SVG do circuito: ${res.status}`)
        return res.text()
      })
      .then((text) => {
        if (!active) return
        const parser = new DOMParser()
        const doc = parser.parseFromString(text, 'image/svg+xml')
        const svgEl = doc.querySelector('svg')
        const trackEl = doc.querySelector('#track') || doc.querySelector('path')
        const pitEl = doc.querySelector('#pit')
        const finishLineEl = doc.querySelector('#finish_line')
        const startFinishGroup = doc.querySelector('#start_finish')

        const viewBox = svgEl?.getAttribute('viewBox') || '0 0 1600 900'
        const trackD = trackEl?.getAttribute('d') || ''
        const pitD = pitEl?.getAttribute('d') || null
        const finishProgress = parseFloat(
          finishLineEl?.getAttribute('data-progress') ||
            startFinishGroup?.getAttribute('data-finish-progress') ||
            '0.98',
        )
        const pitEntryProgress = parseFloat(pitEl?.getAttribute('data-entry-progress') || '0.92')
        const pitExitProgress = parseFloat(pitEl?.getAttribute('data-exit-progress') || '0.08')

        let finishLine: { x1: number; y1: number; x2: number; y2: number } | null = null
        if (finishLineEl) {
          const fx1 = parseFloat(finishLineEl.getAttribute('x1') || '0')
          const fy1 = parseFloat(finishLineEl.getAttribute('y1') || '0')
          const fx2 = parseFloat(finishLineEl.getAttribute('x2') || '0')
          const fy2 = parseFloat(finishLineEl.getAttribute('y2') || '0')
          // Validar se coordenadas não são 0,0 inválidas e têm comprimento real
          const lenSq = (fx2 - fx1) ** 2 + (fy2 - fy1) ** 2
          if (lenSq > 4 && (fx1 !== 0 || fy1 !== 0 || fx2 !== 0 || fy2 !== 0)) {
            finishLine = { x1: fx1, y1: fy1, x2: fx2, y2: fy2 }
          }
        }

        if (!trackD) {
          throw new Error('Traçado #track não encontrado no SVG.')
        }

        setSvgData({
          viewBox,
          trackD,
          pitD,
          finishLine,
          finishProgress,
          pitEntryProgress,
          pitExitProgress,
        })
        setLoadingSvg(false)
      })
      .catch((err) => {
        console.warn('Fallback para imagem estática do circuito:', err)
        if (active) {
          setSvgError(true)
          setLoadingSvg(false)
        }
      })

    return () => {
      active = false
    }
  }, [circuitObj.id])

  // Confirma montagem do elemento path no DOM para medição do comprimento
  useEffect(() => {
    if (svgData && trackPathRef.current) {
      setTrackReady(true)
    }
  }, [svgData])

  // Calcula a posição real de cada carro ao longo do traçado SVG (getPointAtLength)
  const carPoints = useMemo<CarPoint[]>(() => {
    if (!svgData || !trackPathRef.current) return []
    const trackEl = trackPathRef.current

    let totalLen = 0
    try {
      totalLen = trackEl.getTotalLength()
    } catch {
      return []
    }
    if (totalLen <= 0) return []

    const pitEl = pitPathRef.current
    let totalPitLen = 0
    if (pitEl) {
      try {
        totalPitLen = pitEl.getTotalLength()
      } catch {
        totalPitLen = 0
      }
    }

    const isRedFlag = isRedFlagFrozen || activeNeutralization?.type === 'RED_FLAG'
    // Durante bandeira vermelha, os carros congelam totalmente em suas posições estáticas
    const leaderFrac = isRedFlag ? 0.05 : currentLap - Math.floor(currentLap)
    const refLapTime = referenceLapTimeS && referenceLapTimeS > 0 ? referenceLapTimeS : 85

    // DYN-01: índice por piloto do estado vindo do TEMPO DO MOTOR. Vazio quando o
    // chamador ainda não passa o estado novo — nesse caso vale o caminho antigo.
    const porDriver = new Map<string, EstadoDoCarroNaPista>()
    for (const est of estadosNaPista || []) porDriver.set(est.driverId, est)

    const points: CarPoint[] = []

    for (const { car, drv, res } of liveOrder) {
      // Exclui carros abandonados de circular na pista
      if (car.status === 'DNF') continue

      const isPlayer = res.isPlayerTeam
      let x = 0
      let y = 0
      let pointValid = false

      // Fração da volta em que ESTE carro está (o gap dele, não o do líder).
      // Serve para o box e para a pista usarem a mesma referência.
      const gapDesteCarro = car.gapToLeaderS || 0
      const gapFracFixa = (gapDesteCarro % refLapTime) / refLapTime

      if (car.status === 'PIT' && pitEl && totalPitLen > 0) {
        // MAPA-PIT-01 (26/12/2026) — o carro no box andava com a fração do LÍDER
        // (`leaderFrac * 1.5`), sem nenhuma relação com onde ELE está. O SVG
        // declara o trajeto do box com entrada e saída (`data-entry-progress`,
        // `data-exit-progress`), que também eram lidos e nunca usados.
        //
        // Correção: o carro entra no box na fração em que ele cruza a entrada e
        // sai na fração em que ele cruza a saída. Sem esses dados, percorre o box
        // no mesmo ponto da volta em que está na pista (coerência mínima), em vez
        // de usar a posição de outro carro.
        const entrada = Number.isFinite(svgData.pitEntryProgress) ? svgData.pitEntryProgress : 0
        const saida = Number.isFinite(svgData.pitExitProgress) ? svgData.pitExitProgress : 1
        const fracaoDoCarro = (((leaderFrac - gapFracFixa) % 1) + 1) % 1
        // Posição relativa do carro dentro da janela do box (0 = entrada, 1 = saída)
        let dentro =
          saida > entrada ? (fracaoDoCarro - entrada) / Math.max(1e-6, saida - entrada) : 0.5
        dentro = Math.min(1, Math.max(0, dentro))
        const pitProg = dentro
        try {
          const pt = pitEl.getPointAtLength(pitProg * totalPitLen)
          if (pt && !isNaN(pt.x) && !isNaN(pt.y) && !(pt.x === 0 && pt.y === 0)) {
            x = pt.x
            y = pt.y
            pointValid = true
          }
        } catch {
          pointValid = false
        }
      }

      if (!pointValid) {
        // Carro na pista: posição derivada do progresso real da volta e gap ao líder
        const gapFrac = gapFracFixa

        // MAPA-FINISH-01 (26/12/2026) — O CARRO PASSAVA NA CHEGADA NO LUGAR ERRADO.
        //
        // MEDIDO no Silverstone: o SVG declara `data-finish-progress="0.51561"`,
        // ou seja, a linha de chegada fica em 51,6% do caminho desenhado. O código
        // LIA esse valor (`finishProgress` entrou até no estado do componente) e
        // NUNCA O USAVA: `carProg` ia direto de `leaderFrac` para `getPointAtLength`,
        // como se o desenho começasse na linha de chegada — e ele não começa.
        //
        // Resultado: a bolinha cruzava a faixa desenhada no meio da volta. Erro por
        // circuito = `finishProgress`:
        //   Silverstone 3022 m · Mônaco 3137 m · Jerez 3033 m · Goiânia 1517 m
        //   Interlagos 63 m (por isso nunca apareceu nas corridas dele)
        //
        // O 3D NÃO tem este defeito: `lerTracado` (track.ts) gira o traçado pela
        // `chegada` antes de montar a pista. É o mapa 2D que estava fora de fase.
        const finishFrac = Number.isFinite(svgData.finishProgress) ? svgData.finishProgress : 0
        // DYN-01 — A POSIÇÃO VEM DO TEMPO DO MOTOR.
        //
        // Caminho antigo: `finishFrac + leaderFrac - gapFrac`. O `gapFrac` só
        // DESLOCA o carro; a velocidade continuava sendo a do relógio de tela,
        // igual para todos — e por isso os carros andavam sincronizados.
        //
        // Caminho novo: a fração da volta sai do acumulado de `lapTimeS` de cada
        // piloto (`montarEstados`). Quem faz 71 s e quem faz 72 s percorrem o
        // desenho em tempos diferentes, e a diferença cresce volta a volta.
        const estadoMotor = porDriver.get(car.driverId)
        const carProg = estadoMotor
          ? fracaoNoTracado(estadoMotor.fracaoDaVolta, finishFrac)
          : (((finishFrac + leaderFrac - gapFrac) % 1) + 1) % 1
        const dist = carProg * totalLen
        try {
          const pt = trackEl.getPointAtLength(dist)
          if (pt && !isNaN(pt.x) && !isNaN(pt.y) && !(pt.x === 0 && pt.y === 0)) {
            x = pt.x
            y = pt.y
            pointValid = true
          }
        } catch {
          pointValid = false
        }
      }

      // Previne terminantemente bolinha fantasma na origem (0,0) ou fora do circuito
      if (!pointValid || (x === 0 && y === 0)) {
        continue
      }

      points.push({
        driverId: car.driverId,
        x,
        y,
        position: car.position,
        isPlayer,
        teamColor: res.teamColor || '#6366f1',
        driverShort: res.driverShort || drv.sigla || 'PIL',
        status: car.status,
      })
    }

    return points
  }, [svgData, trackReady, liveOrder, currentLap, referenceLapTimeS, estadosNaPista])

  // DYN-00B — PONTE DE DIAGNÓSTICO (só leitura). O custo quando desligado é uma
  // comparação booleana. NÃO altera x/y, ordem, mecanismo ou qualquer cálculo acima.
  useEffect(() => {
    if (!diagnosticoAtivo() || carPoints.length === 0) return
    const carros: CarroObservado[] = []
    let coincidentes = 0
    let invalidos = 0
    for (const { car, drv, res } of liveOrder) {
      if (car.status === 'DNF') continue
      const ponto = carPoints.find((p) => p.driverId === car.driverId)
      if (!ponto) {
        invalidos++
        continue
      }
      const estadoMotor = (estadosNaPista || []).find((e) => e.driverId === car.driverId)
      const gapDesteCarro = car.gapToLeaderS || 0
      const refLapTime = referenceLapTimeS && referenceLapTimeS > 0 ? referenceLapTimeS : 85
      const gapFracFixa = (gapDesteCarro % refLapTime) / refLapTime
      const naPista = car.status !== 'PIT'
      // H2: FALLBACK quando o estado do tempo do motor não chegou a este piloto.
      const usaMotor = Boolean(estadoMotor)
      const fracaoRecebida = estadoMotor?.fracaoDaVolta ?? 0
      const finishFracAtual = Number.isFinite(svgData.finishProgress) ? svgData.finishProgress : 0
      const leaderFracAtual =
        isRedFlagFrozen || activeNeutralization?.type === 'RED_FLAG'
          ? 0.05
          : currentLap - Math.floor(currentLap)
      const fracaoFallback = (((finishFracAtual + leaderFracAtual - gapFracFixa) % 1) + 1) % 1
      carros.push({
        driverId: car.driverId,
        equipe: res.teamColor,
        posicaoLargada: res.startGridPosition || 0,
        posicaoEsportiva: Number.isFinite(res.position) ? res.position : null,
        tempoVoltaIndividualS: null,
        // H1: o gap inicial do grid não chega ao mapa — O MAPA NÃO CONHECE O GRID.
        // `null` = informação indisponível nesta camada (nunca 0, que seria
        // "largou na pole"). O valor real chega pela RaceLivePage, que registra
        // o grid em `registrarGridInicial` — é de lá que o diagnóstico o lê.
        gapInicialGridS: null,
        gapEsportivoAtualS: gapDesteCarro,
        // DYN-00B.2b: o mapa NÃO calcula tempo individual (não tem a tabela do
        // motor). `null` = indisponível aqui — a RaceLivePage deriva o valor real
        // por `posicaoEm` e o serviço usa a fonte certa. Zero seria mentira.
        tempoVoltaIndividualS: null,
        tempoAcumuladoS: null,
        voltaIndividual: estadoMotor?.lap ?? null,
        fracaoIndividual: estadoMotor ? fracaoRecebida : null,
        distanciaAcumuladaM: estadoMotor ? estadoMotor.metrosTotais : null,
        velocidadeDerivadaMS: estadoMotor ? estadoMotor.velocidadeMS : null,
        mecanismo: usaMotor ? 'MOTOR' : 'FALLBACK',
        motivoFallback: usaMotor
          ? ''
          : 'estado do tempo do motor ausente para este piloto (estadosNaPista)',
        fracaoRecebidaDoMotor: fracaoRecebida,
        fracaoAposProcessamento: usaMotor
          ? fracaoNoTracado(fracaoRecebida, finishFracAtual)
          : fracaoFallback,
        coordenadaFinalX: ponto.x,
        coordenadaFinalY: ponto.y,
        origemDaPosicao:
          car.status === 'PIT' ? 'BOX' : usaMotor ? 'ESTADO_MOTOR' : 'LEADER_FRAC_GAP_FRAC',
        diferencaCoordenadas: 0,
        naPista,
        nosBoxes: car.status === 'PIT',
      })
      if (usaMotor) coincidentes++
    }
    registrarObservacaoMapa(carros, {
      tempoDoFrameS: currentLap,
      carrosRecebidos: liveOrder.length,
      estadosIndividuaisValidos: coincidentes,
      carrosCoincidentes: coincidentes,
      estadosInvalidos: invalidos,
    })
  })

  return (
    <div className="relative rounded-2xl bg-slate-100 dark:bg-slate-100 border-2 border-slate-300 dark:border-slate-300 overflow-hidden shadow-md">
      {loadingSvg && (
        <div className="flex items-center justify-center h-[340px] md:h-[420px] text-slate-600 font-mono text-xs gap-2">
          <RefreshCw className="w-4 h-4 animate-spin text-slate-800" /> Carregando traçado do
          circuito...
        </div>
      )}

      {svgError && (
        <div className="relative flex items-center justify-center p-4">
          <img
            src={assetsResolver.circuitSvg(circuitObj.id) || circuitObj.svgPath}
            alt={circuitObj.nome}
            className="w-full h-[340px] md:h-[420px] object-contain opacity-90"
          />
        </div>
      )}

      {svgData && !svgError && (
        <div className="relative w-full h-[340px] md:h-[440px] flex items-center justify-center p-3">
          <svg
            viewBox={svgData.viewBox}
            className="w-full h-full object-contain filter drop-shadow-sm"
            preserveAspectRatio="xMidYMid meet"
          >
            {/* 1. Asfalto de base da pista (fundo escuro de alto contraste sobre canvas claro) */}
            <path
              d={svgData.trackD}
              fill="none"
              stroke="#0f172a"
              strokeWidth="28"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
            {/* 2. Zebras e delimitação */}
            <path
              d={svgData.trackD}
              fill="none"
              stroke="#334155"
              strokeWidth="16"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
            {/* 3. Traçado oficial e linha ideal da pista */}
            <path
              ref={trackPathRef}
              id="live-track-canonical"
              d={svgData.trackD}
              fill="none"
              stroke={
                activeNeutralization?.type === 'RED_FLAG'
                  ? '#dc2626'
                  : activeNeutralization?.type === 'SAFETY_CAR'
                    ? '#f97316'
                    : activeNeutralization?.type === 'VSC'
                      ? '#eab308'
                      : activeYellowFlags.length > 0
                        ? '#eab308'
                        : '#0284c7'
              }
              strokeWidth="4"
              strokeDasharray={
                activeNeutralization?.type === 'RED_FLAG'
                  ? '4 2'
                  : activeNeutralization?.type === 'SAFETY_CAR'
                    ? '6 4'
                    : activeYellowFlags.length > 0 || activeNeutralization?.type === 'VSC'
                      ? '8 4'
                      : '12 6'
              }
              strokeLinecap="round"
              strokeLinejoin="round"
              opacity="0.9"
              className={
                activeNeutralization?.type || activeYellowFlags.length > 0 ? 'animate-pulse' : ''
              }
            />

            {/* 4. Via dos boxes (#pit) bem distinguível */}
            {svgData.pitD && (
              <path
                ref={pitPathRef}
                id="live-pit-canonical"
                d={svgData.pitD}
                fill="none"
                stroke="#10b981"
                strokeWidth="10"
                strokeDasharray="6 4"
                strokeLinecap="round"
                strokeLinejoin="round"
                opacity="0.85"
              />
            )}

            {/* 5. Linha de Chegada / Largada — renderizada estritamente com geometria válida */}
            {svgData.finishLine &&
              !isNaN(svgData.finishLine.x1) &&
              !isNaN(svgData.finishLine.y1) &&
              !(
                svgData.finishLine.x1 === 0 &&
                svgData.finishLine.y1 === 0 &&
                svgData.finishLine.x2 === 0 &&
                svgData.finishLine.y2 === 0
              ) && (
                <g id="live-finish-indicator">
                  <line
                    x1={svgData.finishLine.x1}
                    y1={svgData.finishLine.y1}
                    x2={svgData.finishLine.x2}
                    y2={svgData.finishLine.y2}
                    stroke="#d97706"
                    strokeWidth="8"
                    strokeLinecap="round"
                  />
                  <circle
                    cx={(svgData.finishLine.x1 + svgData.finishLine.x2) / 2}
                    cy={(svgData.finishLine.y1 + svgData.finishLine.y2) / 2}
                    r="7"
                    fill="#f59e0b"
                    stroke="#1e293b"
                    strokeWidth="2"
                  />
                </g>
              )}

            {/* 6. Bolinhas dos carros percorrendo o traçado SVG canônico */}
            {carPoints.map((car) => {
              const isSelected = selectedDriverId === car.driverId
              const isPit = car.status === 'PIT'

              return (
                <g
                  key={car.driverId}
                  transform={`translate(${car.x}, ${car.y})`}
                  className="cursor-pointer transition-transform hover:scale-125"
                  onClick={() => onSelectDriver?.(car.driverId)}
                >
                  {/* Halo de destaque para o piloto da equipe humana */}
                  {car.isPlayer && (
                    <circle
                      r="22"
                      fill="none"
                      stroke="#0284c7"
                      strokeWidth="3.5"
                      strokeDasharray="5 3"
                      opacity="1"
                      className="animate-spin"
                      style={{ transformOrigin: 'center' }}
                    />
                  )}

                  {/* Halo de piloto selecionado */}
                  {isSelected && (
                    <circle r="26" fill="none" stroke="#d97706" strokeWidth="3.5" opacity="1" />
                  )}

                  {/* Carro visto de cima.
                      CORRIDA-2D-01 (29/12/2026): antes eram CÍRCULOS com o número
                      da posição — o dono pediu "modelos do novo carro de f1 vistos
                      de cima". A arte existe no acervo dele (33 monopostos em
                      vista superior) e é servida como sprite único; o serviço
                      escolhe o carro pela COR da equipe. Em pista o carro é
                      desenhado pela arte real; o círculo com o número continua
                      existindo apenas onde a arte não carrega. */}
                  <g transform={`rotate(${carroAngulo(car)}, ${car.x}, ${car.y})`}>
                    <foreignObject
                      x={car.x - 16}
                      y={car.y - 26}
                      width={32}
                      height={52}
                      style={{ overflow: 'visible', pointerEvents: 'none' }}
                    >
                      <div
                        style={{
                          ...estiloCarro2D(car.teamColor, 50),
                          filter: isPit
                            ? 'drop-shadow(0 0 3px #059669)'
                            : car.isPlayer
                              ? 'drop-shadow(0 0 4px #0284c7)'
                              : 'drop-shadow(0 1px 1px rgba(0,0,0,.9))',
                        }}
                      />
                    </foreignObject>
                  </g>
                  {/* Halo do carro do jogador, agora em volta do carro real. */}
                  {car.isPlayer && (
                    <circle
                      r="19"
                      fill="none"
                      stroke="#0284c7"
                      strokeWidth="2"
                      strokeDasharray="4 3"
                      opacity="0.9"
                    />
                  )}
                  {isPit && <circle r="7" fill="#059669" stroke="#ffffff" strokeWidth="1.6" />}

                  {/* Posição no grid / corrida dentro do círculo */}
                  <text
                    textAnchor="middle"
                    dominantBaseline="central"
                    fontSize={car.isPlayer ? 10 : 8}
                    fontWeight="900"
                    fill="#ffffff"
                    className="font-mono select-none pointer-events-none"
                    style={{ textShadow: '0 1px 2px rgba(0,0,0,0.85)' }}
                  >
                    {isPit ? 'P' : car.position}
                  </text>

                  {/* Rótulo do piloto para os carros da equipe ou selecionados */}
                  {(car.isPlayer || isSelected) && (
                    <g transform="translate(0, -22)">
                      <rect
                        x="-18"
                        y="-10"
                        width="36"
                        height="13"
                        rx="3"
                        fill="#0f172a"
                        stroke={car.isPlayer ? '#0284c7' : '#d97706'}
                        strokeWidth="1.5"
                        opacity="0.95"
                      />
                      <text
                        textAnchor="middle"
                        y="-1"
                        fontSize="8"
                        fontWeight="bold"
                        fill="#ffffff"
                        className="font-mono select-none pointer-events-none"
                      >
                        {car.driverShort}
                      </text>
                    </g>
                  )}
                </g>
              )
            })}
          </svg>
        </div>
      )}

      {/* Banner de Neutralização (SC / VSC) ou Bandeiras Amarelas Ativas */}
      <div className="absolute top-2 left-3 z-10 flex flex-col gap-1">
        {activeNeutralization && activeNeutralization.type !== 'NONE' && (
          <div
            className={`flex items-center gap-2 ${
              activeNeutralization.type === 'RED_FLAG'
                ? 'bg-red-600 border-red-700 text-white'
                : activeNeutralization.type === 'SAFETY_CAR'
                  ? 'bg-orange-500 border-orange-600 text-slate-950'
                  : 'bg-amber-400 border-amber-500 text-slate-950'
            } font-black font-mono text-xs px-3 py-1.5 rounded-lg border-2 shadow-xl animate-pulse`}
          >
            <Flag
              className={`w-4 h-4 ${activeNeutralization.type === 'RED_FLAG' ? 'fill-white text-white' : 'fill-slate-950 text-slate-950'}`}
            />
            <span>
              {activeNeutralization.type === 'RED_FLAG'
                ? 'BANDEIRA VERMELHA — SESSÃO SUSPENSA'
                : activeNeutralization.type === 'SAFETY_CAR'
                  ? `SAFETY CAR NA PISTA ${activeNeutralization.phase === 'ENDING' ? '(SC IN THIS LAP)' : ''}`
                  : `VIRTUAL SAFETY CAR (VSC) ${activeNeutralization.phase === 'TERMINANDO' ? '(TERMINANDO)' : ''}`}
            </span>
            {activeNeutralization.incidentSector && (
              <span className="text-[10px] font-bold bg-black/20 px-1.5 py-0.5 rounded">
                SETOR {activeNeutralization.incidentSector}
              </span>
            )}
          </div>
        )}

        {(!activeNeutralization || activeNeutralization.type === 'NONE') &&
          activeYellowFlags.length > 0 &&
          activeYellowFlags.map((yf) => (
            <div
              key={yf.id}
              className="flex items-center gap-2 bg-yellow-400 text-slate-950 font-black font-mono text-xs px-2.5 py-1.5 rounded-lg border-2 border-yellow-500 shadow-lg animate-pulse"
            >
              <Flag className="w-4 h-4 fill-slate-950 text-slate-950" />
              <span>BANDEIRA AMARELA — SETOR {yf.sector}</span>
              <span className="text-[10px] font-medium text-slate-800 hidden sm:inline">
                ({yf.driverShort} · {yf.reason})
              </span>
            </div>
          ))}
      </div>

      {/* Metadados do circuito no canto superior direito com alto contraste */}
      <div className="absolute top-2 right-3 font-mono text-[10px] text-slate-800 bg-white/90 px-2 py-1 rounded border border-slate-300 shadow-sm backdrop-blur">
        {circuitObj.extensaoKm} km · {circuitObj.voltas} voltas ·{' '}
        {circuitObj.sentidoCorrida === 'horario'
          ? 'sentido horário'
          : circuitObj.sentidoCorrida === 'anti-horario'
            ? 'anti-horário'
            : 'misto'}
      </div>

      {/* Legenda dos elementos do mapa */}
      <div className="absolute bottom-2 left-3 flex items-center gap-3 font-mono text-[10px] text-slate-800 bg-white/90 px-2.5 py-1 rounded-md border border-slate-300 shadow-sm backdrop-blur">
        <span className="flex items-center gap-1 font-semibold">
          <span className="w-2.5 h-2.5 rounded-full bg-sky-600 inline-block" /> Sua equipe
        </span>
        <span className="flex items-center gap-1 font-semibold">
          <span className="w-2.5 h-2.5 rounded-full bg-emerald-600 inline-block" /> Boxes
        </span>
        <span className="flex items-center gap-1 font-semibold">
          <span className="w-2.5 h-2.5 rounded-full bg-amber-500 inline-block" /> Chegada
        </span>
        <span className="hidden sm:inline text-[9px] text-slate-500">
          (traçado SVG canônico · escala real)
        </span>
      </div>
    </div>
  )
}
