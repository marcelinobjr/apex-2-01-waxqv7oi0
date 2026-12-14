/* ============================================================
   Identidade Comercial — aba da página Finanças e Teto (Fase A)
   Interface somente: NÃO persiste associação, NÃO cria receita,
   NÃO grava em career_state/career_receipts/contracts_ledger.
   Patrocinadores exibidos = SOMENTE contratos ativos da carreira
   (snapshot.sponsorContracts); propostas do mercado não entram.
   ============================================================ */
import { useMemo, useState } from 'react'
import { DsCard } from '@/components/ds'
import { toCommercialRow, formatUsdCompact, formatUsdMillions } from './financesModel'
import type { FinanceSnapshot } from './financesModel'
import type { CommercialRow } from './financesModel'
import {
  CAR_VIEWS,
  CAR_SPONSOR_AREAS,
  DRIVER_VIEWS,
  DRIVER_SPONSOR_AREAS,
  SPONSOR_AREA_CATEGORY_LABELS,
  areasForView,
  type CarViewId,
  type DriverViewId,
  type SponsorAreaCategory,
  type SponsorSpotConfig,
} from './commercialIdentityModel'
import './team-commercial-identity.css'

/* ------------------------------------------------------------------
   Patrocinadores elegíveis: só contratos ativos da carreira.
   ------------------------------------------------------------------ */
interface EligibleSponsor {
  id: string
  name: string
  typeLabel: string
  perPeriodLabel: string
  annualUsd: number | null
  isMain: boolean
}

function buildEligibleSponsors(snapshot: FinanceSnapshot): EligibleSponsor[] {
  return snapshot.sponsorContracts
    .filter((c) => c.status === 'ACTIVE')
    .map((c) => {
      const row: CommercialRow = toCommercialRow(c, snapshot.seasonYear)
      return {
        id: c.id,
        name: c.sponsorName,
        typeLabel: row.typeLabel,
        perPeriodLabel: `${formatUsdCompact(row.fixedPaymentUsd)} · ${row.frequencyLabel.toLowerCase()}`,
        annualUsd: row.fixedAnnualUsd,
        isMain: c.type === 'MAIN',
      }
    })
    .sort((a, b) => Number(b.isMain) - Number(a.isMain))
}

/** Representação tipográfica do patrocinador (sem logotipos oficiais na Fase A). */
function SponsorGlyph({ name }: { name: string }) {
  const initials = name
    .split(/\s+/)
    .slice(0, 2)
    .map((w) => w.charAt(0).toUpperCase())
    .join('')
  return (
    <span className="apx2ci-sponsor-glyph" aria-hidden="true">
      {initials}
    </span>
  )
}

/* ------------------------------------------------------------------
   Estado local da associação (RASCUNHO, nunca persistido).
   ------------------------------------------------------------------ */
type DraftAssignments = Record<string, string | undefined> // areaId -> sponsor contract id

const CAR_DRAFT: DraftAssignments = {
  'car-sidepods': 'main',
  'car-engine-cover': 'secondary-quantum',
  'car-front-wing': 'secondary-chronos',
  'car-rear-wing': 'main',
}

const DRIVER_DRAFT: DraftAssignments = {
  'driver-chest': 'main',
  'driver-shoulders': 'secondary-chronos',
  'driver-sleeves': 'secondary-quantum',
}

/* ------------------------------------------------------------------
   Ponto de patrocínio (número em círculo) sobre a imagem.
   ------------------------------------------------------------------ */
interface SpotButtonProps {
  area: SponsorSpotConfig & { position: { xPct: number; yPct: number } }
  selected: boolean
  onSelect: () => void
}

function SponsorSpot({ area, selected, onSelect }: SpotButtonProps) {
  return (
    <button
      type="button"
      className={`apx2ci-spot${selected ? ' apx2ci-spot--selected' : ''}`}
      style={{ left: `${area.position.xPct}%`, top: `${area.position.yPct}%` }}
      aria-pressed={selected}
      aria-label={`Área ${area.order}: ${area.label} (${SPONSOR_AREA_CATEGORY_LABELS[area.category]})`}
      onClick={onSelect}
    >
      {area.order}
    </button>
  )
}

