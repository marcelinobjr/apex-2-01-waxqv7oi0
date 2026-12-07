/**
 * APEX 2.01 — Engenharia V2, Etapa C2 (prancha 04.03.M02-N — Banco do
 * Componente): ficha técnica individual e banco de unidades físicas de cada
 * uma das oito famílias não-PU.
 *
 * Abre por DOIS caminhos (sem rota nova):
 * 1. Botão "Gerenciar" dos cartões da aba Chassi & Transmissão (TeamCarPage);
 * 2. Botão "Abrir Banco" da aba Estoque da Equipe (TeamStockPanel).
 *
 * Fontes de dados (nenhuma lógica de classificação/contagem duplicada):
 * - Camada B2: organizePhysicalInventory sobre registros REAIS de
 *   car_components já lidos pela página hospedeira (pré-filtrados pela regra
 *   (season_year || current_year) === activeYear — o organizer NÃO recebe
 *   seasonYear, preservando legados sem season);
 * - economyComponentCosts: custos nominais canônicos de fabricação;
 * - CHASSIS_COMPONENT_SPECS: descrições, influência e imagens técnicas
 *   canônicas (pasta estruturas/ do repo de assets).
 *
 * E4.3A (05/12/2026): o banco deixa de ser SÓ consulta. Cada unidade física de
 * reserva ganha a ação "Revisar componente", que envia a peça para manutenção
 * industrial. A elegibilidade é decidida por componentRevisionPolicy (camada
 * pura) e reconfirmada pelo SERVIDOR na criação da ordem — a interface nunca
 * é a autoridade. Com INDUSTRIAL_ORDERS_ENABLED desligado a ação é VISÍVEL e
 * desabilitada, e nada é persistido (§10 da E4.3A).
 */

import { Boxes, CircleAlert, History, Repeat, Wrench } from 'lucide-react'
import type { CarComponentRecord } from '@/services/teamManagement'
import {
  organizePhysicalInventory,
  type PhysicalInventoryCategory,
  type PhysicalInventoryUnit,
} from '@/services/physicalComponentInventory'
import { CHASSIS_COMPONENT_SPECS } from '@/components/team/ChassisComponentCard'
import { CHASSIS_COMPONENT_FABRICATION_REFERENCE_COSTS } from '@/config/economyComponentCosts'
import type { RdProjectRecord } from '@/services/rdService'
import {
  checkRevisionEligibility,
  type RevisionEligibility,
} from '@/services/componentRevisionPolicy'
import { INDUSTRIAL_PERSISTENCE_DISABLED_MESSAGE } from '@/services/industrialStates'

/** Especificação canônica de uma família (catálogo das pranchas 04.03-R). */
export type ComponentBankSpec = (typeof CHASSIS_COMPONENT_SPECS)[number]

export interface ComponentBankSheetProps {
  spec: ComponentBankSpec
  /** Registros REAIS da equipe/temporada da família, já filtrados pela hospedeira. */
  familyComponents: CarComponentRecord[]
  /** Projetos de P&D da carreira — versão do projeto efetivamente associada. */
  rdProjects: RdProjectRecord[]
  seasonYear: number
  /** Temporada encerrada — consulta em modo somente leitura. */
  activeYearIsHistoric: boolean
  loading: boolean
  /** Falha real no carregamento (diferente de "sem reservas"). */
  loadFailed: boolean
  /** Nome do piloto por cockpit (1/2), quando conhecido. */
  carDriverNames: { 1: string | null; 2: string | null }
  /** Abre o histórico individual EXISTENTE (Dialog da página hospedeira). */
  onOpenHistory: (comp: CarComponentRecord) => void
  /** Etapa C3: abre a confirmação de substituição da unidade selecionada (a ficha FECHA antes — sem modal sobreposto). */
  onRequestSubstitution: (unit: PhysicalInventoryUnit) => void
  /**
   * E4.3A: abre a confirmação de revisão da unidade selecionada. Ausente =
   * ação não aparece (ex.: família fora da política industrial).
   */
  onRequestRevision?: (unit: PhysicalInventoryUnit) => void
  /**
   * E4.3A: ids de unidades que já têm revisão viva na fila industrial.
   * Impede oferecer uma segunda revisão para a mesma unidade física.
   */
  revisionUnitIds?: ReadonlySet<string>
  /**
   * E4.3A §10: com INDUSTRIAL_ORDERS_ENABLED desligado a interface de revisão
   * é VISÍVEL mas as ações operacionais ficam DESABILITADAS — nenhuma
   * solicitação é persistida. Default conservador: false.
   */
  industrialEnabled?: boolean
}

