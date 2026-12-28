/* ============================================================
   Identidade Comercial — componente da quinta aba de Finanças

   Organização (pranchas aprovadas):
   - MAPA DE LUGARES no topo (SPONSOR-MAP-01): 25 lugares com estado
     visível — ocupado / com oferta / vago — e a ação de cada um.
     É a resposta para "onde tem e onde não tem patrocínio".
   - Coluna esquerda ~25%: patrocinadores ativos da temporada
     (principal vs secundários, valores, periodicidade) e a
     receita-base anual identificada separadamente.
   - Área principal ~75%: seletor Carro / Piloto 1 / Piloto 2 +
     palco com imagens grandes e pontos comerciais.
   - Região inferior: tabela de áreas + detalhes do espaço.
   ============================================================ */
import { useMemo, useState } from 'react'
import { toast } from 'sonner'
import { fmtM, fmtSmart, paymentFrequencyLabel } from './financesFormat'
import { type CarViewId, type CommercialIdentitySnapshot } from './commercialIdentityModel'
import {
  CarStageWithThumbs,
  DetailsPanel,
  DriverStage,
  SponsorAreaTable,
  areaOrder,
} from './identityParts'
import { SponsorSlotMap } from './SponsorSlotMap'
import {
  requestOfferForSlot,
  terminateSponsorContract,
  acceptSponsorProposal,
  getOrInitializeSponsorProposals,
} from '@/services/sponsorNegotiationService'
import type { SponsorProposal } from '@/services/sponsorNegotiationService'
import type { SponsorContract } from '@/services/sponsorRevenueService'
import type { SponsorSlot } from '@/config/sponsorSlotsConfig'
import type { CareerRecord, CareerStateRecord } from '@/services/career'
import './sponsor-slot-map.css'

type Entity = 'car' | 'driver1' | 'driver2'

interface ActiveSponsorContractInfo {
  id: string
  sponsorName: string
  type: 'MAIN' | 'SECONDARY'
  fixedPaymentUsd: number
  paymentFrequency: string
}

interface FinanceCommercialIdentityTabProps {
  snapshot: CommercialIdentitySnapshot
  driver1Name: string
  driver2Name: string
  driver1Number: string | null
  driver2Number: string | null
  /** Receita-base anual do estado da carreira (não recalculada aqui). */
  baseIncomeAnnual: number
  /** Contratos ativos que alimentaram o snapshot (para periodicidade). */
  activeContracts: ActiveSponsorContractInfo[]
  /* ---- SPONSOR-MAP-01: para o mapa de lugares poder agir ---- */
  career?: CareerRecord
  careerState?: CareerStateRecord
  contracts?: SponsorContract[]
  proposals?: SponsorProposal[]
  seasonYear?: number
  currentRound?: number
  onStateUpdated?: (state: CareerStateRecord) => void
  onAcceptProposal?: (proposal: SponsorProposal) => Promise<void> | void
}

