/**
 * APEX 2.01 — Engenharia V2, Etapa C2 (prancha 04.03.M02-N): ficha técnica
 * individual e banco de unidades físicas de cada família não-PU.
 *
 * Abre por DOIS caminhos (sem rota nova):
 * 1. Botão "Gerenciar" dos cartões da aba Chassi & Transmissão;
 * 2. Botão "Abrir Banco" da aba Estoque da Equipe.
 *
 * FIDELIDADE À PRANCHA 04.03.M02-N (07/12/2026)
 * Layout de duas colunas: à esquerda a peça que ESTÁ EM USO (arte grande,
 * integridade, função técnica, custo de fabricação e revisão); à direita o
 * BANCO DA EQUIPE, unidade por unidade, com a ação de instalar em cada linha.
 *
 * DOIS DESVIOS DELIBERADOS DA PRANCHA, pedidos pelo dono (07/12/2026):
 * 1. A prancha mostra só o cockpit consultado ("INSTALADA · V1 / Carro #1").
 *    Aqui aparecem OS DOIS CARROS lado a lado, com o piloto de cada um —
 *    ele precisa ver claramente a peça em uso em cada carro/piloto.
 * 2. O estoque vem AGRUPADO POR SITUAÇÃO (disponíveis, indisponíveis,
 *    aposentadas) com a contagem por grupo, em vez de uma lista corrida:
 *    ele precisa ver quantas e quais são, e em que situação.
 *
 * O QUE FOI REMOVIDO POR SER REPETITIVO (mesma data):
 * - os 4 indicadores do rodapé, que repetiam a contagem do próprio banco;
 * - a seção "Componentes instalados" separada, que repetia o bloco da peça;
 * - o bloco "Função no monoposto / custo unitário" do topo, que repetia a
 *   função técnica e o custo já mostrados na coluna esquerda;
 * - o parágrafo explicativo do rodapé (prosa que a tela não precisa).
 *
 * Fontes de dados (nenhuma lógica de classificação/contagem duplicada):
 * - Camada B2: organizePhysicalInventory sobre registros REAIS de
 *   car_components já pré-filtrados pela página hospedeira;
 * - economyComponentCosts: custos nominais canônicos de fabricação;
 * - CHASSIS_COMPONENT_SPECS: descrições, influência e imagens canônicas.
 *
 * E4.3A (05/12/2026): cada unidade de reserva ganha a ação "Revisar
 * componente". A elegibilidade é decidida por componentRevisionPolicy e
 * reconfirmada pelo SERVIDOR — a interface nunca é a autoridade. Com
 * INDUSTRIAL_ORDERS_ENABLED desligado a ação é VISÍVEL e desabilitada.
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
  /** Etapa C3: abre a confirmação de substituição da unidade selecionada. */
  onRequestSubstitution: (unit: PhysicalInventoryUnit) => void
  /** E4.3A: abre a confirmação de revisão da unidade selecionada. */
  onRequestRevision?: (unit: PhysicalInventoryUnit) => void
  /** E4.3A: ids de unidades que já têm revisão viva na fila industrial. */
  revisionUnitIds?: ReadonlySet<string>
  /** E4.3A §10: com o gate desligado a ação fica visível e desabilitada. */
  industrialEnabled?: boolean
}

/** Verde ≥70, âmbar 40–69, vermelho <40 — régua canônica da página. */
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

/** Custo no formato da prancha: "US$ 150 mil". */
function custoPrancha(valor: number): string {
  if (valor >= 1000) return `US$ ${Math.round(valor / 1000)} mil`
  return `US$ ${valor.toLocaleString('pt-BR')}`
}

