/**
 * EngineMarketPanel — etapa 4 (Motores) da Carreira Personalizada
 * REDESIGN-MOTORES (01/12/2026)
 *
 * TRÊS COLUNAS (25% / 50% / 25%):
 *   esquerda .. equipes do campeonato (universo dos passos anteriores)
 *   centro .... painel de decisão da combinação equipe+motor e, embaixo,
 *               comparador independente A × B
 *   direita ... catálogo de fornecedores
 *
 * REGRA DE OURO DESTE PAINEL
 * --------------------------
 * Clicar num fornecedor NÃO grava nada. Ele monta a combinação PRETENDIDA e
 * mostra ao lado da ATUAL. Só "Salvar combinação" grava, e grava no rascunho
 * da carreira (`lineups[teamId].engineId`) — o mesmo campo que o resto do
 * wizard já usava. Não há contrato, custo nem movimentação financeira aqui:
 * a criação da carreira continua sendo o único ponto que persiste.
 *
 * O QUE É DADO REAL E O QUE É "A DEFINIR"
 * ---------------------------------------
 * Real, do catálogo (`engines`): potência, confiabilidade, eficiência,
 * potencial, país e a FAIXA de custo (Baixo/Médio/Alto).
 * Derivado, calculado daqui: quantidade de equipes atendidas (contagem no
 * universo configurado) e o tipo de fornecimento (fábrica quando o nome da
 * equipe é o mesmo do motor; cliente nos demais casos).
 * "A definir": custo anual em dinheiro e vigência contratual — não existe
 * esse campo em nenhum lugar do projeto, e inventar número de contrato para
 * preencher painel é o tipo de promessa falsa que o proprietário já rejeitou.
 */
import { useMemo, useState } from 'react'
import { AlertTriangle, Check, RotateCcw, Save, Search } from 'lucide-react'
import { engines, teams, type Engine, type Team } from '@/data/game'
import { TeamEmblemAvatar } from '@/components/career/GridLineupControls'
import { Button } from '@/components/ui/button'

const CIANO = '#22d3ee'
const DOURADO = '#e0b341'
const VERMELHO_F1 = '#e10600'
const VERDE_VANTAGEM = '#4ade80'
const VERMELHO_DESVANTAGEM = '#f87171'

export interface EquipeDoUniverso {
  teamId: string
  nota: string // 'F1' | 'APEX Challenger'
}

interface Props {
  equipes: EquipeDoUniverso[]
  /** Motor gravado no rascunho: `teamId -> engineId`. */
  motoresPorEquipe: Record<string, string | undefined>
  /** Grava a combinação no rascunho da carreira. */
  onSalvarCombinacao: (teamId: string, engineId: string) => void
  /** Avisa o wizard que existe alteração não salva (protege o "Próximo"). */
  onUnsavedChange?: (dirty: boolean) => void
}

/* ------------------------------------------------------------------ */
/* Utilidades visuais                                                  */
/* ------------------------------------------------------------------ */

function corDaNota(n: number): string {
  if (n >= 88) return CIANO
  if (n >= 78) return '#7dd3fc'
  if (n >= 68) return '#e2e8f0'
  return '#f59e0b'
}

function Barra({ rotulo, valor }: { rotulo: string; valor: number }) {
  return (
    <div className="min-w-0">
      <div className="flex items-baseline justify-between gap-2">
        <span className="text-[11px] text-muted-foreground truncate">{rotulo}</span>
        <span className="text-[11px] font-mono shrink-0" style={{ color: corDaNota(valor) }}>
          {valor}
        </span>
      </div>
      <div className="h-1.5 rounded-full mt-1 overflow-hidden bg-white/[0.09]">
        <div
          className="h-full rounded-full transition-all"
          style={{ width: `${Math.max(3, valor)}%`, background: corDaNota(valor) }}
        />
      </div>
    </div>
  )
}