export default function FinanceCommercialIdentityTab({
  snapshot,
  driver1Name = 'Piloto 1',
  driver2Name = 'Piloto 2',
  driver1Number = null,
  driver2Number = null,
  baseIncomeAnnual,
  activeContracts,
  career,
  careerState,
  contracts = [],
  proposals = [],
  seasonYear,
  currentRound = 1,
  onStateUpdated,
  onAcceptProposal,
}: FinanceCommercialIdentityTabProps) {
  const [entity, setEntity] = useState<Entity>('car')
  const [carView, setCarView] = useState<CarViewId>('side-right')
  const [selected, setSelected] = useState<string | null>(null)
  const [ocupado, setOcupado] = useState(false)

  const driverName = entity === 'driver1' ? driver1Name : driver2Name
  const driverNumber = entity === 'driver1' ? driver1Number : driver2Number

  const rows = useMemo(() => {
    if (entity === 'car') return snapshot.carAreas
    return entity === 'driver1' ? snapshot.driver1Areas : snapshot.driver2Areas
  }, [entity, snapshot])

  const selectedRow = useMemo(() => rows.find((r) => r.id === selected) ?? null, [rows, selected])

  const frequencyBySponsorId = useMemo(() => {
    const map = new Map<string, string>()
    for (const c of activeContracts) map.set(c.id, paymentFrequencyLabel(c.paymentFrequency))
    return map
  }, [activeContracts])

  const handleSelect = (id: string) => {
    setSelected((prev) => (prev === id ? null : id))
  }

  /* ---------------- Ações do mapa de lugares ---------------- */

  const handleRequestOffer = async (slot: SponsorSlot) => {
    if (!careerState || !career || !onStateUpdated) {
      toast.error('Não foi possível abrir oferta agora. Recarregue a página.')
      return
    }
    setOcupado(true)
    try {
      const res = await requestOfferForSlot({
        careerState,
        teamId: career.managed_team_id,
        slotId: slot.id,
        currentYear: seasonYear || career.current_year || 2026,
        currentRound,
        slot,
      })
      if (res.proposal) {
        onStateUpdated(res.updatedState)
        toast.success(res.message)
      } else {
        toast.info(res.message)
      }
    } catch (err: any) {
      toast.error(err?.message || 'Falha ao buscar oferta.')
    } finally {
      setOcupado(false)
    }
  }

  // SPONSOR-MAP-07 — ACEITAR NA PRÓPRIA TELA.
  //
  // MEDIDO: `onAcceptProposal` era opcional e a página não passava nada, então o
  // botão "Aceitar" do mapa não fazia absolutamente nada — sem toast, sem erro,
  // sem contrato. Aqui a ação é local: assina pelo serviço (que grava no banco) e
  // recarrega as ofertas para o mapa refletir o lugar ocupado e o próximo livre.
  const handleAcceptProposal = async (proposal: SponsorProposal) => {
    if (!careerState || !career || !onStateUpdated) {
      toast.error('Não foi possível assinar agora. Recarregue a página.')
      return
    }
    setOcupado(true)
    try {
      const res = await acceptSponsorProposal({
        career,
        careerState,
        proposalId: proposal.id,
      })
      const recomposto = await getOrInitializeSponsorProposals({
        careerState: res.updatedState,
        teamId: career.managed_team_id,
        currentYear: seasonYear || career.current_year || 2026,
        currentRound,
      })
      onStateUpdated(recomposto.updatedState)
      toast.success(res.message)
    } catch (err: any) {
      toast.error(err?.message || 'Falha ao assinar o contrato.')
    } finally {
      setOcupado(false)
    }
  }

  const handleTerminate = async (contract: SponsorContract) => {
    if (!careerState || !career || !onStateUpdated) {
      toast.error('Não foi possível encerrar o contrato agora.')
      return
    }
    setOcupado(true)
    try {
      const res = await terminateSponsorContract({
        career,
        careerState,
        contractId: contract.id,
      })
      onStateUpdated(res.updatedState)
      toast.success(res.message)
    } catch (err: any) {
      toast.error(err?.message || 'Falha ao encerrar o contrato.')
    } finally {
      setOcupado(false)
    }
  }

  return (
    <div className="apx2ci-root">
      {/* SPONSOR-MAP-01 — ONDE TEM E ONDE NÃO TEM, numa vista só */}
      {career && careerState && (
        <SponsorSlotMap
          contracts={contracts}
          proposals={proposals}
          teamId={career.managed_team_id}
          seasonYear={seasonYear || career.current_year || 2026}
          onAccept={(p) => void handleAcceptProposal(p)}
          onTerminate={handleTerminate}
          onRequestOffer={handleRequestOffer}
          submitting={ocupado}
        />
      )}

      {/* Seletor de entidade: Carro / Piloto 1 / Piloto 2 */}
      <div
        className="apx2ci-entity-switcher"
        role="tablist"
        aria-label="Entidade de identidade comercial"
      >
        <button
          type="button"
          role="tab"
          aria-selected={entity === 'car'}
          className={
            entity === 'car'
              ? 'apx2ci-entity-button apx2ci-entity-button--active'
              : 'apx2ci-entity-button'
          }
          onClick={() => {
            setEntity('car')
            setSelected(null)
          }}
        >
          Carro
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={entity === 'driver1'}
          className={
            entity === 'driver1'
              ? 'apx2ci-entity-button apx2ci-entity-button--active'
              : 'apx2ci-entity-button'
          }
          onClick={() => {
            setEntity('driver1')
            setSelected(null)
          }}
        >
          {driver1Name || 'Piloto 1'}
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={entity === 'driver2'}
          className={
            entity === 'driver2'
              ? 'apx2ci-entity-button apx2ci-entity-button--active'
              : 'apx2ci-entity-button'
          }
          onClick={() => {
            setEntity('driver2')
            setSelected(null)
          }}
        >
          {driver2Name || 'Piloto 2'}
        </button>
      </div>

      {entity !== 'car' && (
        <p className="apx2ci-driver-name">
          {driverName || 'Piloto'}
          {driverNumber ? ` · #${driverNumber}` : ''}
        </p>
      )}

      {/* Layout da prancha: patrocinadores 25% (esquerda) | palco 75% */}
      <div className="apx2ci-layout">
        <aside className="apx2ci-col apx2ci-col--sponsors" aria-label="Patrocinadores da temporada">
          <h3 className="apx2ci-panel-title">Patrocinadores da temporada</h3>
          <ul className="apx2ci-season-sponsors">
            {snapshot.sponsors.length === 0 ? (
              <li className="apx2ci-season-sponsor">
                <span className="apx2ci-season-sponsor-meta">
                  Nenhum contrato comercial ativo na carreira.
                </span>
              </li>
            ) : (
              snapshot.sponsors.map((sponsor) => (
                <li
                  key={sponsor.id}
                  className={
                    sponsor.kind === 'main' || sponsor.kind === 'title'
                      ? 'apx2ci-season-sponsor apx2ci-season-sponsor--main'
                      : 'apx2ci-season-sponsor'
                  }
                >
                  <span className="apx2ci-season-sponsor-name">{sponsor.name}</span>
                  <span className="apx2ci-season-sponsor-meta">
                    {sponsor.kind === 'title'
                      ? 'Titular'
                      : sponsor.kind === 'main'
                        ? 'Principal'
                        : 'Secundário'}
                    {' · '}
                    {fmtM(sponsor.annualValue)}
                  </span>
                  <span className="apx2ci-season-sponsor-meta">
                    {frequencyBySponsorId.get(sponsor.id) ?? 'Não informado'}
                  </span>
                </li>
              ))
            )}
          </ul>

          <div className="apx2ci-base-income">
            <p className="apx2ci-base-income-label">Receita-base anual</p>
            <p className="apx2ci-base-income-value">
              <strong>{fmtSmart(baseIncomeAnnual)}</strong>
            </p>
          </div>
        </aside>

        <div className="apx2ci-col apx2ci-col--stage">
          {entity === 'car' ? (
            <CarStageWithThumbs
              snapshot={snapshot}
              carView={carView}
              selected={selected}
              onSelect={handleSelect}
              onChangeView={setCarView}
            />
          ) : (
            <DriverStage
              snapshot={snapshot}
              which={entity}
              selected={selected}
              onSelect={handleSelect}
            />
          )}
        </div>
      </div>

      {/* Região inferior: tabela (65%) à esquerda + detalhes (35%) à direita */}
      <div className="apx2ci-bottom">
        <div className="apx2ci-col apx2ci-table-col">
          <SponsorAreaTable rows={rows} selected={selected} onSelect={handleSelect} />
        </div>
        <div className="apx2ci-col apx2ci-details-col">
          <h3 className="apx2ci-panel-title">Detalhes do espaço</h3>
          {selectedRow ? (
            <DetailsPanel
              row={selectedRow}
              carView={entity === 'car' ? carView : null}
              order={areaOrder(rows, selectedRow.id)}
            />
          ) : (
            <p className="apx2ci-details-empty">
              Selecione um ponto na imagem ou uma linha na tabela para ver os detalhes.
            </p>
          )}
        </div>
      </div>
    </div>
  )
}
