import { useMemo } from 'react'
import {
  AlertTriangle,
  ArrowRight,
  Boxes,
  CheckCircle2,
  ChevronRight,
  Cpu,
  Gauge,
  Package,
} from 'lucide-react'
import type { CarComponentRecord } from '@/services/teamManagement'
import { canonicalFamilyByType, canonicalFamilyOrder } from '@/services/componentFamilyNames'

/**
 * Visão Geral de Carro & Engenharia — layout da prancha 04.01-R.
 *
 * Dois painéis: à esquerda a integridade do carro selecionado (oito famílias,
 * uma linha cada, com barra de integridade real); à direita os cards compactos
 * de Unidade de Potência e de Estoque e Fabricação. Abaixo, Pendências antes
 * do GP e Consulta de outras equipes. Todos os valores vêm dos registros
 * físicos da equipe gerenciada — nenhum dado ilustrativo.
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
  driverInfo: { label: string; name: string; ovr: number | null } | null
  nextGp: { name: string; circuit: string; stage: string } | null
  onManage: (type: CarComponentRecord['component_type']) => void
  onOpenChassis: () => void
  onOpenPu: () => void
  onOpenStock: () => void
}

const UNKNOWN = 'Indisponível'

function formatPct(value: number | null | undefined): string {
  return value === null || value === undefined ? UNKNOWN : `${Math.round(value)}%`
}

function formatKm(value: number | null | undefined): string {
  return value === null || value === undefined
    ? UNKNOWN
    : `${Math.round(value).toLocaleString('pt-BR')} km`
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
  driverInfo,
  nextGp,
  onManage,
  onOpenChassis,
  onOpenPu,
  onOpenStock,
}: TeamCarOverviewProps) {
  const families = useMemo(() => {
    return canonicalFamilyOrder().map((type) => {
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
  }, [conditionByType, installedByType, spareCountByType])

  const puCondition = pu.conditionPct === null ? null : Math.max(0, Math.min(100, pu.conditionPct))
  const puTone = puCondition === null ? 'neutral' : conditionTone(puCondition)
  const stockAvailable =
    stock.chassisSpares !== null && stock.v2ReadyCount !== null && !stock.unavailable

  return (
    <div className="apx2car-vg">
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

      <div className="apx2car-vg-columns">
        {/* ---------------------------- COLUNA ESQUERDA --------------------------- */}
        <section
          className="apx2car-panel apx2car-vg-col"
          aria-label="Integridade do carro selecionado"
        >
          <header className="apx2car-section-head">
            <h3 className="apx2car-section-title">Integridade do carro selecionado</h3>
            <p className="apx2car-section-sub">
              Acompanhe a condição dos componentes instalados antes do próximo GP.
            </p>
          </header>

          <ul className="apx2car-vg-families">
            {families.map((fam) => {
              const tone = fam.condition === null ? null : conditionTone(fam.condition)
              return (
                <li key={fam.type} className="apx2car-vg-family">
                  <div className="apx2car-vg-family-head">
                    <span className="apx2car-vg-family-name">{fam.name}</span>
                    <span className="apx2car-vg-family-meta">
                      {fam.spareCount === null
                        ? UNKNOWN
                        : fam.spareCount === 1
                          ? '1 reserva'
                          : `${fam.spareCount} reservas`}
                    </span>
                    <span className={`apx2car-vg-family-pct ${tone ?? 'neutral'}`}>
                      {formatPct(fam.condition)}
                    </span>
                  </div>
                  <div
                    className="apx2car-vg-family-meter"
                    role="img"
                    aria-label={
                      fam.condition === null
                        ? `${fam.name}: integridade indisponível`
                        : `Integridade de ${fam.name}: ${Math.round(fam.condition)}%`
                    }
                  >
                    <span className="apx2car-vg-family-track">
                      <span
                        className={`apx2car-vg-family-fill ${tone ?? 'neutral'}`}
                        style={{
                          width:
                            fam.condition === null
                              ? '0%'
                              : `${Math.max(0, Math.min(100, fam.condition))}%`,
                        }}
                      />
                    </span>
                  </div>
                  {!fam.installed && (
                    <span className="apx2car-vg-family-flag">Sem unidade instalada</span>
                  )}
                  <button
                    type="button"
                    className="apx2car-vg-family-open"
                    onClick={() => onManage(fam.type)}
                  >
                    <ChevronRight aria-hidden="true" />
                    <span className="sr-only">Abrir {fam.name}</span>
                  </button>
                </li>
              )
            })}
          </ul>

          <div className="apx2car-vg-actions">
            <button type="button" className="apx2car-btn-primary" onClick={onOpenChassis}>
              Abrir Chassi &amp; Transmissão
              <ArrowRight aria-hidden="true" />
            </button>
          </div>
        </section>

        {/* ---------------------------- COLUNA DIREITA ---------------------------- */}
        <div className="apx2car-vg-col apx2car-vg-side">
          {/* Card compacto de Unidade de Potência */}
          <section className="apx2car-panel apx2car-vg-pu" aria-label="Unidade de potência">
            <header className="apx2car-section-head">
              <h3 className="apx2car-section-title">
                <Cpu className="apx2car-section-icon" aria-hidden="true" />
                Unidade de potência
              </h3>
              <p className="apx2car-section-sub">Gestão e controle de unidades de potência.</p>
            </header>

            <div className="apx2car-vg-pu-body">
              {pu.identification ? (
                <>
                  <div className="apx2car-vg-pu-id">
                    <span className="apx2car-vg-pu-name">{pu.identification}</span>
                    {pu.supplier ? (
                      <span className="apx2car-vg-pu-supplier">{pu.supplier}</span>
                    ) : null}
                  </div>
                  <div className={`apx2car-vg-pu-metric ${puTone}`}>
                    <span className="apx2car-vg-pu-value">{formatPct(puCondition)}</span>
                    <span className="apx2car-vg-pu-sep">·</span>
                    <span>{formatKm(pu.mileageKm)}</span>
                  </div>
                  <p className="apx2car-vg-pu-fleet">
                    {pu.usedCount === null || pu.usedTotal === null
                      ? UNKNOWN
                      : `${pu.usedCount} de ${pu.usedTotal} unidades utilizadas`}
                    {' · '}
                    {pu.benchCount === null || pu.benchTotal === null
                      ? UNKNOWN
                      : `${pu.benchCount} no banco`}
                  </p>
                </>
              ) : (
                <p className="apx2car-vg-pu-empty">
                  {UNKNOWN}: nenhuma unidade de potência em uso no carro selecionado.
                </p>
              )}
            </div>

            <div className="apx2car-vg-actions">
              <button type="button" className="apx2car-btn-primary" onClick={onOpenPu}>
                Acessar módulo
                <ArrowRight aria-hidden="true" />
              </button>
            </div>
          </section>

          {/* Card compacto de Estoque e Fabricação */}
          <section className="apx2car-panel apx2car-vg-stock" aria-label="Estoque e fabricação">
            <header className="apx2car-section-head">
              <h3 className="apx2car-section-title">
                <Boxes className="apx2car-section-icon" aria-hidden="true" />
                Estoque e fabricação
              </h3>
              <p className="apx2car-section-sub">Reservas físicas e fabricação da equipe.</p>
            </header>

            <div className="apx2car-vg-stock-body">
              {stockAvailable ? (
                <>
                  <p className="apx2car-vg-stock-line">
                    <Package className="apx2car-section-icon" aria-hidden="true" />
                    {stock.chassisSpares === 0
                      ? 'Nenhuma reserva física de chassi disponível'
                      : `${stock.chassisSpares} reserva${stock.chassisSpares === 1 ? '' : 's'} física${
                          stock.chassisSpares === 1 ? '' : 's'
                        } de chassi disponível${stock.chassisSpares === 1 ? '' : 'is'}`}
                  </p>
                  <p className="apx2car-vg-stock-line">
                    <Gauge className="apx2car-section-icon" aria-hidden="true" />
                    {stock.v2ReadyCount === 0
                      ? 'Nenhuma unidade pronta aguardando instalação'
                      : `${stock.v2ReadyCount} unidade${stock.v2ReadyCount === 1 ? '' : 's'} pronta${
                          stock.v2ReadyCount === 1 ? '' : 's'
                        } aguardando instalação`}
                  </p>
                </>
              ) : (
                <p className="apx2car-vg-stock-line">
                  <AlertTriangle className="apx2car-section-icon" aria-hidden="true" />
                  {UNKNOWN}: o resumo do estoque será exibido quando a consulta for concluída.
                </p>
              )}
            </div>

            <div className="apx2car-vg-actions">
              <button type="button" className="apx2car-btn-primary" onClick={onOpenStock}>
                Abrir Estoque
                <ArrowRight aria-hidden="true" />
              </button>
            </div>
          </section>
        </div>
      </div>

      {/* ------------------------ PENDÊNCIAS ANTES DO GP ------------------------ */}
      <section className="apx2car-panel apx2car-vg-pending" aria-label="Pendências antes do GP">
        <header className="apx2car-section-head">
          <h3 className="apx2car-section-title">Pendências antes do GP</h3>
        </header>
        {pendingItems.length > 0 ? (
          <ul className="apx2car-vg-pending-list">
            {pendingItems.map((item, index) => (
              <li key={`${item.title}-${index}`} className={`apx2car-vg-pending-item ${item.tone}`}>
                <span className="apx2car-vg-pending-title">{item.title}</span>
                <span className="apx2car-vg-pending-detail">{item.detail}</span>
              </li>
            ))}
          </ul>
        ) : pendingComplete ? (
          <p className="apx2car-vg-pending-clear">
            <CheckCircle2 aria-hidden="true" />
            Nenhuma pendência técnica antes do próximo GP.
          </p>
        ) : (
          <p className="apx2car-vg-pending-unavailable">
            {UNKNOWN}: a verificação de pendências ainda não pôde ser concluída.
          </p>
        )}
      </section>

      {/* ------------------------ PRÓXIMO GP + OUTRAS EQUIPES ------------------- */}
      <div className="apx2car-vg-lower">
        {nextGp ? (
          <section className="apx2car-panel apx2car-vg-gp" aria-label="Próximo GP">
            <span className="apx2car-vg-gp-kicker">Próximo GP</span>
            <h3 className="apx2car-vg-gp-name">{nextGp.name}</h3>
            <p className="apx2car-vg-gp-circuit">{nextGp.circuit}</p>
            <p className="apx2car-vg-gp-stage">{nextGp.stage}</p>
          </section>
        ) : null}

        {driverInfo ? (
          <section className="apx2car-panel apx2car-vg-cockpit" aria-label="Cockpit selecionado">
            <span className="apx2car-vg-cockpit-kicker">Cockpit selecionado</span>
            <p className="apx2car-vg-cockpit-name">{driverInfo.name}</p>
            <p className="apx2car-vg-cockpit-meta">
              {driverInfo.label}
              {driverInfo.ovr !== null ? ` · OVR ${driverInfo.ovr}` : ''}
            </p>
          </section>
        ) : null}
      </div>
    </div>
  )
}

/** Régua canônica do APEX: verde ≥70, âmbar 40–69, vermelho <40. */
function conditionTone(condition: number): 'green' | 'amber' | 'red' {
  if (condition >= 70) return 'green'
  if (condition >= 40) return 'amber'
  return 'red'
}

// Nenhuma reexportação adicional: a página importa cada símbolo do módulo de origem.
