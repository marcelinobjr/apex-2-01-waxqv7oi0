/* ============================================================
   Identidade Comercial — palcos e painéis da aba (Fase A)
   ============================================================ */
import {
  CAR_VIEWS,
  DRIVER_BOARD,
  DRIVER_VIEWS,
  SPONSOR_AREA_CATEGORY_LABELS,
  type CarViewId,
  type DriverViewId,
  type CommercialIdentitySnapshot,
  type SponsorAreaRow,
} from './commercialIdentityModel'

export const CATEGORY_CLASS: Record<SponsorAreaRow['category'], string> = {
  PREMIUM: 'apx2ci-cat-premium',
  PRINCIPAL: 'apx2ci-cat-principal',
  SECONDARY: 'apx2ci-cat-secondary',
  SUPPORT: 'apx2ci-cat-support',
}

const DRIVER_VIEW_TAGS: Record<DriverViewId, string> = {
  front: 'Frontal',
  'side-right': 'Lateral direita',
  'side-left': 'Lateral esquerda',
  rear: 'Costas',
}

const CAR_VIEW_ORDER: CarViewId[] = ['side-right', 'side-left', 'top', 'rear']

const VIEW_LABELS: Record<DriverViewId | CarViewId, string> = {
  front: 'Frontal',
  'side-right': 'Lateral direita',
  'side-left': 'Lateral esquerda',
  top: 'Superior',
  rear: 'Costas/traseira',
}

/* ---------- Palco do carro + miniaturas à direita (prancha) ---------- */

export function CarStageWithThumbs({
  snapshot,
  carView,
  selected,
  onSelect,
  onChangeView,
}: {
  snapshot: CommercialIdentitySnapshot
  carView: CarViewId
  selected: string | null
  onSelect: (id: string) => void
  onChangeView: (id: CarViewId) => void
}) {
  return (
    <div className="apx2ci-stage-row">
      <CarStage snapshot={snapshot} carView={carView} selected={selected} onSelect={onSelect} />
      <div className="apx2ci-thumb-rail" role="group" aria-label="Vistas do carro">
        {CAR_VIEW_ORDER.map((viewId) => {
          const view = CAR_VIEWS.find((v) => v.id === viewId)
          if (!view) return null
          return (
            <button
              key={viewId}
              type="button"
              className={carView === viewId ? 'apx2ci-thumb apx2ci-thumb--active' : 'apx2ci-thumb'}
              style={{ backgroundImage: `url("${view.url}")` }}
              aria-pressed={carView === viewId}
              aria-label={`Alternar para vista ${view.label}`}
              onClick={() => onChangeView(viewId)}
            >
              <span className="apx2ci-thumb-tag">{view.label}</span>
            </button>
          )
        })}
      </div>
    </div>
  )
}

/* ---------- Palco do carro ---------- */

export function CarStage({
  snapshot,
  carView,
  selected,
  onSelect,
}: {
  snapshot: CommercialIdentitySnapshot
  carView: CarViewId
  selected: string | null
  onSelect: (id: string) => void
}) {
  const view = CAR_VIEWS.find((v) => v.id === carView) ?? CAR_VIEWS[0]
  const rows = snapshot.carAreas
  const spots = rows
    .map((row, index) => {
      const pos = row.positions[carView]
      if (!pos) return null
      return { row, pos, order: index + 1 }
    })
    .filter((v) => v !== null)

  return (
    <div className="apx2ci-stage" style={{ aspectRatio: `${view.width} / ${view.height}` }}>
      <img
        src={view.url}
        alt={`Vista ${view.label} do carro da equipe`}
        width={view.width}
        height={view.height}
        className="apx2ci-stage-img"
        loading="eager"
        decoding="async"
      />
      {spots.map(({ row, pos, order }) => {
        const edge =
          pos.xPct <= 6 ? 'apx2ci-spot--edge-left' : pos.xPct >= 94 ? 'apx2ci-spot--edge-right' : ''
        return (
          <button
            key={row.id}
            type="button"
            className={
              selected === row.id
                ? `apx2ci-spot ${edge} apx2ci-spot--selected`
                : `apx2ci-spot ${edge}`
            }
            style={{ left: `${pos.xPct}%`, top: `${pos.yPct}%` }}
            aria-label={`${row.label} — ponto ${order}`}
            aria-pressed={selected === row.id}
            onClick={() => onSelect(row.id)}
          >
            {order}
          </button>
        )
      })}
    </div>
  )
}

/* ---------- Palco do piloto (4 vistas simultâneas da prancha) ---------- */

