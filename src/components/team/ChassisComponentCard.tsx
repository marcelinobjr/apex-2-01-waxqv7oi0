import { History, Layers, Wrench } from 'lucide-react'
import type { CarComponentRecord } from '@/services/teamManagement'

/**
 * APEX 2.01 — Etapa A (prancha 04.03-R): catálogo canônico dos 8 componentes
 * de Chassi & Transmissão. Descrições técnicas aprovadas verbatim; custos de
 * fabricação centralizados em economyComponentCosts (nunca dispersos na UI).
 * As descrições são INFORMATIVAS — sem efeito no motor esportivo.
 */
export interface ChassisComponentSpec {
  type: CarComponentRecord['component_type']
  /** Nome canônico da prancha 04.03-R. */
  name: string
  description: string
  influence: string
  /** Imagem técnica canônica do repo oficial de assets (estruturas/). */
  imageUrl: string
}

const ASSET_BASE =
  'https://raw.githubusercontent.com/marcelinobjr/apex-2-01-waxqv7oi0/main/estruturas'

export const CHASSIS_COMPONENT_SPECS: ChassisComponentSpec[] = [
  {
    type: 'floor',
    name: 'Assoalho Venturi',
    description: 'Controla o fluxo inferior para gerar carga aerodinâmica.',
    influence: 'Aderência · curvas',
    imageUrl: `${ASSET_BASE}/Assoalho.jpg`,
  },
  {
    type: 'diffuser',
    name: 'Difusor traseiro',
    description: 'Expande o fluxo sob o carro e melhora a eficiência do assoalho.',
    influence: 'Estabilidade traseira',
    imageUrl: `${ASSET_BASE}/Difusor_traseiro.jpg`,
  },
  {
    type: 'brakes',
    name: 'Freios de carbono',
    description: 'Discos, pastilhas e pinças para frenagens de alta energia.',
    influence: 'Frenagem · confiança',
    imageUrl: `${ASSET_BASE}/Freio.jpg`,
  },
  {
    type: 'front_wing',
    name: 'Asa dianteira',
    description: 'Gera carga no eixo dianteiro e direciona o fluxo de ar.',
    influence: 'Precisão · equilíbrio',
    imageUrl: `${ASSET_BASE}/Asa_Dianteira.jpg`,
  },
  {
    type: 'rear_wing',
    name: 'Asa traseira',
    description: 'Gera carga traseira e equilibra aderência e arrasto.',
    influence: 'Estabilidade · velocidade',
    imageUrl: `${ASSET_BASE}/Asa_Traseira.jpg`,
  },
  {
    type: 'gearbox',
    name: 'Transmissão e câmbio 8v',
    description: 'Transfere torque às rodas com trocas sequenciais rápidas.',
    influence: 'Aceleração · confiabilidade',
    imageUrl: `${ASSET_BASE}/Transmissao.jpg`,
  },
  {
    type: 'sidepods',
    name: 'Laterais e radiadores',
    description: 'Conduzem o ar e removem calor dos sistemas internos.',
    influence: 'Refrigeração · fluxo de ar',
    imageUrl: `${ASSET_BASE}/Laterais.jpg`,
  },
  {
    type: 'suspension',
    name: 'Suspensão Push-rod',
    description: 'Transmite o movimento das rodas a molas e amortecedores.',
    influence: 'Aderência · controle da altura',
    imageUrl: `${ASSET_BASE}/suspens%C3%A3o.jpg`,
  },
]

/** Verde ≥70, âmbar 40–69, vermelho <40 — mesma régua canônica da página. */
export function chassisConditionTone(condition: number): 'green' | 'amber' | 'red' {
  if (condition >= 70) return 'green'
  if (condition >= 40) return 'amber'
  return 'red'
}

/** Rótulos pt-BR do estado persistido, sem regra nova. */
function operationalLabel(comp: CarComponentRecord): string {
  switch (comp.status) {
    case 'ACTIVE_INSTALLED':
      return 'Operacional'
    case 'AVAILABLE_BENCH':
      return 'Em banco'
    case 'MAINTENANCE':
      return 'Em manutenção'
    case 'RETIRED':
      return 'Aposentado'
    default:
      return comp.is_installed ? 'Operacional' : 'Em banco'
  }
}

