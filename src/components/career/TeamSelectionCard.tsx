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
import { CountryFlag } from '@/components/career/CountryFlag'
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
/**
 * Marca do piloto: a BANDEIRA do país, no lugar do retrato.
 *
 * DECISÃO DO PROPRIETÁRIO (01/12): a foto não funciona em círculo pequeno —
 * os retratos são de corpo inteiro e o rosto não cabe de forma decente em 24 a
 * 40 px. A bandeira identifica melhor, não depende de enquadramento e é o
 * padrão que a própria F1 usa na TV.
 *
 * O retrato continua no catálogo e é usado onde há espaço (perfil, grid,
 * resultado oficial) — aqui, no card compacto, é a bandeira.
 */
export function PilotoAvatar({ driverId, size = 40 }: PilotoAvatarProps) {
  const codigo = driverId ? drivers.find((d) => d.id === driverId)?.codigoPais : null
  return <CountryFlag codigo={codigo} width={size} rodada />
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