/* ------------------------------------------------------------------
   Tabela de áreas (linhas clicáveis selecionam a área).
   ------------------------------------------------------------------ */
interface AreasTableProps {
  caption: string
  areas: SponsorSpotConfig[]
  assignments: DraftAssignments
  selectedId: string | null
  onSelect: (id: string) => void
  sponsorNameById: Map<string, string>
}

function AreasTable({
  caption,
  areas,
  assignments,
  selectedId,
  onSelect,
  sponsorNameById,
}: AreasTableProps) {
  return (
    <div className="apx2ci-table-wrap">
      <table className="apx2ci-table">
        <caption className="apx2ci-table-caption">{caption}</caption>
        <thead>
          <tr>
            <th scope="col" className="apx2ci-th-num">
              #
            </th>
            <th scope="col">Área de exposição</th>
            <th scope="col">Categoria</th>
            <th scope="col">Patrocinador aplicado</th>
          </tr>
        </thead>
        <tbody>
          {areas.map((area) => {
            const sponsorId = assignments[area.id]
            const sponsorName = sponsorId ? sponsorNameById.get(sponsorId) : undefined
            const selected = selectedId === area.id
            return (
              <tr key={area.id} className={`apx2ci-row${selected ? ' apx2ci-row--selected' : ''}`}>
                <th scope="row" className="apx2ci-row-num">
                  <button
                    type="button"
                    className={`apx2ci-row-button${selected ? ' apx2ci-row-button--selected' : ''}`}
                    aria-pressed={selected}
                    onClick={() => onSelect(area.id)}
                  >
                    <span className="apx2ci-row-order" aria-hidden="true">
                      {area.order}
                    </span>
                    <span className="apx2ci-row-label">{area.label}</span>
                    <span className={`apx2ci-cat apx2ci-cat-${area.category.toLowerCase()}`}>
                      {SPONSOR_AREA_CATEGORY_LABELS[area.category]}
                    </span>
                    <span className="apx2ci-row-sponsor">
                      {sponsorName ? (
                        <>
                          <SponsorGlyph name={sponsorName} />
                          {sponsorName}
                        </>
                      ) : (
                        <span className="apx2ci-row-sponsor--empty">— Não atribuído</span>
                      )}
                    </span>
                  </button>
                </th>
                <td className="apx2ci-row-label-cell">{area.label}</td>
                <td>
                  <span className={`apx2ci-cat apx2ci-cat-${area.category.toLowerCase()}`}>
                    {SPONSOR_AREA_CATEGORY_LABELS[area.category]}
                  </span>
                </td>
                <td>
                  {sponsorName ? (
                    <span className="apx2ci-row-sponsor">
                      <SponsorGlyph name={sponsorName} />
                      {sponsorName}
                    </span>
                  ) : (
                    <span className="apx2ci-row-sponsor--empty">— Não atribuído</span>
                  )}
                </td>
              </tr>
            )
          })}
        </tbody>
      </table>
    </div>
  )
}

/* ------------------------------------------------------------------
   Painel de detalhes da área selecionada.
   ------------------------------------------------------------------ */
interface AreaDetailsProps {
  area: SponsorSpotConfig
  assignedSponsor: EligibleSponsor | null
  eligible: EligibleSponsor[]
  onAssign: (sponsorId: string) => void
  onRemove: () => void
}

