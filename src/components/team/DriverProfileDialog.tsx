/**
 * APEX201-FICHA-PILOTO-01 — Ficha compartilhada do piloto.
 *
 * Ficha ÚNICA que reúne DriverDossier + DriverTechnicalCard (não cria uma
 * terceira ficha): identidade à esquerda, faixa MORAL E PERMANÊNCIA sempre
 * visível acima de 4 abas (ATRIBUTOS, MORAL, CONTRATOS, CARREIRA).
 * Fontes descritas em driverProfileData.ts. Nenhuma escrita no save.
 */

import { useEffect, useMemo, useRef, useState } from 'react'
import { X } from 'lucide-react'
import type { Driver } from '@/data/game'
import { teams } from '@/data/game'
import type { CareerRecord, CareerStateRecord } from '@/services/career'
import type { DriverContractRecord } from '@/services/driverMarketService'
import { assetsResolver } from '@/services/assetsResolver'
import { getDriverCurrentAttributes } from '@/services/driverProgressionService'
import type { DriverMorale } from '@/services/driverMoraleService'
import { cn } from '@/lib/utils'
import {
  buildDriverMorale,
  driverAgeAt,
  formatMoney,
  formatMoneyCompact,
  pickCurrentContract,
  pickFutureContracts,
  pickHistoryContracts,
  resolveDriverContracts,
  resolveDisplayOvr,
  standingsMeta,
  type RoundResultRow,
  type StandingsRow,
} from './driverProfileData'

export interface SharedDriverProfileProps {
  open: boolean
  onClose: () => void
  driver: Driver | null
  /** Catálogo puro (sem carreira): esconde contratos/carreira/moral. */
  catalogMode?: boolean
  career?: CareerRecord | null
  careerState?: CareerStateRecord | null
  contracts?: DriverContractRecord[] | null
  standings?: StandingsRow[] | null
  recentPointsByDriver?: Record<string, number> | null
  roundResults?: RoundResultRow[] | null
  /** Ações encaminhadas aos fluxos existentes (a ficha não executa nada). */
  onNegotiate?: (driver: Driver) => void
  onManageContract?: (driver: Driver) => void
  /** Comparação: pilotos candidatos sob a MESMA referência. */
  compareCandidates?: Driver[]
}

type TabKey = 'atributos' | 'moral' | 'contratos' | 'carreira'

const TABS: Array<{ key: TabKey; label: string }> = [
  { key: 'atributos', label: 'Atributos' },
  { key: 'moral', label: 'Moral' },
  { key: 'contratos', label: 'Contratos' },
  { key: 'carreira', label: 'Carreira' },
]

const ATTRIBUTE_GROUPS: Array<{ title: string; items: Array<{ key: string; label: string }> }> = [
  {
    title: 'Ritmo e velocidade',
    items: [
      { key: 'qualifyingPace', label: 'Classificação' },
      { key: 'racePace', label: 'Ritmo de corrida' },
      { key: 'consistency', label: 'Consistência' },
    ],
  },
  {
    title: 'Disputa na pista',
    items: [
      { key: 'starts', label: 'Largadas' },
      { key: 'overtaking', label: 'Ultrapassagem' },
      // DRIVER-ATTR-KEY-FIX-01 (27/12/2026): era `defense`. O tipo canônico
      // (DriverAttributes, src/data/game.ts) chama este campo de `defending`.
      // Com a chave errada, `attrs['defense']` era `undefined` e o `?? 0` da
      // renderização pintava ZERO — em todos os pilotos, para sempre.
      { key: 'defending', label: 'Defesa' },
    ],
  },
  {
    title: 'Gestão e condições',
    items: [
      { key: 'wetWeather', label: 'Pilotagem na chuva' },
      // Idem: o campo é `tyreManagement` (com Y, do inglês tyre = pneu).
      // `tireManagement` não existe no tipo e devolvia 0 também para todos.
      { key: 'tyreManagement', label: 'Gestão de pneus' },
      { key: 'adaptability', label: 'Adaptabilidade' },
    ],
  },
  {
    title: 'Mental e engenharia',
    items: [
      { key: 'technicalFeedback', label: 'Feedback técnico' },
      { key: 'pressureControl', label: 'Controle sob pressão' },
      { key: 'teamwork', label: 'Trabalho em equipe' },
    ],
  },
]

