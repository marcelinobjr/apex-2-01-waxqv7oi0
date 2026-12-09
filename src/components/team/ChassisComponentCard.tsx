import { useEffect, useState } from 'react'
import { History, ImageOff, RotateCw, Wrench } from 'lucide-react'
import type { CarComponentRecord } from '@/services/teamManagement'

/**
 * APEX 2.01 — F1A-VIS-06B (R2): catálogo dos 8 componentes de Chassi &
 * Transmissão, com imagens técnicas da pasta estruturas/ do repo oficial de
 * assets (APEX-ASSET-CANON-01). A grafia dos arquivos é a que está no repo —
 * incluindo `suspensão.jpg` (minúscula e com acento; não existe "Suspensao").
 * Custos de fabricação NÃO vivem aqui: a fonte é
 * CHASSIS_COMPONENT_FABRICATION_REFERENCE_COSTS (economyComponentCosts),
 * recebida via prop. Arquivo inexistente = cartão sem mídia via onError,
 * nunca placeholder.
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
    imageUrl: `${ASSET_BASE}/suspensão.jpg`,
  },
]

/** Verde ≥70, âmbar 40–69, vermelho <40 — mesma régua canônica da página. */
export function chassisConditionTone(condition: number): 'green' | 'amber' | 'red' {
  if (condition >= 70) return 'green'
  if (condition >= 40) return 'amber'
  return 'red'
}

const TONE_TO_CLASS = {
  green: 'is-ok',
  amber: 'is-warn',
  red: 'is-bad',
} as const

export interface ChassisComponentCardProps {
  comp: CarComponentRecord
  spec: ChassisComponentSpec
  fabricationCost: number
  /** Reservas fisicamente existentes do tipo (estoque compartilhado, não ilustrativo). */
  spareCount: number
  /** Estoque indisponível (falha de consulta): exibe "Indisponível", não zero. */
  stockUnavailable: boolean
  /** Versão do projeto (P&D) efetivamente associada — null = não comprovada. */
  projectVersionLabel: string | null
  activeCarTab: 1 | 2
  readOnly: boolean
  repairInFlight: boolean
  /** Abre a ficha técnica/banco (origem do Substituir, Revisar e Histórico). */
  onManage: () => void
  onRepair: () => void
}

