/**
 * TeamSelectionCard — card de equipe na seleção (AJUSTE DE INTERFACE 06)
 *
 * O QUE ELE SUBSTITUI
 * -------------------
 * O wizard mostrava `pil_0069 · pil_0003` — ID técnico cru, sem nome e sem
 * foto. O jogador escolhia a equipe sabendo o nome dela, mas não quem ia pilotar.
 *
 * O QUE ELE MOSTRA AGORA
 * ----------------------
 *   - emblema e nome da equipe;
 *   - foto circular (~40px) de cada titular, com o nome;
 *   - reserva identificado como reserva, com foto e nome;
 *   - fornecedor de motor pelo NOME (nunca `ENG-0005`).
 *
 * A foto vem do catálogo canônico (`getDriverPortrait`, mapeamento 1:1 conferido
 * para os 188 pilotos). Sem foto, avatar neutro — nunca quebra, nunca mostra id.
 */
import { ShieldCheck } from 'lucide-react'
import type { Team } from '@/data/game'
import { getDriverPortrait } from '@/data/driverResolver'
import { getPortraitFocus, PORTRAIT_ZOOM } from '@/data/driverPortraitFocus'
import { drivers, engines } from '@/data/game'
import { TeamEmblemAvatar } from '@/components/career/GridLineupControls'
import { AVATAR_NEUTRO } from './ArchetypeCard'

/** Nome do piloto a partir do ID. ID desconhecido devolve texto neutro, nunca o id. */
function nomePiloto(driverId?: string | null): string {
  if (!driverId) return 'Vaga aberta'
  return drivers.find((d) => d.id === driverId)?.nome || 'Piloto não identificado'
}

/** Nome do motor a partir do ID. Nunca devolve `ENG-XXXX`. */
function nomeMotor(engineId?: string | null): string {
  if (!engineId) return 'Não definido'
  return engines.find((e) => e.id === engineId)?.nome || 'Fornecedor não identificado'
}

interface PilotoAvatarProps {
  driverId?: string | null
  size?: number
}

/**
 * Foto circular do piloto, com o ROSTO centralizado.
 *
 * O QUE MUDOU E POR QUÊ
 * --------------------
 * O retrato oficial é de CORPO INTEIRO. Com `object-fit: cover` e recorte
 * central (o padrão), o círculo mostrava o TRONCO e cortava a cabeça. Agora o
 * ponto do rosto de cada piloto (medido arquivo a arquivo em
 * `data/driverPortraitFocus.ts`) é centralizado no círculo:
 *
 *   1. `object-position: x% y%` põe o rosto no centro do quadro visível;
 *   2. `PORTRAIT_ZOOM` amplia para enquadrar cabeça e ombros, não o corpo todo.
 *
 * Vale para os 188 pilotos do catálogo. Piloto procedural (`gen_*`) e imagem
 * que falha caem no padrão mediano e, em último caso, no avatar neutro — nunca
 * num círculo vazio.
 */