function AreaDetails({ area, assignedSponsor, eligible, onAssign, onRemove }: AreaDetailsProps) {
  return (
    <div className="apx2ci-details">
      <div className="apx2ci-details-head">
        <span className="apx2ci-details-order" aria-hidden="true">
          {area.order}
        </span>
        <h3 className="apx2ci-details-title">{area.label}</h3>
        <span className={`apx2ci-cat apx2ci-cat-${area.category.toLowerCase()}`}>
          {SPONSOR_AREA_CATEGORY_LABELS[area.category]}
        </span>
      </div>
      <p className="apx2ci-details-desc">{area.description}</p>

      <p className="apx2ci-details-section-label">Patrocinador atual</p>
      {assignedSponsor ? (
        <div className="apx2ci-current-sponsor">
          <SponsorGlyph name={assignedSponsor.name} />
          <span className="apx2ci-current-sponsor-name">{assignedSponsor.name}</span>
          <span className="apx2ci-current-sponsor-type">{assignedSponsor.typeLabel}</span>
        </div>
      ) : (
        <p className="apx2ci-current-sponsor--empty">— Nenhum patrocinador atribuído</p>
      )}

      <p className="apx2ci-details-section-label">Patrocinadores elegíveis (contratos ativos)</p>
      {eligible.length === 0 ? (
        <p className="apx2ci-current-sponsor--empty">
          Nenhum contrato ativo elegível nesta carreira.
        </p>
      ) : (
        <ul className="apx2ci-eligible" role="list">
          {eligible.map((s) => (
            <li key={s.id} className="apx2ci-eligible-item">
              <SponsorGlyph name={s.name} />
              <span className="apx2ci-eligible-name">
                {s.name}
                <span className="apx2ci-eligible-meta">
                  {s.perPeriodLabel}
                  {s.annualUsd != null ? ` · ${formatUsdMillions(s.annualUsd)} / ano` : ''}
                </span>
              </span>
            </li>
          ))}
        </ul>
      )}

      <p className="apx2ci-draft-note" role="note">
        Fase de demonstração — nada é gravado na carreira.
      </p>

      <div className="apx2ci-actions">
        <button
          type="button"
          className="apx2ci-action"
          disabled={!assignedSponsor && eligible.length === 0}
          onClick={() => eligible[0] && onAssign(eligible[0].id)}
        >
          {assignedSponsor ? 'Trocar patrocinador' : 'Atribuir'}
        </button>
        <button
          type="button"
          className="apx2ci-action apx2ci-action--remove"
          disabled={!assignedSponsor}
          onClick={onRemove}
        >
          Remover
        </button>
      </div>
    </div>
  )
}

/* ------------------------------------------------------------------
   Seção Carro.
   ------------------------------------------------------------------ */