/** Verde ≥70, âmbar 40–69, vermelho <40 — mesma régua canônica da página. */
function conditionTone(condition: number): 'green' | 'amber' | 'red' {
  if (condition >= 70) return 'green'
  if (condition >= 40) return 'amber'
  return 'red'
}

/** Rótulo da especificação técnica lida do registro — NUNCA inferida. */
function specLabel(unit: PhysicalInventoryUnit): string {
  const spec = unit.specLevel
  if (typeof spec === 'string' && spec !== '') return spec
  return 'sem especificação'
}

/** Versão do projeto (P&D) efetivamente associada ao registro — null se não houver. */
function resolveProjectVersionLabel(
  comp: CarComponentRecord,
  rdProjects: RdProjectRecord[],
): string | null {
  const linked = rdProjects.find(
    (p) =>
      p.manufactured_component_id === comp.id ||
      (p.installed_component_id && p.installed_component_id === comp.id),
  )
  if (!linked) return null
  const suffix = linked.component_serial || linked.name
  return suffix ? `${suffix}` : null
}

/** Rótulo do estado operacional — mesma classificação da camada B2. */
function operationalLabel(unit: PhysicalInventoryUnit): string {
  if (unit.category === 'INSTALLED_CAR_1') return 'Instalado · Carro 1'
  if (unit.category === 'INSTALLED_CAR_2') return 'Instalado · Carro 2'
  switch (unit.category) {
    case 'AVAILABLE_STOCK':
      return 'Disponível'
    case 'UNAVAILABLE':
      return 'Indisponível'
    case 'RETIRED':
      return 'Aposentada'
    case 'ARCHIVED':
      return 'Arquivada'
    default:
      return '—'
  }
}

/** Elegibilidade física da unidade (apresentação da classificação B2). */
function eligibilityLabel(category: PhysicalInventoryCategory): string {
  switch (category) {
    case 'AVAILABLE_STOCK':
      return 'Apta para instalação'
    case 'UNAVAILABLE':
      return 'Não apta — indisponível'
    case 'RETIRED':
      return 'Não apta — aposentada'
    case 'ARCHIVED':
      return 'Não apta — arquivada'
    default:
      return '—'
  }
}

/** Rótulo de uso: peça nova (0 km) x utilizada — leitura direta do registro. */
function usageLabel(unit: PhysicalInventoryUnit): string {
  return unit.mileageKm > 0 ? 'Utilizada' : 'Nova'
}