export function DriverProfileDialog(props: SharedDriverProfileProps) {
  const { open, onClose, driver } = props
  const [tab, setTab] = useState<TabKey>('atributos')
  const [showFactors, setShowFactors] = useState(false)
  const dialogRef = useRef<HTMLDivElement>(null)
  const lastActive = useRef<Element | null>(null)

  // Foco ao abrir, Esc para fechar, retorno de foco ao elemento que abriu.
  useEffect(() => {
    if (!open) return
    lastActive.current = document.activeElement
    const t = window.setTimeout(() => dialogRef.current?.focus(), 0)
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation()
        onClose()
      }
    }
    document.addEventListener('keydown', onKey)
    return () => {
      window.clearTimeout(t)
      document.removeEventListener('keydown', onKey)
      const el = lastActive.current
      if (el instanceof HTMLElement) el.focus()
    }
  }, [open, onClose])

  useEffect(() => {
    if (open) {
      setTab('atributos')
      setShowFactors(false)
    }
  }, [open, driver?.id])

  // Tranca a rolagem da página por baixo enquanto a ficha está aberta,
  // compensando a largura da barra de rolagem para não deslocar o layout.
  useEffect(() => {
    if (!open) return
    const previousOverflow = document.body.style.overflow
    const previousPaddingRight = document.body.style.paddingRight
    const scrollbar = window.innerWidth - document.documentElement.clientWidth
    document.body.style.overflow = 'hidden'
    if (scrollbar > 0) document.body.style.paddingRight = `${scrollbar}px`
    return () => {
      document.body.style.overflow = previousOverflow
      document.body.style.paddingRight = previousPaddingRight
    }
  }, [open])

  const data = useMemo(() => {
    if (!driver || !open) return null
    const ovrInfo = resolveDisplayOvr(driver, props.careerState)
    const attrs = getDriverCurrentAttributes(driver, props.careerState)
    const lineup = props.career
      ? // resolveDriverTeamStatus importado preguiçosamente p/ evitar ciclo pesado
        (resolveLineup(driver.id, props.career, props.contracts, props.careerState) as never)
      : null
    const lookup = resolveDriverContracts(props.contracts, driver.id)
    const mine = lookup.kind === 'ready' ? lookup.contracts : []
    const current =
      lookup.kind === 'ready' ? pickCurrentContract(mine, props.career?.current_year || 2026) : null
    const future =
      lookup.kind === 'ready' ? pickFutureContracts(mine, props.career?.current_year || 2026) : []
    const history = pickHistoryContracts(mine, current, future)
    const meta = standingsMeta(props.standings)
    const morale: DriverMorale | null = props.career
      ? buildDriverMorale({
          driver,
          seasonYear: props.career.current_year || props.career.initial_year || 2026,
          career: props.career,
          careerState: props.careerState,
          contracts: props.contracts,
          standings: props.standings,
          recentPointsByDriver: props.recentPointsByDriver,
          lineup: lineup ?? freeAgentLineup(driver.id),
        }).morale
      : null
    return { ovrInfo, attrs, mine, current, future, history, meta, morale, lineup }
  }, [
    open,
    driver,
    props.career,
    props.careerState,
    props.contracts,
    props.standings,
    props.recentPointsByDriver,
  ])

  if (!open || !driver || !data) return null

  const seasonYear = props.career?.current_year || props.career?.initial_year || 2026
  const team = data.lineup?.currentTeamId
    ? teams.find((t) => t.id === data.lineup?.currentTeamId)
    : undefined
  const portrait = assetsResolver.driver(driver.id, driver.imagem)
  const emblem = team ? assetsResolver.teamEmblem(team.id) : null
  const age = driverAgeAt(driver.dataNascimento, seasonYear)
  const pos = data.meta.positionOf.get(driver.id)
  const pts = data.meta.pointsOf.get(driver.id)
  const hasChampionship = data.meta.hasOfficial

  return (
    <div
      className="apxfp-overlay"
      role="dialog"
      aria-modal="true"
      aria-label={`Ficha do piloto ${driver.nome}`}
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose()
      }}
    >
      <div className="apxfp-sheet" ref={dialogRef} tabIndex={-1}>
        <header className="apxfp-header">
          <div>
            <p className="apxfp-eyebrow">APEX 2.01 · PILOTOS E CONTRATOS</p>
            <h2 className="apxfp-title">Ficha do piloto</h2>
            <p className="apxfp-subtitle">Características, moral e trajetória na sua carreira.</p>
          </div>
          <button type="button" className="apxfp-close" onClick={onClose} aria-label="Fechar ficha">
            <X size={18} aria-hidden="true" />
          </button>
        </header>

        <div className="apxfp-body">
          {/* ---------- IDENTIDADE (esquerda / topo no celular) ---------- */}
          <aside className="apxfp-identity">
            <div className="apxfp-portrait-box">
              <img
                src={portrait}
                alt={`Retrato de ${driver.nome}`}
                className="apxfp-portrait"
                width={224}
                height={260}
                loading="lazy"
              />
              {driver.numeroPreferido ? (
                <span className="apxfp-number" aria-hidden="true">
                  {driver.numeroPreferido}
                </span>
              ) : null}
            </div>
            <div className="apxfp-id-block">
              <h3 className="apxfp-name">{driver.nome}</h3>
              <p className="apxfp-meta">
                {driver.pais ? `${driver.pais}` : 'Nacionalidade não registrada'}
                {driver.sigla ? ` · ${driver.sigla}` : ''}
              </p>
              <p className="apxfp-meta">
                {age != null ? `${age} anos` : 'Idade não registrada'}
                {driver.dataNascimento ? ` · ${formatDateBR(driver.dataNascimento)}` : ''}
              </p>
              <span
                className="apxfp-role-chip"
                style={team ? { borderColor: team.corPrimaria } : undefined}
              >
                {roleLabel(data.lineup?.role)}
              </span>
            </div>

            <dl className="apxfp-facts">
              <div className="apxfp-fact">
                <dt>OVR atual</dt>
                <dd>
                  <strong className="apxfp-ovr">{data.ovrInfo.ovr}</strong>
                  <span className="apxfp-fact-note">
                    {data.ovrInfo.source === 'progression'
                      ? 'Progressão da carreira'
                      : props.career
                        ? 'Base do catálogo'
                        : 'Catálogo'}
                  </span>
                </dd>
              </div>
              <div className="apxfp-fact">
                <dt>Equipe atual</dt>
                <dd>
                  {emblem ? (
                    <img src={emblem} alt="" className="apxfp-emblem" width={22} height={22} />
                  ) : null}
                  <span>{team ? team.nome : data.lineup?.currentTeamName || 'Sem equipe'}</span>
                </dd>
              </div>
              <div className="apxfp-fact">
                <dt>Disponibilidade</dt>
                <dd className="apxfp-fit">
                  <span className="apxfp-fit-dot" aria-hidden="true" /> Apto para correr
                </dd>
                <dd className="apxfp-fact-note">Sem lesão ativa registrada</dd>
              </div>
              <div className="apxfp-fact">
                <dt>Mundial · {seasonYear}</dt>
                <dd>
                  {hasChampionship && pos ? (
                    <>
                      <strong className="apxfp-pos">{pos}º</strong>
                      <span className="apxfp-pts"> · {pts ?? 0} pts</span>
                    </>
                  ) : (
                    <span className="apxfp-fact-note">Sem classificação oficial</span>
                  )}
                </dd>
              </div>
            </dl>
          </aside>

          {/* ---------- CONTEÚDO (direita) ---------- */}
          <section className="apxfp-content" aria-label="Informações do piloto">
            {/* Faixa MORAL E PERMANÊNCIA sempre visível */}
            <div className="apxfp-morale-band">
              {data.morale ? (
                <>
                  <div className="apxfp-morale-score">
                    <strong>{data.morale.morale}</strong>
                    <span>de 100</span>
                  </div>
                  <div className="apxfp-morale-main">
                    <p className="apxfp-morale-label">MORAL E PERMANÊNCIA</p>
                    <p className="apxfp-morale-headline">{data.morale.headline}</p>
                    <div className="apxfp-morale-bar">
                      <span style={{ width: `${data.morale.morale}%` }} />
                    </div>
                    <button
                      type="button"
                      className="apxfp-link"
                      onClick={() => {
                        setTab('moral')
                        setShowFactors(true)
                      }}
                    >
                      Entender os motivos →
                    </button>
                  </div>
                </>
              ) : (
                <div className="apxfp-morale-main">
                  <p className="apxfp-morale-label">MORAL E PERMANÊNCIA</p>
                  <p className="apxfp-morale-headline apxfp-morale-headline--muted">
                    {props.career
                      ? 'Moral indisponível para este piloto no momento.'
                      : 'Moral disponível apenas dentro de uma carreira.'}
                  </p>
                </div>
              )}
            </div>

            {/* Abas */}
            <div className="apxfp-tabs" role="tablist" aria-label="Seções da ficha">
              {TABS.map((t) => (
                <button
                  key={t.key}
                  type="button"
                  role="tab"
                  aria-selected={tab === t.key}
                  className={cn('apxfp-tab', tab === t.key && 'apxfp-tab--active')}
                  onClick={() => setTab(t.key)}
                >
                  {t.label}
                </button>
              ))}
            </div>

            <div className="apxfp-panel">
              {tab === 'atributos' && (
                <AttributesTab
                  driver={driver}
                  attrs={data.attrs}
                  ovr={data.ovrInfo.ovr}
                  candidates={props.compareCandidates}
                />
              )}
              {tab === 'moral' && (
                <MoraleTab morale={data.morale} showFactors={showFactors} career={props.career} />
              )}
              {tab === 'contratos' && (
                <ContractsTab
                  driver={driver}
                  data={data}
                  seasonYear={seasonYear}
                  career={props.career}
                  onNegotiate={props.onNegotiate}
                  onManageContract={props.onManageContract}
                />
              )}
              {tab === 'carreira' && (
                <CareerTab
                  driver={driver}
                  seasonYear={seasonYear}
                  meta={data.meta}
                  roundResults={props.roundResults}
                  career={props.career}
                />
              )}
            </div>
          </section>
        </div>

        <footer className="apxfp-footer">
          <span>APEX GP MANAGER · FICHA COMPARTILHADA</span>
          <button type="button" className="apxfp-close-btn" onClick={onClose}>
            Fechar ficha
          </button>
        </footer>
      </div>
    </div>
  )
}