function CarSection({
  snapshot,
  eligible,
  sponsorNameById,
}: {
  snapshot: FinanceSnapshot
  eligible: EligibleSponsor[]
  sponsorNameById: Map<string, string>
}) {
  const [viewId, setViewId] = useState<CarViewId>('side-right')
  const [selectedAreaId, setSelectedAreaId] = useState<string | null>(null)
  const [assignments, setAssignments] = useState<DraftAssignments>(CAR_DRAFT)

  const view = CAR_VIEWS.find((v) => v.id === viewId) ?? CAR_VIEWS[0]
  const viewAreas = useMemo(() => areasForView(CAR_SPONSOR_AREAS, viewId), [viewId])
  const selectedArea = CAR_SPONSOR_AREAS.find((a) => a.id === selectedAreaId) ?? null

  return (
    <div className="apx2ci-entity">
      <div className="apx2ci-layout">
        <div className="apx2ci-col apx2ci-col--sponsors">
          <h3 className="apx2ci-panel-title">Patrocinadores da temporada</h3>
          <ul className="apx2ci-season-sponsors" role="list">
            {eligible.map((s) => (
              <li
                key={s.id}
                className={`apx2ci-season-sponsor${s.isMain ? ' apx2ci-season-sponsor--main' : ''}`}
              >
                <span className="apx2ci-season-sponsor-name">{s.name}</span>
                <span className="apx2ci-season-sponsor-meta">
                  {s.perPeriodLabel}
                  {s.annualUsd != null ? ` · Anual: ${formatUsdMillions(s.annualUsd)}` : ''}
                </span>
              </li>
            ))}
          </ul>
          <div className="apx2ci-base-income">
            <p className="apx2ci-base-income-value">
              Receita-base anual{' '}
              <strong>{formatUsdMillions(snapshot.state.sponsor_income_annual || 0)}</strong>
            </p>
            <p className="apx2ci-base-income-note">Patrocínio institucional da equipe</p>
          </div>
        </div>

        <div className="apx2ci-col apx2ci-col--stage">
          <div
            className="apx2ci-stage"
            role="img"
            aria-label={`Vista ${view.label.toLowerCase()} do carro com áreas de patrocínio`}
          >
            <img
              src={view.src}
              alt={`Carro da ${snapshot.teamName} — vista ${view.label.toLowerCase()}`}
              className="apx2ci-stage-img"
              width={1600}
              height={900}
              loading="lazy"
              decoding="async"
            />
            {viewAreas.map((area) => (
              <SponsorSpot
                key={area.id}
                area={area}
                selected={selectedAreaId === area.id}
                onSelect={() => setSelectedAreaId(area.id)}
              />
            ))}
          </div>
          <div className="apx2ci-view-switcher" role="tablist" aria-label="Vista do carro">
            {CAR_VIEWS.map((v) => (
              <button
                key={v.id}
                type="button"
                role="tab"
                aria-selected={v.id === viewId}
                className={`apx2ci-view-button${v.id === viewId ? ' apx2ci-view-button--active' : ''}`}
                onClick={() => setViewId(v.id)}
              >
                {v.label}
              </button>
            ))}
          </div>
        </div>

        <div className="apx2ci-col apx2ci-col--details">
          {selectedArea ? (
            <AreaDetails
              area={selectedArea}
              assignedSponsor={
                assignments[selectedArea.id]
                  ? (eligible.find((s) => s.id === assignments[selectedArea.id]) ?? null)
                  : null
              }
              eligible={eligible}
              onAssign={(sponsorId) =>
                setAssignments((prev) => ({ ...prev, [selectedArea.id]: sponsorId }))
              }
              onRemove={() => setAssignments((prev) => ({ ...prev, [selectedArea.id]: undefined }))}
            />
          ) : (
            <p className="apx2ci-details-empty">
              Selecione uma área no carro ou na tabela para ver os detalhes.
            </p>
          )}
        </div>
      </div>

      <AreasTable
        caption="Áreas de patrocínio do carro"
        areas={CAR_SPONSOR_AREAS}
        assignments={assignments}
        selectedId={selectedAreaId}
        onSelect={setSelectedAreaId}
        sponsorNameById={sponsorNameById}
      />
    </div>
  )
}

/* ------------------------------------------------------------------
   Seção Piloto (1 e 2) — mesma estrutura, dados por piloto.
   ------------------------------------------------------------------ */
