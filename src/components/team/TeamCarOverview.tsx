import { AlertTriangle, ArrowRight, Boxes, CheckCircle2, Gauge, Package } from 'lucide-react'
import type { CarComponentRecord } from '@/services/teamManagement'
import { canonicalFamilyByType, canonicalFamilyOrder } from '@/services/componentFamilyNames'
import { buildAssetUrl } from '@/services/assetsResolver'

/**
 * Visão Geral de Carro & Engenharia — F1A-VIS-04A (PREENCHIMENTO).
 *
 * Estrutura visual aprovada pelo proprietário (F1A-VIS-03, v0.0.295) é
 * preservada: fileira de 4 indicadores e três cards operacionais lado a lado.
 * Esta rodada apenas PREENCHE os painéis com os dados reais que antes
 * apareciam num painel separado de integridade abaixo dos cards:
 *
 *  - Card Unidade de Potência: imagem técnica ~50% menor (moldura 4:3
 *    preservada) e dados compactos reais (fornecedor, PU #X · Carro #Y,
 *    integridade, quilometragem, unidades utilizadas e no banco).
 *  - Card Chassi & Transmissão: as oito barras de integridade por família
 *    VIVEM DENTRO do card (mesma implementação .apx2car-bar-*); o painel
 *    separado de integridade abaixo dos cards foi eliminado — toda a
 *    informação foi preservada nos cards. As reservas por família migraram
 *    para o card de Estoque & Fabricação.
 *  - Card Estoque & Fabricação: reservas reais das oito famílias canônicas
 *    com total em destaque; total = soma das linhas (mesmo escopo).
 *
 * Diferenças conscientes mantidas da F1A-VIS-03: os props `driverInfo` e
 * `nextGp` permanecem aceitos (a página continua repassando-os), porém não
 * são renderizados — a sidebar da página já exibe essas informações.
 *
 * Preservado de F1A-VIS-02-R1: null = indisponível (nunca 0) em integridade,
 * reservas e estoque; zero só é exibido onde é contagem real.
 */

export interface OverviewIndicator {
  label: string
  value: string
  extra?: string
  tone?: 'cyan' | 'green' | 'amber' | 'red' | 'neutral'
}

export interface OverviewPuData {
  /** Ex.: "PU #1 · Carro #2". */
  identification: string | null
  supplier: string | null
  conditionPct: number | null
  mileageKm: number | null
  usedCount: number | null
  usedTotal: number | null
  benchCount: number | null
  benchTotal: number | null
}

export interface OverviewStockData {
  /** Reservas físicas somadas das famílias de chassi. */
  chassisSpares: number | null
  /** Unidades prontas em banco originadas da Engenharia V2. */
  v2ReadyCount: number | null
  /** Verdadeiro quando o resumo não pôde ser calculado com os dados atuais. */
  unavailable: boolean
}

export interface OverviewPendingItem {
  title: string
  detail: string
  tone: 'amber' | 'red' | 'cyan' | 'green'
}

interface TeamCarOverviewProps {
  indicators: OverviewIndicator[]
  /** Integridade da unidade instalada por família (0–100) — null = indisponível. */
  conditionByType: Partial<Record<CarComponentRecord['component_type'], number | null>>
  /** Instalada por família — false = a família está sem unidade no carro. */
  installedByType: Partial<Record<CarComponentRecord['component_type'], boolean>>
  /** Reservas por família — null quando a evidência física não foi carregada. */
  spareCountByType: Partial<Record<CarComponentRecord['component_type'], number | null>>
  pu: OverviewPuData
  stock: OverviewStockData
  pendingItems: OverviewPendingItem[]
  /** Falso quando a consulta de pendências ainda não pôde ser concluída. */
  pendingComplete: boolean
  /** Aceito, porém não renderizado: a sidebar já exibe o cockpit. */
  driverInfo: { label: string; name: string; ovr: number | null } | null
  /** Aceito, porém não renderizado: a sidebar já exibe o próximo GP. */
  nextGp: { name: string; circuit: string; stage: string } | null
  onManage: (type: CarComponentRecord['component_type']) => void
  onOpenChassis: () => void
  onOpenPu: () => void
  onOpenStock: () => void
}

const UNKNOWN = 'Indisponível'

/** Arte técnica canônica do motor (repo oficial de assets, estruturas/). */
const MOTOR_TECH_IMAGE = buildAssetUrl('estruturas/Motor.jpg')

function formatPct(value: number | null | undefined): string {
  return value === null || value === undefined ? UNKNOWN : `${Math.round(value)}%`
}

function formatKm(value: number | null | undefined): string {
  return value === null || value === undefined
    ? UNKNOWN
    : `${Math.round(value).toLocaleString('pt-BR')} km`
}

/** Régua canônica do APEX: verde ≥70, âmbar 40–69, vermelho <40. */
function conditionTone(condition: number): 'green' | 'amber' | 'red' {
  if (condition >= 70) return 'green'
  if (condition >= 40) return 'amber'
  return 'red'
}

