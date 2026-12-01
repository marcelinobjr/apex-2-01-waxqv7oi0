/**
 * TeamCard — card de equipe da seleção (Padronização Visual 08)
 *
 * UM componente, DOIS modos:
 *   - `mode="view"`  → passo Universo: ficha da EQUIPE (histórico, OVR,
 *                       características do carro). Nada editável.
 *   - `mode="edit"`  → passo Escalações: edita os 3 pilotos e o motor.
 *
 * VISUAL (referência aprovada)
 * ----------------------------
 * Fundo escuro de baixa transparência, contorno ciano luminoso na selecionada,
 * emblema oficial, nome em destaque, barra segmentada de competitividade,
 * posição ("1ª força"). Titulares em ciano; reserva em dourado.
 *
 * DADOS: todos reais, nenhum inventado aqui.
 *   - OVR da equipe .. `forcaDaEquipe` = carro × 0,65 + média dos titulares
 *                       × 0,35 — a MESMA fórmula do `buildCompetitorsList`
 *                       que o motor de corrida usa. Por isso a ordem do card
 *                       é a ordem da pista.
 *   - características . `team.carBaseline` (8 números do catálogo)
 *   - histórico ...... `src/data/teamHistories.ts`
 *   - motor .......... catálogo `engines` (potência, confiabilidade,
 *                       eficiência, potencial, custo)
 *   - piloto ......... `driver.overall` e `driver.sigla` do catálogo
 */
import { useState } from 'react'
import { Check, Pencil, X } from 'lucide-react'
import { drivers, engines, teams, type Team } from '@/data/game'
import { CountryFlag } from '@/components/career/CountryFlag'
import { TeamEmblemAvatar } from '@/components/career/GridLineupControls'
import { historicoDaEquipe, textoDeTitulos } from '@/data/teamHistories'

/** Força de uma equipe — mesma composição do motor de corrida. */
export function forcaDaEquipe(
  teamId: string,
  driver1Id?: string | null,
  driver2Id?: string | null,
): number {
  const team = teams.find((t) => t.id === teamId)
  const car = team
    ? (team.carBaseline.aeroDownforce +
        team.carBaseline.aeroEfficiency +
        team.carBaseline.mechanicalGrip +
        team.carBaseline.chassisBalance +
        team.carBaseline.brakingPerformance) /
      5
    : 70
  const ovr = (id?: string | null) => drivers.find((d) => d.id === id)?.overall ?? 70
  const media = (ovr(driver1Id) + ovr(driver2Id)) / 2
  return car * 0.65 + media * 0.35
}

/**
 * As 5 características que formam o OVR, com nome em português.
 *
 * São exatamente as 5 que entram na conta da força — as outras 3 do catálogo
 * (pneu, térmica, confiabilidade) existem e são mostradas à parte, marcadas,
 * para o número não parecer arbitrário.
 */
const CARRO_PRINCIPAL: Array<{ chave: keyof Team['carBaseline']; rotulo: string }> = [
  { chave: 'aeroDownforce', rotulo: 'Aerodinâmica' },
  { chave: 'aeroEfficiency', rotulo: 'Eficiência aero' },
  { chave: 'mechanicalGrip', rotulo: 'Aderência' },
  { chave: 'chassisBalance', rotulo: 'Equilíbrio' },
  { chave: 'brakingPerformance', rotulo: 'Freios' },
]

const CARRO_EXTRA: Array<{ chave: keyof Team['carBaseline']; rotulo: string }> = [
  { chave: 'tyrePreservation', rotulo: 'Pneus' },
  { chave: 'thermalManagement', rotulo: 'Térmica' },
  { chave: 'chassisReliability', rotulo: 'Confiabilidade' },
]