export function PilotoAvatar({ driverId, size = 40 }: PilotoAvatarProps) {
  const src = driverId ? getDriverPortrait(driverId) : AVATAR_NEUTRO
  const foco = getPortraitFocus(driverId)

  /**
   * ENQUADRAMENTO EXATO DO ROSTO
   *
   * `object-position` + `transform: scale()` NÃO centraliza: o
   * `object-position` alinha a fração da IMAGEM com a mesma fração da CAIXA
   * (o rosto em y=0,24 fica a 24% do círculo, não no meio), e o `scale` com
   * `transform-origin` naquele ponto mantém o ponto parado. Resultado: rosto
   * alto e torto.
   *
   * Aqui a conta é direta, e é a mesma que validei fora do navegador:
   *   - a imagem é desenhada com altura = N * círculo (N = PORTRAIT_ZOOM);
   *   - o ponto (fx, fy) da imagem é deslocado para o CENTRO do círculo;
   *   - sobra é recortada pelo `overflow: hidden` do círculo.
   *
   * As posições são presas nas bordas: nunca aparece faixa vazia, mesmo com
   * rosto muito alto (pilotos com retrato diferente do padrão).
   */
  /**
   * ZOOM MÍNIMO NECESSÁRIO — o ajuste que faz o rosto ficar mesmo no centro.
   *
   * Para o rosto cair no CENTRO do círculo, a imagem tem de ser grande o
   * bastante para que o topo dela fique ACIMA do topo do círculo:
   *   top = size/2 - fy * altura  <  0   =>   altura > size / (2*fy)
   *
   * A conta exata esbarra no limite: com `altura = size/(2*fy)` o resultado é
   * `top = 0` — o rosto fica na BORDA superior, não no centro. Era esse o
   * defeito. Por isso 25% de folga (`1.25`): o topo passa para dentro da área
   * recortada e o rosto cai de fato no meio.
   *
   * Rosto muito alto (fy = 0,13 existe no catálogo) exigia zoom 3,85; com a
   * folga fica ~4,8 — imperceptível num círculo de 24-40px.
   */
  const fySeguro = Math.min(0.5, Math.max(0.05, foco.y))
  const zoomNecessario = 1.25 / (2 * fySeguro)
  const zoom = Math.max(PORTRAIT_ZOOM, zoomNecessario)

  const altura = size * zoom
  // Proporção do retrato oficial (~1.78 — 943x1672).
  const largura = altura / 1.78

  const left = Math.min(0, Math.max(size - largura, size / 2 - foco.x * largura))
  const top = Math.min(0, Math.max(size - altura, size / 2 - foco.y * altura))

  return (
    <span
      className="rounded-full overflow-hidden shrink-0 bg-muted ring-1 ring-border/40 inline-block relative"
      style={{ width: size, height: size }}
    >
      <img
        src={src || AVATAR_NEUTRO}
        alt={nomePiloto(driverId)}
        loading="lazy"
        style={{
          position: 'absolute',
          width: largura,
          height: altura,
          left,
          top,
          objectFit: 'cover',
          display: 'block',
        }}
        onError={(e) => {
          const img = e.currentTarget
          if (img.dataset.fallback !== '1') {
            img.dataset.fallback = '1'
            img.src = AVATAR_NEUTRO
            // Avatar neutro é quadrado: volta ao enquadramento simples.
            img.style.width = `${size}px`
            img.style.height = `${size}px`
            img.style.left = '0px'
            img.style.top = '0px'
          }
        }}
      />
    </span>
  )
}

interface Props {
  team: Team | null
  teamName: string
  driver1Id: string
  driver2Id: string
  reserveDriverId?: string | null
  engineId: string
  selected: boolean
  onSelect: () => void
  /** Texto extra no rodapé (ex.: contagem de contratos do universo). */
  nota?: string
}

export function TeamSelectionCard({
  team,
  teamName,
  driver1Id,
  driver2Id,
  reserveDriverId,
  engineId,
  selected,
  onSelect,
  nota,
}: Props) {
  return (
    <button
      type="button"
      onClick={onSelect}
      aria-pressed={selected}
      className={[
        'text-left rounded-xl border p-3 transition-colors w-full flex flex-col gap-2.5',
        selected ? 'border-primary bg-primary/10' : 'border-border/40 hover:border-border',
      ].join(' ')}
    >
      {/* Emblema + nome + motor */}
      <div className="flex items-center gap-2 min-w-0">
        {team && <TeamEmblemAvatar team={team} />}
        <div className="min-w-0 flex-1">
          <div className="font-semibold text-sm truncate">{teamName}</div>
          <div className="text-[10px] text-muted-foreground truncate">
            Motor: {nomeMotor(engineId)}
          </div>
        </div>
        {selected && <ShieldCheck className="w-4 h-4 text-primary shrink-0" />}
      </div>

      {/* Titulares */}
      <div className="space-y-1.5">
        {[driver1Id, driver2Id].map((id, i) => (
          <div key={`${id}-${i}`} className="flex items-center gap-2 min-w-0">
            <PilotoAvatar driverId={id} size={28} />
            <div className="min-w-0">
              <div className="text-[11px] font-medium truncate leading-tight">{nomePiloto(id)}</div>
              <div className="text-[9px] uppercase tracking-wider text-muted-foreground leading-tight">
                Carro {i + 1}
              </div>
            </div>
          </div>
        ))}
      </div>

      {/* Reserva — identificado como reserva */}
      <div className="flex items-center gap-2 min-w-0 border-t border-border/25 pt-1.5">
        <PilotoAvatar driverId={reserveDriverId} size={24} />
        <div className="min-w-0">
          <div className="text-[11px] truncate leading-tight">{nomePiloto(reserveDriverId)}</div>
          <div className="text-[9px] uppercase tracking-wider text-amber-400/80 leading-tight">
            Piloto reserva
          </div>
        </div>
      </div>

      {nota && <div className="text-[9px] text-muted-foreground">{nota}</div>}
    </button>
  )
}

export { nomePiloto, nomeMotor }
