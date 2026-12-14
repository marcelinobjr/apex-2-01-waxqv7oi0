/* ============================================================
   Identidade Comercial — componente da quinta aba de Finanças
   (Fase A: interface somente — NÃO persiste, NÃO altera receita)

   Organização (pranchas aprovadas):
   - Coluna esquerda ~25%: patrocinadores ativos da temporada
     (principal vs secundários, valores, periodicidade) e a
     receita-base anual identificada separadamente.
   - Área principal ~75%: seletor Carro / Piloto 1 / Piloto 2 +
     palco com imagens grandes e pontos comerciais.
   - Região inferior: tabela de áreas + detalhes do espaço.
   ============================================================ */
import { useMemo, useState } from 'react'
import { fmtM, fmtSmart, paymentFrequencyLabel } from './financesFormat'
import { type CarViewId, type CommercialIdentitySnapshot } from './commercialIdentityModel'
import {
  CarStageWithThumbs,
  DetailsPanel,
  DriverStage,
  SponsorAreaTable,
  areaOrder,
} from './identityParts'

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
}

export default function FinanceCommercialIdentityTab({
  snapshot,
  driver1Name = 'Piloto 1',
  driver2Name = 'Piloto 2',
  driver1Number = null,
  driver2Number = null,
  baseIncomeAnnual,
  activeContracts,
}: FinanceCommercialIdentityTabProps) {
  const [entity, setEntity] = useState<Entity>('car')
  const [carView, setCarView] = useState<CarViewId>('side-right')
  const [selected, setSelected] = useState<string | null>(null)

  const driverName = entity === 'driver1' ? driver1Name : driver2Name
  const driverNumber = entity === 'driver1' ? driver1Number : driver2Number

  const rows = useMemo(() => {
    if (entity === 'car') return snapshot.carAreas
    return entity === 'driver1' ? snapshot.driver1Areas : snapshot.driver2Areas
  }, [entity, snapshot])

  const selectedRow = useMemo(() => rows.find((r) => r.id === selected) ?? null, [rows, selected])

  // Periodicidade por contrato (fonte: contrato ativo do ledger).
  const frequencyBySponsorId = useMemo(() => {
    const map = new Map<string, string>()
    for (const c of activeContracts) map.set(c.id, paymentFrequencyLabel(c.paymentFrequency))
    return map
  }, [activeContracts])

  const handleSelect = (id: string) => {
    setSelected((prev) => (prev === id ? null : id))
  }

  return (
    <div className="apx2ci-root">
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
        {/* Coluna esquerda ~25%: patrocinadores ativos da temporada */}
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

          {/* Receita-base anual identificada separadamente dos contratos */}
          <div className="apx2ci-base-income">
            <p className="apx2ci-base-income-label">Receita-base anual</p>
            <p className="apx2ci-base-income-value">
              <strong>{fmtSmart(baseIncomeAnnual)}</strong>
            </p>
          </div>
        </aside>

        {/* Área principal ~75%: palco com imagem e pontos */}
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