/* ====================== helpers locais ====================== */

// Import tardio para evitar ciclo de módulo com lineupResolver.
import { resolveDriverTeamStatus } from '@/services/lineupResolver'
function resolveLineup(
  driverId: string,
  career: CareerRecord,
  contracts?: DriverContractRecord[] | null,
  careerState?: CareerStateRecord | null,
) {
  return resolveDriverTeamStatus(driverId, career, contracts, careerState)
}
function freeAgentLineup(driverId: string) {
  return {
    driverId,
    currentTeamId: null,
    currentTeamName: 'Sem equipe',
    currentTeamCode: null,
    currentTeamColor: null,
    role: 'FREE_AGENT' as const,
    statusLabel: 'Sem equipe' as const,
    isContracted: false,
  }
}

function roleLabel(role?: string): string {
  switch (role) {
    case 'PRIMARY_1':
      return 'Titular 1'
    case 'PRIMARY_2':
      return 'Titular 2'
    case 'RESERVE':
      return 'Reserva'
    case 'ACADEMY':
      return 'Academia'
    default:
      return 'Agente livre'
  }
}

function formatDateBR(iso: string): string {
  const [y, m, d] = iso.split('-')
  return d && m && y ? `${d}/${m}/${y}` : iso
}

/* ====================== Aba ATRIBUTOS ====================== */