/** Bloco da peça EM USO num carro — arte grande + integridade + identificação. */
function InstalledBlock({
  carIndex,
  unit,
  comp,
  driverName,
  rdProjects,
  onOpenHistory,
}: {
  carIndex: 1 | 2
  unit: PhysicalInventoryUnit | null
  comp: CarComponentRecord | undefined
  driverName: string | null
  rdProjects: RdProjectRecord[]
  onOpenHistory: (comp: CarComponentRecord) => void
}) {
  const tone = unit ? conditionTone(unit.conditionPct) : 'red'

  return (
    <div className="apx2car-bank2-car">
      <div className="apx2car-bank2-car-head">
        <span className="apx2car-bank2-car-tag">CARRO #{carIndex}</span>
        <span className="apx2car-bank2-car-driver">{driverName ?? 'Sem piloto'}</span>
        {unit && (
          <span className={`apx2car-bank2-pill tone-${tone}`}>{operationalLabel(unit)}</span>
        )}
      </div>

      {unit && comp ? (
        <>
          <div className="apx2car-bank2-car-metric">
            <span className={`apx2car-bank2-pct tone-${tone}`}>{unit.conditionPct}%</span>
            <span className="apx2car-bank2-car-serial">
              {unit.serial || 'Sem série'} · {unit.mileageKm.toLocaleString('pt-BR')} km
            </span>
          </div>
          <div
            className="apx2car-bank2-meter"
            role="img"
            aria-label={`Integridade: ${unit.conditionPct}%`}
          >
            <span className="apx2car-bank2-meter-track">
              <span
                className={`apx2car-bank2-meter-fill tone-${tone}`}
                style={{ width: `${Math.max(0, Math.min(100, unit.conditionPct))}%` }}
              />
            </span>
          </div>
          <div className="apx2car-bank2-car-foot">
            <span className="apx2car-bank2-chip">{specLabel(unit)}</span>
            <span className="apx2car-bank2-chip">
              {resolveProjectVersionLabel(comp, rdProjects) ?? 'Sem projeto'}
            </span>
            <span className="apx2car-bank2-chip">{usageLabel(unit)}</span>
            <button
              type="button"
              className="apx2car-cc-btn ghost"
              onClick={() => onOpenHistory(comp)}
            >
              <History className="apx2car-cc-icon" aria-hidden="true" />
              Histórico
            </button>
          </div>
        </>
      ) : (
        <p className="apx2car-bank2-empty">
          Nenhuma unidade desta família instalada no Carro #{carIndex}.
        </p>
      )}
    </div>
  )
}