/**
 * Cartão padronizado F1A-VIS-06B (layout aprovado pelo dono):
 * CABEÇALHO = nome + integridade percentual à direita; Descrição técnica +
 * influência; ÁREA INTERMEDIÁRIA = arte técnica (contain, sem corte) + versão
 * instalada (rótulo/valor separados) + barra gráfica de integridade;
 * INDICADORES = três colunas (Quilometragem | Sobressalentes | Fabricação)
 * com rótulos menores e valores em destaque, sobressalentes em ciano;
 * RODAPÉ = Substituir / Revisar / Histórico, callbacks preservados.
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
  const toneClass = TONE_TO_CLASS[tone]
  const [mediaFailed, setMediaFailed] = useState(false)
  // Troca de cockpit/família reexibe a imagem (o spec anterior pode ter falhado).
  useEffect(() => {
    setMediaFailed(false)
  }, [spec.imageUrl])

  /** Custo nominal de fabricação de uma nova unidade: "US$ 300.000". */
  const custo = `US$ ${Math.round(fabricationCost).toLocaleString('pt-BR')}`

  // Estoque indisponível (falha de consulta) ≠ zero reservas: rótulos distintos.
  const spareLabel = stockUnavailable
    ? 'Indisponível'
    : `${spareCount} ${spareCount === 1 ? 'peça' : 'peças'}`
  const spareToneClass = stockUnavailable ? 'is-muted' : spareCount > 0 ? 'is-cyan' : 'is-muted'

  return (
    <article className="apx2car-cc" aria-label={spec.name}>
      {/* CABEÇALHO: nome + integridade em destaque à direita. */}
      <div className="apx2car-cc-head">
        <h3 className="apx2car-cc-name">{spec.name}</h3>
        <span className={`apx2car-cc-integrity ${toneClass}`}>{Math.round(condition)}%</span>
      </div>

      <p className="apx2car-cc-desc">{spec.description}</p>
      <p className="apx2car-cc-desc">
        <strong>Influência:</strong> {spec.influence}
      </p>

      {/* ÁREA INTERMEDIÁRIA: arte técnica à esquerda (contain, proporção
          preservada — some sozinha via onError se o asset faltar) e, à direita,
          versão instalada (rótulo/valor separados) + barra de integridade. */}
      <div className="apx2car-cc-body">
        <div className="apx2car-cc-media">
          {!mediaFailed && (
            <img
              src={spec.imageUrl}
              alt={`Imagem técnica de ${spec.name}`}
              width={96}
              height={96}
              loading="lazy"
              onError={() => setMediaFailed(true)}
            />
          )}
          {comp.is_installed && <span className="apx2car-cc-badge">Carro #{activeCarTab}</span>}
        </div>

        <div className="apx2car-cc-meta">
          <p className="apx2car-cc-version">
            <span className="apx2car-cc-version-label">Versão instalada</span>
            <span className={`apx2car-cc-version-value ${projectVersionLabel ? '' : 'is-na'}`}>
              {projectVersionLabel ?? 'Indisponível'}
            </span>
          </p>
          <div
            className="apx2car-cc-bar"
            role="progressbar"
            aria-valuenow={Math.round(condition)}
            aria-valuemin={0}
            aria-valuemax={100}
            aria-label={`Integridade de ${spec.name}`}
          >
            <span
              className={`apx2car-cc-bar-fill ${toneClass}`}
              style={{ width: `${Math.max(0, Math.min(100, condition))}%` }}
            />
          </div>
          {mediaFailed && (
            <p className="apx2car-cc-hint">
              <ImageOff className="apx2car-cc-hint-icon" aria-hidden="true" />
              Sem imagem no catálogo canônico
            </p>
          )}
        </div>
      </div>

      {/* INDICADORES: três colunas lado a lado — rótulos menores, valores
          em destaque; sobressalentes em ciano quando há reservas. */}
      <div className="apx2car-cc-stats">
        <div className="apx2car-cc-stat">
          <span className="apx2car-cc-stat-label">Quilometragem</span>
          <span className="apx2car-cc-stat-value">
            {Math.round(comp.mileage_km ?? 0).toLocaleString('pt-BR')} km
          </span>
        </div>
        <div className="apx2car-cc-stat">
          <span className="apx2car-cc-stat-label">Sobressalentes</span>
          <span className={`apx2car-cc-stat-value ${spareToneClass}`}>{spareLabel}</span>
        </div>
        <div className="apx2car-cc-stat">
          <span className="apx2car-cc-stat-label">Fabricação</span>
          <span className="apx2car-cc-stat-value">{custo}</span>
        </div>
      </div>

      {/* RODAPÉ: Substituir / Revisar / Histórico — callbacks preservados. */}
      <div className="apx2car-cc-foot">
        <button type="button" className="apx2car-cc-btn apx2car-cc-btn--primary" onClick={onManage}>
          <RotateCw className="apx2car-cc-icon" aria-hidden="true" />
          Substituir
        </button>
        {!readOnly && (
          <button
            type="button"
            className="apx2car-cc-btn"
            disabled={condition >= 99 || repairInFlight}
            onClick={onRepair}
          >
            <Wrench className="apx2car-cc-icon" aria-hidden="true" />
            {repairInFlight ? 'Revisando…' : 'Revisar'}
          </button>
        )}
        <button type="button" className="apx2car-cc-btn" onClick={onManage}>
          <History className="apx2car-cc-icon" aria-hidden="true" />
          Histórico
        </button>
        {readOnly && (
          <span className="apx2car-cc-readonly">Temporada arquivada — somente leitura</span>
        )}
      </div>
    </article>
  )
}