function AttributesTab({
  driver,
  attrs,
  ovr,
  candidates,
}: {
  driver: Driver
  attrs: ReturnType<typeof getDriverCurrentAttributes>
  ovr: number
  candidates?: Driver[]
}) {
  const [compareWith, setCompareWith] = useState<Driver | null>(null)
  const compareAttrs = compareWith ? getDriverCurrentAttributes(compareWith) : null

  return (
    <div>
      <div className="apxfp-panel-head">
        <div>
          <h4 className="apxfp-section-title">Atributos e desempenho</h4>
          <p className="apxfp-section-sub">12 competências · escala de 0 a 100</p>
        </div>
        {candidates && candidates.length > 0 && (
          <label className="apxfp-compare">
            <span>Comparar com</span>
            <select
              aria-label="Comparar com outro piloto"
              value={compareWith?.id || ''}
              onChange={(e) => {
                const v = e.target.value
                setCompareWith(candidates.find((c) => c.id === v) || null)
              }}
            >
              <option value="">—</option>
              {candidates.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.nome}
                </option>
              ))}
            </select>
          </label>
        )}
      </div>
      <div className="apxfp-attr-grid">
        {ATTRIBUTE_GROUPS.map((g) => (
          <div key={g.title} className="apxfp-attr-group">
            <h5>{g.title}</h5>
            {g.items.map((it) => {
              // DRIVER-ATTR-KEY-FIX-01 (27/12/2026): o `?? 0` escondia o defeito.
              // Quando a chave não existia no objeto (defense/tireManagement em vez
              // de defending/tyreManagement), a tela mostrava "0" como se fosse a
              // nota real do piloto — e passou por dado correto. Agora o ausente é
              // ausente: mostramos "—" e um aviso, nunca um zero inventado. Zero
              // de verdade (um atributo legitimamente zerado) continua mostrando 0.
              const bruto = (attrs as unknown as Record<string, unknown>)[it.key]
              const ausente = bruto === undefined || bruto === null
              const v = ausente ? null : Number(bruto)
              const cvBruto = compareAttrs
                ? (compareAttrs as unknown as Record<string, unknown>)[it.key]
                : null
              const cv = cvBruto === undefined || cvBruto === null ? null : Number(cvBruto)
              return (
                <div key={it.key} className="apxfp-attr">
                  <div className="apxfp-attr-line">
                    <span>{it.label}</span>
                    <strong
                      className={
                        ausente
                          ? 'apxfp-attr-missing'
                          : v !== null && v >= 85
                            ? 'apxfp-green'
                            : undefined
                      }
                      title={ausente ? 'Atributo não registrado para este piloto' : undefined}
                    >
                      {ausente ? '—' : v}
                      {cv != null ? <em className="apxfp-attr-cmp"> / {cv}</em> : null}
                    </strong>
                  </div>
                  <div className="apxfp-bar">
                    <span
                      style={{
                        width: `${ausente ? 0 : Math.max(0, Math.min(100, v ?? 0))}%`,
                      }}
                      className={ausente ? 'apxfp-bar-missing' : undefined}
                    />
                  </div>
                </div>
              )
            })}
          </div>
        ))}
      </div>
      <p className="apxfp-note">
        Personalidade:{' '}
        {String((driver as unknown as Record<string, unknown>).personalidade || 'Não registrada')}
      </p>
      <p className="apxfp-note apxfp-note--muted">
        OVR apresentado: {ovr} — mesma referência usada pela progressão da carreira.
      </p>
    </div>
  )
}