export function TeamCarOverview({
  indicators,
  conditionByType,
  installedByType,
  spareCountByType,
  pu,
  stock,
  pendingItems,
  pendingComplete,
  onManage,
  onOpenChassis,
  onOpenPu,
  onOpenStock,
}: TeamCarOverviewProps) {
  const families = canonicalFamilyOrder().map((type) => {
    const raw = conditionByType[type]
    const hasEvidence = typeof raw === 'number' && Number.isFinite(raw)
    return {
      type,
      name: canonicalFamilyByType(type),
      condition: hasEvidence ? Math.max(0, Math.min(100, raw)) : null,
      installed: installedByType[type] ?? false,
      spareCount: spareCountByType[type] ?? null,
    }
  })

  const puCondition = pu.conditionPct === null ? null : Math.max(0, Math.min(100, pu.conditionPct))
  const puTone = puCondition === null ? 'neutral' : conditionTone(puCondition)
  const stockAvailable =
    stock.chassisSpares !== null && stock.v2ReadyCount !== null && !stock.unavailable

  return (
    <div className="apx2car-vg">
      {/* ── FILEIRA DE 4 INDICADORES (layout restaurado) ──────────────────── */}
      <dl className="apx2car-indicators">
        {indicators.map((ind) => (
          <div key={ind.label} className="apx2car-indicator">
            <dt>{ind.label}</dt>
            <dd>
              <span
                className={`apx2car-indicator-value${
                  ind.tone && ind.tone !== 'neutral' ? ` apx2car-value-${ind.tone}` : ''
                }`}
              >
                {ind.value}
              </span>
              {ind.extra ? <span className="apx2car-indicator-extra">{ind.extra}</span> : null}
            </dd>
          </div>
        ))}
      </dl>

      {/* ── PAINÉIS OPERACIONAIS HORIZONTAIS ────────────────────────────────
          Unidade de Potência (com a arte técnica compacta), Chassi &
          Transmissão e Estoque & Fabricação — na mesma fileira, como antes. */}
      <div className="apx2car-overview-cards">
        {/* Card da unidade de potência — volta a exibir a imagem técnica. */}
        <button type="button" className="apx2car-panel apx2car-overview-card" onClick={onOpenPu}>
          <span className="apx2car-card-kicker">Unidade de potência</span>
          <span className="apx2car-vg-pu-head">
            <span className="apx2car-vg-pu-badge">{pu.supplier ?? UNKNOWN}</span>
            {pu.identification ? (
              <span className="apx2car-vg-pu-serial">{pu.identification}</span>
            ) : null}
          </span>
          <span className="apx2car-card-art apx2car-card-art-compact">
            <img
              src={MOTOR_TECH_IMAGE}
              alt="Imagem técnica da unidade de potência"
              loading="lazy"
              onError={(e) => {
                e.currentTarget.style.display = 'none'
              }}
            />
          </span>
          <span className="apx2car-card-title">Unidades de potência</span>
          <dl className="apx2car-vg-pu-data">
            <div className="apx2car-vg-pu-row">
              <dt>Fornecedor</dt>
              <dd>{pu.supplier ?? UNKNOWN}</dd>
            </div>
            <div className="apx2car-vg-pu-row">
              <dt>Identificação</dt>
              <dd>{pu.identification ?? UNKNOWN}</dd>
            </div>
            <div className="apx2car-vg-pu-row">
              <dt>Integridade</dt>
              <dd>
                {pu.identification ? formatPct(puCondition) : UNKNOWN}
                {puCondition !== null ? (
                  <span
                    className={`apx2car-mini-track${
                      puTone === 'amber' ? ' apx2car-amber' : puTone === 'red' ? ' apx2car-red' : ''
                    }`}
                    aria-hidden="true"
                  >
                    <span style={{ width: `${puCondition}%` }} />
                  </span>
                ) : null}
              </dd>
            </div>
            <div className="apx2car-vg-pu-row">
              <dt>Quilometragem</dt>
              <dd>{pu.identification ? formatKm(pu.mileageKm) : UNKNOWN}</dd>
            </div>
            <div className="apx2car-vg-pu-row">
              <dt>Unidades utilizadas</dt>
              <dd>
                {pu.usedCount !== null && pu.usedTotal !== null
                  ? `${pu.usedCount} de ${pu.usedTotal}`
                  : UNKNOWN}
              </dd>
            </div>
            <div className="apx2car-vg-pu-row">
              <dt>Unidades no banco</dt>
              <dd>
                {pu.benchCount !== null && pu.benchTotal !== null
                  ? `${pu.benchCount} de ${pu.benchTotal}`
                  : UNKNOWN}
              </dd>
            </div>
          </dl>
          <span className="apx2car-open-link">
            Acessar módulo
            <ArrowRight aria-hidden="true" />
          </span>
        </button>

        {/* Card do chassi — integridade real das oito famílias, barras dentro
            do card (F1A-VIS-04A). Reservas por família vivem no card de
            Estoque & Fabricação. */}
        <button
          type="button"
          className="apx2car-panel apx2car-overview-card"
          onClick={onOpenChassis}
        >
          <span className="apx2car-card-kicker">Chassi &amp; transmissão</span>
          <span className="apx2car-card-title">Integridade do carro</span>
          <span className="apx2car-card-sub">Condição real por família de componente.</span>
          <ul className="apx2car-bars apx2car-bars-card" aria-label="Integridade por família">
            {families.map((fam) => {
              const tone = fam.condition === null ? null : conditionTone(fam.condition)
              return (
                <li key={fam.type} className="apx2car-bar-row apx2car-bar-row-card">
                  <span
                    className="apx2car-bar-name"
                    title={fam.installed ? fam.name : `${fam.name} · sem unidade instalada`}
                  >
                    {fam.name}
                    {!fam.installed ? ' · sem unidade instalada' : ''}
                  </span>
                  <span
                    className="apx2car-bar-track"
                    role="img"
                    aria-label={
                      fam.condition === null
                        ? `${fam.name}: integridade indisponível`
                        : `Integridade de ${fam.name}: ${Math.round(fam.condition)}%`
                    }
                  >
                    <span
                      className={`apx2car-bar-fill${
                        tone === 'amber' ? ' apx2car-amber' : tone === 'red' ? ' apx2car-red' : ''
                      }`}
                      style={{
                        width:
                          fam.condition === null
                            ? '0%'
                            : `${Math.max(0, Math.min(100, fam.condition))}%`,
                      }}
                    />
                  </span>
                  <span className="apx2car-bar-value">
                    {fam.condition === null ? '—' : `${Math.round(fam.condition)}%`}
                  </span>
                </li>
              )
            })}
          </ul>
          <span className="apx2car-open-link">
            Abrir Chassi &amp; Transmissão
            <ArrowRight aria-hidden="true" />
          </span>
        </button>

        {/* Card de estoque e fabricação — reservas reais por família (F1A-VIS-04A).
            Mesmo escopo de consulta das barras (overviewSpareCountByType); total
            = soma das linhas, coerente por construção. null = indisponível. */}
        <button type="button" className="apx2car-panel apx2car-overview-card" onClick={onOpenStock}>
          <span className="apx2car-card-kicker">Estoque &amp; fabricação</span>
          <span className="apx2car-card-title">Reservas por família</span>
          <span className="apx2car-card-sub">
            Unidades no banco da equipe, prontas para instalação.
          </span>
          <ul className="apx2car-stock-list" aria-label="Reservas por família">
            {families.map((fam) => (
              <li key={fam.type} className="apx2car-stock-row">
                <span className="apx2car-stock-name">{fam.name}</span>
                <span className="apx2car-stock-count">
                  {fam.spareCount === null ? '—' : String(fam.spareCount)}
                </span>
              </li>
            ))}
            <li className="apx2car-stock-row apx2car-stock-total">
              <span className="apx2car-stock-name">Total de reservas</span>
              <span className="apx2car-stock-count">
                {stockAvailable ? String(stock.chassisSpares) : '—'}
              </span>
            </li>
          </ul>
          <span className="apx2car-open-link">
            Abrir Estoque
            <ArrowRight aria-hidden="true" />
          </span>
        </button>
      </div>

      {/* ── PENDÊNCIAS ANTES DO GP ────────────────────────────────────────── */}
      <section className="apx2car-panel" aria-label="Pendências antes do GP">
        <header className="apx2car-section-head">
          <h3 className="apx2car-section-title">Pendências antes do GP</h3>
        </header>
        {pendingItems.length > 0 ? (
          <ul className="apx2car-pendings">
            {pendingItems.map((item, index) => (
              <li key={`${item.title}-${index}`} className="apx2car-pending-item">
                <span className="apx2car-pending-label">{item.title}</span>
                <span className="apx2car-pending-text">{item.detail}</span>
              </li>
            ))}
          </ul>
        ) : pendingComplete ? (
          <p className="apx2car-pending-text">
            <CheckCircle2 className="apx2car-pu-icon-inline" aria-hidden="true" /> Nenhuma pendência
            técnica antes do próximo GP.
          </p>
        ) : (
          <p className="apx2car-pending-text">
            <AlertTriangle className="apx2car-pu-icon-inline" aria-hidden="true" /> {UNKNOWN}: a
            verificação de pendências ainda não pôde ser concluída.
          </p>
        )}
        <div className="apx2car-floor-actions">
          <button type="button" className="apx2car-pu-btn" onClick={onOpenStock}>
            <Boxes className="apx2car-pu-icon-inline" aria-hidden="true" />
            Abrir Estoque da Equipe
          </button>
          <button type="button" className="apx2car-pu-btn" onClick={onOpenPu}>
            <Gauge className="apx2car-pu-icon-inline" aria-hidden="true" />
            Gerenciar Unidades de Potência
          </button>
          <button type="button" className="apx2car-pu-btn" onClick={() => onManage('floor')}>
            <Package className="apx2car-pu-icon-inline" aria-hidden="true" />
            Gerenciar Assoalho
          </button>
        </div>
      </section>
    </div>
  )
}

// Nenhuma reexportação adicional: a página importa cada símbolo do módulo de origem.
