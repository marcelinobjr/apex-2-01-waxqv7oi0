import { History, RotateCw, Wrench } from 'lucide-react'
import type { CarComponentRecord } from '@/services/teamManagement'

/**
 * APEX 2.01 — F1A-VIS-06A: catálogo dos 8 componentes de Chassi & Transmissão.
 * Descrições e influências já aprovadas pelo dono; custos de fabricação NÃO
 * vivem aqui — a fonte é CHASSIS_COMPONENT_FABRICATION_REFERENCE_COSTS
 * (economyComponentCosts), recebida via prop. Imagens da pasta estruturas/ do
 * repo oficial de assets (APEX-ASSET-CANON-01); arquivo inexistente = cartão
 * sem mídia via onError, nunca placeholder.
 */
export interface ChassisComponentSpec {
  type: CarComponentRecord['component_type']
  /** Nome canônico do componente. */
  name: string
  description: string
  influence: string
  /** Imagem técnica do repo oficial de assets (estruturas/). */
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

export interface ChassisComponentCardProps {
  comp: CarComponentRecord
  spec: ChassisComponentSpec
  fabricationCost: number
  /** Reservas fisicamente existentes do tipo para o Cockpit consultado (não ilustrativo). */
  spareCount: number
  /** Estoque indisponível (falha de consulta): exibe "Indisponível", não zero. */
  stockUnavailable: boolean
  /** Versão do projeto (P&D) efetivamente associada — null = não comprovada. */
  projectVersionLabel: string | null
  activeCarTab: 1 | 2
  readOnly: boolean
  repairInFlight: boolean
  /** Abre a ficha técnica/banco (origem do Histórico, Revisar e reservas). */
  onManage: () => void
  onRepair: () => void
}

/**
 * Cartão padronizado F1A-VIS-06A (imagem de referência aprovada).
 *
 * Arte à ESQUERDA em caixa integral (object-fit: contain, sem corte nem
 * deformação — padrão comprovado nas rodadas F1A-VIS-04B/05); conteúdo à
 * direita: nome, versão instalada (ou "indisponível"), integridade em
 * destaque com barra, quilometragem, sobressalentes em destaque, custo de
 * fabricação e as ações Substituir / Revisar / Histórico.
 */
export function ChassisComponentCard({
  comp,
  spec,
  fabricationCost,
  spareCount,
  stockUnavailable,
  projectVersionLabel,
  activeCarTab,
  readOnly,
  repairInFlight,
  onManage,
  onRepair,
}: ChassisComponentCardProps) {
  const condition = comp.condition_pct ?? 100
  const tone = chassisConditionTone(condition)

  /** Custo nominal de fabricação de uma nova unidade: "US$ 300.000". */
  const custo = `US$ ${Math.round(fabricationCost).toLocaleString('pt-BR')}`

  const spareLabel = stockUnavailable
    ? 'Estoque indisponível'
    : spareCount > 0
      ? `${spareCount} ${spareCount > 1 ? 'peças' : 'peça'}`
      : 'Nenhuma peça'

  return (
    <article className="apx2car-cc" aria-label={spec.name}>
      {/* ARTE À ESQUERDA, caixa integral — contain (sem corte), como na
          referência aprovada. Some sozinha se o arquivo não existir no
          catálogo canônico (APEX-ASSET-CANON-01). */}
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

        <p className="apx2car-cc-desc">
          {spec.description} <strong>{spec.influence}.</strong>
        </p>

        {/* Versão tecnológica efetivamente instalada — só quando comprovada
            via projeto de fabricação associado (nunca inferida). */}
        <p className="apx2car-cc-version">
          <span className="apx2car-cc-version-label">Versão instalada</span>
          <span className="apx2car-cc-version-value">{projectVersionLabel ?? 'Indisponível'}</span>
        </p>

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

        <div className="apx2car-cc-stats">
          <div className="apx2car-cc-stat">
            <span className="apx2car-cc-stat-label">Quilometragem</span>
            <span className="apx2car-cc-stat-value">
              {Math.round(comp.mileage_km ?? 0).toLocaleString('pt-BR')} km
            </span>
          </div>
          <div className="apx2car-cc-stat">
            <span className="apx2car-cc-stat-label">Sobressalentes</span>
            <span className="apx2car-cc-stat-value accent">{spareLabel}</span>
          </div>
          <div className="apx2car-cc-stat">
            <span className="apx2car-cc-stat-label">Fabricação</span>
            <span className="apx2car-cc-stat-value">{custo}</span>
          </div>
        </div>

        <div className="apx2car-cc-actions">
          <button type="button" className="apx2car-cc-btn primary" onClick={onManage}>
            <RotateCw className="apx2car-cc-icon" aria-hidden="true" />
            Substituir
          </button>
          {!readOnly && (
            <button
              type="button"
              className="apx2car-cc-btn ghost"
              disabled={condition >= 99 || repairInFlight}
              onClick={onRepair}
            >
              <Wrench className="apx2car-cc-icon" aria-hidden="true" />
              {repairInFlight ? 'Revisando…' : 'Revisar'}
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
