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
    description:
      'Controla o fluxo de ar sob o monoposto, contribuindo para a geração de carga aerodinâmica.',
    influence: 'aderência, estabilidade e velocidade em curvas.',
    imageUrl: `${ASSET_BASE}/Assoalho.jpg`,
  },
  {
    type: 'diffuser',
    name: 'Difusor traseiro',
    description:
      'Promove a expansão controlada do fluxo de ar sob o carro, contribuindo para a eficiência aerodinâmica.',
    influence: 'aderência traseira e estabilidade.',
    imageUrl: `${ASSET_BASE}/Difusor_traseiro.jpg`,
  },
  {
    type: 'brakes',
    name: 'Sistema de freios de carbono',
    description:
      'Conjunto de discos, pastilhas, pinças e sistemas de refrigeração projetados para frenagens de alta intensidade.',
    influence: 'eficiência de frenagem, precisão e confiabilidade.',
    imageUrl: `${ASSET_BASE}/Freio.jpg`,
  },
  {
    type: 'front_wing',
    name: 'Asa dianteira',
    description:
      'Gera carga aerodinâmica sobre o eixo dianteiro e direciona o fluxo de ar para os demais componentes.',
    influence: 'precisão direcional e equilíbrio aerodinâmico.',
    imageUrl: `${ASSET_BASE}/Asa_Dianteira.jpg`,
  },
  {
    type: 'rear_wing',
    name: 'Asa traseira',
    description:
      'Gera carga aerodinâmica traseira, equilibrando aderência e resistência ao avanço.',
    influence: 'estabilidade, velocidade em curvas e velocidade máxima.',
    imageUrl: `${ASSET_BASE}/Asa_Traseira.jpg`,
  },
  {
    type: 'gearbox',
    name: 'Transmissão & câmbio de 8 velocidades',
    description:
      'Transfere o torque da unidade de potência às rodas traseiras por meio de trocas sequenciais de marcha.',
    influence: 'aceleração, retomadas e confiabilidade.',
    imageUrl: `${ASSET_BASE}/Transmissao.jpg`,
  },
  {
    type: 'sidepods',
    name: 'Laterais & radiadores',
    description:
      'Direcionam o fluxo de ar e promovem a remoção de calor dos sistemas internos do monoposto.',
    influence: 'refrigeração, eficiência aerodinâmica e confiabilidade.',
    imageUrl: `${ASSET_BASE}/Laterais.jpg`,
  },
  {
    type: 'suspension',
    name: 'Suspensão Push-rod',
    description:
      'Transmite os movimentos das rodas aos conjuntos internos de molas e amortecedores por meio de hastes.',
    influence: 'aderência mecânica, estabilidade, controle da altura e conservação dos pneus.',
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
 * Cartão padronizado do prancha 04.03-R: mesma gramática para os 8
 * componentes — imagem técnica (some via onError se inexistente), descrição,
 * influência, integridade condicional, km, versão do projeto, reservas
 * reais e custo de fabricação como referência NOMINAL.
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
  const wear = Math.max(0, Math.round((100 - condition) * 10) / 10)

  return (
    <article className="apx2car-r-card" aria-label={spec.name}>
      <div className="apx2car-r-media">
        <img
          src={spec.imageUrl}
          alt={`Imagem técnica de ${spec.name}`}
          loading="lazy"
          onError={(e) => {
            // Cartão fica sem mídia quando o arquivo não existe no catálogo
            // canônico — nunca placeholder de IA (APEX-ASSET-CANON-01).
            e.currentTarget.style.display = 'none'
          }}
        />
        {comp.is_installed && (
          <span className="apx2car-r-badge">Instalado · Carro #{activeCarTab}</span>
        )}
      </div>

      <div className="apx2car-r-body">
        <h3 className="apx2car-r-title">{spec.name}</h3>

        <p className="apx2car-r-desc">{spec.description}</p>
        <p className="apx2car-r-influence">
          <strong>Influência:</strong> {spec.influence}
        </p>

        {/* Integridade condicional (verde/âmbar/vermelho) */}
        <div className="apx2car-r-meter" role="img" aria-label={`Integridade: ${condition}%`}>
          <span className="apx2car-r-meter-track">
            <span
              className={`apx2car-r-meter-fill ${tone}`}
              style={{ width: `${Math.max(0, Math.min(100, condition))}%` }}
            />
          </span>
          <span className="apx2car-r-meter-text">Integridade {condition}%</span>
        </div>

        <dl className="apx2car-r-stats">
          <div className="apx2car-r-stat">
            <dt>Quilometragem</dt>
            <dd>{(comp.mileage_km || 0).toLocaleString('pt-BR')} km</dd>
          </div>
          <div className="apx2car-r-stat">
            <dt>Versão do projeto</dt>
            <dd>{projectVersionLabel ?? 'Não disponível'}</dd>
          </div>
          <div className="apx2car-r-stat">
            <dt>Reservas em banco</dt>
            <dd>{spareCount > 0 ? `${spareCount} unidade(s)` : 'Nenhuma'}</dd>
          </div>
          <div className="apx2car-r-stat">
            <dt>Estado</dt>
            <dd>{operationalLabel(comp)}</dd>
          </div>
          <div className="apx2car-r-stat wide">
            <dt>Fabricação (referência)</dt>
            <dd>
              US$ {fabricationCost.toLocaleString('pt-BR')}
              <span className="apx2car-r-stat-note"> — valor nominal da futura fabricação</span>
            </dd>
          </div>
        </dl>

        <div className="apx2car-r-actions">
          <button type="button" className="apx2car-r-btn manage" onClick={onManage}>
            <Layers className="apx2car-r-icon" aria-hidden="true" />
            Gerenciar
          </button>
          {!readOnly && (
            <button
              type="button"
              className="apx2car-r-btn ghost"
              disabled={condition >= 99 || repairInFlight}
              onClick={onRepair}
            >
              <Wrench className="apx2car-r-icon" aria-hidden="true" />
              {repairInFlight ? 'Revisando...' : 'Revisar'}
            </button>
          )}
          <button type="button" className="apx2car-r-btn ghost" onClick={onManage}>
            <History className="apx2car-r-icon" aria-hidden="true" />
            Histórico
          </button>
          {readOnly && (
            <span className="apx2car-r-readonly">Temporada arquivada — somente leitura</span>
          )}
        </div>
      </div>
    </article>
  )
}

export { operationalLabel as chassisOperationalLabel }