interface Props {
  team: Team | null
  teamName: string
  driver1Id: string
  driver2Id: string
  reserveDriverId?: string | null
  engineId: string
  /** Posição de força entre as equipes participantes (1 = mais forte). */
  position: number
  totalEquipes: number
  selected: boolean
  onSelect?: () => void
  /** `view` = ficha da equipe (Universo). `edit` = edita pilotos (Escalações). */
  mode?: 'view' | 'edit'
  onChangeDriver?: (slot: 'driver1Id' | 'driver2Id' | 'reserveDriverId', driverId: string) => void
  onChangeEngine?: (engineId: string) => void
  /**
   * Onde cada piloto está hoje: `driverId -> "McLaren · CARRO 1"`.
   * Usado pelo seletor para oferecer a TROCA em vez de bloquear.
   */
  ondeEsta?: Record<string, string>
  /** Nota curta no rodapé (ex.: campeonato da equipe). */
  nota?: string
}

/** Ciano da referência. Um só lugar — não há dois cianos na tela. */
export const CIANO = '#22d3ee'
export const DOURADO = '#e0b341'

function nomeMotor(engineId?: string | null): string {
  if (!engineId) return 'Não definido'
  return engines.find((e) => e.id === engineId)?.nome || 'Fornecedor não identificado'
}

/** Cor por nota: fraco em âmbar, forte em ciano. Nunca "vermelho de erro". */
function corDaNota(n: number): string {
  if (n >= 88) return CIANO
  if (n >= 78) return '#7dd3fc'
  if (n >= 68) return '#e2e8f0'
  return '#f59e0b'
}

/* ------------------------------------------------------------------ */
/* Barra de uma característica                                         */
/* ------------------------------------------------------------------ */

function BarraCaracteristica({ rotulo, valor }: { rotulo: string; valor: number }) {
  return (
    <div className="min-w-0">
      <div className="flex items-baseline justify-between gap-1">
        <span className="text-[9px] text-muted-foreground truncate">{rotulo}</span>
        <span className="text-[9px] font-mono shrink-0" style={{ color: corDaNota(valor) }}>
          {valor}
        </span>
      </div>
      <div className="h-[3px] rounded-full mt-0.5 overflow-hidden bg-white/[0.09]">
        <div
          className="h-full rounded-full"
          style={{ width: `${Math.max(4, Math.min(100, valor))}%`, background: corDaNota(valor) }}
        />
      </div>
    </div>
  )
}

/* ------------------------------------------------------------------ */
/* Linha de piloto                                                     */
/* ------------------------------------------------------------------ */

interface LinhaPilotoProps {
  driverId?: string | null
  funcao: string
  reserva?: boolean
  mode: 'view' | 'edit'
  onEditar?: () => void
}

function LinhaPiloto({ driverId, funcao, reserva, mode, onEditar }: LinhaPilotoProps) {
  const d = drivers.find((x) => x.id === driverId)
  const cor = reserva ? DOURADO : CIANO

  return (
    <div className="flex items-center gap-2.5 py-1.5 min-w-0">
      <CountryFlag codigo={d?.codigoPais} width={22} />
      {/* Sigla oficial dentro do círculo */}
      <span
        className="inline-flex items-center justify-center rounded-full text-[9px] font-bold font-mono shrink-0"
        style={{
          width: 28,
          height: 28,
          color: cor,
          border: `1px solid ${cor}55`,
          background: `${cor}14`,
        }}
      >
        {d?.sigla || '—'}
      </span>
      <div className="min-w-0 flex-1">
        <div className="text-[12px] font-semibold truncate leading-tight">
          {d?.nome || 'Vaga aberta'}
        </div>
        <div className="text-[9px] uppercase tracking-wider leading-tight" style={{ color: cor }}>
          {funcao}
        </div>
      </div>
      <span
        className="text-[11px] font-mono shrink-0"
        style={{ color: cor }}
        title="Overall do catálogo"
      >
        OVR {d?.overall ?? '—'}
      </span>
      {mode === 'edit' && (
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation()
            onEditar?.()
          }}
          className="shrink-0 p-1 rounded text-muted-foreground hover:text-foreground hover:bg-white/5"
          title="Alterar piloto"
          aria-label={`Alterar ${funcao}`}
        >
          <Pencil className="w-3 h-3" />
        </button>
      )}
    </div>
  )
}