function emblemaMotor(en: Engine, altura = 24) {
  return (
    <span className="shrink-0 inline-flex items-center justify-center rounded bg-white px-1.5 py-1">
      <img
        src={en.imagem}
        alt={`Logotipo ${en.nome}`}
        className="object-contain"
        style={{ height: altura }}
        loading="lazy"
        onError={(ev) => {
          ev.currentTarget.style.display = 'none'
        }}
      />
    </span>
  )
}

/** Fábrica quando a equipe e o motor têm o mesmo nome — Mercedes/Mercedes. */
function tipoDeFornecimento(team: Team | undefined, en: Engine): string {
  if (!team) return 'A definir'
  const n = (s: string) => s.trim().toLowerCase()
  return n(team.nome) === n(en.nome) ? 'Fábrica' : 'Cliente'
}

function trofeuDeCategoria(nota: string): { texto: string; cor: string } {
  return nota === 'F1' ? { texto: 'F1', cor: VERMELHO_F1 } : { texto: 'Challenger', cor: DOURADO }
}

/* ------------------------------------------------------------------ */
/* Painel                                                             */
/* ------------------------------------------------------------------ */

export function EngineMarketPanel({
  equipes,
  motoresPorEquipe,
  onSalvarCombinacao,
  onUnsavedChange,
}: Props) {
  const [buscaEquipe, setBuscaEquipe] = useState('')
  const [filtroCategoria, setFiltroCategoria] = useState<'todas' | 'F1' | 'APEX Challenger'>(
    'todas',
  )
  const [buscaMotor, setBuscaMotor] = useState('')

  const [equipeSel, setEquipeSel] = useState<string>(equipes[0]?.teamId || '')
  /** Motor PRETENDIDO. Começa igual ao gravado da equipe selecionada. */
  const [motorPretendido, setMotorPretendido] = useState<string>(
    () => motoresPorEquipe[equipes[0]?.teamId || ''] || '',
  )
  /** Troca de equipe pendente de confirmação (havia alteração não salva). */
  const [confirmarTroca, setConfirmarTroca] = useState<string | null>(null)

  // Comparador — estado PRÓPRIO, não toca em nenhuma equipe.
  const [motorA, setMotorA] = useState<string>(engines[0]?.id || '')
  const [motorB, setMotorB] = useState<string>(engines[1]?.id || engines[0]?.id || '')

  const equipeAtual = teams.find((t) => t.id === equipeSel)
  const motorGravadoId = motoresPorEquipe[equipeSel] || equipeAtual?.engineId || ''
  const motorGravado = engines.find((e) => e.id === motorGravadoId)
  const motorNovo = engines.find((e) => e.id === motorPretendido)
  const alterado = motorPretendido !== motorGravadoId

  /** Quantas equipes do universo usam cada motor (contagem real). */
  const equipesPorMotor = useMemo(() => {
    const mapa: Record<string, number> = {}
    for (const e of equipes) {
      const id = motoresPorEquipe[e.teamId] || teams.find((t) => t.id === e.teamId)?.engineId
      if (!id) continue
      mapa[id] = (mapa[id] || 0) + 1
    }
    return mapa
  }, [equipes, motoresPorEquipe])

  const listaEquipes = useMemo(() => {
    const termo = buscaEquipe.trim().toLowerCase()
    return equipes.filter((e) => {
      if (filtroCategoria !== 'todas' && e.nota !== filtroCategoria) return false
      if (!termo) return true
      const t = teams.find((x) => x.id === e.teamId)
      return (t?.nome || '').toLowerCase().includes(termo)
    })
  }, [equipes, buscaEquipe, filtroCategoria])

  const listaMotores = useMemo(() => {
    const termo = buscaMotor.trim().toLowerCase()
    if (!termo) return engines
    return engines.filter(
      (e) => e.nome.toLowerCase().includes(termo) || (e.pais || '').toLowerCase().includes(termo),
    )
  }, [buscaMotor])

  const categorias = useMemo(() => {
    const set = new Set(equipes.map((e) => e.nota))
    return Array.from(set)
  }, [equipes])

  /** Seleciona equipe; se houver alteração não salva, pede confirmação. */
  const selecionarEquipe = (teamId: string) => {
    if (teamId === equipeSel) return
    if (alterado) {
      setConfirmarTroca(teamId)
      return
    }
    setEquipeSel(teamId)
    setMotorPretendido(
      motoresPorEquipe[teamId] || teams.find((t) => t.id === teamId)?.engineId || '',
    )
  }

  const confirmarSaida = () => {
    if (!confirmarTroca) return
    const teamId = confirmarTroca
    setEquipeSel(teamId)
    setMotorPretendido(
      motoresPorEquipe[teamId] || teams.find((t) => t.id === teamId)?.engineId || '',
    )
    setConfirmarTroca(null)
    onUnsavedChange?.(false)
  }

  const salvar = () => {
    if (!equipeSel || !motorPretendido || !alterado) return
    onSalvarCombinacao(equipeSel, motorPretendido)
    onUnsavedChange?.(false)
  }

  const restaurar = () => {
    setMotorPretendido(motorGravadoId)
    onUnsavedChange?.(false)
  }

  const escolherFornecedor = (engineId: string) => {
    setMotorPretendido(engineId)
    onUnsavedChange?.(engineId !== motorGravadoId)
  }

  const A = engines.find((e) => e.id === motorA)
  const B = engines.find((e) => e.id === motorB)

  return (
    <div className="grid grid-cols-1 xl:grid-cols-[minmax(260px,25%)_minmax(0,1fr)_minmax(260px,25%)] gap-3 items-start">
      {/* ============================ COLUNA ESQUERDA ============================ */}
      <section
        className="rounded-xl border min-w-0"
        style={{ background: 'rgba(10,18,30,0.72)', borderColor: 'rgba(255,255,255,0.08)' }}
      >
        <div className="p-3 border-b border-white/[0.07]">
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-[11px] uppercase tracking-[0.12em] text-muted-foreground font-semibold">
              Equipes do campeonato
            </h3>
            <span className="text-[11px] font-mono" style={{ color: CIANO }}>
              {equipes.length}
            </span>
          </div>
          <div className="mt-2 relative">
            <Search className="w-3.5 h-3.5 absolute left-2 top-1/2 -translate-y-1/2 text-muted-foreground" />
            <input
              value={buscaEquipe}
              onChange={(e) => setBuscaEquipe(e.target.value)}
              placeholder="Pesquisar equipe…"
              className="w-full pl-7 pr-2 py-1.5 text-[11px] rounded bg-white/5 border border-white/10 outline-none focus:border-cyan-400/50"
            />
          </div>
          {categorias.length > 1 && (
            <div className="mt-2 flex gap-1">
              {(['todas', ...categorias] as const).map((c) => (
                <button
                  key={c}
                  type="button"
                  onClick={() => setFiltroCategoria(c as 'todas' | 'F1' | 'APEX Challenger')}
                  className="px-1.5 py-0.5 rounded text-[9px] uppercase tracking-wider border transition-colors"
                  style={{
                    borderColor: filtroCategoria === c ? CIANO : 'rgba(255,255,255,0.12)',
                    color: filtroCategoria === c ? CIANO : 'rgba(255,255,255,0.55)',
                    background: filtroCategoria === c ? 'rgba(34,211,238,0.10)' : 'transparent',
                  }}
                >
                  {c === 'todas' ? 'Todas' : c === 'F1' ? 'F1' : 'Challenger'}
                </button>
              ))}
            </div>
          )}
        </div>

        <div className="max-h-[430px] overflow-y-auto divide-y divide-white/[0.05]">
          {listaEquipes.length === 0 && (
            <div className="p-4 text-[11px] text-muted-foreground">Nenhuma equipe encontrada.</div>
          )}
          {listaEquipes.map((e) => {
            const t = teams.find((x) => x.id === e.teamId)
            const enId = motoresPorEquipe[e.teamId] || t?.engineId || ''
            const en = engines.find((x) => x.id === enId)
            const cat = trofeuDeCategoria(e.nota)
            const ativa = e.teamId === equipeSel
            return (
              <button
                key={e.teamId}
                type="button"
                onClick={() => selecionarEquipe(e.teamId)}
                className="w-full text-left px-2.5 py-2 transition-colors"
                style={{
                  background: ativa ? 'rgba(34,211,238,0.08)' : 'transparent',
                  boxShadow: ativa ? `inset 2px 0 0 ${CIANO}` : 'none',
                }}
              >
                <div className="flex items-center gap-2 min-w-0">
                  {t && <TeamEmblemAvatar team={t} />}
                  <div className="min-w-0 flex-1">
                    <div className="text-[11px] font-semibold truncate leading-tight">
                      {t?.nome || 'Equipe'}
                    </div>
                    <div className="flex items-center gap-1 mt-0.5">
                      <span
                        className="text-[8px] uppercase tracking-wider rounded px-1 py-0.5 shrink-0"
                        style={{ color: cat.cor, background: `${cat.cor}1f` }}
                      >
                        {cat.texto}
                      </span>
                      <span className="text-[9px] text-muted-foreground truncate">
                        {t?.pais || '—'}
                      </span>
                    </div>
                  </div>
                </div>
                <div className="mt-1 flex items-center gap-1.5 pl-0.5">
                  {en ? (
                    <>
                      <img
                        src={en.imagem}
                        alt=""
                        className="h-3.5 object-contain rounded-sm bg-white px-0.5"
                        loading="lazy"
                        onError={(ev) => {
                          ev.currentTarget.style.display = 'none'
                        }}
                      />
                      <span className="text-[9px] text-muted-foreground truncate">{en.nome}</span>
                    </>
                  ) : (
                    <span className="text-[9px]" style={{ color: DOURADO }}>
                      Sem motor definido
                    </span>
                  )}
                </div>
              </button>
            )
          })}
        </div>
      </section>

      {/* ============================ COLUNA CENTRAL ============================ */}
      <div className="space-y-3 min-w-0">
        {/* ---------- Painel de decisão ---------- */}
        <section
          className="rounded-xl border p-3.5 min-w-0"
          style={{
            background: 'rgba(13,26,42,0.85)',
            borderColor: alterado ? CIANO : 'rgba(255,255,255,0.08)',
            boxShadow: alterado ? `0 0 0 1px ${CIANO}55, 0 0 22px -8px ${CIANO}` : 'none',
          }}
        >
          {!equipeAtual ? (
            <div className="py-8 text-center text-sm text-muted-foreground">
              Selecione uma equipe à esquerda para ver a motorização.
            </div>
          ) : (
            <>
              {/* Identificação da combinação */}
              <div className="flex flex-wrap items-center gap-2">
                <TeamEmblemAvatar team={equipeAtual} />
                <div className="min-w-0">
                  <div className="font-heading font-bold text-sm uppercase tracking-wide truncate">
                    {equipeAtual.nome}
                  </div>
                  <div className="text-[10px] text-muted-foreground">
                    {equipeAtual.pais} · {motorNovo?.nome || 'motor não definido'}
                  </div>
                </div>
                <div className="ml-auto flex items-center gap-1.5">
                  {alterado ? (
                    <span
                      className="text-[9px] uppercase tracking-wider rounded px-1.5 py-0.5"
                      style={{ color: DOURADO, background: `${DOURADO}1f` }}
                    >
                      Alteração não salva
                    </span>
                  ) : (
                    <span
                      className="text-[9px] uppercase tracking-wider rounded px-1.5 py-0.5 inline-flex items-center gap-1"
                      style={{ color: CIANO, background: `${CIANO}14` }}
                    >
                      <Check className="w-2.5 h-2.5" /> Salvo
                    </span>
                  )}
                </div>
              </div>

              {/* Imagem do carro — asset original do repositório */}
              <div className="mt-3 rounded-lg overflow-hidden border border-white/[0.07] bg-black/30">
                <img
                  src={`https://raw.githubusercontent.com/marcelinobjr/apex-gp-manager-2-0-skuogw348/main/equipes/equipe_${carNumber(equipeAtual.id)}.jpg`}
                  alt={`Carro da equipe ${equipeAtual.nome}`}
                  className="w-full object-cover"
                  style={{ aspectRatio: '1774 / 887' }}
                  loading="lazy"
                  onError={(ev) => {
                    const box = ev.currentTarget.parentElement
                    if (box) box.style.display = 'none'
                  }}
                />
              </div>

              {/* Atual × Pretendido */}
              <div className="mt-3 grid grid-cols-1 sm:grid-cols-2 gap-2">
                <div
                  className="rounded-lg border p-2 min-w-0"
                  style={{
                    borderColor: 'rgba(255,255,255,0.10)',
                    background: 'rgba(255,255,255,0.02)',
                  }}
                >
                  <div className="text-[9px] uppercase tracking-wider text-muted-foreground mb-1">
                    Motor atual
                  </div>
                  {motorGravado ? (
                    <div className="flex items-center gap-2 min-w-0">
                      {emblemaMotor(motorGravado, 18)}
                      <span className="text-[11px] font-semibold truncate">
                        {motorGravado.nome}
                      </span>
                    </div>
                  ) : (
                    <span className="text-[11px]" style={{ color: DOURADO }}>
                      Não definido
                    </span>
                  )}
                </div>
                <div
                  className="rounded-lg border p-2 min-w-0"
                  style={{
                    borderColor: alterado ? CIANO : 'rgba(255,255,255,0.10)',
                    background: alterado ? `${CIANO}0d` : 'rgba(255,255,255,0.02)',
                  }}
                >
                  <div
                    className="text-[9px] uppercase tracking-wider mb-1"
                    style={{ color: alterado ? CIANO : undefined }}
                  >
                    Motor pretendido
                  </div>
                  {motorNovo ? (
                    <div className="flex items-center gap-2 min-w-0">
                      {emblemaMotor(motorNovo, 18)}
                      <span className="text-[11px] font-semibold truncate">{motorNovo.nome}</span>
                    </div>
                  ) : (
                    <span className="text-[11px] text-muted-foreground">Escolha na direita</span>
                  )}
                </div>
              </div>

              {/* Características técnicas do PRETENDIDO */}
              {motorNovo && (
                <>
                  <div className="mt-3">
                    <div className="text-[10px] uppercase tracking-[0.12em] text-muted-foreground mb-1.5">
                      Desempenho — {motorNovo.nome}
                    </div>
                    <div className="grid grid-cols-2 gap-x-4 gap-y-2">
                      <Barra rotulo="Potência" valor={motorNovo.potencia} />
                      <Barra rotulo="Confiabilidade" valor={motorNovo.confiabilidade} />
                      <Barra rotulo="Eficiência" valor={motorNovo.eficiencia} />
                      <Barra rotulo="Potencial" valor={motorNovo.potencial} />
                    </div>
                  </div>

                  {/* Características comerciais */}
                  <div className="mt-3 rounded-lg border border-white/[0.08] p-2.5">
                    <div className="text-[10px] uppercase tracking-[0.12em] text-muted-foreground mb-1.5">
                      Fornecimento
                    </div>
                    <div className="grid grid-cols-2 gap-y-1.5 text-[11px]">
                      <span className="text-muted-foreground">Tipo</span>
                      <span className="font-semibold text-right">
                        {tipoDeFornecimento(equipeAtual, motorNovo)}
                      </span>
                      <span className="text-muted-foreground">Faixa de custo</span>
                      <span
                        className="font-semibold text-right"
                        style={{ color: motorNovo.custo === 'Alto' ? DOURADO : CIANO }}
                      >
                        {motorNovo.custo}
                      </span>
                      <span className="text-muted-foreground">Custo anual</span>
                      <span className="text-right text-muted-foreground">A definir</span>
                      <span className="text-muted-foreground">Vigência</span>
                      <span className="text-right text-muted-foreground">A definir</span>
                      <span className="text-muted-foreground">Equipes atendidas</span>
                      <span className="font-semibold text-right">
                        {equipesPorMotor[motorNovo.id] || 0}
                      </span>
                    </div>
                    <p className="mt-1.5 text-[9px] leading-snug text-muted-foreground">
                      Custo anual e vigência ainda não existem no catálogo — por isso ficam em "A
                      definir" em vez de um número inventado.
                    </p>
                  </div>

                  {/* Comandos */}
                  <div className="mt-3 flex items-center gap-2">
                    <Button
                      size="sm"
                      variant="outline"
                      disabled={!alterado}
                      onClick={restaurar}
                      className="gap-1"
                    >
                      <RotateCcw className="w-3.5 h-3.5" /> Restaurar
                    </Button>
                    <Button
                      size="sm"
                      disabled={!alterado}
                      onClick={salvar}
                      className="gap-1 font-semibold"
                      style={{ background: '#0891b2', color: '#04141c' }}
                    >
                      <Save className="w-3.5 h-3.5" /> Salvar combinação
                    </Button>
                  </div>
                </>
              )}
            </>
          )}
        </section>

        {/* ---------- Comparador A × B ---------- */}
        <section
          className="rounded-xl border p-3.5 min-w-0"
          style={{ background: 'rgba(10,18,30,0.72)', borderColor: 'rgba(255,255,255,0.08)' }}
        >
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-[11px] uppercase tracking-[0.12em] text-muted-foreground font-semibold">
              Comparação entre motores
            </h3>
            <span className="text-[9px] text-muted-foreground">não altera nenhuma equipe</span>
          </div>

          <div className="mt-2 grid grid-cols-2 gap-2">
            <label className="block min-w-0">
              <span className="text-[9px] uppercase tracking-wider text-muted-foreground">
                Motor A
              </span>
              <select
                value={motorA}
                onChange={(e) => setMotorA(e.target.value)}
                className="mt-0.5 w-full bg-background border border-white/10 rounded px-2 py-1 text-[11px]"
              >
                {engines.map((en) => (
                  <option key={en.id} value={en.id}>
                    {en.nome}
                  </option>
                ))}
              </select>
            </label>
            <label className="block min-w-0">
              <span className="text-[9px] uppercase tracking-wider text-muted-foreground">
                Motor B
              </span>
              <select
                value={motorB}
                onChange={(e) => setMotorB(e.target.value)}
                className="mt-0.5 w-full bg-background border border-white/10 rounded px-2 py-1 text-[11px]"
              >
                {engines.map((en) => (
                  <option key={en.id} value={en.id}>
                    {en.nome}
                  </option>
                ))}
              </select>
            </label>
          </div>

          {A && B && (
            <div className="mt-2.5">
              <div className="grid grid-cols-[1fr_auto_1fr] items-center gap-2 pb-1.5 border-b border-white/[0.07]">
                <div className="flex items-center gap-1.5 min-w-0 justify-start">
                  {emblemaMotor(A, 16)}
                  <span className="text-[11px] font-semibold truncate">{A.nome}</span>
                </div>
                <span className="text-[9px] text-muted-foreground">vs</span>
                <div className="flex items-center gap-1.5 min-w-0 justify-end">
                  <span className="text-[11px] font-semibold truncate">{B.nome}</span>
                  {emblemaMotor(B, 16)}
                </div>
              </div>

              {[
                { rotulo: 'Potência', a: A.potencia, b: B.potencia },
                { rotulo: 'Confiabilidade', a: A.confiabilidade, b: B.confiabilidade },
                { rotulo: 'Eficiência', a: A.eficiencia, b: B.eficiencia },
                { rotulo: 'Potencial', a: A.potencial, b: B.potencial },
              ].map((d) => {
                const dif = d.b - d.a
                const cor =
                  dif > 0
                    ? VERDE_VANTAGEM
                    : dif < 0
                      ? VERMELHO_DESVANTAGEM
                      : 'rgba(255,255,255,0.55)'
                return (
                  <div
                    key={d.rotulo}
                    className="grid grid-cols-[1fr_auto_1fr] items-center gap-2 py-1 border-b border-white/[0.04] last:border-0"
                  >
                    <span className="font-mono text-[11px]" style={{ color: corDaNota(d.a) }}>
                      {d.a}
                    </span>
                    <div className="text-center min-w-[92px]">
                      <div className="text-[9px] text-muted-foreground leading-none">
                        {d.rotulo}
                      </div>
                      <div
                        className="font-mono text-[10px] leading-none mt-0.5"
                        style={{ color: cor }}
                      >
                        {dif > 0 ? `+${dif}` : dif === 0 ? '0' : dif}
                      </div>
                    </div>
                    <span
                      className="font-mono text-[11px] text-right"
                      style={{ color: corDaNota(d.b) }}
                    >
                      {d.b}
                    </span>
                  </div>
                )
              })}

              {/* Faixa de custo: menor é vantagem financeira */}
              <div className="grid grid-cols-[1fr_auto_1fr] items-center gap-2 py-1">
                <span
                  className="text-[10px] font-semibold"
                  style={{ color: A.custo === 'Alto' ? DOURADO : CIANO }}
                >
                  {A.custo}
                </span>
                <div className="text-center min-w-[92px]">
                  <div className="text-[9px] text-muted-foreground leading-none">Custo</div>
                  <div className="font-mono text-[10px] leading-none mt-0.5 text-muted-foreground">
                    {custoOrdem(A) === custoOrdem(B)
                      ? '0'
                      : custoOrdem(B) < custoOrdem(A)
                        ? 'B menor'
                        : 'A menor'}
                  </div>
                </div>
                <span
                  className="text-[10px] font-semibold text-right"
                  style={{ color: B.custo === 'Alto' ? DOURADO : CIANO }}
                >
                  {B.custo}
                </span>
              </div>
              <p className="mt-1 text-[9px] text-muted-foreground">
                Diferenças em relação ao Motor A (B − A). Custo anual em dinheiro não existe no
                catálogo; a comparação usa a faixa Baixo/Médio/Alto, onde menor é vantagem.
              </p>
            </div>
          )}
        </section>
      </div>

      {/* ============================ COLUNA DIREITA ============================ */}
      <section
        className="rounded-xl border min-w-0"
        style={{ background: 'rgba(10,18,30,0.72)', borderColor: 'rgba(255,255,255,0.08)' }}
      >
        <div className="p-3 border-b border-white/[0.07]">
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-[11px] uppercase tracking-[0.12em] text-muted-foreground font-semibold">
              Motores do catálogo
            </h3>
            <span className="text-[11px] font-mono" style={{ color: CIANO }}>
              {engines.length}
            </span>
          </div>
          <div className="mt-2 relative">
            <Search className="w-3.5 h-3.5 absolute left-2 top-1/2 -translate-y-1/2 text-muted-foreground" />
            <input
              value={buscaMotor}
              onChange={(e) => setBuscaMotor(e.target.value)}
              placeholder="Pesquisar fornecedor…"
              className="w-full pl-7 pr-2 py-1.5 text-[11px] rounded bg-white/5 border border-white/10 outline-none focus:border-cyan-400/50"
            />
          </div>
        </div>

        <div className="max-h-[720px] overflow-y-auto divide-y divide-white/[0.05]">
          {listaMotores.map((en) => {
            const ativo = en.id === motorPretendido
            const gravado = en.id === motorGravadoId
            return (
              <button
                key={en.id}
                type="button"
                onClick={() => escolherFornecedor(en.id)}
                className="w-full text-left px-2.5 py-2 transition-colors hover:bg-white/[0.03]"
                style={{
                  background: ativo ? 'rgba(34,211,238,0.08)' : 'transparent',
                  boxShadow: ativo ? `inset 2px 0 0 ${CIANO}` : 'none',
                }}
              >
                <div className="flex items-center gap-2 min-w-0">
                  {emblemaMotor(en, 18)}
                  <div className="min-w-0 flex-1">
                    <div className="text-[11px] font-semibold truncate leading-tight">
                      {en.nome}
                    </div>
                    <div className="text-[9px] text-muted-foreground truncate">{en.pais}</div>
                  </div>
                  <span
                    className="text-[8px] uppercase tracking-wider rounded px-1 py-0.5 shrink-0"
                    style={{
                      color: en.custo === 'Alto' ? DOURADO : CIANO,
                      background: en.custo === 'Alto' ? `${DOURADO}1f` : `${CIANO}14`,
                    }}
                  >
                    {en.custo}
                  </span>
                  {gravado && (
                    <span
                      className="text-[8px] uppercase tracking-wider shrink-0"
                      style={{ color: 'rgba(255,255,255,0.45)' }}
                      title="É o motor atual desta equipe"
                    >
                      atual
                    </span>
                  )}
                </div>
                <div className="mt-1 grid grid-cols-4 gap-1.5 text-center">
                  {[
                    { r: 'Pot', v: en.potencia },
                    { r: 'Conf', v: en.confiabilidade },
                    { r: 'Efic', v: en.eficiencia },
                    { r: 'Potl', v: en.potencial },
                  ].map((x) => (
                    <div key={x.r}>
                      <div className="text-[8px] text-muted-foreground leading-none">{x.r}</div>
                      <div
                        className="text-[10px] font-mono leading-tight"
                        style={{ color: corDaNota(x.v) }}
                      >
                        {x.v}
                      </div>
                    </div>
                  ))}
                </div>
              </button>
            )
          })}
        </div>
      </section>

      {/* Confirmação de perda de alteração ao trocar de equipe */}
      {confirmarTroca && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4"
          onClick={() => setConfirmarTroca(null)}
        >
          <div
            className="w-full max-w-sm rounded-xl border border-white/10 bg-[#0b1220] p-4"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center gap-2 mb-2">
              <AlertTriangle className="w-4 h-4" style={{ color: DOURADO }} />
              <span className="text-sm font-semibold">Alteração não salva</span>
            </div>
            <p className="text-[11px] text-muted-foreground">
              A troca de motor de{' '}
              <strong>{teams.find((t) => t.id === equipeSel)?.nome || 'equipe'}</strong> ainda não
              foi salva. Se continuar, ela será descartada.
            </p>
            <div className="mt-3 flex justify-end gap-2">
              <Button size="sm" variant="outline" onClick={() => setConfirmarTroca(null)}>
                Voltar
              </Button>
              <Button size="sm" onClick={confirmarSaida}>
                Descartar
              </Button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}

/** Número do arquivo de carro no repositório (mesmo mapa canônico do resolver). */
function carNumber(teamId: string): string {
  const mapa: Record<string, string> = {
    team_0001: '0019',
    team_0002: '0018',
    team_0003: '0011',
    team_0004: '0023',
    team_0005: '0005',
    team_0006: '0006',
    team_0007: '0028',
    team_0008: '0022',
    team_0009: '0013',
    team_0010: '0003',
    team_0011: '0009',
    team_0012: '0021',
    team_0013: '0014',
    team_0014: '0016',
    team_0015: '0004',
    team_0016: '0008',
    team_0017: '0020',
    team_0018: '0017',
    team_0019: '0027',
    team_0020: '0007',
    team_0021: '0010',
    team_0022: '0001',
    team_0023: '0002',
    team_0024: '0012',
    team_0025: '0015',
    team_0026: '0024',
    team_0027: '0025',
    team_0028: '0026',
    team_0029: '0029',
    team_0030: '0030',
    team_0031: '0031',
    team_0032: '0032',
    team_0033: '0033',
  }
  return mapa[teamId] || teamId.replace(/\D/g, '').padStart(4, '0')
}

/** Ordem da faixa de custo (menor = mais barata). */
function custoOrdem(en: Engine): number {
  return en.custo === 'Baixo' ? 1 : en.custo === 'Médio' ? 2 : 3
}

export default EngineMarketPanel