/** Cartão de UMA unidade física (instalada ou reserva). */
function UnitCard({
  unit,
  recordsById,
  rdProjects,
  driverName,
  isInstalled,
  readOnly,
  onOpenHistory,
  onRequestSubstitution,
  onRequestRevision,
  revisionEligibility,
  industrialEnabled,
}: {
  unit: PhysicalInventoryUnit
  /** Map id→registro real — PhysicalInventoryUnit não expõe o registro cru. */
  recordsById: Map<string, CarComponentRecord>
  rdProjects: RdProjectRecord[]
  driverName: string | null
  isInstalled: boolean
  readOnly: boolean
  onOpenHistory: (comp: CarComponentRecord) => void
  /** Etapa C3: só para unidades de RESERVA — abre a confirmação de substituição (a ficha fecha antes). */
  onRequestSubstitution?: (unit: PhysicalInventoryUnit) => void
  /** E4.3A: só para unidades de RESERVA — abre a confirmação de revisão. */
  onRequestRevision?: (unit: PhysicalInventoryUnit) => void
  /** E4.3A: resultado da política pura de elegibilidade para ESTA unidade. */
  revisionEligibility?: RevisionEligibility
  /** E4.3A §10: gates desligados ⇒ ação visível, porém desabilitada. */
  industrialEnabled?: boolean
}) {
  const comp = recordsById.get(unit.id)
  if (!comp) return null
  const tone = conditionTone(unit.conditionPct)
  const versionLabel = resolveProjectVersionLabel(comp, rdProjects)
  // E4.3A: a ação de revisão existe na interface sempre que a família é
  // industrial; só fica CLICÁVEL quando a política pura aprova a unidade E o
  // gate industrial está autorizado pelo backend (§10).
  const canRevise = Boolean(revisionEligibility?.eligible) && industrialEnabled === true
  const revisionBlockedReason = !revisionEligibility
    ? null
    : !revisionEligibility.eligible
      ? revisionEligibility.reason
      : industrialEnabled === true
        ? null
        : INDUSTRIAL_PERSISTENCE_DISABLED_MESSAGE

  return (
    <article className={`apx2car-bank-unit cat-${unit.category.toLowerCase()}`}>
      <div className="apx2car-bank-unit-head">
        <span className="apx2car-bank-unit-serial" title={unit.serial || undefined}>
          {unit.serial || 'Sem número de série'}
        </span>
        <span className={`apx2car-bank-unit-state tone-${tone}`}>
          {operationalLabel(unit)}
          <span className="apx2car-bank-unit-usage">{usageLabel(unit)}</span>
        </span>
      </div>

      <dl className="apx2car-bank-unit-stats">
        <div className="apx2car-bank-unit-stat">
          <dt>Especificação</dt>
          <dd>{specLabel(unit)}</dd>
        </div>
        <div className="apx2car-bank-unit-stat">
          <dt>Versão do projeto</dt>
          <dd>{versionLabel ?? 'Não disponível'}</dd>
        </div>
        <div className="apx2car-bank-unit-stat">
          <dt>Quilometragem</dt>
          <dd>{unit.mileageKm.toLocaleString('pt-BR')} km</dd>
        </div>
        <div className="apx2car-bank-unit-stat">
          <dt>Origem</dt>
          <dd>
            {comp.installation_history?.some((evt) => evt.action === 'INITIAL_INSTALL')
              ? 'Alocação inicial'
              : comp.installation_history && comp.installation_history.length > 0
                ? 'Registrada'
                : 'Não registrada'}
          </dd>
        </div>
        {isInstalled && (
          <div className="apx2car-bank-unit-stat">
            <dt>Piloto</dt>
            <dd>{driverName ?? '—'}</dd>
          </div>
        )}
        {!isInstalled && (
          <div className="apx2car-bank-unit-stat">
            <dt>Elegibilidade física</dt>
            <dd>{eligibilityLabel(unit.category)}</dd>
          </div>
        )}
      </dl>

      <div
        className="apx2car-bank-unit-meter"
        role="img"
        aria-label={`Integridade: ${unit.conditionPct}%`}
      >
        <span className="apx2car-bank-unit-meter-track">
          <span
            className={`apx2car-bank-unit-meter-fill ${tone}`}
            style={{ width: `${Math.max(0, Math.min(100, unit.conditionPct))}%` }}
          />
        </span>
        <span className="apx2car-bank-unit-meter-text">Integridade {unit.conditionPct}%</span>
      </div>

      <div className="apx2car-bank-unit-actions">
        <button
          type="button"
          className="apx2car-r-btn ghost"
          onClick={() => onOpenHistory(comp)}
          aria-label={`Abrir histórico individual de ${unit.serial || comp.component_name}`}
        >
          <History className="apx2car-r-icon" aria-hidden="true" />
          Histórico
        </button>
        {!isInstalled && !readOnly && onRequestSubstitution && (
          <button
            type="button"
            className="apx2car-r-btn cyan"
            onClick={() => onRequestSubstitution(unit)}
            aria-label={`Iniciar confirmação de substituição da unidade ${unit.serial || comp.component_name}`}
          >
            <Repeat className="apx2car-r-icon" aria-hidden="true" />
            Substituir
          </button>
        )}
        {!isInstalled && !readOnly && onRequestRevision && revisionEligibility && (
          <button
            type="button"
            className={`apx2car-r-btn ${canRevise ? 'cyan' : 'ghost'}`}
            disabled={!canRevise}
            title={revisionBlockedReason ?? undefined}
            onClick={() => {
              if (canRevise) onRequestRevision(unit)
            }}
            aria-label={
              canRevise
                ? `Revisar componente ${unit.serial || comp.component_name}`
                : `Revisão indisponível: ${revisionBlockedReason ?? 'sem elegibilidade'}`
            }
          >
            <Wrench className="apx2car-r-icon" aria-hidden="true" />
            Revisar componente
          </button>
        )}
        {revisionBlockedReason && !isInstalled && !readOnly && (
          <span className="apx2car-r-readonly">{revisionBlockedReason}</span>
        )}
        {readOnly && (
          <span className="apx2car-r-readonly">Temporada arquivada — somente leitura</span>
        )}
      </div>
    </article>
  )
}