export function DriverStage({
  snapshot,
  which,
  selected,
  onSelect,
}: {
  snapshot: CommercialIdentitySnapshot
  which: 'driver1' | 'driver2'
  selected: string | null
  onSelect: (id: string) => void
}) {
  const rows = which === 'driver1' ? snapshot.driver1Areas : snapshot.driver2Areas
  const boardUrl = DRIVER_BOARD.url

  return (
    <div className="apx2ci-driver-stage">
      <div className="apx2ci-driver-grid">
        {DRIVER_VIEWS.map((view) => {
          const spots = rows
            .map((row, index) => {
              const pos = row.positions[view.id]
              if (!pos) return null
              return { row, pos, order: index + 1 }
            })
            .filter((v) => v !== null)
          return (
            <figure key={view.id} className="apx2ci-driver-view">
              <div className="apx2ci-driver-view-media">
                <div
                  className="apx2ci-driver-view-crop"
                  style={{
                    backgroundImage: `url("${boardUrl}")`,
                    backgroundSize: '400% 100%',
                    backgroundPosition: `${view.cropPct.x}% 0%`,
                  }}
                  role="img"
                  aria-label={`Vista ${DRIVER_VIEW_TAGS[view.id]} do macacão do piloto`}
                />
                <div className="apx2ci-driver-view-frame">
                  {spots.map(({ row, pos, order }) => (
                    <button
                      key={row.id}
                      type="button"
                      className={
                        selected === row.id ? 'apx2ci-spot apx2ci-spot--selected' : 'apx2ci-spot'
                      }
                      style={{ left: `${pos.xPct}%`, top: `${pos.yPct}%` }}
                      aria-label={`${row.label} — vista ${DRIVER_VIEW_TAGS[view.id]}`}
                      aria-pressed={selected === row.id}
                      onClick={() => onSelect(row.id)}
                    >
                      {order}
                    </button>
                  ))}
                </div>
              </div>
              <figcaption className="apx2ci-driver-view-tag">
                {DRIVER_VIEW_TAGS[view.id]}
              </figcaption>
            </figure>
          )
        })}
      </div>
      {/* Capacete ampliado: opção desabilitada com indicação discreta —
          a prancha (640×720 por vista) não permite ampliação com qualidade. */}
      <div className="apx2ci-helmet-row">
        <button type="button" className="apx2ci-helmet-btn" disabled>
          Capacete (ampliado)
        </button>
        <span className="apx2ci-unavailable-note">Visualização ampliada indisponível.</span>
      </div>
      <p className="apx2ci-draft-note">
        Associações demonstrativas — a associação definitiva de patrocinadores às áreas vem na Fase
        B, após aprovação visual.
      </p>
    </div>
  )
}

/* ---------- Painel de detalhes ---------- */

export function DetailsPanel({ row, carView }: { row: SponsorAreaRow; carView: CarViewId | null }) {
  const views = Object.keys(row.positions)
  const visiblePos = carView ? (row.positions[carView] ?? null) : null
  return (
    <div className="apx2ci-details">
      <div className="apx2ci-details-head">
        <span className="apx2ci-details-title-head">{row.label}</span>
      </div>
      <p className="apx2ci-details-desc">{row.description}</p>
      <p className="apx2ci-details-section-label">Categoria</p>
      <span className={`apx2ci-cat ${CATEGORY_CLASS[row.category]}`}>
        {SPONSOR_AREA_CATEGORY_LABELS[row.category]}
      </span>
      <p className="apx2ci-details-section-label">Superfície física única</p>
      <p className="apx2ci-details-desc">{row.surface}</p>
      <p className="apx2ci-details-section-label">Vistas em que aparece</p>
      <p className="apx2ci-details-desc">{views.map((v) => VIEW_LABELS[v] ?? v).join(' · ')}</p>
      {carView && !visiblePos && (
        <p className="apx2ci-details-desc">
          Área não visível na vista atual — troque a vista para ver o ponto.
        </p>
      )}
      <p className="apx2ci-details-section-label">Patrocinador atual</p>
      <p className="apx2ci-current-sponsor-name">
        {row.assignedSponsor ? row.assignedSponsor.name : '—'}
      </p>
      <p className="apx2ci-draft-note">
        Associação demonstrativa — a associação definitiva vem na Fase B.
      </p>
    </div>
  )
}

/* ---------- Tabela dos espaços comerciais ---------- */

export function SponsorAreaTable({
  rows,
  selected,
  onSelect,
}: {
  rows: SponsorAreaRow[]
  selected: string | null
  onSelect: (id: string) => void
}) {
  return (
    <div className="apx2ci-table-wrap">
      <table className="apx2ci-table">
        <caption className="apx2ci-table-caption">Espaços comerciais</caption>
        <thead>
          <tr>
            <th scope="col">Área</th>
            <th scope="col">Categoria</th>
            <th scope="col">Patrocinador atual</th>
            <th scope="col">Vistas</th>
            <th scope="col">Superfície</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => {
            const viewCount = Object.keys(row.positions).length
            return (
              <tr
                key={row.id}
                className={selected === row.id ? 'apx2ci-row apx2ci-row--selected' : 'apx2ci-row'}
              >
                <td>
                  <button
                    type="button"
                    className={
                      selected === row.id
                        ? 'apx2ci-row-button apx2ci-row-button--selected'
                        : 'apx2ci-row-button'
                    }
                    aria-pressed={selected === row.id}
                    onClick={() => onSelect(row.id)}
                  >
                    <span className="apx2ci-row-label">{row.label}</span>
                  </button>
                </td>
                <td>
                  <span className={`apx2ci-cat ${CATEGORY_CLASS[row.category]}`}>
                    {SPONSOR_AREA_CATEGORY_LABELS[row.category]}
                  </span>
                </td>
                <td>{row.assignedSponsor ? row.assignedSponsor.name : '—'}</td>
                <td>{viewCount}</td>
                <td>{row.surface}</td>
              </tr>
            )
          })}
        </tbody>
      </table>
    </div>
  )
}