/** Linha de UMA unidade do banco — serial, situação, integridade e ação. */
function UnitRow({
  unit,
  comp,
  rdProjects,
  readOnly,
  onOpenHistory,
  onRequestSubstitution,
  onRequestRevision,
  revisionEligibility,
  industrialEnabled,
}: {
  unit: PhysicalInventoryUnit
  comp: CarComponentRecord
  rdProjects: RdProjectRecord[]
  readOnly: boolean
  onOpenHistory: (comp: CarComponentRecord) => void
  onRequestSubstitution?: (unit: PhysicalInventoryUnit) => void
  onRequestRevision?: (unit: PhysicalInventoryUnit) => void
  revisionEligibility?: RevisionEligibility
  industrialEnabled?: boolean
}) {
  const tone = conditionTone(unit.conditionPct)
  const versionLabel = resolveProjectVersionLabel(comp, rdProjects)
  const canRevise = Boolean(revisionEligibility?.eligible) && industrialEnabled === true
  const revisionBlockedReason = !revisionEligibility
    ? null
    : !revisionEligibility.eligible
      ? revisionEligibility.reason
      : industrialEnabled === true
        ? null
        : INDUSTRIAL_PERSISTENCE_DISABLED_MESSAGE

  const disponivel = unit.category === 'AVAILABLE_STOCK'

  return (
    <article className={`apx2car-bank2-row${disponivel ? '' : ' is-off'}`}>
      <div className="apx2car-bank2-row-id">
        <span className="apx2car-bank2-row-serial" title={unit.serial || undefined}>
          {unit.serial || 'Sem série'}
        </span>
        <span className="apx2car-bank2-row-usage">
          {usageLabel(unit)} · {unit.mileageKm.toLocaleString('pt-BR')} km
        </span>
      </div>

      <span className="apx2car-bank2-row-ver">{versionLabel ?? specLabel(unit)}</span>

      <div className="apx2car-bank2-row-int">
        <span className={`apx2car-bank2-row-pct tone-${tone}`}>{unit.conditionPct}%</span>
        <span className="apx2car-bank2-row-track">
          <span
            className={`apx2car-bank2-row-fill tone-${tone}`}
            style={{ width: `${Math.max(0, Math.min(100, unit.conditionPct))}%` }}
          />
        </span>
      </div>

      <span
        className={`apx2car-bank2-row-state tone-${tone}`}
        title={eligibilityLabel(unit.category)}
      >
        {operationalLabel(unit)}
      </span>

      <div className="apx2car-bank2-row-actions">
        <button
          type="button"
          className="apx2car-cc-btn ghost"
          onClick={() => onOpenHistory(comp)}
          aria-label={`Histórico de ${unit.serial || comp.component_name}`}
        >
          <History className="apx2car-cc-icon" aria-hidden="true" />
        </button>
        {disponivel && !readOnly && onRequestSubstitution && (
          <button
            type="button"
            className="apx2car-cc-btn gerenciar"
            onClick={() => onRequestSubstitution(unit)}
            aria-label={`Instalar ${unit.serial || comp.component_name}`}
          >
            <Repeat className="apx2car-cc-icon" aria-hidden="true" />
            Instalar
          </button>
        )}
        {disponivel && !readOnly && onRequestRevision && revisionEligibility && (
          <button
            type="button"
            className={`apx2car-cc-btn ${canRevise ? 'ghost' : 'ghost'}`}
            disabled={!canRevise}
            title={revisionBlockedReason ?? undefined}
            onClick={() => {
              if (canRevise) onRequestRevision(unit)
            }}
            aria-label={
              canRevise
                ? `Revisar ${unit.serial || comp.component_name}`
                : `Revisão indisponível: ${revisionBlockedReason ?? 'sem elegibilidade'}`
            }
          >
            <Wrench className="apx2car-cc-icon" aria-hidden="true" />
            Revisar
          </button>
        )}
      </div>
    </article>
  )
}

