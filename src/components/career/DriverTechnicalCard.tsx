/**
 * src/components/career/DriverTechnicalCard.tsx
 * APEX GP Manager 2.0 — CATALOG-REPAIR-01
 * Ficha Técnica Completa do Piloto:
 * - Identificação completa: foto 100% proporcional sem distorção, nome, nacionalidade, código/bandeira,
 *   idade/nascimento, número preferido, equipe atual resolvida via lineupResolver, condição contratual.
 * - Atributos esportivos completos: TODOS os atributos visíveis organizados em grupos lógicos
 *   (Ritmo & Performance, Corrida & Roda a Roda, Condições & Adaptação, Mental & Engenharia).
 * - INVARIANTE RÍGIDO: potentialMax e developmentRate permanecem OCULTOS ao jogador.
 * - Informações de Carreira reais (quando disponíveis): estatísticas da temporada, moral, histórico.
 * - Ferramenta de Comparação lado a lado com outro piloto selecionável.
 */

import { useState, useMemo } from 'react'
import {
  User,
  Flag,
  Calendar,
  Hash,
  ShieldCheck,
  TrendingUp,
  Award,
  Zap,
  ArrowRightLeft,
  X,
} from 'lucide-react'
import { Driver, drivers, Team, teams } from '@/data/game'
import { assetsResolver } from '@/services/assetsResolver'
import { DRIVER_PORTRAIT_PLACEHOLDER } from '@/data/driverResolver'
import { resolveDriverTeamStatus, DriverLineupStatus } from '@/services/lineupResolver'
import { CareerRecord, CareerStateRecord } from '@/services/career'
import { DriverContractRecord } from '@/services/driverMarketService'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Progress } from '@/components/ui/progress'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { cn } from '@/lib/utils'
import { checkAcademyEligibility } from '@/services/academyContractService'
import { AcademyContractModal } from '@/components/career/AcademyContractModal'
import { feederSeriesService } from '@/services/feederSeriesService'

export interface DriverTechnicalCardProps {
  driver: Driver
  career?: CareerRecord | null
  contracts?: DriverContractRecord[] | null
  careerState?: CareerStateRecord | null
  lineupOverride?: DriverLineupStatus
  readOnly?: boolean
  onClose?: () => void
  showComparison?: boolean
  onContractSigned?: (updatedState: CareerStateRecord) => void
}

// Grupos de atributos visíveis do piloto (12 atributos visíveis canônicos do CSV)
export interface DriverAttributeItem {
  key: string
  label: string
}

export interface DriverAttributeGroup {
  title: string
  description: string
  attributes: DriverAttributeItem[]
}

export const DRIVER_ATTRIBUTE_GROUPS: DriverAttributeGroup[] = [
  {
    title: 'Ritmo & Velocidade',
    description: 'Capacidade pura de volta lançada e ritmo constante em stints',
    attributes: [
      { key: 'qualifyingPace', label: 'Ritmo de Classificação' },
      { key: 'racePace', label: 'Ritmo de Corrida' },
      { key: 'consistency', label: 'Consistência de Voltas' },
    ],
  },
  {
    title: 'Disputa & Ultrapassagem',
    description: 'Habilidade em disputas roda a roda, largadas e posicionamento',
    attributes: [
      { key: 'starts', label: 'Procedimento de Largada' },
      { key: 'overtaking', label: 'Agressividade / Ultrapassagem' },
      { key: 'defending', label: 'Defesa de Posição' },
    ],
  },
  {
    title: 'Gestão Técnica & Clima',
    description: 'Preservação de pneus e resposta em condições variáveis',
    attributes: [
      { key: 'wetWeather', label: 'Controle em Pista Molhada' },
      { key: 'tyreManagement', label: 'Preservação & Gestão de Pneus' },
      { key: 'adaptability', label: 'Adaptação a Mudanças' },
    ],
  },
  {
    title: 'Mental & Engenharia',
    description: 'Resiliência sob pressão, trabalho coletivo e afinação técnica',
    attributes: [
      { key: 'technicalFeedback', label: 'Feedback Técnico ao Engenheiro' },
      { key: 'pressureControl', label: 'Controle Emocional / Pressão' },
      { key: 'teamwork', label: 'Trabalho em Equipe' },
    ],
  },
]

