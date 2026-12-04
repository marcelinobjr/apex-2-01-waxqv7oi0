/* APEX201-UX-04A — Subcomponentes de apresentação da Visão Geral de
 * Carro & Engenharia (TeamCarPage). Somente leitura: nada aqui altera
 * inventário, custos, cota de PU ou parque fechado. */
import { Link } from 'react-router-dom'
import { ChevronRight, Gauge, Layers } from 'lucide-react'
import type { CarComponentRecord } from '@/services/teamManagement'
import type { components, teams } from '@/data/game'

export type OverviewTab = 'visao_geral' | 'power_units' | 'chassis'

export interface OverviewDriverInfo {
  driverId: string
  primeiroNome: string
  sobrenome: string
  overall: number
  imagem: string
}

export interface OverviewEngineInfo {
  installed: CarComponentRecord | null
  pool: CarComponentRecord[]
  usedCount: number
  quotaLimit: number
  benchCount: number
}

export interface OverviewChassisBar {
  key: string
  label: string
  condition: number
  installed: boolean
}

export interface OverviewPendingItem {
  key: string
  label: string
  text: string
  critical: boolean
}

export interface TeamCarOverviewProps {
  activeCarTab: 1 | 2
  installedEngine: CarComponentRecord | null
  enginesPool: CarComponentRecord[]
  usedEnginesCount: number
  engineQuotaLimit: number
  availableBenchCount: number
  chassisComponents: CarComponentRecord[]
  floorComponent: CarComponentRecord | null
  floorSpare: CarComponentRecord | null
  driverInfo: OverviewDriverInfo | null
  teamsCatalog: typeof teams
  componentsCatalog: typeof components
  driverPortraitSrc: string
  onOpenTab: (tab: OverviewTab) => void
}

function barColor(pct: number): string {
  if (pct > 70) return 'var(--apx2car-green)'
  if (pct > 40) return 'var(--apx2car-amber)'
  return 'var(--apx2car-red)'
}

function valueClass(pct: number): string {
  if (pct > 70) return 'apx2car-value-green'
  if (pct > 40) return 'apx2car-value-amber'
  return 'apx2car-value-red'
}

