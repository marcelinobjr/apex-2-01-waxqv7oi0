/**
 * APEX GP Manager 2.0 — ACADEMY-01C1 (BLOCO B2)
 * FiaDriverLicensingDossier.tsx
 *
 * Dossiê FIA oficial de Licenciamento & Quilometragem Homologada da Academia.
 *
 * Apresenta:
 * 1. Dados canônicos do piloto: nome, foto resolvida (com placeholder DRV_PORTRAIT_PLACEHOLDER),
 *    idade, equipe/situação contratual, identificador permanente (via findCanonicalDriver).
 * 2. Progresso de habilitação:
 *    - Km homologados acumulados;
 *    - Barra até 300 km (TL1);
 *    - Barra até 1.200 km (Superlicença);
 *    - Requisitos cumpridos vs pendentes (idade mínima, autorização TL1, Superlicença completa).
 * 3. Histórico de testes de pista homologados:
 *    - Eventos com data, temporada, atividade, km concluídos, equipe responsável (do homologatedMileageLedger).
 * 4. Emissão e Governança Financeira:
 *    - Taxa vigente obtida via superlicenceConfigService;
 *    - Impedimentos detalhados (idade, km, saldo de caixa insuficiente, dívidas tributárias/regulamentares ativas);
 *    - Concessão de TL1 quando elegível;
 *    - Solicitação canônica de Superlicença via issueCanonicalSuperlicence com modal de confirmação financeira
 *      (valor, saldo atual, saldo resultante, efeito desportivo);
 * 5. Estados visuais exigidos:
 *    - EM FORMAÇÃO
 *    - APTO A SOLICITAR AUTORIZAÇÃO TL1
 *    - AUTORIZADO PARA TL1
 *    - APTO A SOLICITAR SUPERLICENÇA
 *    - SUPERLICENÇA EMITIDA
 *    - Potencial oculto NUNCA revelado.
 */

import { useState, useMemo, useEffect } from 'react'
import {
  ShieldCheck,
  ShieldAlert,
  CheckCircle2,
  XCircle,
  AlertTriangle,
  Gauge,
  Calendar,
  DollarSign,
  FileText,
  Award,
  Sparkles,
} from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { Progress } from '@/components/ui/progress'
import { Card, CardContent } from '@/components/ui/card'
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from '@/components/ui/dialog'
import { toast } from 'sonner'
import { findCanonicalDriver } from '@/data/game'
import { DRIVER_PORTRAIT_PLACEHOLDER } from '@/services/assetsResolver'
import {
  evaluateDriverSuperlicenceEligibility,
  grantProvisionalFpAuthorization,
  issueCanonicalSuperlicence,
  getTotalHomologatedMileageKm,
  getDriverLicensingRecord,
  SUPERLICENCE_REGULATORY_CONFIG,
  type SuperlicenceEligibilityEvaluation,
} from '@/services/superlicenceService'
import { superlicenceConfigService } from '@/services/superlicenceConfigService'
import { careerService, type CareerRecord, type CareerStateRecord } from '@/services/career'

interface FiaDriverLicensingDossierProps {
  career: CareerRecord
  careerState: CareerStateRecord
  onCareerStateUpdated: (newState: CareerStateRecord) => void
  initialSelectedDriverId?: string
}

