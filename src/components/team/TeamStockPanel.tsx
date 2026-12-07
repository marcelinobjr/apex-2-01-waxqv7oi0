/**
 * APEX 2.01 — Engenharia V2, Etapa C1 (prancha 04.05-N): aba "Estoque da
 * Equipe" — visão consolidada da EQUIPE (Carros 1 + 2), independente do
 * cockpit selecionado.
 *
 * Fonte de dados: camada B2 (organizePhysicalInventory /
 * buildPhysicalInventoryIndicators / assessSharedStockPhysicalEligibility)
 * sobre os registros REAIS de car_components já lidos pela TeamCarPage —
 * sem segunda leitura, sem criação de reservas e sem ativar a política de
 * estoque inicial (B1 é apenas referência de nome/custo canônico).
 *
 * Aba EXCLUSIVAMENTE de consulta: nenhum comando operacional, nenhuma
 * movimentação de estoque, nenhuma gravação.
 */

import { AlertTriangle, Boxes, Layers } from 'lucide-react'
import type { CarComponentRecord } from '@/services/teamManagement'
// APEX 2.01 — Etapa C2 (prancha 04.03.M02-N): abre a MESMA ficha da aba
// Chassi & Transmissão — a TeamCarPage hospedeira mantém o estado e o Dialog.
import type { ComponentBankSpec } from '@/components/team/ComponentBankSheet'
import {
  PHYSICAL_INVENTORY_COMPONENT_TYPES,
  organizePhysicalInventory,
  buildPhysicalInventoryIndicators,
  type PhysicalInventoryUnit,
} from '@/services/physicalComponentInventory'
import { CHASSIS_COMPONENT_SPECS } from '@/components/team/ChassisComponentCard'
import { CHASSIS_COMPONENT_FABRICATION_REFERENCE_COSTS } from '@/config/economyComponentCosts'

interface TeamStockPanelProps {
  careerId: string
  teamId: string
  seasonYear: number
  /** Registros REAIS da equipe/temporada (já filtrados pela TeamCarPage). */
  components: CarComponentRecord[]
  /** Nenhum registro não-PU organizável para esta equipe/temporada. */
  hasAnyPhysicalRecord: boolean
  /** Etapa C2: abre a ficha técnica/banco da família (Dialog da hospedeira). */
  onOpenBank: (spec: ComponentBankSpec) => void
  /** Pranche 04.05-N (p.9): a temporada consultada já foi encerrada. O painel
   *  passa a se apresentar como INVENTÁRIO HISTÓRICO — somente leitura, sem
   *  revisão, sem troca e sem fabricação. Nenhum dado muda: só o enquadramento,
   *  que evita o jogador procurar botões de ação numa temporada arquivada. */
  archivedSeason?: boolean
}

/** Verde ≥70, âmbar 40–69, vermelho <40 — mesma régua canônica da página. */
function conditionTone(condition: number): 'green' | 'amber' | 'red' {
  if (condition >= 70) return 'green'
  if (condition >= 40) return 'amber'
  return 'red'
}

/** Rótulo da especificação técnica lida do registro — sem V1 automático. */
function specLabel(unit: PhysicalInventoryUnit | null): string {
  if (!unit) return '—'
  const spec = unit.specLevel
  if (typeof spec === 'string' && spec !== '') return spec
  return 'Espec. não informada'
}

/** Rótulo compacto "V1 · 68%" — condição real, versão real (ou não informada). */
function unitChip(unit: PhysicalInventoryUnit | null): string {
  if (!unit) return '—'
  return `${specLabel(unit)} · ${unit.conditionPct}%`
}

/** Formata valores nominais em pt-BR (mil / mi). */
function formatNominal(value: number): string {
  if (value >= 1_000_000) {
    return `US$ ${(value / 1_000_000).toLocaleString('pt-BR', { maximumFractionDigits: 2 })} mi`
  }
  return `US$ ${Math.round(value / 1_000).toLocaleString('pt-BR')} mil`
}

interface FamilyRow {
  type: (typeof PHYSICAL_INVENTORY_COMPONENT_TYPES)[number]
  name: string
  imageUrl: string
  car1: PhysicalInventoryUnit | null
  car2: PhysicalInventoryUnit | null
  availableBySpec: Record<string, number>
  availableCount: number
  unavailableCount: number
  unitCost: number
  totalReserveCost: number
  /** Etapa C2: spec canônica da família para abrir a ficha na hospedeira. */
  bankSpec: ComponentBankSpec | null
}