/* ------------------------------------------------------------------ */
/* Seletor pesquisável de piloto                                       */
/* ------------------------------------------------------------------ */

interface SeletorProps {
  titulo: string
  /** Onde cada piloto está hoje: id -> "McLaren · CARRO 1". */
  ondeEsta: Record<string, string>
  atualId?: string | null
  onEscolher: (driverId: string) => void
  onFechar: () => void
}

function SeletorPiloto({ titulo, ondeEsta, atualId, onEscolher, onFechar }: SeletorProps) {
  const [busca, setBusca] = useState('')
  const termo = busca.trim().toLowerCase()

  // Ordem alfabética por nome, sem acento influenciar a posição.
  const lista = drivers
    .filter((d) => {
      if (!termo) return true
      return (
        d.nome.toLowerCase().includes(termo) ||
        (d.sigla || '').toLowerCase().includes(termo)
      )
    })
    .slice()
    .sort((a, b) => a.nome.localeCompare(b.nome, 'pt-BR'))

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/70 p-0 sm:p-4"
      onClick={onFechar}
    >
      <div
        className="w-full sm:max-w-md max-h-[85dvh] flex flex-col rounded-t-2xl sm:rounded-xl border border-white/10 bg-[#0b1220]"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="p-3 border-b border-white/10 flex items-center justify-between gap-2">
          <span className="text-xs uppercase tracking-wider text-muted-foreground">{titulo}</span>
          <button type="button" onClick={onFechar} className="p-1 text-muted-foreground">
            <X className="w-4 h-4" />
          </button>
        </div>
        <div className="p-2 border-b border-white/5">
          <input
            autoFocus
            value={busca}
            onChange={(e) => setBusca(e.target.value)}
            placeholder="Buscar piloto…"
            className="w-full bg-white/5 border border-white/10 rounded px-2.5 py-1.5 text-xs outline-none focus:border-cyan-400/50"
          />
        </div>
        <div className="overflow-y-auto divide-y divide-white/5">
          {lista.length === 0 && (
            <div className="p-4 text-xs text-muted-foreground">Nenhum piloto encontrado.</div>
          )}
          {lista.map((d) => {
            /*
              TROCA DIRETA (decisão do proprietário, 01/12).

              Antes, piloto já escalado aparecia BLOQUEADO. Agora aparece
              normalmente e o seletor diz ONDE ele está. Escolher um piloto
              ocupado faz a TROCA: ele vem para esta vaga e o piloto que estava
              aqui assume a vaga dele. Ninguém fica sem piloto e nenhum nome
              aleatório entra no grid.
            */
            const onde = ondeEsta[d.id]
            const ehEste = d.id === atualId
            return (
              <button
                key={d.id}
                type="button"
                onClick={() => {
                  onEscolher(d.id)
                  onFechar()
                }}
                className="w-full flex items-center gap-2.5 px-3 py-2 text-left hover:bg-white/5"
              >
                <CountryFlag codigo={d.codigoPais} width={20} />
                <span className="inline-flex items-center justify-center rounded-full text-[9px] font-bold font-mono shrink-0 w-7 h-7 border border-white/15 text-muted-foreground">
                  {d.sigla}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[12px]">{d.nome}</span>
                  {onde && !ehEste && (
                    <span className="block text-[9px] truncate" style={{ color: DOURADO }}>
                      Trocar com {onde}
                    </span>
                  )}
                </span>
                <span className="font-mono text-[11px] shrink-0" style={{ color: CIANO }}>
                  {d.overall}
                </span>
                {ehEste && <Check className="w-3.5 h-3.5 shrink-0" style={{ color: CIANO }} />}
              </button>
            )
          })}
        </div>
      </div>
    </div>
  )
}