const PERSONALITY_MAP: Record<string, { label: string; desc: string }> = {
  equilibrado: {
    label: 'Equilibrado',
    desc: 'Perfil estável em todas as áreas, previsível em ritmo e pressão.',
  },
  analitico: {
    label: 'Analítico',
    desc: 'Foco minucioso em dados técnicos e economia de equipamento.',
  },
  competitivo: {
    label: 'Competitivo',
    desc: 'Busca incansável pela vitória, eleva moral sob desafio direto.',
  },
  agressivo: {
    label: 'Agressivo',
    desc: 'Oportunista em disputas roda a roda, assume riscos calculados.',
  },
  disciplinado: {
    label: 'Disciplinado',
    desc: 'Rigor tático nas estratégias de box e obediência a ordens de equipe.',
  },
}

function calculateAge(birthDate?: string): number | null {
  if (!birthDate) return null
  const parts = birthDate.split('-').map(Number)
  if (parts.length < 3) return null
  const birth = new Date(parts[0], parts[1] - 1, parts[2])
  const now = new Date(2026, 2, 1) // Marco canônico da temporada
  let age = now.getFullYear() - birth.getFullYear()
  const m = now.getMonth() - birth.getMonth()
  if (m < 0 || (m === 0 && now.getDate() < birth.getDate())) age--
  return age > 0 ? age : null
}