export interface ChassisComponentCardProps {
  comp: CarComponentRecord
  spec: ChassisComponentSpec
  fabricationCost: number
  /** Número de reservas fisicamente existentes deste tipo (nunca ilustrativo). */
  spareCount: number
  /** Versão do projeto (P&D) efetivamente associada, quando existente. */
  projectVersionLabel: string | null
  activeCarTab: 1 | 2
  readOnly: boolean
  repairInFlight: boolean
  onManage: () => void
  onRepair: () => void
}

/**
 * Cartão da prancha 04.03-R.
 *
 * FIDELIDADE AO PDF (07/12/2026): a arte fica à ESQUERDA ocupando a altura
 * inteira do cartão, e o conteúdo corre em duas colunas à direita — nome e
 * integridade na primeira linha, descrição e influência abaixo, e a barra com
 * quilometragem/versão na base. A versão anterior punha a imagem numa faixa
 * no topo, o que mudava a silhueta do cartão em relação à prancha.
 */
export function ChassisComponentCard({
  comp,
  spec,
  fabricationCost,
  spareCount,
  projectVersionLabel,
  activeCarTab,
  readOnly,
  repairInFlight,
  onManage,
  onRepair,
}: ChassisComponentCardProps) {
  const condition = comp.condition_pct ?? 100
  const tone = chassisConditionTone(condition)

  /** Custo no formato da prancha: "US$ 300 mil" (não "$300,000"). A prancha
   *  escreve em milhares porque o valor é referência nominal, não caixa. */
  const custo =
    fabricationCost >= 1000
      ? `US$ ${Math.round(fabricationCost / 1000)} mil`
      : `US$ ${fabricationCost.toLocaleString('pt-BR')}`

  return (
    <article className="apx2car-cc" aria-label={spec.name}>
      {/* ARTE À ESQUERDA — altura inteira, como na prancha. Some sozinha se o
          arquivo não existir no catálogo canônico (APEX-ASSET-CANON-01). */}
      <div className="apx2car-cc-media">
        <img
          src={spec.imageUrl}
          alt={`Imagem técnica de ${spec.name}`}
          loading="lazy"
          onError={(e) => {
            e.currentTarget.style.display = 'none'
          }}
        />
        {comp.is_installed && <span className="apx2car-cc-badge">Carro #{activeCarTab}</span>}
      </div>

      <div className="apx2car-cc-body">
        <div className="apx2car-cc-head">
          <h3 className="apx2car-cc-title">{spec.name}</h3>
          <span className={`apx2car-cc-pct ${tone}`}>{Math.round(condition)}%</span>
        </div>

        <p className="apx2car-cc-desc">{spec.description}</p>
        <p className="apx2car-cc-influence">{spec.influence}</p>

        <div
          className="apx2car-cc-meter"
          role="img"
          aria-label={`Integridade: ${Math.round(condition)}%`}
        >
          <span className="apx2car-cc-meter-track">
            <span
              className={`apx2car-cc-meter-fill ${tone}`}
              style={{ width: `${Math.max(0, Math.min(100, condition))}%` }}
            />
          </span>
        </div>

        <div className="apx2car-cc-foot">
          <span className="apx2car-cc-km">
            {Math.round(comp.mileage_km ?? 0).toLocaleString('pt-BR')} km
            {projectVersionLabel ? ` · ${projectVersionLabel}` : ''}
          </span>
          <span className="apx2car-cc-reserves">
            {spareCount > 0 ? `${spareCount} reserva${spareCount > 1 ? 's' : ''}` : 'Sem reserva'}
            {' · '}
            {custo}/nova
          </span>
        </div>

        <div className="apx2car-cc-actions">
          <button type="button" className="apx2car-cc-btn gerenciar" onClick={onManage}>
            <Layers className="apx2car-cc-icon" aria-hidden="true" />
            Gerenciar
          </button>
          {!readOnly && (
            <button
              type="button"
              className="apx2car-cc-btn ghost"
              disabled={condition >= 99 || repairInFlight}
              onClick={onRepair}
            >
              <Wrench className="apx2car-cc-icon" aria-hidden="true" />
              {repairInFlight ? 'Revisando...' : 'Revisar'}
            </button>
          )}
          <button type="button" className="apx2car-cc-btn ghost" onClick={onManage}>
            <History className="apx2car-cc-icon" aria-hidden="true" />
            Histórico
          </button>
          {readOnly && (
            <span className="apx2car-cc-readonly">Temporada arquivada — somente leitura</span>
          )}
        </div>
      </div>
    </article>
  )
}

export { operationalLabel as chassisOperationalLabel }
