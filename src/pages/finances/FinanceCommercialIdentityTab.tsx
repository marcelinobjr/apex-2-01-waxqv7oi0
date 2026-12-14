/* ============================================================
   Identidade Comercial — componente da quinta aba de Finanças
   (Fase A: interface somente — NÃO persiste, NÃO altera receita)
   ============================================================ */
import { useMemo, useState } from 'react'
import { fmtM } from './financesFormat'
import {
  type CarViewId,
  type CommercialIdentitySnapshot,
  type DriverViewId,
} from './commercialIdentityModel'
import {
  CarStage,
  CarViewSwitcher,
  DetailsPanel,
  DriverStage,
  SponsorAreaTable,
} from './identityParts'

type Entity = 'car' | 'driver1' | 'driver2'

interface FinanceCommercialIdentityTabProps {
  snapshot: CommercialIdentitySnapshot
  driver1Name: string
  driver2Name: string
  driver1Number: string | null
  driver2Number: string | null
}

export default function FinanceCommercialIdentityTab({
  snapshot,
  driver1Name = 'Piloto 1',
  driver2Name = 'Piloto 2',
  driver1Number = null,
  driver2Number = null,
}: FinanceCommercialIdentityTabProps) {
  const [entity, setEntity] = useState<Entity>('car')
  const [carView, setCarView] = useState<CarViewId>('side-right')
  const [selected, setSelected] = useState<string | null>(null)
  // "Capacete (ampliado)": vista do piloto ampliada em destaque. A resolução
  // por vista da prancha (640×720) não permite ampliar o capacete com
  // qualidade — limitação registrada; Fase B trará imagens dedicadas.
  const [helmetView, setHelmetView] = useState<DriverViewId | null>(null)

  const driverName = entity === 'driver1' ? driver1Name : driver2Name
  const driverNumber = entity === 'driver1' ? driver1Number : driver2Number

  const rows = useMemo(() => {
    if (entity === 'car') return snapshot.carAreas
    return entity === 'driver1' ? snapshot.driver1Areas : snapshot.driver2Areas
  }, [entity, snapshot])

  const selectedRow = useMemo(() => rows.find((r) => r.id === selected) ?? null, [rows, selected])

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
            setHelmetView(null)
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

      <div className="apx2ci-layout">
        {/* Coluna 2: palco com imagem e pontos */}
        <div className="apx2ci-col apx2ci-col--stage">
          {entity === 'car' ? (
            <>
              <CarViewSwitcher value={carView} onChange={setCarView} />
              <CarStage
                snapshot={snapshot}
                carView={carView}
                selected={selected}
                onSelect={handleSelect}
              />
            </>
          ) : (
            <DriverStage
              snapshot={snapshot}
              which={entity}
              selected={selected}
              onSelect={handleSelect}
              helmetView={helmetView}
              onHelmetViewChange={setHelmetView}
            />
          )}
        </div>

        {/* Coluna 1: patrocinadores ativos; Coluna 3: detalhes */}
        <div className="apx2ci-col">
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
                    {sponsor.years > 1 ? ` / ${sponsor.years} anos` : ''}
                  </span>
                </li>
              ))
            )}
          </ul>
        </div>

        <div className="apx2ci-col">
          <h3 className="apx2ci-panel-title">Detalhes do espaço</h3>
          {selectedRow ? (
            <DetailsPanel row={selectedRow} carView={entity === 'car' ? carView : null} />
          ) : (
            <p className="apx2ci-details-empty">
              Selecione um ponto na imagem ou uma linha na tabela para ver os detalhes.
            </p>
          )}
        </div>
      </div>

      {/* Tabela dos espaços comerciais (área inferior) */}
      <SponsorAreaTable rows={rows} selected={selected} onSelect={handleSelect} />
    </div>
  )
}