export function TeamCarOverview(props: TeamCarOverviewProps) {
  const {
    activeCarTab,
    installedEngine,
    enginesPool,
    usedEnginesCount,
    engineQuotaLimit,
    availableBenchCount,
    chassisComponents,
    floorComponent,
    floorSpare,
    driverInfo,
    teamsCatalog,
    componentsCatalog,
    driverPortraitSrc,
    onOpenTab,
  } = props

  const floorCondition = floorComponent ? Math.round(floorComponent.condition_pct) : 0
  const lowestComponent = chassisComponents
    .slice()
    .sort((a, b) => a.condition_pct - b.condition_pct)[0]

  return (
    <div className="apx2car-vg">
      <dl className="apx2car-indicators">
        <div className="apx2car-panel apx2car-indicator">
          <dt>PU ativa</dt>
          <dd>
            <span
              className={`apx2car-indicator-value ${valueClass(installedEngine?.condition_pct ?? 0)}`}
            >
              {installedEngine ? `${Math.round(installedEngine.condition_pct)}%` : '—'}
            </span>
            <span className="apx2car-indicator-extra">
              {installedEngine
                ? `PU #${installedEngine.engine_unit_number ?? '—'}`
                : 'Sem PU instalada'}
            </span>
          </dd>
        </div>
        <div className="apx2car-panel apx2car-indicator">
          <dt>PU utilizadas</dt>
          <dd>
            <span className="apx2car-indicator-value apx2car-value-cyan">
              {usedEnginesCount} / {engineQuotaLimit}
            </span>
            <span className="apx2car-indicator-extra">Cota regulamentar</span>
          </dd>
        </div>
        <div className="apx2car-panel apx2car-indicator">
          <dt>Assoalho</dt>
          <dd>
            <span className={`apx2car-indicator-value ${valueClass(floorCondition)}`}>
              {floorComponent ? `${floorCondition}%` : '—'}
            </span>
            <span className="apx2car-indicator-extra">
              {floorComponent ? 'Condição atual' : 'Sem registro'}
            </span>
          </dd>
        </div>
        <div className="apx2car-panel apx2car-indicator">
          <dt>Menor integridade</dt>
          <dd>
            <span
              className={`apx2car-indicator-value ${valueClass(lowestComponent?.condition_pct ?? 100)}`}
            >
              {lowestComponent ? `${Math.round(lowestComponent.condition_pct)}%` : '—'}
            </span>
            <span className="apx2car-indicator-extra">
              {lowestComponent ? `${lowestComponent.component_name} · atenção` : 'Sem registro'}
            </span>
          </dd>
        </div>
      </dl>

      <div className="apx2car-vg-intro">
        <h2 className="apx2car-section-title">Visão técnica do carro #{activeCarTab}</h2>
        <p className="apx2car-panel-sub">
          Consulte o estado do monoposto antes de entrar no fim de semana. Ações disponíveis nas
          duas abas operacionais.
        </p>
      </div>

      <div className="apx2car-overview-cards">
        {/* Painel Unidades de Potência — acesso à aba */}
        <button
          type="button"
          className="apx2car-panel apx2car-overview-card"
          onClick={() => onOpenTab('power_units')}
        >
          <span className="apx2car-card-kicker">Painel operacional</span>
          <span className="apx2car-card-title">Unidades de Potência</span>
          <span className="apx2car-card-sub">Oficina, banco de motores e cota regulamentar</span>
          <div className="apx2car-vg-pu">
            <div className="apx2car-vg-pu-head">
              <span className="apx2car-vg-pu-badge">
                {installedEngine ? `PU #${installedEngine.engine_unit_number ?? '—'}` : 'Sem PU'}
              </span>
              {installedEngine && (
                <span className="apx2car-vg-pu-serial">
                  {installedEngine.physical_serial || '—'}
                </span>
              )}
            </div>
            <div className="apx2car-bar-track">
              <div
                className="apx2car-bar-fill"
                style={{
                  width: `${Math.round(installedEngine?.condition_pct ?? 0)}%`,
                  background: barColor(installedEngine?.condition_pct ?? 0),
                }}
              />
            </div>
            <p className="apx2car-card-sub">
              Integridade {installedEngine ? `${Math.round(installedEngine.condition_pct)}%` : '—'}{' '}
              · {usedEnginesCount} de {engineQuotaLimit} unidades já utilizadas em pista
            </p>
          </div>
          <span className="apx2car-open-link">
            Abrir Unidades de Potência <ChevronRight className="w-3.5 h-3.5" />
          </span>
        </button>

        {/* Painel Chassi & Transmissão — acesso à aba */}
        <button
          type="button"
          className="apx2car-panel apx2car-overview-card"
          onClick={() => onOpenTab('chassis')}
        >
          <span className="apx2car-card-kicker">Painel operacional</span>
          <span className="apx2car-card-title">Chassi & Transmissão</span>
          <span className="apx2car-card-sub">Assoalho, aerodinâmica e integridade mecânica</span>
          <div className="apx2car-bars">
            <div className="apx2car-bar-row">
              <span className="apx2car-bar-name">Assoalho / difusor</span>
              <span className="apx2car-bar-track">
                <span
                  className="apx2car-bar-fill"
                  style={{ width: `${floorCondition}%`, background: barColor(floorCondition) }}
                />
              </span>
              <span className={`apx2car-bar-value ${valueClass(floorCondition)}`}>
                {floorComponent ? `${floorCondition}%` : '—'}
              </span>
            </div>
            {chassisComponents.map((comp) => {
              const pct = Math.round(comp.condition_pct)
              const label =
                componentsCatalog.find((cc) => cc.id === comp.component_type)?.name ??
                comp.component_name
              return (
                <div className="apx2car-bar-row" key={comp.id}>
                  <span className="apx2car-bar-name">{label}</span>
                  <span className="apx2car-bar-track">
                    <span
                      className="apx2car-bar-fill"
                      style={{ width: `${pct}%`, background: barColor(pct) }}
                    />
                  </span>
                  <span className={`apx2car-bar-value ${valueClass(pct)}`}>{pct}%</span>
                </div>
              )
            })}
          </div>
          <span className="apx2car-open-link">
            Abrir Chassi & Transmissão <ChevronRight className="w-3.5 h-3.5" />
          </span>
        </button>
      </div>

      {/* Pendências reais — somente se identificadas nos mecanismos existentes */}
      <section className="apx2car-panel">
        <div className="apx2car-section-head">
          <h2 className="apx2car-panel-title">Pendências antes do GP</h2>
          <p className="apx2car-panel-sub">
            Indicadores de condição identificados no inventário — acompanhamento sugerido.
          </p>
        </div>
        {(() => {
          const pendings: OverviewPendingItem[] = []
          for (const comp of chassisComponents) {
            if (comp.condition_pct < 30) {
              const label =
                componentsCatalog.find((cc) => cc.id === comp.component_type)?.name ??
                comp.component_name
              pendings.push({
                key: comp.id,
                label: `${label} · ${Math.round(comp.condition_pct)}%`,
                text: 'Integridade crítica (quebra mecânica garantida a partir de 2%): avaliar revisão antes de iniciar a sessão.',
                critical: true,
              })
            } else if (comp.condition_pct < 60) {
              const label =
                componentsCatalog.find((cc) => cc.id === comp.component_type)?.name ??
                comp.component_name
              pendings.push({
                key: comp.id,
                label: `${label} · ${Math.round(comp.condition_pct)}%`,
                text: 'Componente abaixo do patamar de conservação — revisão sugerida antes do GP.',
                critical: false,
              })
            }
          }
          if (installedEngine && installedEngine.condition_pct < 30) {
            pendings.push({
              key: `${installedEngine.id}-pu`,
              label: `PU #${installedEngine.engine_unit_number ?? '—'} · ${Math.round(installedEngine.condition_pct)}%`,
              text: 'Condição da unidade atualmente instalada — avaliar revisão ou troca.',
              critical: true,
            })
          }
          return pendings.length > 0 ? (
            <div className="apx2car-pendings">
              {pendings.map((p) => (
                <div key={p.key} className={`apx2car-pending-item${p.critical ? ' critico' : ''}`}>
                  <span className="apx2car-pending-label">{p.label}</span>
                  <span className="apx2car-pending-text">{p.text}</span>
                </div>
              ))}
            </div>
          ) : (
            <p className="apx2car-empty">
              Nenhuma pendência identificada no inventário deste carro.
            </p>
          )
        })()}
      </section>
    </div>
  )
}