/** Grupo de unidades do mesmo estado — evita repetir o rótulo linha a linha. */
function StockGroup({
  titulo,
  unidades,
  recordsById,
  rdProjects,
  readOnly,
  onOpenHistory,
  onRequestSubstitution,
  onRequestRevision,
  revisionUnitIds,
  industrialEnabled,
  spec,
}: {
  titulo: string
  unidades: PhysicalInventoryUnit[]
  recordsById: Map<string, CarComponentRecord>
  rdProjects: RdProjectRecord[]
  readOnly: boolean
  onOpenHistory: (comp: CarComponentRecord) => void
  onRequestSubstitution?: (unit: PhysicalInventoryUnit) => void
  onRequestRevision?: (unit: PhysicalInventoryUnit) => void
  revisionUnitIds?: ReadonlySet<string>
  industrialEnabled?: boolean
  spec: ComponentBankSpec
}) {
  if (unidades.length === 0) return null

  return (
    <div className="apx2car-bank2-group">
      <div className="apx2car-bank2-group-head">
        <span className="apx2car-bank2-group-title">{titulo}</span>
        <span className="apx2car-bank2-group-count">{unidades.length}</span>
      </div>
      <div className="apx2car-bank2-list">
        {unidades.map((unit) => {
          const comp = recordsById.get(unit.id)
          if (!comp) return null
          return (
            <UnitRow
              key={unit.id}
              unit={unit}
              comp={comp}
              rdProjects={rdProjects}
              readOnly={readOnly}
              onOpenHistory={onOpenHistory}
              onRequestSubstitution={onRequestSubstitution}
              onRequestRevision={onRequestRevision}
              revisionEligibility={
                onRequestRevision
                  ? checkRevisionEligibility({
                      unit,
                      componentType: spec.type,
                      hasActiveRevision: revisionUnitIds?.has(unit.id) ?? false,
                      seasonClosed: readOnly,
                    })
                  : undefined
              }
              industrialEnabled={industrialEnabled}
            />
          )
        })}
      </div>
    </div>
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
  const inventory = organizePhysicalInventory({ records: familyComponents })
  const fabricationCost =
    CHASSIS_COMPONENT_FABRICATION_REFERENCE_COSTS[
      spec.type as keyof typeof CHASSIS_COMPONENT_FABRICATION_REFERENCE_COSTS
    ] ?? 0
  const recordsById = new Map(familyComponents.map((c) => [c.id, c] as const))

  const installed1 = inventory.installedCar1[0] ?? null
  const installed2 = inventory.installedCar2[0] ?? null

  const reservasDisponiveis = inventory.available
  const reservasIndisponiveis = inventory.unavailable
  const reservasFora = [...inventory.retired, ...inventory.archived]
  const totalNoBanco =
    reservasDisponiveis.length + reservasIndisponiveis.length + reservasFora.length

  return (
    <div className="apx2car-bank2" role="region" aria-label={`Ficha técnica: ${spec.name}`}>
      {/* ---------- Cabeçalho ---------- */}
      <header className="apx2car-bank2-head">
        <div className="apx2car-bank2-head-text">
          <h3 className="apx2car-bank2-name">{spec.name}</h3>
          <p className="apx2car-bank2-sub">
            Consulta técnica e operacional do componente · temporada {seasonYear}
            {activeYearIsHistoric && ' · arquivada'}
          </p>
        </div>
        <div className="apx2car-bank2-head-cost">
          <span className="apx2car-bank2-head-cost-label">Fabricar nova</span>
          <span className="apx2car-bank2-head-cost-value">{custoPrancha(fabricationCost)}</span>
        </div>
      </header>

      <div className="apx2car-bank2-grid">
        {/* ---------- Coluna esquerda: a peça EM USO, nos dois carros ---------- */}
        <div className="apx2car-bank2-left">
          <div className="apx2car-bank2-media">
            <img
              src={spec.imageUrl}
              alt={`Imagem técnica de ${spec.name}`}
              loading="lazy"
              onError={(e) => {
                e.currentTarget.style.display = 'none'
              }}
            />
          </div>

          <div className="apx2car-bank2-cars">
            <InstalledBlock
              carIndex={1}
              unit={installed1}
              comp={installed1 ? recordsById.get(installed1.id) : undefined}
              driverName={carDriverNames[1]}
              rdProjects={rdProjects}
              onOpenHistory={onOpenHistory}
            />
            <InstalledBlock
              carIndex={2}
              unit={installed2}
              comp={installed2 ? recordsById.get(installed2.id) : undefined}
              driverName={carDriverNames[2]}
              rdProjects={rdProjects}
              onOpenHistory={onOpenHistory}
            />
          </div>

          <div className="apx2car-bank2-function">
            <span className="apx2car-bank2-label">Função técnica</span>
            <p className="apx2car-bank2-function-text">{spec.description}</p>
            <p className="apx2car-bank2-influence">
              <strong>Influência:</strong> {spec.influence}
            </p>
          </div>
        </div>

        {/* ---------- Coluna direita: o BANCO, por situação ---------- */}
        <div className="apx2car-bank2-right">
          <div className="apx2car-bank2-stock-head">
            <div>
              <span className="apx2car-bank2-stock-title">BANCO DA EQUIPE</span>
              <span className="apx2car-bank2-stock-sub">
                {totalNoBanco} unidade{totalNoBanco === 1 ? '' : 's'} fora dos carros · disponíveis
                para Carro 1 ou Carro 2
              </span>
            </div>
            <div className="apx2car-bank2-stock-tally">
              <span className="apx2car-bank2-tally ok">
                {reservasDisponiveis.length} disponível
                {reservasDisponiveis.length === 1 ? '' : 'eis'}
              </span>
              {reservasIndisponiveis.length > 0 && (
                <span className="apx2car-bank2-tally warn">
                  {reservasIndisponiveis.length} indisponível
                  {reservasIndisponiveis.length === 1 ? '' : 'eis'}
                </span>
              )}
              {reservasFora.length > 0 && (
                <span className="apx2car-bank2-tally off">
                  {reservasFora.length} aposentada{reservasFora.length === 1 ? '' : 's'}/arquivada
                  {reservasFora.length === 1 ? '' : 's'}
                </span>
              )}
            </div>
          </div>

          {loadFailed ? (
            <div className="apx2car-bank2-state error" role="alert">
              <CircleAlert className="apx2car-bank2-state-icon" aria-hidden="true" />
              <span>
                Falha ao carregar o estoque da equipe — nenhuma unidade foi verificada. Tente
                novamente mais tarde.
              </span>
            </div>
          ) : loading ? (
            <div className="apx2car-bank2-state" role="status">
              <span>Carregando banco de reservas…</span>
            </div>
          ) : totalNoBanco === 0 ? (
            <div className="apx2car-bank2-state" role="status">
              <Boxes className="apx2car-bank2-state-icon" aria-hidden="true" />
              <span>
                Nenhuma unidade desta família fora dos carros — só as instaladas no Carro #1/#2.
              </span>
            </div>
          ) : (
            <>
              <StockGroup
                titulo="Disponíveis para instalar"
                unidades={reservasDisponiveis}
                recordsById={recordsById}
                rdProjects={rdProjects}
                readOnly={activeYearIsHistoric}
                onOpenHistory={onOpenHistory}
                onRequestSubstitution={onRequestSubstitution}
                onRequestRevision={onRequestRevision}
                revisionUnitIds={revisionUnitIds}
                industrialEnabled={industrialEnabled}
                spec={spec}
              />
              <StockGroup
                titulo="Indisponíveis"
                unidades={reservasIndisponiveis}
                recordsById={recordsById}
                rdProjects={rdProjects}
                readOnly={activeYearIsHistoric}
                onOpenHistory={onOpenHistory}
                onRequestRevision={onRequestRevision}
                revisionUnitIds={revisionUnitIds}
                industrialEnabled={industrialEnabled}
                spec={spec}
              />
              <StockGroup
                titulo="Aposentadas e arquivadas"
                unidades={reservasFora}
                recordsById={recordsById}
                rdProjects={rdProjects}
                readOnly={activeYearIsHistoric}
                onOpenHistory={onOpenHistory}
                onRequestRevision={onRequestRevision}
                revisionUnitIds={revisionUnitIds}
                industrialEnabled={industrialEnabled}
                spec={spec}
              />
            </>
          )}

          <div className="apx2car-bank2-new">
            <div className="apx2car-bank2-new-text">
              <span className="apx2car-bank2-new-title">Novas unidades</span>
              <span className="apx2car-bank2-new-sub">
                Versão já desenvolvida não exige novo investimento em pesquisa.
              </span>
            </div>
            <button
              type="button"
              className="apx2car-cc-btn gerenciar"
              disabled={activeYearIsHistoric || !industrialEnabled}
              title={
                !industrialEnabled
                  ? INDUSTRIAL_PERSISTENCE_DISABLED_MESSAGE
                  : activeYearIsHistoric
                    ? 'Temporada arquivada — somente leitura'
                    : undefined
              }
            >
              Solicitar fabricação
            </button>
          </div>

          {activeYearIsHistoric && (
            <p className="apx2car-bank2-readonly">
              Temporada arquivada — consulta somente leitura, sem revisão, troca ou fabricação.
            </p>
          )}
        </div>
      </div>
    </div>
  )
}
