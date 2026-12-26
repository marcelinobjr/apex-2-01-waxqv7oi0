/**
 * APEX GP Manager 2.0 — Tela Reutilizável de Treino Livre (TL1, TL2, TL3)
 *
 * Funcionalidades completas do Incremento A (RACE-WEEKEND-01A):
 * - Seleção de pilotos e conjuntos físicos de pneus (estoque NÃO reinicia entre sessões)
 * - Configuração de acerto mecânico dos dois carros (asa dianteira/traseira, altura, barra estabilizadora, marchas, freios)
 * - Envio dos pilotos à pista com programas de treinamento (AERODYNAMICS, RACE_PACE, QUALI_SIM, TYRE_TEST)
 * - Monitoramento em tempo real dos tempos de volta, setores (S1, S2, S3), deltas e degradação
 * - Recolhimento aos boxes, rádio com feedback dos pilotos sobre o equilíbrio
 * - Controles de velocidade de simulação (1x, 2x, 4x, Avançar direto ao fim dos 60 min)
 * - Tabela completa de tempos oficial da sessão (leaderboard de todas as 22 equipes / 44 pilotos)
 * - Conclusão canônica da sessão e avanço sequencial para a próxima etapa (TL1 -> TL2 -> TL3 -> Incremento B)
 * - Fallback seguro quando o dado da sessão ainda não carregou (SIM-WEEKEND-DEADLOCK-01):
 *   a página renderiza o box com acerto padrão em vez de quebrar com
 *   "Cannot read properties of undefined (reading 'carSetups')".
 */

import React, { useState, useEffect } from 'react'
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { Slider } from '@/components/ui/slider'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { Progress } from '@/components/ui/progress'
import { Separator } from '@/components/ui/separator'
import {
  Wrench,
  Gauge,
  Play,
  FastForward,
  CheckCircle2,
  ChevronRight,
  Radio,
  Save,
  Timer,
  AlertTriangle,
  Flame,
  Award,
  Layers,
  Sparkles,
  Info,
  CloudRain,
  Thermometer,
  Wind,
  Disc,
  Activity,
} from 'lucide-react'
import { StintEngineeringAnalysisPanel } from '@/components/weekend/StintEngineeringAnalysisPanel'
import { assetsResolver, TEAM_PLACEHOLDER } from '@/services/assetsResolver'
import { camberLevelToDegrees } from '@/services/camberPhysicalModel'
import { weekendStateService } from '@/services/weekendStateService'
import type {
  WeekendProgressState,
  FreePracticeSessionData,
  PracticeStint,
  DriverPracticeFeedback,
  CarMechanicalSetup,
  WeekendStageCode,
} from '@/services/weekendModel'
import type { CareerRecord } from '@/services/career'
import type { SeasonEventRecord } from '@/services/teamManagement'
import type { Circuit } from '@/data/game'
import { findCanonicalDriver } from '@/data/game'
import type { PhysicalTyreSet, TyreCompoundExtended } from '@/services/raceInteractiveModel'
import { toast } from 'sonner'

interface FreePracticeSessionPageProps {
  initialWeekendState: WeekendProgressState
  sessionCode: 'TL1' | 'TL2' | 'TL3'
  event: SeasonEventRecord
  career: CareerRecord
  circuit: Circuit
  onCompleteSession: (updatedState: WeekendProgressState) => void
}

const DEFAULT_CAR_SETUP: CarMechanicalSetup = {
  aeroWingAngle: 5,
  rideHeight: 5,
  antiRollStiffness: 5,
  gearRatioBias: 5,
  brakeBias: 50,
  camberAngle: 5,
}

const COMPOUNDS: TyreCompoundExtended[] = ['SOFT', 'MEDIUM', 'HARD', 'INTERMEDIATE', 'WET']

const COMPOUND_LABEL: Record<TyreCompoundExtended, string> = {
  SOFT: 'Soft',
  MEDIUM: 'Medium',
  HARD: 'Hard',
  INTERMEDIATE: 'Inter',
  WET: 'Wet',
}

const PROGRAM_LABEL = {
  AERODYNAMICS: 'Avaliação aerodinâmica',
  RACE_PACE: 'Ritmo de corrida',
  QUALIFYING_SIM: 'Simulação de classificação',
  TYRE_TEST: 'Teste de degradação dos pneus',
} as const
type PracticeProgram = keyof typeof PROGRAM_LABEL

// Cores oficiais dos compostos (padrão Pirelli) — a prancha usa o círculo colorido
const COMPOUND_STYLE: Record<TyreCompoundExtended, { dot: string; ring: string; text: string }> = {
  SOFT: { dot: 'bg-red-500', ring: 'border-red-500', text: 'text-red-400' },
  MEDIUM: { dot: 'bg-yellow-400', ring: 'border-yellow-400', text: 'text-yellow-300' },
  HARD: { dot: 'bg-slate-100', ring: 'border-slate-200', text: 'text-slate-100' },
  INTERMEDIATE: { dot: 'bg-green-500', ring: 'border-green-500', text: 'text-green-400' },
  WET: { dot: 'bg-blue-500', ring: 'border-blue-500', text: 'text-blue-400' },
}