/* ------------------------------------------------------------------ */
/* Seletor de motor — emblema grande + características                 */
/* ------------------------------------------------------------------ */

function SeletorMotor({
  atualId,
  onEscolher,
  onFechar,
}: {
  atualId?: string | null
  onEscolher: (engineId: string) => void
  onFechar: () => void
}) {
  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/70 p-0 sm:p-4"
      onClick={onFechar}
    >
      <div
        className="w-full sm:max-w-lg max-h-[85dvh] flex flex-col rounded-t-2xl sm:rounded-xl border border-white/10 bg-[#0b1220]"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="p-3 border-b border-white/10 flex items-center justify-between gap-2">
          <span className="text-xs uppercase tracking-wider text-muted-foreground">
            Fornecedor de motor
          </span>
          <button type="button" onClick={onFechar} className="p-1 text-muted-foreground">
            <X className="w-4 h-4" />
          </button>
        </div>
        <div className="overflow-y-auto divide-y divide-white/5">
          {engines.map((e) => (
            <button
              key={e.id}
              type="button"
              onClick={() => {
                onEscolher(e.id)
                onFechar()
              }}
              className="w-full px-3 py-2.5 text-left hover:bg-white/5"
            >
              <div className="flex items-center gap-3">
                {/*
                  EMBLEMA DO MOTOR — fundo claro de propósito.
                  As imagens do catálogo são logotipos com fundo branco
                  (295×128). Num card escuro elas somem; numa placa clara
                  ficam legíveis, como num painel de fornecedores.
                */}
                <span className="shrink-0 inline-flex items-center justify-center rounded-md bg-white px-2 py-1">
                  <img
                    src={e.imagem}
                    alt={`Emblema ${e.nome}`}
                    className="h-6 object-contain"
                    loading="lazy"
                    onError={(ev) => {
                      ev.currentTarget.style.display = 'none'
                    }}
                  />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block text-[12px] font-semibold truncate">{e.nome}</span>
                  <span className="block text-[9px] text-muted-foreground truncate">
                    {e.pais}
                  </span>
                </span>
                <span
                  className="text-[10px] font-mono shrink-0 rounded px-1.5 py-0.5"
                  style={{
                    color: e.custo === 'Alto' ? DOURADO : CIANO,
                    background:
                      e.custo === 'Alto' ? 'rgba(224,179,65,0.12)' : 'rgba(34,211,238,0.10)',
                  }}
                >
                  {e.custo}
                </span>
                {e.id === atualId && (
                  <Check className="w-3.5 h-3.5 shrink-0" style={{ color: CIANO }} />
                )}
              </div>
              <div className="mt-1.5 grid grid-cols-2 gap-x-3 gap-y-1">
                <BarraCaracteristica rotulo="Potência" valor={e.potencia} />
                <BarraCaracteristica rotulo="Confiabilidade" valor={e.confiabilidade} />
                <BarraCaracteristica rotulo="Eficiência" valor={e.eficiencia} />
                <BarraCaracteristica rotulo="Potencial" valor={e.potencial} />
              </div>
            </button>
          ))}
        </div>
      </div>
    </div>
  )
}

/* ------------------------------------------------------------------ */
/* Card                                                               */
/* ------------------------------------------------------------------ */