function DriverSection({
  index,
  driverName,
  portraitUrl,
  eligible,
  sponsorNameById,
}: {
  index: 1 | 2
  driverName: string
  portraitUrl: string | null
  eligible: EligibleSponsor[]
  sponsorNameById: Map<string, string>
}) {
  const [selectedAreaId, setSelectedAreaId] = useState<string | null>(null)
  const [assignments, setAssignments] = useState<DraftAssignments>(DRIVER_DRAFT)
  const selectedArea = DRIVER_SPONSOR_AREAS.find((a) => a.id === selectedAreaId) ?? null

  return (
    <div className="apx2ci-entity">
      <div className="apx2ci-layout">
        <div className="apx2ci-col apx2ci-col--stage">
          <p className="apx2ci-driver-name">{driverName}</p>
          <div
            className="apx2ci-stage apx2ci-stage--driver"
            role="img"
            aria-label={`Macacão completo de ${driverName} com áreas de patrocínio`}
          >
            {portraitUrl ? (
              <img
                src={portraitUrl}
                alt={`Macacão completo de ${driverName}`}
                className="apx2ci-stage-img apx2ci-stage-img--driver"
                width={1600}
                height={500}
                loading="lazy"
                decoding="async"
              />
            ) : (
              <p className="apx2ci-stage-fallback">
                Vista completa do macacão ainda não disponível para este piloto.
              </p>
            )}
            {DRIVER_VIEWS.map((v, i) => (
              <span
                key={v.id}
                className="apx2ci-driver-view-tag"
                style={{ left: `${i * 25 + 12.5}%` }}
                aria-hidden="true"
              >
                {v.label}
              </span>
            ))}
          </div>
        </div>

        <div className="apx2ci-col apx2ci-col--details">
          {selectedArea ? (
            <AreaDetails
              area={selectedArea}
              assignedSponsor={
                assignments[selectedArea.id]
                  ? (eligible.find((s) => s.id === assignments[selectedArea.id]) ?? null)
                  : null
              }
              eligible={eligible}
              onAssign={(sponsorId) =>
                setAssignments((prev) => ({ ...prev, [selectedArea.id]: sponsorId }))
              }
              onRemove={() => setAssignments((prev) => ({ ...prev, [selectedArea.id]: undefined }))}
            />
          ) : (
            <p className="apx2ci-details-empty">
              Selecione uma área no macacão ou na tabela para ver os detalhes.
            </p>
          )}
        </div>
      </div>

      <AreasTable
        caption={`Áreas de patrocínio do Piloto ${index}`}
        areas={DRIVER_SPONSOR_AREAS}
        assignments={assignments}
        selectedId={selectedAreaId}
        onSelect={setSelectedAreaId}
        sponsorNameById={sponsorNameById}
      />
    </div>
  )
}

/* ------------------------------------------------------------------
   Aba raiz: sub-navegação Carro / Piloto 1 / Piloto 2.
   ------------------------------------------------------------------ */
export function FinanceCommercialIdentityTab({ snapshot }: { snapshot: FinanceSnapshot }) {
  const eligible = useMemo(() => buildEligibleSponsors(snapshot), [snapshot])
  const sponsorNameById = useMemo(() => new Map(eligible.map((s) => [s.id, s.name])), [eligible])
  const [entity, setEntity] = useState<'car' | 'driver1' | 'driver2'>('car')
  const [helmetView, setHelmetView] = useState(false)

  const driver1Name = snapshot.driver1Name || 'Piloto 1'
  const driver2Name = snapshot.driver2Name || 'Piloto 2'

  const entities = [
    { id: 'car' as const, label: 'Carro' },
    { id: 'driver1' as const, label: driver1Name },
    { id: 'driver2' as const, label: driver2Name },
  ]

  return (
    <section className="apx2ci-root" aria-label="Identidade Comercial">
      <div className="apx2ci-entity-switcher" role="tablist" aria-label="Entidade patrocinada">
        {entities.map((e) => (
          <button
            key={e.id}
            type="button"
            role="tab"
            aria-selected={entity === e.id}
            className={`apx2ci-entity-button${entity === e.id ? ' apx2ci-entity-button--active' : ''}`}
            onClick={() => setEntity(e.id)}
          >
            {e.label}
          </button>
        ))}
      </div>

      {entity === 'car' && (
        <CarSection snapshot={snapshot} eligible={eligible} sponsorNameById={sponsorNameById} />
      )}
      {entity === 'driver1' && (
        <DriverSection
          index={1}
          driverName={driver1Name}
          portraitUrl={null}
          eligible={eligible}
          sponsorNameById={sponsorNameById}
        />
      )}
      {entity === 'driver2' && (
        <DriverSection
          index={2}
          driverName={driver2Name}
          portraitUrl={null}
          eligible={eligible}
          sponsorNameById={sponsorNameById}
        />
      )}
    </section>
  )
}