/* ====================== Aba MORAL ====================== */

function MoraleTab({
  morale,
  showFactors,
  career,
}: {
  morale: DriverMorale | null
  showFactors: boolean
  career?: CareerRecord | null
}) {
  if (!morale) {
    return (
      <p className="apxfp-empty">
        {career
          ? 'Moral indisponível: contratos ou classificação da temporada não carregados.'
          : 'Abra uma carreira para acompanhar a moral deste piloto.'}
      </p>
    )
  }
  return (
    <div>
      <h4 className="apxfp-section-title">O que está influenciando</h4>
      <p className="apxfp-section-sub">Contribuições em pontos de moral</p>
      <ul className="apxfp-factors">
        {morale.factors.map((f) => (
          <li key={f.key + f.label} className="apxfp-factor">
            <div>
              <p className="apxfp-factor-title">{f.label}</p>
              <p className="apxfp-factor-detail">{f.detail}</p>
            </div>
            <span className={f.delta >= 0 ? 'apxfp-green' : 'apxfp-red'}>
              {f.delta >= 0 ? `+${f.delta}` : `${f.delta}`}
            </span>
          </li>
        ))}
      </ul>
      {!showFactors && (
        <p className="apxfp-note apxfp-note--muted">
          Fatores resumidos — abra pelos motivos na faixa acima para ver as contribuições.
        </p>
      )}
    </div>
  )
}