export const FreePracticeSessionPage: React.FC<FreePracticeSessionPageProps> = ({
  initialWeekendState,
  sessionCode,
  event,
  career,
  circuit,
  onCompleteSession,
}) => {
  // O componente é DONO do estado do fim de semana (como no original): nasce do
  // initialWeekendState que o hub passa e evolui aqui dentro.
  const [weekendState, setWeekendState] = useState<WeekendProgressState>(initialWeekendState)
  const onStateChange = setWeekendState

  // APEX-UX-TL-01 · 4.2 — REF SÍNCRONA DO ESTADO
  //
  // `weekendState` é assíncrono: quando o carro 2 era lançado no mesmo tick, ele
  // lia um estado sem o stint do carro 1 e SOBRESCREVIA o resultado, perdendo o
  // primeiro stint. A ref guarda sempre o último estado gravado, então o
  // segundo carro parte do que o primeiro realmente escreveu.
  const estadoRef = React.useRef<WeekendProgressState>(initialWeekendState)
  // Jogos de pneu comprometidos nesta rodada, por piloto+conjunto: é isto que
  // impede o MESMO jogo físico sair nos dois carros.
  const jogosEmUsoRef = React.useRef<Record<string, 1 | 2>>({})
  const managedConfig =
    career.teams_config_frozen?.find((tc) => tc.teamId === career.managed_team_id) ||
    career.teams_config_frozen?.[0]

  // Arte do carro no painel de acerto.
  //
  // `teamTopView` (vista superior) só existe para as 33 equipes do mapa canônico.
  // Para qualquer outra — a do fixture de QA, por exemplo — as duas funções caíam
  // no TEAM_PLACEHOLDER, que é o LOGO da marca: a área do carro mostrava um
  // emblema como se fosse o carro. Aqui preferimos a vista LATERAL, que é a arte
  // de carro real disponível, e quando NÃO existe arte de carro nós não fingimos:
  // o quadro fica vazio, em vez de exibir um logo no lugar de um monoposto.
  const equipeId = managedConfig?.teamId || career.managed_team_id
  const carroLateral = assetsResolver.teamCar(equipeId)
  const carroUrl =
    carroLateral && carroLateral !== TEAM_PLACEHOLDER
      ? carroLateral
      : assetsResolver.teamTopView(equipeId)
  const temArteDeCarro = Boolean(carroUrl) && carroUrl !== TEAM_PLACEHOLDER

  // APEX-UX-TL-01: MESMO fallback do weekendStateService.getWeekendState —
  // a config congelada pode não trazer os ids, e o inventário de pneus é
  // gerado sobre driver_0001/driver_0002. Usar '' aqui procurava o estoque
  // numa chave vazia e a tela dizia "sem conjunto" com o estoque cheio.
  const d1Id = managedConfig?.driver1Id || 'driver_0001'
  const d2Id = managedConfig?.driver2Id || 'driver_0002'
  const d1Obj = findCanonicalDriver(d1Id)
  const d2Obj = findCanonicalDriver(d2Id)
  const isReserveAssigned = Boolean(weekendState?.tl1ReserveAssignment)
  const reserveCar = weekendState?.tl1ReserveAssignment?.assignedCar || 1

  // Carro ativo (1 ou 2) — o card do carro é o seletor
  const [activeCar, setActiveCar] = useState<1 | 2>(1)
  const activeDriverId = activeCar === 1 ? d1Id : d2Id

  // Estado local da sessão. O acesso canônico é state.freePracticeData[sessionCode]
  // — NÃO existe getPracticeSessionData. `ensurePracticeSession` garante a sessão
  // (idempotente) e devolve o estado novo; sessionData pode ser undefined na
  // primeira renderização, e a tela tem fallback para esse caso.
  const [sessionData, setSessionData] = useState<FreePracticeSessionData | undefined>(() => {
    try {
      const ensured = weekendStateService.ensurePracticeSession(
        event,
        career,
        sessionCode,
        weekendState,
      )
      return ensured.session
    } catch {
      return weekendState.freePracticeData[sessionCode]
    }
  })

  // A ref acompanha o estado sempre que ele muda por outra via.
  useEffect(() => {
    estadoRef.current = weekendState
  }, [weekendState])

  useEffect(() => {
    try {
      const ensured = weekendStateService.ensurePracticeSession(
        event,
        career,
        sessionCode,
        weekendState,
      )
      setSessionData(ensured.session)
    } catch {
      setSessionData(weekendState.freePracticeData[sessionCode])
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [weekendState, sessionCode])

  // Acertos em edição
  const [car1Setup, setCar1Setup] = useState<CarMechanicalSetup>(
    sessionData?.carSetups?.car1 || { ...DEFAULT_CAR_SETUP },
  )
  const [car2Setup, setCar2Setup] = useState<CarMechanicalSetup>(
    sessionData?.carSetups?.car2 || { ...DEFAULT_CAR_SETUP },
  )
  const activeSetup = activeCar === 1 ? car1Setup : car2Setup
  const setActiveSetup = (newSetup: CarMechanicalSetup) => {
    if (activeCar === 1) setCar1Setup(newSetup)
    else setCar2Setup(newSetup)
  }

  // Pneus e programa do stint
  const [car1TyreSetId, setCar1TyreSetId] = useState<string>('')
  const [car2TyreSetId, setCar2TyreSetId] = useState<string>('')
  const selectedTyreSetId = activeCar === 1 ? car1TyreSetId : car2TyreSetId
  const setSelectedTyreSetId = (id: string) => {
    if (activeCar === 1) setCar1TyreSetId(id)
    else setCar2TyreSetId(id)
  }

  const [car1SelectedCompound, setCar1SelectedCompound] = useState<TyreCompoundExtended>('MEDIUM')
  const [car2SelectedCompound, setCar2SelectedCompound] = useState<TyreCompoundExtended>('MEDIUM')
  const selectedCompound = activeCar === 1 ? car1SelectedCompound : car2SelectedCompound
  const setSelectedCompound = (c: TyreCompoundExtended) => {
    if (activeCar === 1) setCar1SelectedCompound(c)
    else setCar2SelectedCompound(c)
  }

  // APEX-UX-TL-01 · 4.1 — PROGRAMA E VOLTAS SÃO POR CARRO.
  //
  // Antes eram um único estado: ao preparar o carro 2 ele herdava o programa e
  // as voltas do carro 1. Agora cada carro tem os seus, junto com o composto, o
  // jogo físico e o acerto — nada cruza de um para o outro.
  const [car1Program, setCar1Program] = useState<PracticeProgram>('AERODYNAMICS')
  const [car2Program, setCar2Program] = useState<PracticeProgram>('AERODYNAMICS')
  const [car1Laps, setCar1Laps] = useState<number>(6)
  const [car2Laps, setCar2Laps] = useState<number>(6)

  const selectedProgram = activeCar === 1 ? car1Program : car2Program
  const setSelectedProgram = (p: PracticeProgram) => {
    if (activeCar === 1) setCar1Program(p)
    else setCar2Program(p)
  }
  const targetLaps = activeCar === 1 ? car1Laps : car2Laps
  const ajustarVoltas = (carNum: 1 | 2, delta: number) => {
    if (carNum === 1) setCar1Laps((v) => Math.min(12, Math.max(3, v + delta)))
    else setCar2Laps((v) => Math.min(12, Math.max(3, v + delta)))
  }
  const [simSpeed, setSimSpeed] = useState<number>(1)

  // Execução do stint
  const [stintError, setStintError] = useState<string | null>(null)
  const [isCompleting, setIsCompleting] = useState(false)
  const [completeError, setCompleteError] = useState<string | null>(null)
  const [activeTab, setActiveTab] = useState<'garage' | 'analysis' | 'telemetry' | 'leaderboard'>(
    'garage',
  )

  // APEX-UX-TL-01 · 4 — DOIS CARROS SIMULTÂNEOS
  //
  // Antes havia um único par (isRunningStint / liveLapsProgress): lançar o carro
  // 2 enquanto o 1 estava na pista era bloqueado e a barra de progresso era
  // compartilhada. Agora o estado é por carro; o motor continua recebendo UMA
  // chamada por carro — nada de rodar o mesmo stint duas vezes.
  const [stintsAtivos, setStintsAtivos] = useState<Record<1 | 2, PracticeStint | null>>({
    1: null,
    2: null,
  })
  const [progresso, setProgresso] = useState<Record<1 | 2, number>>({ 1: 0, 2: 0 })
  // Derivado: há algum carro na pista agora?
  const algumCarroNaPista = Boolean(stintsAtivos[1] || stintsAtivos[2])

  // ===== INVENTÁRIO POR CARRO (APEX-UX-TL-01 · 4.4) =====
  //
  // O inventário é POR PILOTO. Antes a tela só olhava o inventário do carro
  // ativo e o efeito de auto-seleção só rodava para ele — resultado medido na
  // tela: o carro 2 abria SEM CONJUNTO, `car2TyreSetId` ficava '', e o
  // lançamento paralelo (corretamente) o pulava. Agora cada carro tem o seu
  // inventário e a sua seleção, e nenhum dos dois herda nada do outro.
  const invCar1 = weekendState?.tyreInventory?.[d1Id] || []
  const invCar2 = weekendState?.tyreInventory?.[d2Id] || []
  const inventarioDoCarro = (carNum: 1 | 2) => (carNum === 1 ? invCar1 : invCar2)
  const driverInventory = activeCar === 1 ? invCar1 : invCar2

  // Seleção automática do primeiro jogo disponível — RODA PARA OS DOIS CARROS.
  // Mantém o que o jogador já escolheu; só preenche o que está vazio ou
  // inválido, e usa o estoque do PRÓPRIO carro.
  useEffect(() => {
    const garantir = (
      inventario: typeof invCar1,
      composto: TyreCompoundExtended,
      atual: string,
      aplicar: (id: string) => void,
      mudarComposto: (c: TyreCompoundExtended) => void,
    ) => {
      const doComposto = inventario.filter((s) => s.isAvailable && s.compound === composto)
      if (doComposto.length > 0) {
        if (!doComposto.some((s) => s.id === atual)) aplicar(doComposto[0].id)
        return
      }
      // Nenhum jogo deste composto no estoque DESTE carro: muda o composto deste
      // carro para o primeiro que ele realmente tem. Nunca toca no outro carro.
      const outro = inventario.find((s) => s.isAvailable)
      if (outro && outro.compound !== composto) mudarComposto(outro.compound)
    }
    garantir(
      invCar1,
      car1SelectedCompound,
      car1TyreSetId,
      setCar1TyreSetId,
      setCar1SelectedCompound,
    )
    garantir(
      invCar2,
      car2SelectedCompound,
      car2TyreSetId,
      setCar2TyreSetId,
      setCar2SelectedCompound,
    )
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [invCar1, invCar2, car1SelectedCompound, car2SelectedCompound, car1TyreSetId, car2TyreSetId])
  // Feedback do piloto ativo
  const activeCarStints: PracticeStint[] =
    sessionData?.stintsHistory?.[activeCar === 1 ? 'car1' : 'car2'] || []
  // APEX-UX-TL-01: proposta de acerto do piloto (aplicar/dispensar), como no original.
  const [dismissedProposalTimes, setDismissedProposalTimes] = useState<Record<string, string>>({})
  const currentFeedback =
    activeCar === 1 ? sessionData?.feedback?.car1 : sessionData?.feedback?.car2

  const handleApplyDriverProposal = () => {
    const proposal = currentFeedback?.driverSetupProposal
    if (!proposal || !sessionData) return
    setActiveSetup({ ...proposal.setup })
    const carKey = activeCar === 1 ? 'car1' : 'car2'
    const updatedSession: FreePracticeSessionData = {
      ...sessionData,
      carSetups: { ...sessionData.carSetups, [carKey]: { ...proposal.setup } },
    }
    const updatedState: WeekendProgressState = {
      ...weekendState,
      freePracticeData: { ...weekendState.freePracticeData, [sessionCode]: updatedSession },
    }
    setSessionData(updatedSession)
    setWeekendState(updatedState)
    weekendStateService.saveWeekendState(event.id, updatedState).catch((e) => {
      console.warn('Erro ao salvar acerto sugerido pelo piloto:', e)
    })
    toast.success('Sugestão aplicada', {
      description: `O acerto do Carro #${activeCar} foi atualizado conforme a proposta do piloto.`,
    })
  }

  const handleDismissDriverProposal = () => {
    const proposal = currentFeedback?.driverSetupProposal
    if (!proposal) return
    setDismissedProposalTimes((prev) => ({
      ...prev,
      [`${activeCar}_${proposal.proposedAt}`]: proposal.proposedAt,
    }))
    toast.info('Acerto mantido', {
      description: `O Carro #${activeCar} continua com o acerto atual.`,
    })
  }

  const sessionWeather = event.weather || null
  const weatherCond: 'SECO' | 'CHUVA_LEVE' | 'CHUVA_FORTE' | 'NUBLADO' =
    event.weather?.condition || 'SECO'

  const formatTimeS = (timeS: number | null | undefined) => {
    if (!timeS || timeS <= 0 || Number.isNaN(timeS)) return '—'
    const m = Math.floor(timeS / 60)
    const s = Math.floor(timeS % 60)
    const ms = Math.round((timeS % 1) * 1000)
    return `${m}:${s.toString().padStart(2, '0')}.${ms.toString().padStart(3, '0')}`
  }

  const formatDeltaS = (deltaS: number | null | undefined) => {
    if (deltaS === null || deltaS === undefined) return '—'
    if (deltaS === 0) return 'LÍDER'
    return `+${deltaS.toFixed(3)}s`
  }

  // Ação: salvar o acerto de um carro
  const handleSaveSetup = (targetCar: 1 | 2) => {
    try {
      const setup = targetCar === 1 ? car1Setup : car2Setup
      const updated = weekendStateService.updatePracticeCarSetup(
        weekendState,
        sessionCode,
        targetCar,
        setup,
        circuit,
      )
      onStateChange(updated)
      setSessionData(updated.freePracticeData[sessionCode])
      // Persiste no backend: sem isso o acerto some ao recarregar a página.
      weekendStateService.saveWeekendState(event.id, updated).catch((e) => {
        console.warn('Erro ao gravar o acerto no backend:', e)
      })
      toast.success(`Acerto do Carro #${targetCar} salvo`)
    } catch (err) {
      console.error('Erro ao salvar acerto:', err)
      toast.error('Falha ao salvar o acerto')
    }
  }

  // Ação: lançar o stint de UM carro na pista.
  //
  // Recebe o carro explicitamente: assim é possível pôr os dois na pista ao
  // mesmo tempo. O motor (`runPracticeStint`) é chamado uma vez por carro; a
  // segunda chamada parte do estado que a primeira devolveu, senão as duas
  // gravações se sobrescrevem.
  const handleLaunchStintDoCarro = (carNum: 1 | 2) => {
    const tyreSetId = carNum === 1 ? car1TyreSetId : car2TyreSetId
    const setup = carNum === 1 ? car1Setup : car2Setup
    const driverId = carNum === 1 ? d1Id : d2Id
    const program = carNum === 1 ? car1Program : car2Program
    const laps = carNum === 1 ? car1Laps : car2Laps
    if (!tyreSetId) return

    // O carro já está na pista: não relança.
    if (stintsAtivos[carNum]) return

    // APEX-UX-TL-01 · 4.3 — UM JOGO FÍSICO NÃO SAI EM DOIS CARROS.
    // A chave leva o piloto: o inventário é POR PILOTO, então o mesmo id em
    // pilotos diferentes são jogos diferentes (isso é legítimo). O que não pode
    // é o MESMO jogo físico ser comprometido em dois carros.
    const chaveJogo = `${driverId}:${tyreSetId}`
    const dono = jogosEmUsoRef.current[chaveJogo]
    if (dono && dono !== carNum) {
      setStintError(
        `Este conjunto já está na pista com o Carro #${dono}. Escolha outro jogo de pneu.`,
      )
      return
    }

    setStintError(null)
    setProgresso((p) => ({ ...p, [carNum]: 0 }))
    jogosEmUsoRef.current[chaveJogo] = carNum

    try {
      // Parte do estado MAIS RECENTE já gravado (ref síncrona), não do
      // `weekendState` deste render: é isso que permite os dois carros saírem
      // em paralelo sem um apagar o stint do outro.
      const base = estadoRef.current
      const { updatedState, stint } = weekendStateService.runPracticeStint(
        base,
        sessionCode,
        carNum,
        driverId,
        {
          tyreSetId,
          targetLaps: laps,
          setup,
          program,
        },
        circuit,
        career,
        weatherCond,
      )

      // Grava na ref antes de qualquer setState: o carro 2 já enxerga isto.
      estadoRef.current = updatedState

      setStintsAtivos((s) => ({ ...s, [carNum]: stint }))
      onStateChange(updatedState)
      setSessionData(updatedState.freePracticeData[sessionCode])

      let currentLap = 0
      const intervalMs = Math.max(150, 600 / simSpeed)
      const timer = setInterval(() => {
        currentLap++
        setProgresso((p) => ({ ...p, [carNum]: currentLap }))
        if (currentLap >= stint.completedLaps) {
          clearInterval(timer)
          setStintsAtivos((s) => ({ ...s, [carNum]: null }))
          setProgresso((p) => ({ ...p, [carNum]: 0 }))
          delete jogosEmUsoRef.current[chaveJogo]
          weekendStateService.saveWeekendState(event.id, estadoRef.current).catch((err) => {
            console.warn('Erro ao salvar progresso do stint no backend:', err)
          })
        }
      }, intervalMs)
    } catch (err: unknown) {
      console.error('Erro ao executar stint de treino:', err)
      const msg = err instanceof Error ? err.message : 'Falha ao executar o stint de treino.'
      setStintError(msg)
      setStintsAtivos((s) => ({ ...s, [carNum]: null }))
      setProgresso((p) => ({ ...p, [carNum]: 0 }))
      delete jogosEmUsoRef.current[chaveJogo]
    }
  }

  // Coloca os DOIS carros na pista AO MESMO TEMPO.
  //
  // Sem setTimeout: cada chamada já parte da ref síncrona, então o carro 2 lê
  // exatamente o estado que o carro 1 acabou de gravar. As duas rodadas ficam
  // em andamento juntas, cada uma com seu pneu, seu programa e suas voltas.
  const handleLaunchDoisCarros = () => {
    if (stintsAtivos[1] && stintsAtivos[2]) return
    if (car1TyreSetId && !stintsAtivos[1]) handleLaunchStintDoCarro(1)
    if (car2TyreSetId && !stintsAtivos[2]) handleLaunchStintDoCarro(2)
  }

  // Ação: avançar ao fim da sessão
  const handleSimulateRestOfSession = async () => {
    setIsCompleting(true)
    setCompleteError(null)
    try {
      let state = { ...weekendState }
      const data = state.freePracticeData[sessionCode]

      for (const carNum of data ? ([1, 2] as const) : []) {
        const stints = carNum === 1 ? data.stintsHistory.car1 : data.stintsHistory.car2
        if (stints.length === 0) {
          const driverId = carNum === 1 ? d1Id : d2Id
          const inventario = state.tyreInventory[driverId] || []
          const jogo =
            inventario.find((s) => s.isAvailable && s.compound === 'MEDIUM') || inventario[0]
          if (jogo) {
            const res = weekendStateService.runPracticeStint(
              state,
              sessionCode,
              carNum,
              driverId,
              {
                tyreSetId: jogo.id,
                targetLaps: 5,
                setup: carNum === 1 ? car1Setup : car2Setup,
                program: 'AERODYNAMICS',
              },
              circuit,
              career,
              weatherCond,
            )
            state = res.updatedState
          }
        }
      }

      onStateChange(state)
      setSessionData(state.freePracticeData[sessionCode])
      await weekendStateService.saveWeekendState(event.id, state)
      toast.success(`${sessionCode} avançada ao fim dos 60 minutos`)
    } catch (err: unknown) {
      console.error('Erro ao avançar sessão:', err)
      setCompleteError(err instanceof Error ? err.message : 'Falha ao avançar a sessão.')
    } finally {
      setIsCompleting(false)
    }
  }

  // Ação: concluir a sessão e avançar. `completePracticeSession` EXISTE e é
  // async (event, career, sessionCode, state) → estado final; ela marca a
  // sessão como concluída e devolve o estado para o hub avançar de etapa.
  const handleCompleteSession = async () => {
    if (isCompleting) return
    setIsCompleting(true)
    setCompleteError(null)
    try {
      const finalState = await weekendStateService.completePracticeSession(
        event,
        career,
        sessionCode,
        weekendState,
      )
      onCompleteSession(finalState)
    } catch (err: unknown) {
      console.error('Erro ao concluir sessão:', err)
      setCompleteError(err instanceof Error ? err.message : 'Falha ao concluir a sessão.')
    } finally {
      setIsCompleting(false)
    }
  }

  // Fallback: sessão ainda não carregada
  if (!sessionData) {
    return (
      <Card className="bg-slate-900 border-slate-800">
        <CardContent className="py-10 text-center space-y-2">
          <Info className="h-6 w-6 text-cyan-400 mx-auto" />
          <p className="text-sm text-slate-300">
            Os dados da sessão {sessionCode} ainda não chegaram.
          </p>
          <p className="text-xs text-slate-500">
            Recarregue a página do fim de semana para buscar o estado gravado.
          </p>
        </CardContent>
      </Card>
    )
  }

  const mediaDoStint = (stint: PracticeStint): number | null => {
    const voltas = (stint.laps || []).map((l) => l.lapTimeS).filter((v) => v > 0)
    if (!voltas.length) return null
    return voltas.reduce((a, b) => a + b, 0) / voltas.length
  }

  return (
    <div className="space-y-4 max-w-[1700px] mx-auto pb-12 animate-in fade-in duration-300">
      {/* ============================================================
          APEX-UX-TL-01 · 3.1 — CABEÇALHO OPERACIONAL

          Mesmo padrão da Central de Corrida: sessão em destaque, circuito,
          tempo decorrido e barra de progresso, clima, pista/ar, lâmina e linha
          seca, e os comandos de sessão. Nada de regra nova: tempo, duração,
          trackPhysicalState e clima continuam vindo do serviço.
          ============================================================ */}
      <div className="rounded-xl border border-slate-700/60 bg-slate-900/80 shadow-lg">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 p-4 border-b border-slate-800">
          <div className="space-y-1 min-w-0">
            <p className="text-[10px] font-mono uppercase tracking-wider text-cyan-400">
              {event.track_name} • {circuit.pais}
            </p>
            <h1 className="text-xl font-extrabold tracking-tight text-white flex items-center gap-2 flex-wrap">
              <Timer className="h-5 w-5 text-cyan-400" />
              {sessionData.sessionName}
              <span className="text-[10px] font-mono font-black uppercase tracking-wider px-1.5 py-0.5 rounded bg-cyan-500 text-slate-950">
                {sessionCode}
              </span>
              {sessionData.completed && (
                <span className="text-[10px] font-mono font-black uppercase tracking-wider px-1.5 py-0.5 rounded bg-emerald-600 text-white">
                  Concluída
                </span>
              )}
            </h1>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {!sessionData.completed ? (
              <>
                <Button
                  variant="outline"
                  size="sm"
                  className="border-slate-700 bg-slate-800 text-slate-200 hover:bg-slate-700 text-xs"
                  onClick={handleSimulateRestOfSession}
                  disabled={algumCarroNaPista || isCompleting}
                >
                  <FastForward className="h-3.5 w-3.5 mr-1.5 text-amber-400" />
                  Avançar ao fim
                </Button>
                <Button
                  size="sm"
                  className="bg-cyan-500 hover:bg-cyan-400 text-slate-950 font-bold text-xs"
                  onClick={handleLaunchDoisCarros}
                  disabled={
                    sessionData.completed ||
                    (!car1TyreSetId && !car2TyreSetId) ||
                    Boolean(stintsAtivos[1] && stintsAtivos[2])
                  }
                  title="Colocar os dois carros na pista ao mesmo tempo"
                >
                  <Play className="h-3.5 w-3.5 mr-1.5 fill-current" />
                  Dois carros na pista
                </Button>
                <Button
                  size="sm"
                  className="bg-cyan-600 hover:bg-cyan-500 text-white font-bold text-xs"
                  onClick={handleCompleteSession}
                  disabled={algumCarroNaPista || isCompleting}
                >
                  Concluir {sessionCode}
                  <ChevronRight className="h-3.5 w-3.5 ml-1" />
                </Button>
              </>
            ) : (
              <Button
                size="sm"
                className="bg-emerald-600 hover:bg-emerald-500 text-white font-bold text-xs"
                onClick={handleCompleteSession}
                disabled={isCompleting}
              >
                Avançar próxima etapa
                <ChevronRight className="h-3.5 w-3.5 ml-1" />
              </Button>
            )}
          </div>
        </div>

        {/* Tempo decorrido + barra de progresso */}
        <div className="px-4 pt-3">
          <div className="flex items-center justify-between text-[11px] font-mono mb-1">
            <span className="text-slate-400 uppercase tracking-wider">Tempo decorrido</span>
            <span className="text-white font-bold">{sessionData.timeElapsedMinutes} / 60 min</span>
          </div>
          <div className="h-1.5 w-full rounded-full bg-slate-800 overflow-hidden">
            <div
              className="h-full bg-cyan-500 transition-all"
              style={{
                width: `${Math.min(100, Math.round((sessionData.timeElapsedMinutes / 60) * 100))}%`,
              }}
            />
          </div>
        </div>

        {/* Condições em faixa compacta */}
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 px-4 py-3 text-[11px] font-mono">
          <span className="flex items-center gap-1.5">
            <CloudRain className="h-3.5 w-3.5 text-cyan-400" />
            <span className="text-slate-400">Clima</span>
            <span
              className={
                weatherCond === 'SECO' ? 'text-emerald-400 font-bold' : 'text-blue-400 font-bold'
              }
            >
              {weatherCond}
            </span>
          </span>
          <span className="text-slate-700">|</span>
          <span className="flex items-center gap-1.5">
            <Thermometer className="h-3.5 w-3.5 text-orange-400" />
            <span className="text-slate-400">Pista</span>
            <span className="text-white font-bold">
              {sessionData.trackPhysicalState?.trackTempC ?? sessionWeather?.trackTempC ?? '—'}°C
            </span>
          </span>
          <span className="text-slate-700">|</span>
          <span className="flex items-center gap-1.5">
            <span className="text-slate-400">Ar</span>
            <span className="text-white font-bold">
              {sessionWeather?.airTempC != null ? `${sessionWeather.airTempC}°C` : '—'}
            </span>
          </span>
          <span className="text-slate-700">|</span>
          <span className="flex items-center gap-1.5">
            <span className="text-slate-400">Lâmina</span>
            <span className="text-cyan-300 font-bold">
              {(sessionData.trackPhysicalState?.trackWaterDepthMm ?? 0).toFixed(2)} mm
            </span>
          </span>
          <span className="text-slate-700">|</span>
          <span className="flex items-center gap-1.5">
            <span className="text-slate-400">Linha seca</span>
            <span className="text-emerald-300 font-bold">
              {Math.round(sessionData.trackPhysicalState?.dryLineFormationPct ?? 100)}%
            </span>
          </span>
        </div>
      </div>

      {/* ============================================================
          APEX-UX-TL-01 · 3.2 — CARDS DOS DOIS CARROS (seletores)

          Os dois carros lado a lado, sempre visíveis, com foto, carro lateral e
          os números da sessão. O card É o seletor: o ativo fica em ciano.
          TUDO vem de dado real: stintsHistory, completedLaps, bestLapS e
          sessionMileageKm. Sem stint, campo ausente vira "—".
          ============================================================ */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
        {([1, 2] as const).map((carNum) => {
          const stints =
            carNum === 1 ? sessionData.stintsHistory.car1 : sessionData.stintsHistory.car2
          const driverId = carNum === 1 ? d1Id : d2Id
          const driverObj = carNum === 1 ? d1Obj : d2Obj
          const km =
            carNum === 1 ? sessionData.sessionMileageKm.car1 : sessionData.sessionMileageKm.car2
          const voltas = stints.reduce((t, s) => t + (s.completedLaps || 0), 0)
          const melhores = stints
            .map((s) => s.bestLapS)
            .filter((v): v is number => typeof v === 'number' && v > 0)
          const best = melhores.length ? Math.min(...melhores) : null
          const eAtivo = activeCar === carNum
          const temReserva = isReserveAssigned && reserveCar === carNum
          const naPista = Boolean(stintsAtivos[carNum])

          return (
            <button
              key={carNum}
              type="button"
              onClick={() => setActiveCar(carNum)}
              aria-pressed={eAtivo}
              className={`text-left rounded-xl border p-3 transition-all flex gap-3 items-center ${
                eAtivo
                  ? 'bg-cyan-950/40 border-cyan-500/70 ring-1 ring-cyan-500/40'
                  : 'bg-slate-900/60 border-slate-800 hover:border-slate-700'
              }`}
            >
              <div className="relative shrink-0">
                <img
                  src={assetsResolver.driver(driverId)}
                  alt={driverObj?.nome || `Piloto ${carNum}`}
                  className="w-14 h-14 rounded-lg object-cover border border-slate-700 bg-slate-950"
                  onError={(e) => {
                    e.currentTarget.src = assetsResolver.driver('')
                  }}
                />
                {naPista && (
                  <span
                    className="absolute -bottom-1 -right-1 w-3.5 h-3.5 rounded-full bg-amber-400 border-2 border-slate-900 animate-pulse"
                    title="Na pista"
                  />
                )}
              </div>

              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-2 flex-wrap">
                  <span
                    className={`text-[10px] font-mono font-black uppercase tracking-wider px-1.5 py-0.5 rounded ${
                      eAtivo ? 'bg-cyan-500 text-slate-950' : 'bg-slate-800 text-slate-400'
                    }`}
                  >
                    Carro #{carNum}
                  </span>
                  <span className="text-sm font-bold text-white truncate">
                    {driverObj?.nome || `Piloto ${carNum}`}
                  </span>
                  {temReserva && (
                    <span className="text-[9px] font-bold uppercase tracking-wider px-1.5 py-0.5 rounded bg-indigo-500/20 text-indigo-300 border border-indigo-400/50">
                      Reserva
                    </span>
                  )}
                  {naPista && (
                    <span className="text-[9px] font-bold uppercase tracking-wider px-1.5 py-0.5 rounded bg-amber-500/20 text-amber-300 border border-amber-400/50">
                      Na pista
                    </span>
                  )}
                </div>

                <div className="grid grid-cols-4 gap-1.5 mt-1.5 font-mono text-[10px]">
                  <div>
                    <span className="text-slate-500 block uppercase text-[9px]">Stints</span>
                    <span className="text-slate-200 font-bold">{stints.length}</span>
                  </div>
                  <div>
                    <span className="text-slate-500 block uppercase text-[9px]">Voltas</span>
                    <span className="text-slate-200 font-bold">{voltas}</span>
                  </div>
                  <div>
                    <span className="text-slate-500 block uppercase text-[9px]">Melhor</span>
                    <span className={`font-bold ${best ? 'text-cyan-300' : 'text-slate-500'}`}>
                      {best ? formatTimeS(best) : '—'}
                    </span>
                  </div>
                  <div>
                    <span className="text-slate-500 block uppercase text-[9px]">Km</span>
                    <span className="text-slate-200 font-bold">{km ?? 0}</span>
                  </div>
                </div>
              </div>

              <img
                src={assetsResolver.teamCar(managedConfig?.teamId || career.managed_team_id)}
                alt={`Carro da equipe ${managedConfig?.teamName || ''}`}
                className="w-24 h-14 object-contain opacity-90 shrink-0 hidden sm:block"
                onError={(e) => {
                  e.currentTarget.style.display = 'none'
                }}
              />
            </button>
          )
        })}
      </div>

      {/* Conteúdo Principal em Abas */}
      <Tabs
        value={activeTab}
        onValueChange={(val) => setActiveTab(val as typeof activeTab)}
        className="space-y-4"
      >
        <TabsList className="bg-slate-900 border border-slate-800 p-1">
          <TabsTrigger value="garage" className="data-[state=active]:bg-slate-800">
            <Wrench className="h-4 w-4 mr-2 text-cyan-400" />
            Box & Setup
          </TabsTrigger>
          <TabsTrigger value="analysis" className="data-[state=active]:bg-slate-800">
            <Activity className="h-4 w-4 mr-2 text-cyan-400" />
            Análise de Engenharia
            {activeCarStints.length > 0 && (
              <Badge
                variant="outline"
                className="ml-2 text-[10px] border-cyan-400/50 text-cyan-300"
              >
                {activeCarStints.length}
              </Badge>
            )}
          </TabsTrigger>
          <TabsTrigger value="telemetry" className="data-[state=active]:bg-slate-800">
            <Radio className="h-4 w-4 mr-2 text-emerald-400" />
            Stints & Rádio
          </TabsTrigger>
          <TabsTrigger value="leaderboard" className="data-[state=active]:bg-slate-800">
            <Award className="h-4 w-4 mr-2 text-cyan-400" />
            Tabela de Tempos ({sessionData.leaderboard.length})
          </TabsTrigger>
        </TabsList>

        {/* ABA 1: BOX & SETUP — três colunas como na prancha */}
        <TabsContent value="garage">
          <div className="grid grid-cols-1 xl:grid-cols-12 gap-3 items-start">
            {/* ---------- TABELA DE TEMPOS ---------- */}
            <Card className="xl:col-span-3 bg-slate-900/90 border-slate-800">
              <CardHeader className="pb-2 border-b border-slate-800">
                <CardTitle className="text-[11px] font-bold text-white uppercase tracking-wider flex items-center gap-2">
                  <Award className="h-3.5 w-3.5 text-cyan-400" /> Tabela de tempos
                </CardTitle>
              </CardHeader>
              <CardContent className="p-0">
                <div className="max-h-[430px] overflow-y-auto">
                  <table className="w-full text-[11px] font-mono">
                    <thead className="sticky top-0 bg-slate-950 text-slate-500 uppercase text-[9px] tracking-wider">
                      <tr>
                        <th className="text-left px-2 py-1.5 w-6">#</th>
                        <th className="text-left px-1 py-1.5">Piloto</th>
                        <th className="text-center px-1 py-1.5 w-8">Pneu</th>
                        <th className="text-right px-2 py-1.5">Melhor volta</th>
                      </tr>
                    </thead>
                    <tbody>
                      {sessionData.leaderboard.map((entry) => {
                        const eDaCasa = entry.driverId === d1Id || entry.driverId === d2Id
                        return (
                          <tr
                            key={entry.driverId}
                            className={
                              eDaCasa
                                ? 'bg-cyan-500/15 border-l-2 border-cyan-400'
                                : 'border-l-2 border-transparent hover:bg-slate-800/40'
                            }
                          >
                            <td className="px-2 py-[3px] text-slate-500">{entry.position}</td>
                            <td className="px-1 py-[3px]">
                              <span
                                className={
                                  eDaCasa ? 'text-cyan-300 font-bold' : 'text-slate-300 font-medium'
                                }
                              >
                                {entry.driverShort || entry.driverName}
                              </span>
                            </td>
                            <td className="px-1 py-[3px] text-center">
                              {entry.bestCompound ? (
                                <span
                                  className={`inline-block w-2.5 h-2.5 rounded-full ${COMPOUND_STYLE[entry.bestCompound].dot}`}
                                />
                              ) : (
                                <span className="text-slate-600">—</span>
                              )}
                            </td>
                            <td
                              className={`px-2 py-[3px] text-right ${eDaCasa ? 'text-cyan-200 font-bold' : 'text-slate-200'}`}
                            >
                              {/* PRACTICE-NO-TIME-01: o carro do jogador nasce sem
                                  tempo — o número aparece quando ele larga de fato. */}
                              {typeof entry.bestTimeS === 'number' ? (
                                formatTimeS(entry.bestTimeS)
                              ) : eDaCasa ? (
                                <span className="text-cyan-400/70 font-normal">sem volta</span>
                              ) : (
                                '—'
                              )}
                            </td>
                          </tr>
                        )
                      })}
                    </tbody>
                  </table>
                </div>
                <p className="text-[9px] text-slate-500 px-2 py-1.5 border-t border-slate-800 flex items-center gap-1">
                  <Info className="h-2.5 w-2.5" /> Adversários: tempos de referência.
                </p>
              </CardContent>
            </Card>

            {/* ---------- ACERTO MECÂNICO ---------- */}
            <Card className="xl:col-span-6 bg-slate-900/90 border-slate-800">
              <CardHeader className="pb-2 border-b border-slate-800">
                <div className="flex items-center justify-between gap-2">
                  <CardTitle className="text-[11px] font-bold text-white uppercase tracking-wider flex items-center gap-2">
                    <Gauge className="h-3.5 w-3.5 text-cyan-400" /> Acerto mecânico • Carro #
                    {activeCar}
                  </CardTitle>
                  <Button
                    size="sm"
                    className="h-6 text-[10px] bg-cyan-600 hover:bg-cyan-500 text-white font-bold"
                    onClick={() => handleSaveSetup(activeCar)}
                  >
                    <Save className="h-3 w-3 mr-1" /> Salvar acerto
                  </Button>
                </div>
              </CardHeader>
              <CardContent className="pt-3">
                <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,1fr)_200px] gap-4 items-start">
                  {/* Seis controles */}
                  <div className="space-y-2.5">
                    {(
                      [
                        { key: 'aeroWingAngle', label: 'Asa' },
                        { key: 'rideHeight', label: 'Altura do solo' },
                        { key: 'antiRollStiffness', label: 'Rigidez antitorção' },
                        { key: 'gearRatioBias', label: 'Marchas' },
                        { key: 'brakeBias', label: 'Distribuição de freios' },
                        { key: 'camberAngle', label: 'Cambagem' },
                      ] as const
                    ).map((param) => {
                      const valor = Number(
                        (activeSetup as unknown as Record<string, number>)[param.key] ?? 5,
                      )
                      const isBrake = param.key === 'brakeBias'
                      const isCamber = param.key === 'camberAngle'
                      return (
                        <div key={param.key} className="space-y-1">
                          <div className="flex items-center justify-between text-[10px]">
                            <span className="text-slate-400">{param.label}</span>
                            <span className="font-mono text-cyan-300 font-bold">
                              {isBrake
                                ? `${valor}%`
                                : isCamber
                                  ? `${camberLevelToDegrees(valor).toFixed(2)}°`
                                  : `${valor}/10`}
                            </span>
                          </div>
                          <Slider
                            value={[valor]}
                            min={isBrake ? 50 : 1}
                            max={isBrake ? 65 : 10}
                            step={1}
                            onValueChange={([v]) =>
                              setActiveSetup({ ...activeSetup, [param.key]: v })
                            }
                            disabled={Boolean(stintsAtivos[activeCar])}
                            className="py-0"
                          />
                        </div>
                      )
                    })}
                  </div>

                  {/* Vista superior do carro */}
                  <div className="rounded-lg border border-slate-800 bg-gradient-to-b from-slate-950 to-slate-900/40 flex items-center justify-center p-2 relative overflow-hidden">
                    <div className="absolute inset-0 bg-[radial-gradient(ellipse_at_center,rgba(6,182,212,0.10),transparent_70%)] pointer-events-none" />
                    {temArteDeCarro ? (
                      <img
                        src={carroUrl}
                        alt={`Carro — ${managedConfig?.teamName || 'carro da equipe'}`}
                        className="w-full max-w-[190px] object-contain drop-shadow-[0_0_22px_rgba(6,182,212,0.22)] relative"
                      />
                    ) : (
                      <span className="text-[9px] font-mono uppercase tracking-wider text-slate-600 text-center leading-tight">
                        Sem arte de carro
                        <br />
                        para esta equipe
                      </span>
                    )}
                  </div>
                </div>

                {/* Sugestão concreta de acerto do piloto — aplicar ou dispensar */}
                {currentFeedback?.driverSetupProposal &&
                  !dismissedProposalTimes[
                    `${activeCar}_${currentFeedback.driverSetupProposal.proposedAt}`
                  ] && (
                    <div className="mt-3 rounded-lg border border-amber-500/50 bg-amber-950/25 p-2.5 space-y-2">
                      <span className="text-[10px] font-mono uppercase tracking-wider text-amber-400 flex items-center gap-1.5">
                        <Sparkles className="h-3.5 w-3.5" /> Sugestão do piloto
                        <span className="text-slate-500 normal-case">
                          confiança {currentFeedback.driverSetupProposal.confidencePct}%
                        </span>
                      </span>
                      <p className="text-[10px] font-mono text-slate-300 italic leading-snug">
                        “{currentFeedback.driverSetupProposal.driverComments}”
                      </p>
                      <div className="flex items-center gap-1.5">
                        <Button
                          size="sm"
                          className="h-7 text-[10px] bg-amber-600 hover:bg-amber-500 text-white font-bold"
                          onClick={handleApplyDriverProposal}
                        >
                          <CheckCircle2 className="h-3 w-3 mr-1" /> Aplicar sugestão
                        </Button>
                        <Button
                          size="sm"
                          variant="outline"
                          className="h-7 text-[10px] border-slate-700 text-slate-300"
                          onClick={handleDismissDriverProposal}
                        >
                          Manter meu acerto
                        </Button>
                      </div>
                    </div>
                  )}

                {/* Orientação do piloto: sweet spot, confiança, feedback */}
                <div className="mt-3 rounded-lg border border-slate-800 bg-slate-950/60 p-2.5 space-y-2">
                  <div className="text-[10px] font-mono uppercase tracking-wider text-slate-500">
                    Orientação do piloto
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    <div>
                      <div className="flex items-center justify-between text-[10px] font-mono mb-0.5">
                        <span className="text-slate-400">Sweet spot</span>
                        <span className="text-cyan-300 font-bold">
                          {Math.round(currentFeedback?.setupSweetSpotProgress ?? 0)}%
                        </span>
                      </div>
                      <Progress
                        value={currentFeedback?.setupSweetSpotProgress ?? 0}
                        className="h-1.5"
                      />
                    </div>
                    <div>
                      <div className="flex items-center justify-between text-[10px] font-mono mb-0.5">
                        <span className="text-slate-400">Confiança</span>
                        <span className="text-emerald-300 font-bold">
                          {Math.round(currentFeedback?.driverConfidence ?? 0)}%
                        </span>
                      </div>
                      <Progress value={currentFeedback?.driverConfidence ?? 0} className="h-1.5" />
                    </div>
                  </div>
                  {(() => {
                    const comentario =
                      currentFeedback?.comments?.[currentFeedback.comments.length - 1]
                    if (!comentario) return null
                    return (
                      <p className="text-[10px] font-mono text-slate-300 leading-snug border-l-2 border-cyan-500/50 pl-2">
                        {typeof comentario === 'string' ? comentario : String(comentario)}
                      </p>
                    )
                  })()}
                </div>
              </CardContent>
            </Card>

            {/* ---------- PREPARAR PRÓXIMO STINT ---------- */}
            <Card className="xl:col-span-3 bg-slate-900/90 border-slate-800">
              <CardHeader className="pb-2 border-b border-slate-800">
                <CardTitle className="text-[11px] font-bold text-white uppercase tracking-wider flex items-center gap-2">
                  <Play className="h-3.5 w-3.5 text-cyan-400" /> Próximo stint • Carro #{activeCar}
                </CardTitle>
              </CardHeader>
              <CardContent className="pt-2.5 space-y-2.5">
                {/* Status */}
                <div className="flex items-center gap-1.5 text-[10px] font-mono">
                  <span
                    className={`w-1.5 h-1.5 rounded-full ${stintsAtivos[activeCar] ? 'bg-amber-400 animate-pulse' : 'bg-emerald-400'}`}
                  />
                  <span className="text-slate-500">Status:</span>
                  <span
                    className={
                      stintsAtivos[activeCar]
                        ? 'text-amber-400 font-bold'
                        : 'text-emerald-400 font-bold'
                    }
                  >
                    {stintsAtivos[activeCar] ? 'Na pista' : 'No box'}
                  </span>
                </div>

                {/* Composto */}
                <div>
                  <span className="text-[9px] font-mono uppercase tracking-wider text-slate-500 block mb-1">
                    Composto
                  </span>
                  <div className="flex items-center gap-1.5">
                    {COMPOUNDS.map((c) => {
                      const disponivel = driverInventory.some(
                        (s) => s.isAvailable && s.compound === c,
                      )
                      const ativo = selectedCompound === c
                      return (
                        <button
                          key={c}
                          type="button"
                          onClick={() => setSelectedCompound(c)}
                          disabled={!disponivel}
                          title={`${COMPOUND_LABEL[c]}${disponivel ? '' : ' — sem jogo disponível'}`}
                          className={`w-7 h-7 rounded-full border-2 transition-all flex items-center justify-center ${
                            ativo
                              ? `${COMPOUND_STYLE[c].ring} scale-110 shadow-lg`
                              : disponivel
                                ? 'border-slate-700 hover:border-slate-500'
                                : 'border-slate-800 opacity-35 cursor-not-allowed'
                          }`}
                        >
                          <span
                            className={`w-3 h-3 rounded-full ${COMPOUND_STYLE[c].dot} ${disponivel ? '' : 'grayscale'}`}
                          />
                        </button>
                      )
                    })}
                  </div>
                </div>

                {/* Conjuntos físicos */}
                <div>
                  <span className="text-[9px] font-mono uppercase tracking-wider text-slate-500 block mb-1">
                    Conjuntos {COMPOUND_LABEL[selectedCompound]} (físicos)
                  </span>
                  <div className="space-y-1 max-h-[104px] overflow-y-auto pr-0.5">
                    {driverInventory
                      .filter((s) => s.compound === selectedCompound)
                      .map((jogo: PhysicalTyreSet) => {
                        const ativo = selectedTyreSetId === jogo.id
                        return (
                          <button
                            key={jogo.id}
                            type="button"
                            disabled={!jogo.isAvailable}
                            onClick={() => setSelectedTyreSetId(jogo.id)}
                            className={`w-full text-left rounded border px-1.5 py-1 font-mono text-[10px] transition-colors ${
                              ativo
                                ? 'border-cyan-500/70 bg-cyan-500/10'
                                : 'border-slate-800 bg-slate-950/60 hover:border-slate-700'
                            } ${!jogo.isAvailable ? 'opacity-40 cursor-not-allowed' : ''}`}
                          >
                            <div className="flex items-center justify-between gap-1">
                              <span
                                className={`flex items-center gap-1 ${ativo ? 'text-cyan-300 font-bold' : 'text-slate-300'}`}
                              >
                                <span
                                  className={`w-2 h-2 rounded-full ${COMPOUND_STYLE[jogo.compound].dot}`}
                                />
                                {selectedCompound.charAt(0)}-
                                {String(
                                  jogo.setNumber ?? jogo.id.replace(/\D/g, '').slice(-2),
                                ).padStart(2, '0')}
                              </span>
                              <span className="text-slate-500">
                                {jogo.lapsUsed === 0 ? 'Novo' : `${jogo.lapsUsed} voltas`}
                              </span>
                            </div>
                            <div className="flex items-center justify-between gap-1 text-[9px] mt-0.5">
                              <span className="text-slate-500">
                                vida {Math.round(jogo.lifePct ?? 100)}%
                              </span>
                              {jogo.lapsUsed === 0 && (
                                <span className="text-emerald-400 font-bold">(Novo)</span>
                              )}
                            </div>
                          </button>
                        )
                      })}
                    {driverInventory.filter((s) => s.compound === selectedCompound).length ===
                      0 && (
                      <p className="text-[10px] font-mono text-slate-500 py-1">
                        Sem conjunto deste composto no estoque.
                      </p>
                    )}
                  </div>
                </div>

                {/* Programa */}
                <div>
                  <span className="text-[9px] font-mono uppercase tracking-wider text-slate-500 block mb-1">
                    Programa
                  </span>
                  <select
                    value={selectedProgram}
                    onChange={(e) => setSelectedProgram(e.target.value as PracticeProgram)}
                    className="w-full bg-slate-950 border border-slate-800 rounded px-2 py-1 text-[10px] font-mono text-slate-200 focus:border-cyan-500/60 focus:outline-none"
                  >
                    {(Object.keys(PROGRAM_LABEL) as PracticeProgram[]).map((p) => (
                      <option key={p} value={p}>
                        {PROGRAM_LABEL[p]}
                      </option>
                    ))}
                  </select>
                </div>

                {/* Voltas do stint */}
                <div>
                  <div className="flex items-center justify-between mb-1">
                    <span className="text-[9px] font-mono uppercase tracking-wider text-slate-500">
                      Voltas do stint
                    </span>
                    <span className="text-[8px] font-mono text-slate-600">3 – 12</span>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <Button
                      size="sm"
                      variant="outline"
                      className="h-6 w-6 p-0 border-slate-700 text-slate-300 text-xs"
                      onClick={() => ajustarVoltas(activeCar, -1)}
                      disabled={Boolean(stintsAtivos[activeCar])}
                    >
                      −
                    </Button>
                    <span className="font-mono text-sm font-bold text-white w-7 text-center">
                      {targetLaps}
                    </span>
                    <Button
                      size="sm"
                      variant="outline"
                      className="h-6 w-6 p-0 border-slate-700 text-slate-300 text-xs"
                      onClick={() => ajustarVoltas(activeCar, +1)}
                      disabled={Boolean(stintsAtivos[activeCar])}
                    >
                      +
                    </Button>
                  </div>
                </div>

                <Button
                  className="w-full bg-cyan-500 hover:bg-cyan-400 text-slate-950 font-black text-xs h-9 tracking-wide"
                  onClick={() => handleLaunchStintDoCarro(activeCar)}
                  disabled={
                    Boolean(stintsAtivos[activeCar]) || !selectedTyreSetId || sessionData.completed
                  }
                >
                  {stintsAtivos[activeCar] ? (
                    <>
                      <Timer className="h-4 w-4 mr-1.5 animate-spin" />
                      {progresso[activeCar]}/{stintsAtivos[activeCar]?.completedLaps || targetLaps}
                    </>
                  ) : (
                    <>
                      <Play className="h-4 w-4 mr-1.5 fill-current" /> INICIAR STINT
                    </>
                  )}
                </Button>

                {stintError && (
                  <p className="text-[10px] font-mono text-red-400 bg-red-950/50 border border-red-500/40 rounded px-2 py-1">
                    {stintError}
                  </p>
                )}
              </CardContent>
            </Card>

            {/* ---------- HISTÓRICO DE STINTS ---------- */}
            <Card className="xl:col-span-5 bg-slate-900/90 border-slate-800">
              <CardHeader className="pb-2 border-b border-slate-800">
                <CardTitle className="text-[11px] font-bold text-white uppercase tracking-wider flex items-center gap-2">
                  <Layers className="h-3.5 w-3.5 text-cyan-400" /> Histórico • Carro #{activeCar}
                  <span className="text-slate-500 font-normal normal-case">
                    ({activeCarStints.length} {activeCarStints.length === 1 ? 'stint' : 'stints'})
                  </span>
                </CardTitle>
              </CardHeader>
              <CardContent className="p-0">
                <div className="max-h-[168px] overflow-y-auto">
                  <table className="w-full text-[10px] font-mono">
                    <thead className="sticky top-0 bg-slate-950 text-slate-500 uppercase text-[8px] tracking-wider">
                      <tr>
                        <th className="text-left px-2 py-1">Stint</th>
                        <th className="text-left px-1 py-1">Programa</th>
                        <th className="text-center px-1 py-1">Comp.</th>
                        <th className="text-right px-1 py-1">Voltas</th>
                        <th className="text-right px-1 py-1">Melhor volta</th>
                        <th className="text-right px-2 py-1">Desgaste</th>
                      </tr>
                    </thead>
                    <tbody>
                      {activeCarStints.map((st, idx) => (
                        <tr key={st.id} className="border-t border-slate-800/60">
                          <td className="px-2 py-1 text-slate-500">{idx + 1}</td>
                          <td className="px-1 py-1 text-slate-300 truncate max-w-[130px]">
                            {PROGRAM_LABEL[st.program] || st.program}
                          </td>
                          <td className="px-1 py-1 text-center">
                            <span
                              className={`inline-block w-2.5 h-2.5 rounded-full ${COMPOUND_STYLE[st.compound].dot}`}
                            />
                          </td>
                          <td className="px-1 py-1 text-right text-slate-300">
                            {st.completedLaps}
                          </td>
                          <td className="px-1 py-1 text-right text-slate-200">
                            {formatTimeS(st.bestLapS)}
                          </td>
                          <td className="px-2 py-1 text-right text-amber-400">
                            {st.tyreWearAtEndPct != null
                              ? `${st.tyreWearAtEndPct.toFixed(1)}%`
                              : '—'}
                          </td>
                        </tr>
                      ))}
                      {activeCarStints.length === 0 && (
                        <tr>
                          <td colSpan={6} className="text-center text-slate-500 py-4">
                            Nenhum stint realizado por este carro.
                          </td>
                        </tr>
                      )}
                    </tbody>
                  </table>
                </div>
              </CardContent>
            </Card>

            {/* ---------- ORIENTAÇÃO DO PILOTO (resumo) ---------- */}
            <Card className="xl:col-span-3 bg-slate-900/90 border-slate-800">
              <CardHeader className="pb-2 border-b border-slate-800">
                <CardTitle className="text-[11px] font-bold text-white uppercase tracking-wider flex items-center gap-2">
                  <Activity className="h-3.5 w-3.5 text-cyan-400" /> Leitura do stint
                </CardTitle>
              </CardHeader>
              <CardContent className="pt-2.5 space-y-1.5">
                <div className="rounded border border-slate-800 bg-slate-950/60 px-2 py-1">
                  <p className="text-[8px] font-mono uppercase tracking-wider text-slate-500">
                    Voltas na sessão
                  </p>
                  <p className="text-[11px] font-mono text-slate-200 font-bold">
                    {(sessionData.stintsHistory.car1.reduce((t, s) => t + s.completedLaps, 0) ||
                      0) +
                      (sessionData.stintsHistory.car2.reduce((t, s) => t + s.completedLaps, 0) ||
                        0)}{' '}
                    <span className="text-slate-500 font-normal">totais</span>
                  </p>
                </div>
                <div className="rounded border border-slate-800 bg-slate-950/60 px-2 py-1">
                  <p className="text-[8px] font-mono uppercase tracking-wider text-slate-500">
                    Km da equipe
                  </p>
                  <p className="text-[11px] font-mono text-slate-200 font-bold">
                    {(sessionData.sessionMileageKm.car1 || 0) +
                      (sessionData.sessionMileageKm.car2 || 0)}{' '}
                    km
                  </p>
                </div>
                <div className="rounded border border-slate-800 bg-slate-950/60 px-2 py-1">
                  <p className="text-[8px] font-mono uppercase tracking-wider text-slate-500">
                    Tempo restante
                  </p>
                  <p className="text-[11px] font-mono text-cyan-300 font-bold">
                    {Math.max(0, 60 - (sessionData.timeElapsedMinutes || 0))} min
                  </p>
                </div>
              </CardContent>
            </Card>

            {/* ---------- GRÁFICO TEMPO POR VOLTA ---------- */}
            <Card className="xl:col-span-4 bg-slate-900/90 border-slate-800">
              <CardHeader className="pb-2 border-b border-slate-800">
                <CardTitle className="text-[11px] font-bold text-white uppercase tracking-wider flex items-center gap-2">
                  <Activity className="h-3.5 w-3.5 text-cyan-400" /> Tempo por volta
                  {activeCarStints.length > 0 && (
                    <span className="text-slate-500 font-normal normal-case">
                      — stint {activeCarStints.length} (
                      {activeCarStints[activeCarStints.length - 1].completedLaps} voltas)
                    </span>
                  )}
                </CardTitle>
              </CardHeader>
              <CardContent className="pt-2">
                {(() => {
                  const ultimo = activeCarStints[activeCarStints.length - 1]
                  const voltas = (ultimo?.laps || [])
                    .map((l, i) => ({ volta: i + 1, tempo: l.lapTimeS }))
                    .filter((l) => l.tempo > 0)
                  if (voltas.length < 2) {
                    return (
                      <p className="text-[10px] font-mono text-slate-500 py-8 text-center">
                        Sem voltas registradas para traçar a evolução.
                      </p>
                    )
                  }
                  const tempos = voltas.map((v) => v.tempo)
                  const min = Math.min(...tempos)
                  const max = Math.max(...tempos)
                  const span = max - min || 1
                  const W = 320
                  const H = 96
                  const pontos = voltas.map((v, i) => {
                    const x = (i / (voltas.length - 1)) * (W - 16) + 8
                    const y = H - 14 - ((v.tempo - min) / span) * (H - 30)
                    return { x, y, ...v }
                  })
                  const linha = pontos.map((p) => `${p.x},${p.y}`).join(' ')
                  const media = tempos.reduce((a, b) => a + b, 0) / tempos.length
                  const variacao = tempos[tempos.length - 1] - tempos[0]
                  return (
                    <div className="space-y-1.5">
                      <svg viewBox={`0 0 ${W} ${H}`} className="w-full h-[76px]">
                        <defs>
                          <linearGradient id="grad-tl" x1="0" y1="0" x2="0" y2="1">
                            <stop offset="0%" stopColor="rgb(34 211 238)" stopOpacity="0.28" />
                            <stop offset="100%" stopColor="rgb(34 211 238)" stopOpacity="0" />
                          </linearGradient>
                        </defs>
                        <polygon
                          points={`8,${H - 14} ${linha} ${W - 8},${H - 14}`}
                          fill="url(#grad-tl)"
                        />
                        <polyline
                          points={linha}
                          fill="none"
                          stroke="rgb(34 211 238)"
                          strokeWidth="1.5"
                          strokeLinejoin="round"
                        />
                        {pontos.map((p) => (
                          <circle key={p.volta} cx={p.x} cy={p.y} r="2" fill="rgb(34 211 238)" />
                        ))}
                      </svg>
                      <div className="rounded border border-slate-800 bg-slate-950/60 px-2 py-1 space-y-0.5">
                        <p className="text-[8px] font-mono uppercase tracking-wider text-slate-500">
                          Medição registrada
                        </p>
                        <div className="flex items-center justify-between text-[9px] font-mono">
                          <span className="text-slate-500">Melhor volta</span>
                          <strong className="text-cyan-300">{formatTimeS(min)}</strong>
                        </div>
                        <div className="flex items-center justify-between text-[9px] font-mono">
                          <span className="text-slate-500">Média do stint</span>
                          <strong className="text-slate-200">{formatTimeS(media)}</strong>
                        </div>
                        <div className="flex items-center justify-between text-[9px] font-mono">
                          <span className="text-slate-500">Variação</span>
                          <strong className={variacao <= 0 ? 'text-emerald-400' : 'text-amber-400'}>
                            {variacao >= 0 ? '+' : ''}
                            {variacao.toFixed(3)} s
                          </strong>
                        </div>
                      </div>
                    </div>
                  )
                })()}
              </CardContent>
            </Card>
          </div>
        </TabsContent>

        {/* ABA 2: ANÁLISE DE ENGENHARIA */}
        <TabsContent value="analysis">
          <StintEngineeringAnalysisPanel
            sessionData={sessionData}
            activeCar={activeCar}
            driverName={(activeCar === 1 ? d1Obj?.nome : d2Obj?.nome) || `Carro #${activeCar}`}
            circuit={circuit}
          />
        </TabsContent>

        {/* ABA 3: STINTS & RÁDIO */}
        <TabsContent value="telemetry" className="space-y-3">
          <Card className="bg-slate-900/90 border-slate-800">
            <CardHeader className="pb-2 border-b border-slate-800">
              <CardTitle className="text-xs font-bold text-white uppercase tracking-wider flex items-center gap-2">
                <Radio className="h-3.5 w-3.5 text-emerald-400" /> Rádio do Carro #{activeCar}
              </CardTitle>
            </CardHeader>
            <CardContent className="pt-3 space-y-1.5">
              {(() => {
                const fb = activeCar === 1 ? sessionData.feedback.car1 : sessionData.feedback.car2
                const comentarios = fb?.comments || []
                if (!comentarios.length) {
                  return (
                    <p className="text-[11px] font-mono text-slate-500 py-3 text-center">
                      Nenhuma transmissão deste carro nesta sessão.
                    </p>
                  )
                }
                return comentarios.map((c, i) => (
                  <div
                    key={i}
                    className="text-[11px] font-mono rounded px-2.5 py-1.5 bg-slate-950/60 border border-slate-800 text-slate-300"
                  >
                    {typeof c === 'string' ? c : String(c)}
                  </div>
                ))
              })()}
            </CardContent>
          </Card>

          <Card className="bg-slate-900/90 border-slate-800">
            <CardHeader className="pb-2 border-b border-slate-800">
              <CardTitle className="text-xs font-bold text-white uppercase tracking-wider flex items-center gap-2">
                <Flame className="h-3.5 w-3.5 text-amber-400" /> Stints do Carro #{activeCar}
              </CardTitle>
            </CardHeader>
            <CardContent className="p-0">
              <table className="w-full text-[10px] font-mono">
                <thead className="bg-slate-950 text-slate-500 uppercase text-[9px]">
                  <tr>
                    <th className="text-left px-2 py-1">#</th>
                    <th className="text-left px-1 py-1">Composto</th>
                    <th className="text-left px-1 py-1">Programa</th>
                    <th className="text-right px-1 py-1">Voltas</th>
                    <th className="text-right px-2 py-1">Média</th>
                  </tr>
                </thead>
                <tbody>
                  {activeCarStints.map((st, idx) => (
                    <tr key={st.id} className="border-t border-slate-800/60">
                      <td className="px-2 py-1 text-slate-500">{idx + 1}</td>
                      <td className="px-1 py-1 text-slate-300">{st.compound}</td>
                      <td className="px-1 py-1 text-slate-300">
                        {PROGRAM_LABEL[st.program] || st.program}
                      </td>
                      <td className="px-1 py-1 text-right text-slate-300">{st.completedLaps}</td>
                      <td className="px-2 py-1 text-right text-slate-200">
                        {formatTimeS(mediaDoStint(st))}
                      </td>
                    </tr>
                  ))}
                  {activeCarStints.length === 0 && (
                    <tr>
                      <td colSpan={5} className="text-center text-slate-500 py-3">
                        Nenhum stint realizado.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </CardContent>
          </Card>
        </TabsContent>

        {/* ABA 4: TABELA DE TEMPOS */}
        <TabsContent value="leaderboard">
          <Card className="bg-slate-900/90 border-slate-800">
            <CardHeader className="pb-2 border-b border-slate-800">
              <CardTitle className="text-xs font-bold text-white uppercase tracking-wider flex items-center gap-2">
                <Award className="h-3.5 w-3.5 text-cyan-400" /> Tabela oficial de tempos (
                {sessionData.leaderboard.length} pilotos)
              </CardTitle>
            </CardHeader>
            <CardContent className="p-0">
              <table className="w-full text-[11px] font-mono">
                <thead className="bg-slate-950 text-slate-500 uppercase text-[9px]">
                  <tr>
                    <th className="text-left px-3 py-2">#</th>
                    <th className="text-left px-2 py-2">Piloto</th>
                    <th className="text-left px-2 py-2">Equipe</th>
                    <th className="text-center px-2 py-2">Pneu</th>
                    <th className="text-right px-2 py-2">Melhor volta</th>
                    <th className="text-right px-3 py-2">Diferença</th>
                  </tr>
                </thead>
                <tbody>
                  {sessionData.leaderboard.map((entry) => {
                    const eDaCasa = entry.driverId === d1Id || entry.driverId === d2Id
                    return (
                      <tr
                        key={entry.driverId}
                        className={
                          eDaCasa
                            ? 'bg-cyan-500/10 border-l-2 border-cyan-500'
                            : 'border-l-2 border-transparent'
                        }
                      >
                        <td className="px-3 py-1.5 text-slate-500">{entry.position}</td>
                        <td className="px-2 py-1.5">
                          <span className={eDaCasa ? 'text-cyan-300 font-bold' : 'text-slate-300'}>
                            {entry.driverName}
                          </span>
                        </td>
                        <td className="px-2 py-1.5 text-slate-500">{entry.teamName || '—'}</td>
                        <td className="px-2 py-1.5 text-center text-slate-400">
                          {entry.bestCompound ? entry.bestCompound.charAt(0) : '—'}
                        </td>
                        <td className="px-2 py-1.5 text-right text-slate-200">
                          {formatTimeS(entry.bestTimeS)}
                        </td>
                        <td className="px-3 py-1.5 text-right text-slate-500">
                          {formatDeltaS(entry.gapToLeaderS)}
                        </td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </CardContent>
          </Card>
        </TabsContent>
      </Tabs>
    </div>
  )
}