export function FiaDriverLicensingDossier({
  career,
  careerState,
  onCareerStateUpdated,
  initialSelectedDriverId,
}: FiaDriverLicensingDossierProps) {
  // Pool de pilotos da academia e reservas da equipe
  const academyDriversList = useMemo(() => {
    const rawAcademy = (careerState.contracts_ledger?.academyDrivers || []) as any[]
    const teamId = career.managed_team_id

    // Também inclui reservas da equipe se houver (tanto de contracts_ledger quanto lineup central)
    const reserveObj = careerState.contracts_ledger?.reserveDriver

    const list: Array<{ id: string; name: string; role: string }> = []
    const seen = new Set<string>()

    for (const d of rawAcademy) {
      const driverId = d.driverId || d.id
      const canonId = findCanonicalDriver(driverId)?.id || driverId
      if (driverId && !seen.has(canonId)) {
        seen.add(canonId)
        const canon = findCanonicalDriver(driverId)
        const driverName = canon?.nome || (canon as any)?.name || d.name || driverId
        list.push({
          id: canonId,
          name: driverName,
          role: 'Piloto de Academia',
        })
      }
    }

    if (reserveObj?.driverId) {
      const resCanonId = findCanonicalDriver(reserveObj.driverId)?.id || reserveObj.driverId
      if (!seen.has(resCanonId)) {
        seen.add(resCanonId)
        const canon = findCanonicalDriver(reserveObj.driverId)
        const driverName = canon?.nome || (canon as any)?.name || reserveObj.driverId
        list.push({
          id: resCanonId,
          name: driverName,
          role: 'Piloto Reserva / Testes',
        })
      }
    }

    // Pilotos participantes de sessões TPC registradas também devem constar para análise do dossiê
    const tpcSessions = (careerState.contracts_ledger as any)?.tpcSessions || []
    for (const session of tpcSessions) {
      if (session?.driverId) {
        const sCanonId = findCanonicalDriver(session.driverId)?.id || session.driverId
        if (!seen.has(sCanonId)) {
          seen.add(sCanonId)
          const canon = findCanonicalDriver(session.driverId)
          const driverName = canon?.nome || (canon as any)?.name || session.driverId
          list.push({
            id: sCanonId,
            name: driverName,
            role: 'Piloto de Testes (TPC)',
          })
        }
      }
    }

    return list
  }, [career.managed_team_id, careerState.contracts_ledger])

  const [selectedDriverId, setSelectedDriverId] = useState<string>(() => {
    if (initialSelectedDriverId) return initialSelectedDriverId
    return academyDriversList[0]?.id || ''
  })

  // Sincronizar se o primeiro piloto mudar ou inicial for fornecido
  useEffect(() => {
    if (!selectedDriverId && academyDriversList.length > 0) {
      setSelectedDriverId(academyDriversList[0].id)
    }
  }, [academyDriversList, selectedDriverId])

  // Taxa regulamentar vigente obtida dinamicamente do serviço de configuração
  const [effectiveFeeUsd, setEffectiveFeeUsd] = useState<number>(
    SUPERLICENCE_REGULATORY_CONFIG.superlicenceFeeUsd,
  )

  useEffect(() => {
    let isMounted = true
    const fetchFee = async () => {
      try {
        const fee = await superlicenceConfigService.getEffectiveSuperlicenceFee({
          careerRulesFrozen: (career as any)?.rules_frozen,
        })
        if (isMounted) {
          setEffectiveFeeUsd(fee)
        }
      } catch (err) {
        console.warn('Erro ao carregar taxa regulamentar:', err)
      }
    }
    fetchFee()
    return () => {
      isMounted = false
    }
  }, [career])

  // Diálogo de confirmação financeira para solicitação de Superlicença
  const [confirmIssueModalOpen, setConfirmIssueModalOpen] = useState(false)
  const [isProcessingIssuance, setIsProcessingIssuance] = useState(false)
  const [isGrantingFp, setIsGrantingFp] = useState(false)

  // Resolução canônica dos dados do piloto selecionado
  const canonicalDriver = useMemo(() => {
    if (!selectedDriverId) return null
    return findCanonicalDriver(selectedDriverId)
  }, [selectedDriverId])

  // Avaliação canônica de elegibilidade esportiva e regulamentar
  const eligibility: SuperlicenceEligibilityEvaluation | null = useMemo(() => {
    if (!selectedDriverId || !career || !careerState) return null
    return evaluateDriverSuperlicenceEligibility({
      driverId: selectedDriverId,
      career,
      careerState,
      referenceDate: `${career.current_year || 2026}-06-01`,
    })
  }, [selectedDriverId, career, careerState])

  // Registro canônico de licenciamento persistido no ledger
  const licensingRecord = useMemo(() => {
    if (!selectedDriverId || !careerState) return null
    return getDriverLicensingRecord(selectedDriverId, careerState)
  }, [selectedDriverId, careerState])

  // Quilometragem total homologada acumulada
  const accumulatedKm = useMemo(() => {
    if (!selectedDriverId || !careerState) return 0
    return getTotalHomologatedMileageKm(selectedDriverId, careerState)
  }, [selectedDriverId, careerState])

  // Histórico de eventos de pista homologados para o piloto
  const driverMileageEvents = useMemo(() => {
    if (!selectedDriverId || !careerState) return []
    const rawEvents = (careerState.contracts_ledger?.homologatedMileageLedger || []) as any[]
    const targetCanonId = findCanonicalDriver(selectedDriverId)?.id || selectedDriverId

    return rawEvents
      .filter((e) => {
        const eCanonId = findCanonicalDriver(e.driverId)?.id || e.driverId
        return eCanonId === targetCanonId
      })
      .sort((a, b) => new Date(b.eventDate).getTime() - new Date(a.eventDate).getTime())
  }, [selectedDriverId, careerState])

  // Determinação do ESTADO VISUAL EXIGIDO
  // Estados possíveis:
  // - SUPERLICENÇA EMITIDA
  // - APTO A SOLICITAR SUPERLICENÇA
  // - AUTORIZADO PARA TL1
  // - APTO A SOLICITAR AUTORIZAÇÃO TL1
  // - EM FORMAÇÃO
  const isSuperlicenceIssued =
    licensingRecord?.status === 'SUPERLICENCE_ISSUED' ||
    licensingRecord?.origin === 'PRE_EXISTING_F1'

  const isFpAuthorized =
    isSuperlicenceIssued || licensingRecord?.status === 'PROVISIONAL_FP_AUTHORIZED'

  const visualStatus = useMemo(() => {
    if (!eligibility || !licensingRecord) return 'EM FORMAÇÃO'

    if (isSuperlicenceIssued) {
      return 'SUPERLICENÇA EMITIDA'
    }

    if (eligibility.canRequestSuperlicenceIssuance) {
      return 'APTO A SOLICITAR SUPERLICENÇA'
    }

    if (isFpAuthorized) {
      return 'AUTORIZADO PARA TL1'
    }

    if (eligibility.canObtainFpAuthorization) {
      return 'APTO A SOLICITAR AUTORIZAÇÃO TL1'
    }

    return 'EM FORMAÇÃO'
  }, [eligibility, licensingRecord, isSuperlicenceIssued, isFpAuthorized])

  // Conceder autorização TL1 (ação esportiva sem custo financeiro)
  const handleGrantFpAuthorization = () => {
    if (!selectedDriverId || !career || !careerState) return

    try {
      setIsGrantingFp(true)
      const res = grantProvisionalFpAuthorization({
        driverId: selectedDriverId,
        career,
        careerState,
      })

      if (!res.granted) {
        toast.error(`Não foi possível autorizar TL1: ${res.reason}`)
        return
      }

      onCareerStateUpdated(res.updatedState)
      toast.success(
        `Autorização Provisória de TL1 concedida com sucesso a ${canonicalDriver?.nome || selectedDriverId}!`,
      )
    } catch (err: any) {
      console.error('Erro ao conceder autorização TL1:', err)
      toast.error(err.message || 'Erro ao conceder autorização TL1.')
    } finally {
      setIsGrantingFp(false)
    }
  }

  // Executar emissão canônica de Superlicença
  const handleExecuteSuperlicenceIssuance = async () => {
    if (!selectedDriverId || !career || !careerState) return

    try {
      setIsProcessingIssuance(true)

      const result = await issueCanonicalSuperlicence({
        career,
        careerState,
        driverId: selectedDriverId,
        requestConfirmedByUser: true,
      })

      if (!result.success) {
        toast.error(`Falha na homologação da Superlicença: ${result.reason}`)
        return
      }

      // Persistir no banco se aplicável e atualizar estado em memória
      try {
        await careerService.updateCareerState(career.id, result.updatedState)
      } catch (saveErr) {
        console.warn('Aviso ao sincronizar estado com o servidor:', saveErr)
      }

      onCareerStateUpdated(result.updatedState)
      setConfirmIssueModalOpen(false)

      toast.success(
        `Superlicença FIA emitida com sucesso para ${canonicalDriver?.nome || selectedDriverId}! Taxa regulamentar: US$ ${result.licensingRecord.feePaidUsd?.toLocaleString('pt-BR')}.`,
      )
    } catch (err: any) {
      console.error('Erro ao emitir Superlicença:', err)
      toast.error(err.message || 'Falha no processamento da Superlicença.')
    } finally {
      setIsProcessingIssuance(false)
    }
  }

  // Metas regulamentares
  const kmGoalFp = SUPERLICENCE_REGULATORY_CONFIG.minKmProvisionalFp // 300
  const kmGoalSl = SUPERLICENCE_REGULATORY_CONFIG.minKmFullSuperlicence // 1200
  const ageGoalFp = SUPERLICENCE_REGULATORY_CONFIG.minAgeProvisionalFp // 17
  const ageGoalSl = SUPERLICENCE_REGULATORY_CONFIG.minAgeFullSuperlicence // 17

  const progressFpPct = Math.min(100, Math.round((accumulatedKm / kmGoalFp) * 100))
  const progressSlPct = Math.min(100, Math.round((accumulatedKm / kmGoalSl) * 100))

  const currentCash = careerState?.cash_balance ?? 0
  const resultingCash = currentCash - effectiveFeeUsd
  const hasCashForSl = currentCash >= effectiveFeeUsd

  if (academyDriversList.length === 0) {
    return (
      <Card className="bg-neutral-950 border-neutral-800">
        <CardContent className="p-8 text-center space-y-3">
          <div className="w-12 h-12 rounded-full bg-neutral-900 border border-neutral-800 mx-auto flex items-center justify-center text-muted-foreground">
            <ShieldAlert className="w-6 h-6 text-amber-400" />
          </div>
          <h3 className="text-base font-bold text-white">Nenhum Piloto Vinculado à Equipe</h3>
          <p className="text-xs text-muted-foreground max-w-md mx-auto">
            Para acompanhar o Dossiê FIA de Licenciamento, assine contrato de formação com pilotos
            pelo Radar de Talentos da Academia ou cadastre pilotos de testes/reservas na equipe.
          </p>
        </CardContent>
      </Card>
    )
  }

  return (
    <div className="space-y-6">
      {/* Seletor de Piloto Superior */}
      <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 p-4 rounded-xl border border-neutral-800 bg-neutral-950">
        <div>
          <div className="flex items-center gap-2">
            <ShieldCheck className="w-5 h-5 text-amber-400" />
            <h2 className="text-base font-bold text-white">
              Dossiê Oficial FIA de Licenciamento & Quilometragem Homologada
            </h2>
          </div>
          <p className="text-xs text-muted-foreground mt-0.5">
            Acompanhamento de requisitos desportivos, testes de pista certificados e emissão de
            Superlicença.
          </p>
        </div>

        {/* Pílulas de seleção de pilotos */}
        <div className="flex items-center gap-2 flex-wrap">
          {academyDriversList.map((d) => (
            <Button
              key={d.id}
              size="sm"
              variant={d.id === selectedDriverId ? 'default' : 'outline'}
              onClick={() => setSelectedDriverId(d.id)}
              className={
                d.id === selectedDriverId
                  ? 'bg-amber-600 hover:bg-amber-500 text-white font-mono text-xs font-bold'
                  : 'border-neutral-800 hover:border-neutral-700 text-xs font-mono text-neutral-300'
              }
            >
              {d.name}
            </Button>
          ))}
        </div>
      </div>

      {/* Cartão Principal do Piloto & Status Visual */}
      <Card className="bg-neutral-950 border-neutral-800 overflow-hidden">
        <div className="p-6 border-b border-neutral-800/80 bg-neutral-900/30">
          <div className="flex flex-col md:flex-row items-start md:items-center justify-between gap-5">
            {/* Foto e Metadados do Piloto */}
            <div className="flex items-center gap-4">
              <div className="relative w-20 h-20 rounded-xl overflow-hidden bg-neutral-900 border border-neutral-800 shrink-0 shadow-lg">
                <img
                  src={
                    canonicalDriver?.imagem ||
                    (canonicalDriver as any)?.image_url ||
                    DRIVER_PORTRAIT_PLACEHOLDER
                  }
                  alt={canonicalDriver?.nome || selectedDriverId}
                  className="w-full h-full object-cover"
                  onError={(e) => {
                    e.currentTarget.src = DRIVER_PORTRAIT_PLACEHOLDER
                  }}
                />
              </div>

              <div className="space-y-1">
                <div className="flex items-center gap-2 flex-wrap">
                  <h3 className="text-xl font-extrabold text-white">
                    {canonicalDriver?.nome || (canonicalDriver as any)?.name || selectedDriverId}
                  </h3>
                  <Badge variant="outline" className="text-xs font-mono border-neutral-700">
                    ID: {canonicalDriver?.id || selectedDriverId}
                  </Badge>
                </div>

                <p className="text-xs text-muted-foreground">
                  {canonicalDriver?.pais || (canonicalDriver as any)?.country || 'Internacional'} ·{' '}
                  <span className="font-semibold text-neutral-300">
                    {eligibility?.age !== null && eligibility?.age !== undefined
                      ? `${eligibility.age} anos`
                      : 'Idade N/D'}
                  </span>{' '}
                  · Equipe: <span className="text-neutral-300">{career.managed_team_id}</span>
                </p>

                <div className="pt-1 flex items-center gap-2 flex-wrap">
                  <Badge className="bg-neutral-800 text-neutral-300 border-neutral-700 text-[10px] font-mono">
                    {academyDriversList.find((d) => d.id === selectedDriverId)?.role ||
                      'Piloto de Formação'}
                  </Badge>

                  {/* BADGE DE ESTADO VISUAL EXIGIDO */}
                  {visualStatus === 'SUPERLICENÇA EMITIDA' && (
                    <Badge className="bg-emerald-500/20 text-emerald-300 border border-emerald-500/40 font-mono font-bold text-xs gap-1">
                      <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400" />
                      SUPERLICENÇA EMITIDA
                    </Badge>
                  )}
                  {visualStatus === 'APTO A SOLICITAR SUPERLICENÇA' && (
                    <Badge className="bg-cyan-500/20 text-cyan-300 border border-cyan-500/40 font-mono font-bold text-xs gap-1">
                      <Sparkles className="w-3.5 h-3.5 text-cyan-400" />
                      APTO A SOLICITAR SUPERLICENÇA
                    </Badge>
                  )}
                  {visualStatus === 'AUTORIZADO PARA TL1' && (
                    <Badge className="bg-blue-500/20 text-blue-300 border border-blue-500/40 font-mono font-bold text-xs gap-1">
                      <CheckCircle2 className="w-3.5 h-3.5 text-blue-400" />
                      AUTORIZADO PARA TL1
                    </Badge>
                  )}
                  {visualStatus === 'APTO A SOLICITAR AUTORIZAÇÃO TL1' && (
                    <Badge className="bg-amber-500/20 text-amber-300 border border-amber-500/40 font-mono font-bold text-xs gap-1">
                      <Gauge className="w-3.5 h-3.5 text-amber-400" />
                      APTO A SOLICITAR AUTORIZAÇÃO TL1
                    </Badge>
                  )}
                  {visualStatus === 'EM FORMAÇÃO' && (
                    <Badge className="bg-neutral-800/80 text-neutral-400 border border-neutral-700 font-mono text-xs gap-1">
                      <FileText className="w-3.5 h-3.5 text-neutral-400" />
                      EM FORMAÇÃO
                    </Badge>
                  )}
                </div>
              </div>
            </div>

            {/* Quilometragem Acumulada em Destaque */}
            <div className="p-4 rounded-xl border border-neutral-800 bg-neutral-900/60 font-mono space-y-1 text-right min-w-[200px]">
              <span className="text-[11px] text-muted-foreground uppercase tracking-wider block">
                Quilometragem Homologada
              </span>
              <div className="text-2xl font-black text-white flex items-center justify-end gap-1.5">
                <Gauge className="w-5 h-5 text-amber-400" />
                <span>{accumulatedKm.toLocaleString('pt-BR')}</span>
                <span className="text-xs text-muted-foreground font-normal">km</span>
              </div>
              <p className="text-[10px] text-muted-foreground">
                {driverMileageEvents.length} evento(s) certificado(s)
              </p>
            </div>
          </div>
        </div>

        {/* Seção 2: Progresso de Habilitação & Barras Regulamentares */}
        <div className="p-6 space-y-6">
          <h4 className="text-sm font-bold text-neutral-200 uppercase tracking-wider font-mono flex items-center gap-2">
            <Award className="w-4 h-4 text-amber-400" />
            Progresso de Habilitação Regulamentar
          </h4>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
            {/* Barra 1: Autorização Provisória TL1 (300 km) */}
            <div className="p-4 rounded-xl border border-neutral-800 bg-neutral-900/40 space-y-3">
              <div className="flex justify-between items-center text-xs font-mono">
                <span className="font-bold text-white flex items-center gap-1.5">
                  <Gauge className="w-3.5 h-3.5 text-amber-400" />
                  Meta TL1: 300 km homologados
                </span>
                <span className="text-neutral-300">
                  {accumulatedKm} / {kmGoalFp} km ({progressFpPct}%)
                </span>
              </div>
              <Progress value={progressFpPct} className="h-2 bg-neutral-800" />

              <div className="text-[11px] font-mono space-y-1.5 pt-1 text-muted-foreground">
                <div className="flex items-center justify-between">
                  <span>Idade mínima (≥ 17 anos):</span>
                  {eligibility?.meetsAgeForFp ? (
                    <span className="text-emerald-400 flex items-center gap-1 font-bold">
                      <CheckCircle2 className="w-3 h-3" /> Cumprida ({eligibility.age}a)
                    </span>
                  ) : (
                    <span className="text-red-400 flex items-center gap-1">
                      <XCircle className="w-3 h-3" /> Pendente ({eligibility?.age ?? 'N/D'}a)
                    </span>
                  )}
                </div>

                <div className="flex items-center justify-between">
                  <span>Km mínimo em pista (≥ 300 km):</span>
                  {accumulatedKm >= kmGoalFp ? (
                    <span className="text-emerald-400 flex items-center gap-1 font-bold">
                      <CheckCircle2 className="w-3 h-3" /> Concluído ({accumulatedKm} km)
                    </span>
                  ) : (
                    <span className="text-amber-400 flex items-center gap-1">
                      <AlertTriangle className="w-3 h-3" /> Faltam {kmGoalFp - accumulatedKm} km
                    </span>
                  )}
                </div>

                <div className="flex items-center justify-between">
                  <span>Autorização Provisória TL1:</span>
                  {isFpAuthorized ? (
                    <span className="text-emerald-400 font-bold">Emitida</span>
                  ) : (
                    <span className="text-muted-foreground">Não Emitida</span>
                  )}
                </div>
              </div>

              {/* Botão para solicitar concessão de TL1 quando apto */}
              {visualStatus === 'APTO A SOLICITAR AUTORIZAÇÃO TL1' && (
                <div className="pt-2">
                  <Button
                    size="sm"
                    onClick={handleGrantFpAuthorization}
                    disabled={isGrantingFp}
                    className="w-full bg-amber-600 hover:bg-amber-500 text-white font-mono text-xs font-bold"
                  >
                    {isGrantingFp ? 'Homologando...' : 'Homologar Autorização Provisória TL1'}
                  </Button>
                </div>
              )}
            </div>

            {/* Barra 2: Superlicença Completa (1.200 km) */}
            <div className="p-4 rounded-xl border border-neutral-800 bg-neutral-900/40 space-y-3">
              <div className="flex justify-between items-center text-xs font-mono">
                <span className="font-bold text-white flex items-center gap-1.5">
                  <ShieldCheck className="w-3.5 h-3.5 text-emerald-400" />
                  Meta Superlicença: 1.200 km homologados
                </span>
                <span className="text-neutral-300">
                  {accumulatedKm} / {kmGoalSl} km ({progressSlPct}%)
                </span>
              </div>
              <Progress value={progressSlPct} className="h-2 bg-neutral-800" />

              <div className="text-[11px] font-mono space-y-1.5 pt-1 text-muted-foreground">
                <div className="flex items-center justify-between">
                  <span>Idade mínima (≥ 17 anos):</span>
                  {eligibility?.meetsAgeForSuperlicence ? (
                    <span className="text-emerald-400 flex items-center gap-1 font-bold">
                      <CheckCircle2 className="w-3 h-3" /> Cumprida ({eligibility.age}a)
                    </span>
                  ) : (
                    <span className="text-red-400 flex items-center gap-1">
                      <XCircle className="w-3 h-3" /> Pendente ({eligibility?.age ?? 'N/D'}a)
                    </span>
                  )}
                </div>

                <div className="flex items-center justify-between">
                  <span>Km mínimo em pista (≥ 1.200 km):</span>
                  {accumulatedKm >= kmGoalSl ? (
                    <span className="text-emerald-400 flex items-center gap-1 font-bold">
                      <CheckCircle2 className="w-3 h-3" /> Concluído ({accumulatedKm} km)
                    </span>
                  ) : (
                    <span className="text-amber-400 flex items-center gap-1">
                      <AlertTriangle className="w-3 h-3" /> Faltam {kmGoalSl - accumulatedKm} km
                    </span>
                  )}
                </div>

                <div className="flex items-center justify-between">
                  <span>Taxa FIA Vigente:</span>
                  <span className="text-neutral-200 font-bold">
                    US$ {effectiveFeeUsd.toLocaleString('pt-BR')}
                  </span>
                </div>
              </div>

              {/* Botão para solicitar Superlicença quando apto */}
              {visualStatus === 'APTO A SOLICITAR SUPERLICENÇA' && (
                <div className="pt-2">
                  <Button
                    size="sm"
                    onClick={() => setConfirmIssueModalOpen(true)}
                    className="w-full bg-emerald-600 hover:bg-emerald-500 text-white font-mono text-xs font-bold gap-1.5"
                  >
                    <ShieldCheck className="w-3.5 h-3.5" />
                    Solicitar Emissão de Superlicença
                  </Button>
                </div>
              )}

              {visualStatus === 'SUPERLICENÇA EMITIDA' && (
                <div className="p-2.5 rounded bg-emerald-950/20 border border-emerald-500/30 text-center text-xs font-mono text-emerald-300">
                  Superlicença Plena ativa e permanente (Q1-Q3, Sprint e Grande Prêmio).
                </div>
              )}
            </div>
          </div>

          {/* Painel de Requisitos & Impedimentos Identificados */}
          <div className="p-4 rounded-xl border border-neutral-800 bg-neutral-900/30 space-y-3">
            <h5 className="text-xs font-mono font-bold text-neutral-300 uppercase tracking-wider">
              Diagnóstico de Elegibilidade & Conformidade Financeira
            </h5>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs font-mono">
              {/* Sessões Autorizadas */}
              <div className="space-y-1.5 p-3 rounded-lg bg-black/40 border border-neutral-800">
                <span className="text-muted-foreground block text-[11px]">Sessões Liberadas:</span>
                <div className="space-y-1">
                  <div className="flex justify-between">
                    <span>Treinos Livres (TL1 / TL2):</span>
                    {eligibility?.allowedSessions.freePractice1 ? (
                      <span className="text-emerald-400 font-bold">AUTORIZADO</span>
                    ) : (
                      <span className="text-neutral-500">BLOQUEADO</span>
                    )}
                  </div>
                  <div className="flex justify-between">
                    <span>Classificação (Q1 / Q2 / Q3):</span>
                    {eligibility?.allowedSessions.qualifying ? (
                      <span className="text-emerald-400 font-bold">AUTORIZADO</span>
                    ) : (
                      <span className="text-neutral-500">BLOQUEADO</span>
                    )}
                  </div>
                  <div className="flex justify-between">
                    <span>Sprint & Grande Prêmio:</span>
                    {eligibility?.allowedSessions.grandPrix ? (
                      <span className="text-emerald-400 font-bold">AUTORIZADO</span>
                    ) : (
                      <span className="text-neutral-500">BLOQUEADO</span>
                    )}
                  </div>
                </div>
              </div>

              {/* Impedimentos Ativos */}
              <div className="space-y-1.5 p-3 rounded-lg bg-black/40 border border-neutral-800">
                <span className="text-muted-foreground block text-[11px]">
                  Impedimentos / Restrições Atuais:
                </span>
                {isSuperlicenceIssued ? (
                  <p className="text-emerald-400 text-[11px]">
                    Nenhum impedimento desportivo. Piloto possui Superlicença Plena vitalícia.
                  </p>
                ) : (
                  <div className="space-y-1 text-[11px]">
                    {accumulatedKm < kmGoalSl && (
                      <div className="text-amber-400 flex items-center gap-1.5">
                        <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                        <span>Faltam {kmGoalSl - accumulatedKm} km de pista homologados.</span>
                      </div>
                    )}
                    {(eligibility?.age ?? 0) < ageGoalSl && (
                      <div className="text-red-400 flex items-center gap-1.5">
                        <XCircle className="w-3.5 h-3.5 shrink-0" />
                        <span>Idade mínima de 17 anos ainda não atingida.</span>
                      </div>
                    )}
                    {accumulatedKm >= kmGoalSl &&
                      (eligibility?.age ?? 0) >= ageGoalSl &&
                      !hasCashForSl && (
                        <div className="text-red-400 flex items-center gap-1.5">
                          <DollarSign className="w-3.5 h-3.5 shrink-0" />
                          <span>
                            Saldo em caixa insuficiente para a taxa regulamentar de US${' '}
                            {effectiveFeeUsd.toLocaleString('pt-BR')}.
                          </span>
                        </div>
                      )}
                    {accumulatedKm >= kmGoalSl &&
                      (eligibility?.age ?? 0) >= ageGoalSl &&
                      hasCashForSl &&
                      !eligibility?.canRequestSuperlicenceIssuance && (
                        <div className="text-amber-400 flex items-center gap-1.5">
                          <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                          <span>
                            Dívidas financeiras ou tributárias pendentes no teto de gastos.
                          </span>
                        </div>
                      )}
                    {eligibility?.canRequestSuperlicenceIssuance && (
                      <p className="text-cyan-400 text-[11px] font-bold">
                        Todos os requisitos cumpridos! Solicite a emissão da Superlicença acima.
                      </p>
                    )}
                  </div>
                )}
              </div>
            </div>
          </div>

          {/* Seção 3: Histórico de Testes de Pista Homologados */}
          <div className="space-y-3 pt-2">
            <h4 className="text-sm font-bold text-neutral-200 uppercase tracking-wider font-mono flex items-center gap-2">
              <Calendar className="w-4 h-4 text-cyan-400" />
              Histórico de Eventos & Testes de Pista Certificados ({driverMileageEvents.length})
            </h4>

            {driverMileageEvents.length === 0 ? (
              <div className="p-6 rounded-xl border border-neutral-800 bg-neutral-900/20 text-center text-muted-foreground text-xs font-mono">
                Nenhum teste de pista homologado registrado no ledger oficial desta carreira.
              </div>
            ) : (
              <div className="rounded-xl border border-neutral-800 overflow-hidden divide-y divide-neutral-800/60 font-mono text-xs">
                {driverMileageEvents.map((ev, idx) => (
                  <div
                    key={ev.id || idx}
                    className="p-3.5 bg-neutral-950/80 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-2 hover:bg-neutral-900/40 transition-colors"
                  >
                    <div className="space-y-1">
                      <div className="flex items-center gap-2">
                        <Badge
                          variant="outline"
                          className={`text-[10px] ${
                            ev.activityType === 'TPC_TEST'
                              ? 'border-blue-500/40 text-blue-300 bg-blue-950/20'
                              : 'border-cyan-500/40 text-cyan-300'
                          }`}
                        >
                          {ev.activityType === 'TPC_TEST'
                            ? 'TPC (Carro Anterior)'
                            : ev.activityType}
                        </Badge>
                        <span className="font-bold text-white">
                          Temporada {ev.seasonYear} · {ev.eventDate}
                        </span>
                      </div>
                      <p className="text-[11px] text-muted-foreground">
                        Equipe responsável:{' '}
                        <span className="text-neutral-300 font-semibold">
                          {ev.responsibleTeamId}
                        </span>{' '}
                        · Circuito / Origem:{' '}
                        <span className="text-neutral-200">
                          {ev.evidenceSource || 'Homologação Canônica TPC'}
                        </span>
                      </p>
                    </div>

                    <div className="text-right sm:text-right">
                      <Badge className="bg-amber-500/20 text-amber-300 border border-amber-500/40 font-mono text-xs">
                        +{ev.completedKm} km
                      </Badge>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </Card>

      {/* Diálogo de Confirmação Financeira para Emissão da Superlicença */}
      <Dialog open={confirmIssueModalOpen} onOpenChange={setConfirmIssueModalOpen}>
        <DialogContent className="max-w-md bg-neutral-950 border-neutral-800 text-white">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-white">
              <ShieldCheck className="w-5 h-5 text-emerald-400" />
              Homologação de Superlicença FIA
            </DialogTitle>
            <DialogDescription className="text-xs text-muted-foreground">
              Confirme a solicitação de Superlicença permanente para{' '}
              <strong className="text-neutral-200">
                {canonicalDriver?.nome || (canonicalDriver as any)?.name || selectedDriverId}
              </strong>
              .
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-4 py-2 text-xs font-mono">
            {/* Impacto Financeiro Transparente */}
            <div className="p-4 rounded-xl border border-neutral-800 bg-neutral-900/60 space-y-2">
              <div className="flex justify-between">
                <span className="text-muted-foreground">Taxa Regulamentar FIA:</span>
                <span className="text-amber-400 font-bold">
                  US$ {effectiveFeeUsd.toLocaleString('pt-BR')}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-muted-foreground">Classificação Orçamentária:</span>
                <span className="text-neutral-300">DISCRETIONARY (Conta no Teto)</span>
              </div>
              <div className="flex justify-between">
                <span className="text-muted-foreground">Saldo Atual em Caixa:</span>
                <span className="text-neutral-300">US$ {currentCash.toLocaleString('pt-BR')}</span>
              </div>
              <div className="border-t border-neutral-800 pt-1.5 flex justify-between font-bold">
                <span className="text-neutral-200">Saldo Resultante:</span>
                <span className={resultingCash >= 0 ? 'text-emerald-400' : 'text-red-400'}>
                  US$ {resultingCash.toLocaleString('pt-BR')}
                </span>
              </div>
            </div>

            {/* Efeito Desportivo */}
            <div className="p-3 rounded-lg bg-emerald-950/20 border border-emerald-500/20 text-neutral-300 space-y-1">
              <p className="font-semibold text-emerald-300">Efeito Desportivo Imediato:</p>
              <ul className="list-disc pl-4 space-y-0.5 text-[11px] text-neutral-400">
                <li>Liberação permanente para Q1-Q3, Sprint e Grande Prêmio;</li>
                <li>Recibo oficial e idempotente vinculado ao save;</li>
                <li>Habilitação vitalícia preservada mesmo após saída da Academia.</li>
              </ul>
            </div>
          </div>

          <DialogFooter className="gap-2 sm:gap-0">
            <Button
              variant="outline"
              onClick={() => setConfirmIssueModalOpen(false)}
              disabled={isProcessingIssuance}
              className="text-xs"
            >
              Cancelar
            </Button>
            <Button
              onClick={handleExecuteSuperlicenceIssuance}
              disabled={isProcessingIssuance || resultingCash < 0}
              className="text-xs font-bold bg-emerald-600 hover:bg-emerald-500 text-white gap-1.5"
            >
              {isProcessingIssuance ? 'Processando Emissão...' : 'Confirmar e Pagar Taxa'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}
