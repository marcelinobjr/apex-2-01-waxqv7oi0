/* ============================================================
   Identidade Comercial — palcos e painéis da aba (Fase A)
   ============================================================ */
import { useEffect, useState } from 'react'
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

const CAR_VIEW_LABELS: Record<CarViewId, string> = {
  'side-right': 'Lateral direita',
  'side-left': 'Lateral esquerda',
  top: 'Superior',
  rear: 'Traseira',
}

const CAR_VIEW_ORDER: CarViewId[] = ['side-right', 'side-left', 'top', 'rear']

/* ---------- Palco do carro + miniaturas à direita ---------- */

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
  const view = CAR_VIEWS.find((v) => v.id === carView) ?? CAR_VIEWS[0]
  return (
    <div className="apx2ci-stage-row">
      <div className="apx2ci-stage-col">
        <p className="apx2ci-stage-caption" role="status" aria-live="polite">
          Vista selecionada: <strong>{view.label}</strong>
        </p>
        <CarStage snapshot={snapshot} carView={carView} selected={selected} onSelect={onSelect} />
      </div>
      <div className="apx2ci-thumb-rail" role="group" aria-label="Vistas do carro">
        {CAR_VIEW_ORDER.map((viewId) => {
          const v = CAR_VIEWS.find((item) => item.id === viewId)
          if (!v) return null
          return (
            <button
              key={viewId}
              type="button"
              className={carView === viewId ? 'apx2ci-thumb apx2ci-thumb--active' : 'apx2ci-thumb'}
              aria-pressed={carView === viewId}
              aria-label={`Alternar para vista ${v.label}`}
              onClick={() => onChangeView(viewId)}
            >
              <span
                className="apx2ci-thumb-canvas"
                style={{ aspectRatio: `${v.width} / ${v.height}` }}
              >
                <img
                  src={v.url}
                  alt=""
                  width={v.width}
                  height={v.height}
                  loading="lazy"
                  decoding="async"
                />
              </span>
              <span className="apx2ci-thumb-tag">{v.label}</span>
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
  // Proporção da PRÓPRIA imagem: reservada pelos valores do modelo e
  // corrigida com as dimensões naturais no onLoad — assim o palco mostra
  // a imagem INTEIRA (traseira completa: pneus e difusor) e os pontos em %
  // acompanham o retângulo real renderizado em qualquer redimensionamento.
  const [dims, setDims] = useState({ w: view.width, h: view.height })

  useEffect(() => {
    setDims({ w: view.width, h: view.height })
  }, [view])

  const rows = snapshot.carAreas
  const spots = rows
    .map((row, index) => {
      const pos = row.positions[carView]
      if (!pos) return null
      return { row, pos, order: index + 1 }
    })
    .filter((v) => v !== null)

  return (
    <div className="apx2ci-stage">
      {/* Moldura azul-petróleo: o JPG tem fundo branco incorporado (não
          remover via CSS — asset futuro com transparência verdadeira).
          A moldura padding 16px envolve o retângulo real da imagem; os
          pontos ficam DENTRO do retângulo, então acompanham o contain. */}
      <div className="apx2ci-stage-frame" style={{ aspectRatio: `${dims.w} / ${dims.h}` }}>
        <img
          key={view.id}
          src={view.url}
          alt={`Vista ${view.label} do carro da equipe`}
          width={view.width}
          height={view.height}
          className="apx2ci-stage-img"
          loading="eager"
          decoding="async"
          onLoad={(event) => {
            const img = event.currentTarget
            if (img.naturalWidth > 0 && img.naturalHeight > 0) {
              setDims((prev) =>
                prev.w === img.naturalWidth && prev.h === img.naturalHeight
                  ? prev
                  : { w: img.naturalWidth, h: img.naturalHeight },
              )
            }
          }}
        />
        {spots.map(({ row, pos, order }) => {
          const edge =
            pos.xPct <= 6
              ? 'apx2ci-spot--edge-left'
              : pos.xPct >= 94
                ? 'apx2ci-spot--edge-right'
                : ''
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
    </div>
  )
}

/* ---------- Palco do piloto (4 vistas simultâneas da prancha) ---------- */

/* A ordem do marcador = posição da área na lista (id estável preservado). */
export function areaOrder(rows: SponsorAreaRow[], id: string): number | null {
  const index = rows.findIndex((r) => r.id === id)
  return index >= 0 ? index + 1 : null
}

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
    </div>
  )
}

/* ---------- Painel de detalhes ---------- */

export function DetailsPanel({
  row,
  carView,
  order,
}: {
  row: SponsorAreaRow
  carView: CarViewId | null
  order: number | null
}) {
  // Carro: rótulos das vistas do carro; piloto: rótulos do macacão.
  const viewLabels: Record<string, string> = carView ? CAR_VIEW_LABELS : DRIVER_VIEW_TAGS
  const views = Object.keys(row.positions)
  const visiblePos = carView ? (row.positions[carView] ?? null) : null
  return (
    <div className="apx2ci-details">
      <div className="apx2ci-details-head">
        {order != null && (
          <span className="apx2ci-details-order" aria-hidden="true">
            {order}
          </span>
        )}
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
      <p className="apx2ci-details-desc">{views.map((v) => viewLabels[v] ?? v).join(' · ')}</p>
      {carView && !visiblePos && (
        <p className="apx2ci-view-note" role="status">
          Área não visível nesta vista. Escolha outra vista para ver o marcador.
        </p>
      )}
      <p className="apx2ci-details-section-label">Patrocinador atual</p>
      <p className="apx2ci-current-sponsor-name">
        {row.assignedSponsor ? row.assignedSponsor.name : '—'}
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
          {rows.map((row, index) => {
            const order = index + 1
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
                        ? 'apx2ci-row-cell apx2ci-row-cell--selected'
                        : 'apx2ci-row-cell'
                    }
                    aria-pressed={selected === row.id}
                    onClick={() => onSelect(row.id)}
                  >
                    {/* Mesma numeração dos marcadores do palco. */}
                    <span className="apx2ci-row-order" aria-hidden="true">
                      {order}
                    </span>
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