/* ====================== Aba CONTRATOS ====================== */

interface ContractsData {
  mine: DriverContractRecord[]
  current: DriverContractRecord | null
  future: DriverContractRecord[]
  history: DriverContractRecord[]
}

function ContractsTab({
  driver,
  data,
  seasonYear,
  career,
  onNegotiate,
  onManageContract,
}: {
  driver: Driver
  data: ContractsData
  seasonYear: number
  career?: CareerRecord | null
  onNegotiate?: (d: Driver) => void
  onManageContract?: (d: Driver) => void
}) {
  const lookup = resolveDriverContracts(data.mine.length > 0 ? data.mine : null, driver.id)
  const hasContractData = lookup.kind !== 'unavailable'
  return (
    <div>
      <h4 className="apxfp-section-title">Contratos e vínculos</h4>
      {!hasContractData ? (
        <p className="apxfp-empty">
          Consulta de contratos indisponível — não é possível afirmar que o piloto está livre.
        </p>
      ) : (
        <>
          <p className="apxfp-block-label">Vínculo atual</p>
          {data.current ? (
            <ContractCard c={data.current} highlight />
          ) : (
            <p className="apxfp-empty">Nenhum vínculo ativo registrado nesta temporada.</p>
          )}

          <p className="apxfp-block-label">Compromisso futuro</p>
          {data.future.length > 0 ? (
            data.future.map((f) => <ContractCard key={f.id} c={f} />)
          ) : (
            <p className="apxfp-empty apxfp-empty--soft">
              Próxima temporada: sem vínculo assinado.
            </p>
          )}

          <p className="apxfp-block-label">Histórico contratual</p>
          {data.history.length > 0 ? (
            <ul className="apxfp-history">
              {data.history.map((h) => (
                <li key={h.id}>
                  <ContractCard c={h} muted />
                </li>
              ))}
            </ul>
          ) : (
            <p className="apxfp-empty apxfp-empty--soft">Sem registros anteriores.</p>
          )}

          {career && (onNegotiate || onManageContract) && (
            <div className="apxfp-actions">
              {onManageContract && data.current && (
                <button
                  type="button"
                  className="apxfp-btn"
                  onClick={() => onManageContract(driver)}
                >
                  Gerenciar contrato
                </button>
              )}
              {onNegotiate && (
                <button
                  type="button"
                  className="apxfp-btn apxfp-btn--primary"
                  onClick={() => onNegotiate(driver)}
                >
                  Negociar
                </button>
              )}
            </div>
          )}
        </>
      )}
      <p className="apxfp-note apxfp-note--muted">Temporada de referência: {seasonYear}</p>
    </div>
  )
}