export function DriverTechnicalCard({
  driver,
  career,
  contracts,
  careerState,
  lineupOverride,
  readOnly = false,
  onClose,
  showComparison = true,
  onContractSigned,
}: DriverTechnicalCardProps) {
  const [activeTab, setActiveTab] = useState<'attributes' | 'career' | 'compare'>('attributes')
  const [compareDriverId, setCompareDriverId] = useState<string>('')
  const [academyModalOpen, setAcademyModalOpen] = useState(false)

  // Resolução de dados de Categoria de Base (Feeder Series: F3/F2/Graduado)
  const feederInfo = useMemo(() => {
    return feederSeriesService.getDriverFeederInfo({
      driverId: driver.id,
      feederState: careerState?.contracts_ledger?.feederState,
    })
  }, [driver.id, careerState?.contracts_ledger?.feederState])

  // Resolução canônica de vínculo
  const lineupStatus: DriverLineupStatus = useMemo(() => {
    return lineupOverride ?? resolveDriverTeamStatus(driver.id, career, contracts, careerState)
  }, [lineupOverride, driver.id, career, contracts, careerState])

  const compareDriver = useMemo(() => {
    if (!compareDriverId) return null
    return drivers.find((d) => d.id === compareDriverId) || null
  }, [compareDriverId])

  const age = calculateAge(driver.dataNascimento)

  const personalityInfo = driver.atributos?.personality
    ? PERSONALITY_MAP[driver.atributos.personality] || {
        label: driver.atributos.personality,
        desc: 'Personalidade padrão de piloto.',
      }
    : null

  const portraitUrl =
    lineupOverride && driver.id.startsWith('gen_')
      ? driver.imagem && !driver.imagem.includes('equipes/')
        ? driver.imagem
        : DRIVER_PORTRAIT_PLACEHOLDER
      : assetsResolver.driver(driver.id)

  return (
    <div className="space-y-5 text-white">
      {/* 1. SEÇÃO DE IDENTIFICAÇÃO / CABEÇALHO */}
      <div className="rounded-2xl border border-red-500/20 bg-gradient-to-br from-neutral-900/90 via-black/80 to-neutral-950 p-5 shadow-2xl relative overflow-hidden">
        {/* Glow de fundo */}
        <div
          className="absolute -top-24 -right-24 w-64 h-64 rounded-full blur-3xl opacity-20 pointer-events-none"
          style={{
            backgroundColor: lineupStatus.currentTeamColor || '#E10600',
          }}
        />

        <div className="flex flex-col md:flex-row items-center md:items-start gap-5 relative z-10">
          {/* Retrato sem distorção e com moldura proporcional ampliada (240–320 px em telas md+) */}
          <div className="relative shrink-0 group">
            <div className="w-48 h-60 sm:w-60 sm:h-72 md:w-64 md:h-80 max-w-[320px] rounded-xl overflow-hidden border-2 border-red-500/40 bg-neutral-950/80 shadow-inner flex items-center justify-center">
              <img
                src={portraitUrl}
                alt={driver.nome}
                className="w-full h-full object-cover object-top transition-transform duration-300 group-hover:scale-105"
                onError={(e) => {
                  // Fallback estrito sem imagem quebrada (DRV_0256/0257 continuam ausentes)
                  e.currentTarget.src = DRIVER_PORTRAIT_PLACEHOLDER
                }}
              />
            </div>
            {driver.numeroPreferido != null && (
              <span className="absolute -bottom-2 -right-2 bg-red-600 text-white font-mono font-black text-xs px-2.5 py-1 rounded-md shadow-md border border-red-400 z-10">
                #{driver.numeroPreferido}
              </span>
            )}
          </div>

          {/* Dados do Piloto */}
          <div className="flex-1 text-center md:text-left min-w-0 space-y-2">
            <div className="flex flex-wrap items-center justify-center md:justify-start gap-2">
              <Badge
                variant="outline"
                className="font-mono text-[11px] border-red-500/40 text-red-400 bg-red-950/30"
              >
                {driver.sigla}
              </Badge>
              <Badge
                variant="secondary"
                className="text-[11px] bg-neutral-800 text-neutral-200 border border-neutral-700"
              >
                <Flag className="w-3 h-3 mr-1 inline" />
                {driver.codigoPais} · {driver.pais}
              </Badge>
              {personalityInfo && (
                <Badge
                  variant="outline"
                  className="text-[11px] border-amber-500/40 text-amber-300 bg-amber-950/20"
                >
                  {personalityInfo.label}
                </Badge>
              )}
            </div>

            <h2 className="text-2xl sm:text-3xl font-black tracking-tight text-white leading-none">
              {driver.nome}
            </h2>

            {/* Informações de Idade e Nascimento */}
            <div className="flex flex-wrap items-center justify-center md:justify-start gap-4 text-xs text-neutral-400 font-mono">
              {driver.dataNascimento && (
                <span className="inline-flex items-center gap-1">
                  <Calendar className="w-3.5 h-3.5 text-neutral-500" />
                  Nascimento: {driver.dataNascimento.split('-').reverse().join('/')}
                  {age && <span className="text-neutral-300 font-bold">({age} anos)</span>}
                </span>
              )}
              <span className="inline-flex items-center gap-1">
                <Hash className="w-3.5 h-3.5 text-neutral-500" />
                ID: {driver.id}
              </span>
            </div>

            {/* Categoria de Base (Feeder Series: F3 / F2 / Graduado) */}
            {feederInfo.status !== 'NONE' && (
              <div className="pt-2 flex flex-wrap items-center justify-center md:justify-start gap-2">
                <span className="text-xs text-neutral-400">Categoria de Base:</span>
                <Badge
                  variant="outline"
                  className={cn(
                    'text-xs font-bold font-mono px-2 py-0.5',
                    feederInfo.status === 'F2'
                      ? 'border-blue-500/50 bg-blue-950/40 text-blue-400'
                      : feederInfo.status === 'F3'
                        ? 'border-amber-500/50 bg-amber-950/40 text-amber-400'
                        : 'border-emerald-500/50 bg-emerald-950/40 text-emerald-400',
                  )}
                >
                  {feederInfo.status === 'GRADUATED'
                    ? 'Graduado da Base'
                    : feederInfo.status === 'F2'
                      ? 'Fórmula 2'
                      : 'Fórmula 3'}
                  {feederInfo.currentStanding &&
                    ` · P${feederInfo.currentStanding.position} (${feederInfo.currentStanding.points} pts)`}
                </Badge>
              </div>
            )}

            {/* Equipe Atual Resolvida pelo lineupResolver */}
            <div className="pt-2 flex flex-wrap items-center justify-center md:justify-start gap-2">
              <span className="text-xs text-neutral-400">Equipe Atual:</span>
              {lineupStatus.isContracted && lineupStatus.currentTeamId ? (
                <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-neutral-800/80 border border-neutral-700">
                  <span
                    className="w-2.5 h-2.5 rounded-full"
                    style={{ backgroundColor: lineupStatus.currentTeamColor || '#E10600' }}
                  />
                  <strong className="text-xs text-white font-bold">
                    {lineupStatus.currentTeamName}
                  </strong>
                  <Badge
                    variant="outline"
                    className="text-[9px] py-0 px-1 border-emerald-500/40 text-emerald-400"
                  >
                    {lineupStatus.role === 'PRIMARY_1'
                      ? 'Cockpit #1'
                      : lineupStatus.role === 'PRIMARY_2'
                        ? 'Cockpit #2'
                        : lineupStatus.role}
                  </Badge>
                </div>
              ) : (
                <Badge
                  variant="secondary"
                  className={cn(
                    'text-xs border',
                    lineupStatus.statusLabel === 'Aposentado'
                      ? 'bg-amber-950/60 text-amber-400 border-amber-800/80 font-bold'
                      : 'bg-neutral-800 text-neutral-400 border-neutral-700',
                  )}
                >
                  {lineupStatus.statusLabel}
                </Badge>
              )}
            </div>

            {/* Ação de Contratação para Academia (ACADEMY-CONTRACT-01) */}
            {!readOnly &&
              career &&
              careerState &&
              (() => {
                const managedTeamId = career.managed_team_id || 'team_0001'
                const acadElig = checkAcademyEligibility({
                  driverId: driver.id,
                  teamId: managedTeamId,
                  career,
                  careerState,
                })

                return (
                  <div className="pt-2 flex flex-wrap items-center justify-center md:justify-start gap-2">
                    {acadElig.eligible ? (
                      <Button
                        size="sm"
                        onClick={() => setAcademyModalOpen(true)}
                        className="bg-red-600 hover:bg-red-700 text-white font-mono text-xs font-bold shadow-md"
                      >
                        Contratar para Academia
                      </Button>
                    ) : (
                      <div className="flex items-center gap-1.5 text-xs text-neutral-400 bg-neutral-900/60 px-2.5 py-1 rounded-md border border-neutral-800 font-mono">
                        <span className="text-amber-400 font-bold">Academia:</span>
                        <span>{acadElig.rejectionReason}</span>
                      </div>
                    )}
                  </div>
                )
              })()}
          </div>

          {/* Card de Overall Destaque */}
          <div className="shrink-0 flex flex-col items-center justify-center p-3 sm:p-4 rounded-xl border border-neutral-800 bg-neutral-950/80 shadow-lg min-w-[100px]">
            <span className="text-[10px] font-mono uppercase tracking-widest text-neutral-400">
              Overall
            </span>
            <span className="text-3xl sm:text-4xl font-black font-mono text-red-500 leading-none my-1">
              {driver.overall}
            </span>
            <div className="text-[10px] font-mono text-neutral-400 flex flex-col items-center">
              <span>Ritmo {driver.ritmo}</span>
              <span>Consist. {driver.consistencia}</span>
            </div>
          </div>
        </div>
      </div>

      {/* TABS NAVEGAÇÃO DA FICHA */}
      <Tabs value={activeTab} onValueChange={(v) => setActiveTab(v as typeof activeTab)}>
        <div className="w-full overflow-x-auto pb-1 scrollbar-thin">
          <TabsList className="bg-neutral-900/90 border border-neutral-800 p-1 rounded-xl flex w-max min-w-full sm:grid sm:grid-cols-3 h-auto">
            <TabsTrigger
              value="attributes"
              className="text-xs font-bold whitespace-nowrap px-3 py-2 data-[state=active]:bg-red-600 data-[state=active]:text-white flex-1"
            >
              <Zap className="w-3.5 h-3.5 mr-1.5 shrink-0" /> Atributos Técnicos
            </TabsTrigger>
            <TabsTrigger
              value="career"
              className="text-xs font-bold whitespace-nowrap px-3 py-2 data-[state=active]:bg-red-600 data-[state=active]:text-white flex-1"
            >
              <TrendingUp className="w-3.5 h-3.5 mr-1.5 shrink-0" /> Carreira & Contrato
            </TabsTrigger>
            <TabsTrigger
              value="compare"
              className="text-xs font-bold whitespace-nowrap px-3 py-2 data-[state=active]:bg-red-600 data-[state=active]:text-white flex-1"
            >
              <ArrowRightLeft className="w-3.5 h-3.5 mr-1.5 shrink-0" /> Comparar Piloto
            </TabsTrigger>
          </TabsList>
        </div>

        {/* ABA 1: ATRIBUTOS TÉCNICOS COMPLETOS */}
        <TabsContent value="attributes" className="space-y-4 pt-2">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {DRIVER_ATTRIBUTE_GROUPS.map((group) => (
              <div
                key={group.title}
                className="p-4 rounded-xl border border-neutral-800 bg-neutral-950/60 backdrop-blur space-y-3"
              >
                <div>
                  <h4 className="text-xs font-bold uppercase tracking-wider text-red-400">
                    {group.title}
                  </h4>
                  <p className="text-[11px] text-neutral-400">{group.description}</p>
                </div>

                <div className="space-y-2.5 pt-1">
                  {group.attributes.map(({ key, label }) => {
                    const value = (driver.atributos as unknown as Record<string, number>)[key] ?? 50
                    // Destaque visual por faixa de pontuação
                    const colorClass =
                      value >= 85
                        ? 'text-emerald-400'
                        : value >= 75
                          ? 'text-blue-400'
                          : value >= 65
                            ? 'text-neutral-200'
                            : 'text-amber-400'

                    return (
                      <div key={key} className="space-y-1">
                        <div className="flex items-center justify-between text-xs">
                          <span className="text-neutral-300">{label}</span>
                          <span className={cn('font-mono font-bold', colorClass)}>{value}</span>
                        </div>
                        <Progress value={value} className="h-1.5 bg-neutral-800" />
                      </div>
                    )
                  })}
                </div>
              </div>
            ))}
          </div>

          {/* Descritivo da Personalidade */}
          {personalityInfo && (
            <div className="p-3.5 rounded-xl border border-neutral-800 bg-neutral-900/40 text-xs text-neutral-300 flex items-start gap-3">
              <ShieldCheck className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
              <div>
                <strong className="text-white font-bold">
                  Perfil Comportamental: {personalityInfo.label}.
                </strong>{' '}
                <span className="text-neutral-400">{personalityInfo.desc}</span>
              </div>
            </div>
          )}

          {/* Evolução da Última Temporada (DRIVER-ANNUAL-PROGRESSION-01) */}
          {(() => {
            const progressions: any[] =
              (careerState?.contracts_ledger as any)?.driverProgressions?.[driver.id] || []
            const latestProgression =
              progressions.length > 0 ? progressions[progressions.length - 1] : null

            if (!latestProgression) return null

            const deltas: Record<string, number> = latestProgression.deltas || {}
            const changedKeys = Object.entries(deltas).filter(([, d]) => d !== 0)

            const labelMap: Record<string, string> = {
              qualifyingPace: 'Ritmo de Classificação',
              racePace: 'Ritmo de Corrida',
              consistency: 'Consistência',
              starts: 'Largada',
              overtaking: 'Ultrapassagem',
              defending: 'Defesa de Posição',
              wetWeather: 'Pista Molhada',
              tyreManagement: 'Gestão de Pneus',
              adaptability: 'Adaptação',
              technicalFeedback: 'Feedback Técnico',
              pressureControl: 'Controle de Pressão',
              teamwork: 'Trabalho em Equipe',
            }

            return (
              <div className="p-4 rounded-xl border border-neutral-800 bg-neutral-950/70 space-y-2.5">
                <div className="flex items-center justify-between">
                  <h4 className="text-xs font-bold uppercase tracking-wider text-amber-400 flex items-center gap-1.5">
                    <TrendingUp className="w-3.5 h-3.5 text-amber-400" />
                    Evolução da Última Temporada ({latestProgression.seasonYear})
                  </h4>
                  <span className="text-[10px] font-mono text-neutral-400">
                    OVR: {latestProgression.overallBefore} → {latestProgression.overallAfter}
                  </span>
                </div>
                <p className="text-[11px] text-neutral-400 italic">
                  {latestProgression.reasonSummary || 'Ciclo de evolução anual concluído.'}
                </p>

                {changedKeys.length > 0 ? (
                  <div className="flex flex-wrap gap-2 pt-1">
                    {changedKeys.map(([k, delta]) => {
                      const isPositive = delta > 0
                      return (
                        <Badge
                          key={k}
                          variant="outline"
                          className={cn(
                            'text-xs font-mono font-bold px-2 py-0.5',
                            isPositive
                              ? 'border-emerald-500/50 bg-emerald-950/40 text-emerald-400'
                              : 'border-red-500/50 bg-red-950/40 text-red-400',
                          )}
                        >
                          {labelMap[k] || k} {isPositive ? `+${delta}` : delta}
                        </Badge>
                      )
                    })}
                  </div>
                ) : (
                  <p className="text-xs text-neutral-500 font-mono">
                    Atributos mantidos estáveis na última transição.
                  </p>
                )}
              </div>
            )
          })()}

          {/* INVARIANTE: Aviso de Potencial Oculto */}
          <div className="p-2.5 rounded-lg border border-neutral-800/80 bg-neutral-950/50 text-[11px] text-neutral-500 font-mono text-center">
            Nota de Telemetria: Potencial de pico e curva de evolução permanecem protegidos por
            segredo de desenvolvimento da categoria (FIA Regulation 2026).
          </div>
        </TabsContent>

        {/* ABA 2: INFORMAÇÕES DE CARREIRA E CONTRATO */}
        <TabsContent value="career" className="space-y-4 pt-2">
          {career ? (
            <div className="space-y-4">
              {/* Resumo do Contrato Vigente */}
              <div className="p-4 rounded-xl border border-neutral-800 bg-neutral-950/60 space-y-3">
                <h4 className="text-xs font-bold uppercase tracking-wider text-red-400">
                  Condição Contratual na Carreira "{career.name}"
                </h4>
                {lineupStatus.isContracted && lineupStatus.contractSummary ? (
                  <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 text-xs font-mono">
                    <div className="p-2.5 rounded-lg bg-neutral-900 border border-neutral-800">
                      <span className="text-neutral-400 block text-[10px]">Salário Anual</span>
                      <strong className="text-white text-sm">
                        ${((lineupStatus.contractSummary.salaryAnnual || 0) / 1_000_000).toFixed(1)}
                        M
                      </strong>
                    </div>
                    <div className="p-2.5 rounded-lg bg-neutral-900 border border-neutral-800">
                      <span className="text-neutral-400 block text-[10px]">Duração / Fim</span>
                      <strong className="text-white text-sm">
                        {lineupStatus.contractSummary.endSeason
                          ? `Até ${lineupStatus.contractSummary.endSeason}`
                          : `${lineupStatus.contractSummary.durationYears || 1} ano(s)`}
                      </strong>
                    </div>
                    {lineupStatus.contractSummary.buyoutClause != null && (
                      <div className="p-2.5 rounded-lg bg-neutral-900 border border-neutral-800 col-span-2 sm:col-span-1">
                        <span className="text-neutral-400 block text-[10px]">Multa Rescisória</span>
                        <strong className="text-amber-400 text-sm">
                          ${(lineupStatus.contractSummary.buyoutClause / 1_000_000).toFixed(2)}M
                        </strong>
                      </div>
                    )}
                  </div>
                ) : lineupOverride && lineupStatus.isContracted ? (
                  <p className="text-xs text-neutral-400">
                    Vínculo confirmado nesta carreira. Detalhes contratuais indisponíveis.
                  </p>
                ) : (
                  <p className="text-xs text-neutral-400">
                    O piloto está atualmente como <strong>{lineupStatus.statusLabel}</strong> nesta
                    carreira. Disponível para negociação direta no Mercado de Pilotos sem multa de
                    rescisão.
                  </p>
                )}
              </div>

              {/* Histórico nas Categorias de Base (Feeder Series: F3 / F2) */}
              {feederInfo.history && feederInfo.history.length > 0 && (
                <div className="p-4 rounded-xl border border-neutral-800 bg-neutral-950/60 space-y-2">
                  <h4 className="text-xs font-bold uppercase tracking-wider text-amber-400">
                    Histórico nas Categorias de Base ({feederInfo.history.length} temporada(s))
                  </h4>
                  <div className="space-y-2 max-h-48 overflow-y-auto pr-1">
                    {feederInfo.history.map((h, idx) => (
                      <div
                        key={idx}
                        className="p-2.5 rounded-lg bg-neutral-900/80 border border-neutral-800 text-xs font-mono flex items-center justify-between"
                      >
                        <div>
                          <span className="font-bold text-white">
                            {h.tier} ({h.seasonYear})
                          </span>
                          <span className="text-neutral-400 text-[10px] ml-2">
                            P{h.position} · {h.points} pts · {h.wins} vitórias · {h.podiums} pódios
                          </span>
                        </div>
                        <div className="flex items-center gap-2">
                          <span className="text-neutral-300">
                            OVR {h.ovrStart} → {h.ovrEnd}
                          </span>
                          {h.promotedTo && (
                            <Badge
                              variant="outline"
                              className={cn(
                                'text-[9px]',
                                h.promotedTo === 'GRADUATED'
                                  ? 'border-emerald-500/50 text-emerald-400'
                                  : 'border-blue-500/50 text-blue-400',
                              )}
                            >
                              {h.promotedTo === 'GRADUATED' ? 'Graduado' : 'Promovido F2'}
                            </Badge>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* Registro Real de Histórico de Contratos se fornecido */}
              {contracts && contracts.length > 0 && (
                <div className="p-4 rounded-xl border border-neutral-800 bg-neutral-950/60 space-y-2">
                  <h4 className="text-xs font-bold uppercase tracking-wider text-red-400">
                    Histórico de Vínculos Registrados (
                    {contracts.filter((c) => c.driver_id === driver.id).length})
                  </h4>
                  <div className="space-y-2 max-h-48 overflow-y-auto pr-1">
                    {contracts
                      .filter((c) => c.driver_id === driver.id)
                      .map((c) => {
                        const t = teams.find((team) => team.id === c.team_id)
                        return (
                          <div
                            key={c.id}
                            className="p-2.5 rounded-lg bg-neutral-900/80 border border-neutral-800 text-xs font-mono flex items-center justify-between"
                          >
                            <div>
                              <span className="font-bold text-white">{t?.nome || c.team_id}</span>
                              <span className="text-neutral-400 text-[10px] ml-2">
                                ({c.start_season}–{c.end_season})
                              </span>
                            </div>
                            <div className="flex items-center gap-2">
                              <span className="text-neutral-300">
                                ${(c.salary_annual / 1_000_000).toFixed(1)}M/ano
                              </span>
                              <Badge variant="outline" className="text-[9px]">
                                {c.contract_status}
                              </Badge>
                            </div>
                          </div>
                        )
                      })}
                  </div>
                </div>
              )}
            </div>
          ) : (
            <div className="p-8 text-center rounded-xl border border-neutral-800 bg-neutral-950/60 space-y-2">
              <Award className="w-8 h-8 text-neutral-500 mx-auto" />
              <p className="text-xs font-bold text-neutral-300">
                Ficha no Modo Catálogo Independente
              </p>
              <p className="text-[11px] text-neutral-500 max-w-md mx-auto">
                Estatísticas de campeonato, salários e contratos ativos são gerenciados
                exclusivamente dentro de uma carreira ativa. Dados fictícios não são exibidos no
                catálogo canônico.
              </p>
            </div>
          )}
        </TabsContent>

        {/* ABA 3: COMPARAÇÃO LADO A LADO */}
        {showComparison && (
          <TabsContent value="compare" className="space-y-4 pt-2">
            <div className="p-3.5 rounded-xl border border-neutral-800 bg-neutral-950/60 flex flex-col sm:flex-row items-center justify-between gap-3">
              <span className="text-xs text-neutral-300">Comparar com outro piloto:</span>
              <select
                value={compareDriverId}
                onChange={(e) => setCompareDriverId(e.target.value)}
                className="w-full sm:w-64 bg-neutral-900 border border-neutral-700 rounded-lg px-3 py-1.5 text-xs text-white"
              >
                <option value="">Selecione um piloto...</option>
                {drivers
                  .filter((d) => d.id !== driver.id)
                  .map((d) => (
                    <option key={d.id} value={d.id}>
                      {d.nome} (OVR {d.overall} · {d.pais})
                    </option>
                  ))}
              </select>
            </div>

            {compareDriver ? (
              <div className="p-4 rounded-xl border border-neutral-800 bg-neutral-950/80 space-y-4">
                {/* Cabeçalho da Comparação */}
                <div className="grid grid-cols-2 gap-4 pb-3 border-b border-neutral-800 text-center">
                  <div className="space-y-1">
                    <img
                      src={assetsResolver.driver(driver.id)}
                      alt={driver.nome}
                      className="w-16 h-16 rounded-full mx-auto object-cover border border-red-500/40"
                    />
                    <h5 className="font-bold text-sm text-white">{driver.nome}</h5>
                    <span className="font-mono text-xs text-red-400 font-black">
                      OVR {driver.overall}
                    </span>
                  </div>
                  <div className="space-y-1">
                    <img
                      src={assetsResolver.driver(compareDriver.id)}
                      alt={compareDriver.nome}
                      className="w-16 h-16 rounded-full mx-auto object-cover border border-blue-500/40"
                    />
                    <h5 className="font-bold text-sm text-white">{compareDriver.nome}</h5>
                    <span className="font-mono text-xs text-blue-400 font-black">
                      OVR {compareDriver.overall}
                    </span>
                  </div>
                </div>

                {/* Linhas de Atributos Comparados */}
                <div className="space-y-2 text-xs font-mono">
                  {DRIVER_ATTRIBUTE_GROUPS.flatMap((g) => g.attributes).map(({ key, label }) => {
                    const v1 = (driver.atributos as unknown as Record<string, number>)[key] ?? 50
                    const v2 =
                      (compareDriver.atributos as unknown as Record<string, number>)[key] ?? 50
                    const diff = v1 - v2
                    return (
                      <div
                        key={key}
                        className="flex items-center justify-between py-1 px-2 rounded bg-neutral-900/50 hover:bg-neutral-900"
                      >
                        <span
                          className={cn(
                            'w-10 font-bold',
                            v1 > v2 ? 'text-red-400' : 'text-neutral-400',
                          )}
                        >
                          {v1}
                        </span>
                        <div className="flex-1 text-center font-sans text-neutral-300 text-[11px] truncate px-2">
                          {label}
                        </div>
                        <span
                          className={cn(
                            'w-10 text-right font-bold',
                            v2 > v1 ? 'text-blue-400' : 'text-neutral-400',
                          )}
                        >
                          {v2}
                        </span>
                      </div>
                    )
                  })}
                </div>
              </div>
            ) : (
              <div className="p-8 text-center text-xs text-neutral-500 rounded-xl border border-neutral-800 bg-neutral-950/40">
                Selecione um segundo piloto na lista acima para comparar os 12 atributos canônicos
                lado a lado.
              </div>
            )}
          </TabsContent>
        )}
      </Tabs>

      {onClose && (
        <div className="flex justify-end pt-2">
          <Button variant="outline" size="sm" onClick={onClose}>
            Fechar Ficha
          </Button>
        </div>
      )}

      {/* Modal de Contratação de Academia */}
      {!readOnly && (
        <AcademyContractModal
          open={academyModalOpen}
          onOpenChange={setAcademyModalOpen}
          driverId={driver.id}
          career={career || null}
          careerState={careerState || null}
          onContractSigned={(updatedState) => {
            if (onContractSigned) {
              onContractSigned(updatedState)
            }
          }}
        />
      )}
    </div>
  )
}
