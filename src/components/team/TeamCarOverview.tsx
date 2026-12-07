/* APEX201-UX-04A — Subcomponentes de apresentação da Visão Geral de
 * Carro & Engenharia (TeamCarPage). Somente leitura: nada aqui altera
 * inventário, custos, cota de PU ou parque fechado. */
import { Boxes, ChevronRight } from 'lucide-react'
import { useMemo } from 'react'
import type { CarComponentRecord, ComponentType } from '@/services/teamManagement'
import type { teams } from '@/data/game'

/* APEX201-UX-04E — arte técnica do motor.
 * Mesmo repositório e mesma pasta das demais imagens canônicas (estruturas/),
 * usada pelo ChassisComponentCard. Caminho único, sem placeholder de IA
 * (APEX-ASSET-CANON-01): se o arquivo faltar, o onError esconde a imagem. */
const ENGINE_IMAGE_URL =
  'https://raw.githubusercontent.com/marcelinobjr/apex-2-01-waxqv7oi0/main/estruturas/Motor.jpg'

export type OverviewTab = 'visao_geral' | 'power_units' | 'chassis' | 'team_stock'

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
  componentsCatalog: Partial<Record<ComponentType, string>>
  driverPortraitSrc: string
  onOpenTab: (tab: OverviewTab) => void
  /** RECUPERAÇÃO 04 (PDF 04.01-R): reservas da EQUIPE inteira (Carros 1+2). */
  teamReserveCount?: number
  /** Resumo de versões das reservas (ex.: "11 V1 + 3 V2"), quando houver. */
  teamReserveVersionSummary?: string | null
  /** Evoluções (V2+) prontas aguardando instalação, em toda a equipe. */
  readyEvolutionCount?: number
  /** Nome canônico da evolução pronta mais recente, quando houver. */
  readyEvolutionLabel?: string | null
  /** Unidades físicas de reserva da equipe (já filtradas pela página). Usadas
   *  só no detalhamento por família — leitura, nenhuma regra nova. */
  reserveUnits?: CarComponentRecord[]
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
    teamReserveCount = 0,
    teamReserveVersionSummary = null,
    readyEvolutionCount = 0,
    readyEvolutionLabel = null,
    reserveUnits = [],
  } = props

  const floorCondition = floorComponent ? Math.round(floorComponent.condition_pct) : 0
  /* Componente de MENOR integridade deste carro. Foi removido sem querer num
   * patch anterior (o search casou só parte do bloco) e o indicador continuou
   * usando a variável: ReferenceError em tempo de execução, que o `tsc` NÃO
   * pega porque o projeto roda com strict=false / noImplicitAny=false. */
  const lowestComponent = chassisComponents
    .slice()
    .sort((a, b) => a.condition_pct - b.condition_pct)[0]
  /* APEX201-UX-04C — detalhamento por família no card de Estoque.
   * As famílias vêm do CATÁLOGO canônico (`componentsCatalog`), na mesma ordem
   * do card de chassi; a contagem vem das reservas reais do banco da equipe. */
  const chassisFamilies = useMemo(() => {
    const entries = Object.entries(componentsCatalog) as Array<[ComponentType, string]>
    return entries
      .filter(([type]) => type !== 'engine' && type !== 'floor' && type !== 'diffuser')
      .map(([type, label]) => ({
        type,
        label,
        count: reserveUnits.filter((u) => u.component_type === type).length,
      }))
  }, [componentsCatalog, reserveUnits])

  return (
    <div className="apx2car-vg">
      <dl className="apx2car-indicators">
        <div className="apx2car-panel apx2car-indicator">
          <dt>PU instalada</dt>
          <dd>
            <span
              className={`apx2car-indicator-value ${valueClass(installedEngine?.condition_pct ?? 0)}`}
            >
              {installedEngine ? `${Math.round(installedEngine.condition_pct)}%` : '—'}
            </span>
            <span className="apx2car-indicator-extra">
              {installedEngine
                ? `PU #${installedEngine.engine_unit_number ?? '—'} · ${installedEngine.mileage_km || 0} km`
                : 'Sem PU instalada'}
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
              {lowestComponent
                ? `${componentsCatalog[lowestComponent.component_type] ?? lowestComponent.component_name} · Carro ${activeCarTab}`
                : 'Sem registro'}
            </span>
          </dd>
        </div>
        <div className="apx2car-panel apx2car-indicator">
          <dt>Reservas da equipe</dt>
          <dd>
            <span className="apx2car-indicator-value apx2car-value-cyan">{teamReserveCount}</span>
            <span className="apx2car-indicator-extra">
              {teamReserveVersionSummary ?? 'Sem reservas em banco'}
            </span>
          </dd>
        </div>
        <div className="apx2car-panel apx2car-indicator">
          <dt>Evoluções prontas</dt>
          <dd>
            <span className="apx2car-indicator-value apx2car-value-cyan">
              {readyEvolutionCount}
            </span>
            <span className="apx2car-indicator-extra">
              {readyEvolutionCount > 0
                ? (readyEvolutionLabel ?? 'Evoluções aguardando instalação')
                : 'Nenhuma evolução aguardando instalação'}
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
          {/* APEX201-UX-04E: arte técnica canônica do motor (estruturas/Motor.jpg
              no repo oficial de assets). Decorativa para leitor de tela: a
              informação está no texto abaixo. onError esconde se faltar. */}
          <span className="apx2car-card-art">
            <img
              src={ENGINE_IMAGE_URL}
              alt=""
              aria-hidden="true"
              loading="lazy"
              onError={(e) => {
                e.currentTarget.style.display = 'none'
              }}
            />
          </span>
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
              {installedEngine ? `PU #${installedEngine.engine_unit_number ?? '—'} · ` : ''}
              {usedEnginesCount} de {engineQuotaLimit} utilizadas em pista
              {availableBenchCount > 0 ? ` · ${availableBenchCount} no banco` : ''}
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
              const label = componentsCatalog[comp.component_type] ?? comp.component_name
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

        {/* RECUPERAÇÃO 04 (PDF 04.01-R): terceiro card de acesso — Estoque e
            Fabricação, com resumo REAL do banco compartilhado da equipe. */}
        <button
          type="button"
          className="apx2car-panel apx2car-overview-card"
          onClick={() => onOpenTab('team_stock')}
        >
          <span className="apx2car-card-kicker">Painel da equipe</span>
          <span className="apx2car-card-title">Estoque e Fabricação</span>
          <span className="apx2car-card-sub">Banco compartilhado pelos dois carros</span>
          <div className="apx2car-vg-pu">
            <p className="apx2car-card-sub">
              <strong>{teamReserveCount}</strong> reservas disponíveis
              {readyEvolutionCount > 0
                ? ` · ${readyEvolutionCount} ${readyEvolutionCount === 1 ? 'evolução' : 'evoluções'} aguardam instalação`
                : ''}
            </p>
            {/* APEX201-UX-04C (prancha 04.01-R): detalhamento por família.
                As famílias saem do CATÁLOGO canônico, não de uma lista escrita
                à mão — assim nunca aparece família sem lastro nem falta uma. */}
            <ul className="apx2car-family-list">
              {chassisFamilies.map((fam) => (
                <li key={fam.type} className="apx2car-family-row">
                  <span className="apx2car-family-name">{fam.label}</span>
                  <span className="apx2car-family-count">
                    {fam.count > 0 ? `${fam.count} em banco` : '—'}
                  </span>
                </li>
              ))}
            </ul>
          </div>
          <span className="apx2car-open-link">
            Abrir Estoque da Equipe <ChevronRight className="w-3.5 h-3.5" />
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
              const label = componentsCatalog[comp.component_type] ?? comp.component_name
              pendings.push({
                key: comp.id,
                label: `${label} · ${Math.round(comp.condition_pct)}%`,
                text: 'Integridade crítica (quebra mecânica garantida a partir de 2%): avaliar revisão antes de iniciar a sessão.',
                critical: true,
              })
            } else if (comp.condition_pct < 60) {
              const label = componentsCatalog[comp.component_type] ?? comp.component_name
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