function ContractCard({
  c,
  highlight,
  muted,
}: {
  c: DriverContractRecord
  highlight?: boolean
  muted?: boolean
}) {
  const rec = c as unknown as Record<string, unknown>
  const team = teams.find((t) => t.id === rec.team_id)
  const status = String(rec.contract_status || '').toUpperCase()
  return (
    <article
      className={cn(
        'apxfp-contract',
        highlight && 'apxfp-contract--current',
        muted && 'apxfp-contract--muted',
      )}
    >
      <header>
        <strong>{team ? team.nome : String(rec.team_id || 'Equipe não resolvida')}</strong>
        <span className="apxfp-status" data-status={status}>
          {statusLabelPt(status)}
        </span>
      </header>
      <p>
        {String(rec.role || 'Função não registrada')} · {Number(rec.start_season) || '?'}–
        {Number(rec.end_season) || '?'}
      </p>
      <p className="apxfp-contract-money">
        Salário anual: <strong>{formatMoney(Number(rec.salary_annual)) || 'Não registrado'}</strong>
        {formatMoneyCompact(Number(rec.salary_annual)) ? (
          <span className="apxfp-money-compact">
            {' '}
            ({formatMoneyCompact(Number(rec.salary_annual))})
          </span>
        ) : null}
      </p>
      {Number(rec.signing_bonus) > 0 ? (
        <p>Luvas: {formatMoney(Number(rec.signing_bonus))}</p>
      ) : null}
      {Number(rec.buyout_clause) > 0 ? (
        <p>Multa rescisória: {formatMoney(Number(rec.buyout_clause))}</p>
      ) : null}
      {rec.signed_at ? <p>Assinado em {formatDateBR(String(rec.signed_at).slice(0, 10))}</p> : null}
    </article>
  )
}

function statusLabelPt(status: string): string {
  switch (status) {
    case 'ACTIVE':
      return 'Em vigor'
    case 'FUTURE':
      return 'Assinado — futuro'
    case 'EXPIRED':
      return 'Encerrado'
    case 'CANCELLED':
      return 'Cancelado'
    case 'TERMINATED':
      return 'Rescindido'
    default:
      return status || 'Status não registrado'
  }
}

/* ====================== Aba CARREIRA ====================== */

function CareerTab({
  driver,
  seasonYear,
  meta,
  roundResults,
  career,
}: {
  driver: Driver
  seasonYear: number
  meta: ReturnType<typeof standingsMeta>
  roundResults?: RoundResultRow[] | null
  career?: CareerRecord | null
}) {
  const pos = meta.positionOf.get(driver.id)
  const pts = meta.pointsOf.get(driver.id)
  return (
    <div>
      <h4 className="apxfp-section-title">Temporada {seasonYear}</h4>
      {meta.hasOfficial && pos ? (
        <p className="apxfp-standings-line">
          <strong>{pos}º</strong> no campeonato · <strong>{pts ?? 0} pts</strong>
        </p>
      ) : (
        <p className="apxfp-empty">Classificação oficial ainda não definida nesta temporada.</p>
      )}

      <p className="apxfp-block-label">Resultados por prova</p>
      {roundResults && roundResults.length > 0 ? (
        <table className="apxfp-table">
          <thead>
            <tr>
              <th scope="col">Prova</th>
              <th scope="col">Tipo</th>
              <th scope="col">Pos.</th>
              <th scope="col">Pts</th>
            </tr>
          </thead>
          <tbody>
            {roundResults.map((r, i) => (
              <tr key={`${r.round}-${i}`}>
                <td>{r.label || r.circuit || `Etapa ${r.round}`}</td>
                <td>{r.kind === 'SPRINT' ? 'Sprint' : 'GP'}</td>
                <td>{r.position != null ? `${r.position}º` : '—'}</td>
                <td>{typeof r.points === 'number' ? r.points : '—'}</td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : (
        <p className="apxfp-empty apxfp-empty--soft">
          Sem resultados homologados registrados para esta temporada.
        </p>
      )}

      {career ? (
        <p className="apxfp-note apxfp-note--muted">
          Carreira iniciada em {career.initial_year || seasonYear} · equipe gerenciada:{' '}
          {teams.find((t) => t.id === career.managed_team_id)?.nome || 'não identificada'}.
        </p>
      ) : (
        <p className="apxfp-note apxfp-note--muted">Modo catálogo: sem carreira ativa.</p>
      )}
    </div>
  )
}

// Hook interno apenas para tipagem do ContractsTab (não usado em runtime).
function useProfileData() {
  return null as unknown as {
    mine: DriverContractRecord[]
    current: DriverContractRecord | null
    future: DriverContractRecord[]
    history: DriverContractRecord[]
  }
}