export function ComponentBankSheet({
  spec,
  familyComponents,
  rdProjects,
  seasonYear,
  activeYearIsHistoric,
  loading,
  loadFailed,
  carDriverNames,
  onOpenHistory,
  onRequestSubstitution,
  onRequestRevision,
  revisionUnitIds,
  industrialEnabled = false,
}: ComponentBankSheetProps) {
  // Camada B2 pura: classifica as unidades REAIS — mesma fonte da aba Estoque.
  // Sem seasonYear aqui: a hospedeira já pré-filtrou pela regra da página.
  const inventory = organizePhysicalInventory({ records: familyComponents })
  const fabricationCost =
    CHASSIS_COMPONENT_FABRICATION_REFERENCE_COSTS[
      spec.type as keyof typeof CHASSIS_COMPONENT_FABRICATION_REFERENCE_COSTS
    ] ?? 0
  // Map id→registro real: PhysicalInventoryUnit não carrega o registro cru.
  const recordsById = new Map(familyComponents.map((c) => [c.id, c] as const))

  const installed1 = inventory.installedCar1[0] ?? null
  const installed2 = inventory.installedCar2[0] ?? null
  // Reservas = TODAS as unidades NÃO instaladas nos carros (disponíveis,
  // indisponíveis, aposentadas e arquivadas) — instaladas nunca contam.
  const reserves = [
    ...inventory.available,
    ...inventory.unavailable,
    ...inventory.retired,
    ...inventory.archived,
  ]
  const availableCount = inventory.totals.available
  const unavailableCount = inventory.totals.unavailable
  const availableReserveCost = availableCount * fabricationCost

  return (
    <div className="apx2car-bank" role="region" aria-label={`Ficha técnica: ${spec.name}`}>
      {/* ---------- 1. Identificação técnica (topo da ficha) ---------- */}
      <div className="apx2car-bank-tech">
        <div className="apx2car-bank-media">
          <img
            src={spec.imageUrl}
            alt={`Imagem técnica de ${spec.name}`}
            loading="lazy"
            width={120}
            height={120}
            onError={(e) => {
              // Sem mídia quando o arquivo não existe no catálogo canônico —
              // nunca placeholder de IA (APEX-ASSET-CANON-01).
              e.currentTarget.style.display = 'none'
            }}
          />
        </div>
        <div className="apx2car-bank-tech-body">
          <h3 className="apx2car-bank-title">{spec.name}</h3>
          <p className="apx2car-bank-desc">{spec.description}</p>
          <dl className="apx2car-bank-tech-stats">
            <div className="apx2car-bank-tech-stat">
              <dt>Função no monoposto</dt>
              <dd>{spec.influence}</dd>
            </div>
            <div className="apx2car-bank-tech-stat">
              <dt>Custo unitário nominal de fabricação</dt>
              <dd>US$ {fabricationCost.toLocaleString('pt-BR')}</dd>
            </div>
          </dl>
        </div>
      </div>

      {/* ---------- 2. Componentes instalados (Carro 1 + Carro 2) ---------- */}
      <section className="apx2car-bank-section" aria-label="Componentes instalados">
        <h4 className="apx2car-bank-section-title">
          <Wrench className="apx2car-bank-section-icon" aria-hidden="true" />
          Componentes instalados
        </h4>
        <div className="apx2car-bank-installed-grid">
          {([1, 2] as const).map((carIndex) => {
            const unit = carIndex === 1 ? installed1 : installed2
            return (
              <div key={carIndex} className="apx2car-bank-installed-col">
                <span className="apx2car-bank-col-label">Carro #{carIndex}</span>
                {unit ? (
                  <UnitCard
                    unit={unit}
                    recordsById={recordsById}
                    rdProjects={rdProjects}
                    driverName={carDriverNames[carIndex]}
                    isInstalled
                    readOnly={activeYearIsHistoric}
                    onOpenHistory={onOpenHistory}
                  />
                ) : (
                  <p className="apx2car-bank-empty-note">
                    Nenhuma unidade instalada no Carro #{carIndex} na temporada {seasonYear}.
                  </p>
                )}
              </div>
            )
          })}
        </div>
      </section>

      {/* ---------- 3. Banco de reservas ---------- */}
      <section className="apx2car-bank-section" aria-label="Banco de reservas">
        <h4 className="apx2car-bank-section-title">
          <Boxes className="apx2car-bank-section-icon" aria-hidden="true" />
          Banco de reservas
        </h4>
        <p className="apx2car-bank-section-sub">
          Unidades da família no estoque da equipe · peças instaladas nos carros não contam como
          reserva.
        </p>

        {loadFailed ? (
          <div className="apx2car-bank-state error" role="alert">
            <CircleAlert className="apx2car-bank-state-icon" aria-hidden="true" />
            <span>
              Falha ao carregar o estoque da equipe — nenhuma unidade foi verificada. Tente
              novamente mais tarde.
            </span>
          </div>
        ) : loading ? (
          <div className="apx2car-bank-state" role="status">
            <span>Carregando banco de reservas…</span>
          </div>
        ) : reserves.length === 0 ? (
          <div className="apx2car-bank-state" role="status">
            <Boxes className="apx2car-bank-state-icon" aria-hidden="true" />
            <span>
              Nenhuma reserva desta família no estoque — apenas as unidades instaladas nos carros.
            </span>
          </div>
        ) : (
          <div className="apx2car-bank-reserve-grid">
            {reserves.map((unit) => (
              <UnitCard
                key={unit.id}
                unit={unit}
                recordsById={recordsById}
                rdProjects={rdProjects}
                driverName={null}
                isInstalled={false}
                readOnly={activeYearIsHistoric}
                onOpenHistory={onOpenHistory}
                onRequestSubstitution={onRequestSubstitution}
                onRequestRevision={onRequestRevision}
                revisionEligibility={
                  onRequestRevision
                    ? checkRevisionEligibility({
                        unit,
                        componentType: spec.type,
                        hasActiveRevision: revisionUnitIds?.has(unit.id) ?? false,
                        seasonClosed: activeYearIsHistoric,
                      })
                    : undefined
                }
                industrialEnabled={industrialEnabled}
              />
            ))}
          </div>
        )}
      </section>

      {/* ---------- 4. Indicadores ---------- */}
      <section className="apx2car-bank-indicators" aria-label="Indicadores da família">
        <div className="apx2car-bank-indicator">
          <span className="apx2car-bank-indicator-label">Unidades instaladas</span>
          <span className="apx2car-bank-indicator-value">
            {inventory.totals.installedCar1 + inventory.totals.installedCar2}
          </span>
        </div>
        <div className="apx2car-bank-indicator">
          <span className="apx2car-bank-indicator-label">Disponíveis</span>
          <span className="apx2car-bank-indicator-value">{availableCount}</span>
        </div>
        <div className="apx2car-bank-indicator">
          <span className="apx2car-bank-indicator-label">Indisponíveis</span>
          <span className="apx2car-bank-indicator-value">{unavailableCount}</span>
        </div>
        <div className="apx2car-bank-indicator">
          <span className="apx2car-bank-indicator-label">
            Custo nominal das reservas disponíveis
          </span>
          <span className="apx2car-bank-indicator-value">
            {availableReserveCost > 0 ? `US$ ${availableReserveCost.toLocaleString('pt-BR')}` : '—'}
          </span>
        </div>
      </section>

      <footer className="apx2car-bank-footer">
        <p className="apx2car-bank-footer-note">
          Banco de consulta. A ação <strong>Revisar componente</strong> envia a unidade física para
          manutenção industrial: a solicitação nasce aguardando autorização financeira e só é
          debitada quando autorizada. Histórico individual pelo botão Histórico de cada unidade.
        </p>
      </footer>
    </div>
  )
}