export function TeamStockPanel({
  careerId,
  teamId,
  seasonYear,
  components,
  hasAnyPhysicalRecord,
  onOpenBank,
  archivedSeason = false,
}: TeamStockPanelProps) {
  const inventory = organizePhysicalInventory({
    records: components,
    careerId,
    teamId,
    seasonYear,
  })
  const indicators = buildPhysicalInventoryIndicators(inventory)

  // Distribuição das reservas por especificação, por família (quando conhecida).
  const availableByFamilySpec: Record<string, Record<string, number>> = {}
  for (const unit of inventory.available) {
    const family = unit.componentType
    if (!availableByFamilySpec[family]) availableByFamilySpec[family] = {}
    const key =
      typeof unit.specLevel === 'string' && unit.specLevel !== ''
        ? unit.specLevel
        : 'SEM_ESPECIFICACAO'
    availableByFamilySpec[family][key] = (availableByFamilySpec[family][key] ?? 0) + 1
  }

  const installedSubtotal = indicators.installedCar1Total + indicators.installedCar2Total

  // Indisponíveis por família (manutenção/condição — aposentadas e arquivadas à parte).
  const unavailableByFamily: Record<string, number> = {}
  for (const unit of inventory.unavailable) {
    unavailableByFamily[unit.componentType] = (unavailableByFamily[unit.componentType] ?? 0) + 1
  }

  const familyRows: FamilyRow[] = PHYSICAL_INVENTORY_COMPONENT_TYPES.map((type) => {
    const spec = CHASSIS_COMPONENT_SPECS.find((s) => s.type === type)
    const car1 = inventory.installedCar1.find((u) => u.componentType === type) ?? null
    const car2 = inventory.installedCar2.find((u) => u.componentType === type) ?? null
    const availableBySpec = availableByFamilySpec[type] ?? {}
    const availableCount = indicators.availableByFamily[type] ?? 0
    const unavailableCount = unavailableByFamily[type] ?? 0
    const unitCost = CHASSIS_COMPONENT_FABRICATION_REFERENCE_COSTS[type]
    return {
      type,
      name: spec?.name ?? type,
      imageUrl: spec?.imageUrl ?? '',
      car1,
      car2,
      availableBySpec,
      availableCount,
      unavailableCount,
      unitCost,
      totalReserveCost: availableCount * unitCost,
      // Etapa C2: spec canônica da família para abrir a ficha na hospedeira.
      // A lista de tipos da camada B2 é exatamente a do catálogo 04.03-R.
      bankSpec: spec ?? null,
    }
  })

  // Verdade da tela: sem fabricação integrada (Etapa E), o indicador é
  // "ainda não disponível" — nunca zero apresentado como dado.
  const fabricationPending = true
  const hasAvailableStock = indicators.availableTotal > 0
  const hasInstalled = installedSubtotal > 0

  if (!hasAnyPhysicalRecord) {
    return (
      <div className="apx2car-est">
        <div className="apx2car-est-scope">
          <span className="apx2car-est-scope-label">Escopo da consulta</span>
          <span className="apx2car-est-scope-title">Estoque da equipe</span>
          <span className="apx2car-est-scope-sub">
            Equipe · Carros 1 + 2 · Peças compartilhadas
          </span>
        </div>
        <div className="apx2car-est-empty" role="status">
          <Boxes className="apx2car-est-empty-icon" aria-hidden="true" />
          <p className="apx2car-est-empty-title">Estoque vazio</p>
          <p className="apx2car-est-empty-note">
            Nenhum componente físico não-PU registrado para esta equipe na temporada {seasonYear}. O
            estoque compartilhado aparece aqui assim que as unidades existirem no inventário.
          </p>
        </div>
      </div>
    )
  }

  return (
    <div className="apx2car-est">
      {/* Escopo da consulta (prancha 04.05-N): consulta da EQUIPE inteira */}
      <div className="apx2car-est-scope">
        <span className="apx2car-est-scope-label">Escopo da consulta</span>
        <span className="apx2car-est-scope-title">
          {archivedSeason ? 'Inventário histórico' : 'Estoque da equipe'}
        </span>
        <span className="apx2car-est-scope-sub">
          {archivedSeason
            ? `Temporada ${seasonYear} encerrada · somente leitura — sem revisão, troca ou fabricação`
            : 'Equipe · Carros 1 + 2 · Peças compartilhadas'}
        </span>
      </div>

      {/* Indicadores superiores (prancha 04.05-N) */}
      <div className="apx2car-est-indicators">
        <div className="apx2car-est-indicator">
          <span className="apx2car-est-indicator-label">Instaladas</span>
          <span className="apx2car-est-indicator-value">{installedSubtotal}</span>
          {hasInstalled && (
            <span className="apx2car-est-indicator-sub">8 componentes por carro</span>
          )}
        </div>
        <div className="apx2car-est-indicator">
          <span className="apx2car-est-indicator-label">Disponíveis</span>
          <span className="apx2car-est-indicator-value">{indicators.availableTotal}</span>
          {hasAvailableStock && (
            <span className="apx2car-est-indicator-sub">
              {(() => {
                const parts = Object.entries(indicators.countBySpecLevel)
                return parts
                  .filter(([spec]) => spec !== 'SEM_ESPECIFICACAO')
                  .map(([spec, n]) => `${n} ${spec}`)
                  .join(' + ')
              })()}
            </span>
          )}
        </div>
        <div className="apx2car-est-indicator">
          <span className="apx2car-est-indicator-label">Em fabricação</span>
          <span className="apx2car-est-indicator-value indisp">—</span>
          {/* APEX201-UX-04C: não é "indisponível", é DESLIGADO por decisão. Dizer
              só "etapa futura" esconde do jogador que o modelo existe e está
              pronto — o que falta é a autorização de ativação. */}
          <span className="apx2car-est-indicator-sub">
            Modelo implementado e desligado nesta temporada. As ordens passam a aparecer aqui quando
            a fabricação industrial for ativada.
          </span>
        </div>
        <div className="apx2car-est-indicator">
          <span className="apx2car-est-indicator-label">Custo nominal</span>
          <span className="apx2car-est-indicator-value">
            {formatNominal(indicators.availableReserveNominalFabricationCost)}
          </span>
          <span className="apx2car-est-indicator-sub">
            Peças disponíveis · valor nominal de fabricação
          </span>
        </div>
      </div>

      {/* Inventário compartilhado por família */}
      <section className="apx2car-est-section" aria-label="Inventário compartilhado por família">
        <h3 className="apx2car-est-section-title">
          <Layers className="apx2car-est-section-icon" aria-hidden="true" />
          Inventário compartilhado
        </h3>
        <p className="apx2car-est-section-sub">
          Visão por família de componente · uma peça física não pode equipar dois carros
          simultaneamente.
        </p>

        {hasInstalled === false && hasAvailableStock === false && (
          <div className="apx2car-est-state" role="status">
            <AlertTriangle className="apx2car-est-state-icon" aria-hidden="true" />
            <span>
              Nenhuma unidade instalada ou disponível encontrada nesta temporada — consulte as
              demais abas para os registros existentes.
            </span>
          </div>
        )}

        {/* Desktop: matriz consolidada (Componente · Carro 1 · Carro 2 · V1 · V2 · custo novo) */}
        <div className="apx2car-est-matrix-wrap">
          <table className="apx2car-est-matrix">
            <thead>
              <tr>
                <th scope="col">Componente</th>
                <th scope="col">Carro 1</th>
                <th scope="col">Carro 2</th>
                <th scope="col">V1 em estoque</th>
                <th scope="col">V2 em estoque</th>
                <th scope="col">Custo novo</th>
              </tr>
            </thead>
            <tbody>
              {familyRows.map((row) => {
                const v1 = row.availableBySpec['V1'] ?? 0
                const v2 = row.availableBySpec['V2'] ?? 0
                const otherSpecs = Object.entries(row.availableBySpec).filter(
                  ([spec]) => spec !== 'V1' && spec !== 'V2' && spec !== 'SEM_ESPECIFICACAO',
                )
                return (
                  <tr key={row.type}>
                    <th scope="row" className="apx2car-est-matrix-family">
                      <span className="apx2car-est-family-name">{row.name}</span>
                      {row.unavailableCount > 0 && (
                        <span className="apx2car-est-unavail">
                          {row.unavailableCount} indisponível{row.unavailableCount > 1 ? 'eis' : ''}
                        </span>
                      )}
                    </th>
                    <td>
                      <span
                        className={`apx2car-est-chip ${conditionTone(row.car1?.conditionPct ?? -1)}`}
                      >
                        {unitChip(row.car1)}
                      </span>
                    </td>
                    <td>
                      <span
                        className={`apx2car-est-chip ${conditionTone(row.car2?.conditionPct ?? -1)}`}
                      >
                        {unitChip(row.car2)}
                      </span>
                    </td>
                    <td className="apx2car-est-matrix-num">
                      {v1 > 0 ? v1 : '—'}
                      {row.availableBySpec['SEM_ESPECIFICACAO'] ? (
                        <span className="apx2car-est-matrix-nospec">
                          {' '}
                          + {row.availableBySpec['SEM_ESPECIFICACAO']} sem espec.
                        </span>
                      ) : null}
                    </td>
                    <td className="apx2car-est-matrix-num">{v2 > 0 ? v2 : '—'}</td>
                    <td className="apx2car-est-matrix-cost">
                      {formatNominal(row.unitCost)}
                      {row.totalReserveCost > 0 && (
                        <span className="apx2car-est-matrix-cost-total">
                          {' '}
                          · {formatNominal(row.totalReserveCost)} em reservas
                        </span>
                      )}
                    </td>
                    <td className="apx2car-est-matrix-action-cell">
                      {row.bankSpec && (
                        <button
                          type="button"
                          className="apx2car-est-matrix-action"
                          onClick={() => onOpenBank(row.bankSpec!)}
                          aria-label={`Abrir banco do componente ${row.name}`}
                        >
                          Abrir Banco
                        </button>
                      )}
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>

        {/* Mobile 360–430px: cartões por família (sem rolagem horizontal) */}
        <div className="apx2car-est-cards">
          {familyRows.map((row) => (
            <article key={row.type} className="apx2car-est-card">
              <div className="apx2car-est-card-head">
                {row.imageUrl ? (
                  <img
                    src={row.imageUrl}
                    alt={`Imagem técnica de ${row.name}`}
                    loading="lazy"
                    width={44}
                    height={44}
                    className="apx2car-est-card-img"
                    onError={(e) => {
                      e.currentTarget.style.display = 'none'
                    }}
                  />
                ) : null}
                <div className="apx2car-est-card-title-wrap">
                  <h4 className="apx2car-est-card-title">{row.name}</h4>
                  <span className="apx2car-est-card-cost">
                    {formatNominal(row.unitCost)} / nova
                  </span>
                </div>
              </div>
              <dl className="apx2car-est-card-body">
                <div className="apx2car-est-card-row">
                  <dt>Carro 1</dt>
                  <dd>
                    <span
                      className={`apx2car-est-chip ${conditionTone(row.car1?.conditionPct ?? -1)}`}
                    >
                      {unitChip(row.car1)}
                    </span>
                  </dd>
                </div>
                <div className="apx2car-est-card-row">
                  <dt>Carro 2</dt>
                  <dd>
                    <span
                      className={`apx2car-est-chip ${conditionTone(row.car2?.conditionPct ?? -1)}`}
                    >
                      {unitChip(row.car2)}
                    </span>
                  </dd>
                </div>
                <div className="apx2car-est-card-row">
                  <dt>Reservas disponíveis</dt>
                  <dd>
                    {row.availableCount > 0
                      ? `${row.availableCount} unidade${row.availableCount > 1 ? 's' : ''}`
                      : 'Nenhuma'}
                    {row.availableCount > 0 && (
                      <span className="apx2car-est-card-sub">
                        {Object.entries(row.availableBySpec)
                          .map(([spec, n]) =>
                            spec === 'SEM_ESPECIFICACAO' ? null : `${n} ${spec}`,
                          )
                          .filter(Boolean)
                          .join(' · ')}
                      </span>
                    )}
                  </dd>
                </div>
                <div className="apx2car-est-card-row">
                  <dt>Indisponíveis</dt>
                  <dd>{row.unavailableCount > 0 ? row.unavailableCount : 'Nenhuma'}</dd>
                </div>
                <div className="apx2car-est-card-row">
                  <dt>Custo nominal das reservas</dt>
                  <dd>{row.totalReserveCost > 0 ? formatNominal(row.totalReserveCost) : '—'}</dd>
                </div>
              </dl>
              {row.bankSpec && (
                <button
                  type="button"
                  className="apx2car-est-card-action"
                  onClick={() => onOpenBank(row.bankSpec!)}
                  aria-label={`Abrir banco do componente ${row.name}`}
                >
                  Abrir Banco
                </button>
              )}
            </article>
          ))}
        </div>

        {/* Rodapé estilo prancha, adaptado à verdade da tela */}
        <footer className="apx2car-est-footer">
          <p className="apx2car-est-footer-main">
            {hasAvailableStock
              ? `${indicators.availableTotal} reserva${indicators.availableTotal > 1 ? 's' : ''} · ${formatNominal(
                  indicators.availableReserveNominalFabricationCost,
                )} em reservas disponíveis.`
              : 'Nenhuma reserva disponível no estoque compartilhado.'}{' '}
            Novas unidades: custo debitado na fabricação.
          </p>
          <p className="apx2car-est-footer-note">
            Custos e quantidades refletem o inventário físico real desta temporada · fabricação
            ainda não integrada · consulta somente leitura.
          </p>
        </footer>
      </section>
    </div>
  )
}