export function TeamCard({
  team,
  teamName,
  driver1Id,
  driver2Id,
  reserveDriverId,
  engineId,
  position,
  totalEquipes,
  selected,
  onSelect,
  mode = 'view',
  onChangeDriver,
  onChangeEngine,
  ondeEsta = {},
  nota,
}: Props) {
  const [editando, setEditando] = useState<
    null | 'driver1Id' | 'driver2Id' | 'reserveDriverId' | 'motor'
  >(null)

  const forca = forcaDaEquipe(team?.id || '', driver1Id, driver2Id)
  // Barra relativa ao melhor do grid desta carreira (100% = a mais forte).
  const pctBarra = Math.max(8, Math.min(100, Math.round((forca / 95) * 100)))
  const editavel = mode === 'edit'
  const historico = historicoDaEquipe(team?.id)
  const motor = engines.find((e) => e.id === engineId)

  return (
    <>
      <div
        onClick={onSelect}
        role={onSelect ? 'button' : undefined}
        tabIndex={onSelect ? 0 : undefined}
        onKeyDown={(e) => {
          if (onSelect && (e.key === 'Enter' || e.key === ' ')) {
            e.preventDefault()
            onSelect()
          }
        }}
        className={`relative rounded-xl p-3.5 transition-colors min-w-0 ${
          onSelect ? 'cursor-pointer' : 'cursor-default'
        }`}
        style={{
          background: selected ? 'rgba(13,26,42,0.92)' : 'rgba(10,18,30,0.72)',
          border: `1px solid ${selected ? CIANO : 'rgba(255,255,255,0.08)'}`,
          boxShadow: selected ? `0 0 0 1px ${CIANO}66, 0 0 18px -4px ${CIANO}80` : 'none',
        }}
      >
        {/* Cabeçalho: emblema, nome, país, seleção + OVR da equipe */}
        <div className="flex items-start gap-2.5 min-w-0">
          {team && <TeamEmblemAvatar team={team} />}
          <div className="min-w-0 flex-1">
            <div className="font-heading font-bold text-sm tracking-wide truncate uppercase">
              {teamName}
            </div>
            <div className="flex items-center gap-1.5 min-w-0">
              <span className="text-[10px] text-muted-foreground truncate">
                {team?.pais || '—'}
                {historico.desde ? ` · desde ${historico.desde}` : ''}
              </span>
              {editavel && onChangeEngine && (
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation()
                    setEditando('motor')
                  }}
                  className="p-0.5 rounded text-muted-foreground hover:text-foreground"
                  title="Alterar fornecedor de motor"
                  aria-label="Alterar fornecedor de motor"
                >
                  <Pencil className="w-2.5 h-2.5" />
                </button>
              )}
            </div>
          </div>
          {/* OVR da equipe — calculado, não digitado */}
          <div className="text-right shrink-0">
            <div
              className="font-heading font-bold text-lg leading-none"
              style={{ color: corDaNota(forca) }}
              title="Overall da equipe: carro 65% + média dos titulares 35%"
            >
              {forca.toFixed(1)}
            </div>
            <div className="text-[7px] uppercase tracking-[0.14em] text-muted-foreground">
              OVR
            </div>
          </div>
          {selected && (
            <span
              className="inline-flex items-center justify-center rounded-full shrink-0"
              style={{
                width: 18,
                height: 18,
                background: `${CIANO}22`,
                border: `1px solid ${CIANO}`,
              }}
            >
              <Check className="w-3 h-3" style={{ color: CIANO }} />
            </span>
          )}
        </div>

        {/* Competitividade */}
        <div className="mt-2.5">
          <div className="flex items-center justify-between mb-1">
            <span className="text-[8px] uppercase tracking-[0.14em] text-muted-foreground">
              Competitividade
            </span>
            <span className="text-[9px] font-semibold" style={{ color: CIANO }}>
              {position}ª força
            </span>
          </div>
          {/* Barra segmentada */}
          <div className="flex items-center gap-[2px] h-1.5">
            {Array.from({ length: 20 }).map((_, i) => {
              const ativo = i < Math.round(pctBarra / 5)
              return (
                <span
                  key={i}
                  className="flex-1 rounded-[1px]"
                  style={{
                    background: ativo ? CIANO : 'rgba(255,255,255,0.09)',
                    opacity: ativo ? 0.55 + (i / 20) * 0.45 : 1,
                  }}
                />
              )
            })}
          </div>
          <div className="text-[8px] text-muted-foreground mt-0.5">
            {position} de {totalEquipes} no grid
          </div>
        </div>

        {/*
          DOIS CONTEÚDOS, UM CARD.

          `view` (Universo) mostra a EQUIPE: histórico e características do
          carro. `edit` (Escalações) mostra os PILOTOS, que é o que se edita
          ali. Antes os dois passos mostravam a mesma coisa — era a duplicação
          que o proprietário apontou em 01/12.
        */}
        {mode === 'view' ? (
          <>
            {historico.resumo && (
              <p className="mt-2.5 text-[10px] leading-snug text-muted-foreground">
                {historico.resumo}
              </p>
            )}

            <div className="mt-2 flex flex-wrap items-center gap-1">
              <span
                className="text-[8px] uppercase tracking-wider rounded px-1.5 py-0.5"
                style={{
                  color: historico.titulos ? DOURADO : 'rgba(255,255,255,0.45)',
                  background: historico.titulos
                    ? 'rgba(224,179,65,0.12)'
                    : 'rgba(255,255,255,0.05)',
                }}
              >
                {textoDeTitulos(historico.titulos)}
              </span>
              {motor && (
                <span className="text-[8px] rounded px-1.5 py-0.5 bg-white/5 text-muted-foreground">
                  Motor {motor.nome} · Pot {motor.potencia} · Conf {motor.confiabilidade}
                </span>
              )}
            </div>

            {/* Características — as 5 que formam o OVR + as 3 de comportamento */}
            <div className="mt-2.5">
              <div className="text-[8px] uppercase tracking-[0.14em] text-muted-foreground mb-1">
                Carro
              </div>
              <div className="grid grid-cols-2 gap-x-3 gap-y-1.5">
                {CARRO_PRINCIPAL.map((c) => (
                  <BarraCaracteristica
                    key={c.chave}
                    rotulo={c.rotulo}
                    valor={team?.carBaseline?.[c.chave] ?? 70}
                  />
                ))}
              </div>
              <div className="mt-1.5 pt-1.5 border-t border-white/[0.06] grid grid-cols-3 gap-x-3 gap-y-1.5">
                {CARRO_EXTRA.map((c) => (
                  <BarraCaracteristica
                    key={c.chave}
                    rotulo={c.rotulo}
                    valor={team?.carBaseline?.[c.chave] ?? 70}
                  />
                ))}
              </div>
            </div>
          </>
        ) : (
          <div className="mt-2 divide-y divide-white/[0.06]">
            <LinhaPiloto
              driverId={driver1Id}
              funcao="CARRO 1"
              mode={mode}
              onEditar={() => setEditando('driver1Id')}
            />
            <LinhaPiloto
              driverId={driver2Id}
              funcao="CARRO 2"
              mode={mode}
              onEditar={() => setEditando('driver2Id')}
            />
            <LinhaPiloto
              driverId={reserveDriverId}
              funcao="PILOTO RESERVA"
              reserva
              mode={mode}
              onEditar={() => setEditando('reserveDriverId')}
            />
          </div>
        )}

        {nota && <div className="mt-2 text-[9px] text-muted-foreground">{nota}</div>}
      </div>

      {editando === 'motor' && onChangeEngine && (
        <SeletorMotor
          atualId={engineId}
          onEscolher={(id) => onChangeEngine(id)}
          onFechar={() => setEditando(null)}
        />
      )}

      {editando && editando !== 'motor' && onChangeDriver && (
        <SeletorPiloto
          titulo={
            editando === 'driver1Id'
              ? 'Escolher piloto do Carro 1'
              : editando === 'driver2Id'
                ? 'Escolher piloto do Carro 2'
                : 'Escolher piloto reserva'
          }
          ondeEsta={ondeEsta}
          atualId={
            editando === 'driver1Id'
              ? driver1Id
              : editando === 'driver2Id'
                ? driver2Id
                : reserveDriverId
          }
          onEscolher={(id) => onChangeDriver(editando, id)}
          onFechar={() => setEditando(null)}
        />
      )}
    </>
  )
}

export default TeamCard
