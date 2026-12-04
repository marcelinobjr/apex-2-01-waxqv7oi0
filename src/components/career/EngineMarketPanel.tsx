/**
 * EngineMarketPanel — etapa 4 (Motores) da Carreira Personalizada
 * REDESIGN-MOTORES v1 (01/12) → REFINAMENTO-FINAL (01/12)
 *
 * DESKTOP — três colunas 25 / 50 / 25:
 *   esquerda .. equipes do campeonato (emblema 40px, linha horizontal baixa)
 *   centro .... decisão da combinação (carro a 40% do cabeçalho) + comparador
 *   direita ... catálogo de fornecedores (linha compacta, notas legíveis)
 *
 * MOBILE — NÃO é o empilhamento das três colunas. É um fluxo em quatro blocos:
 *   A. equipe selecionada   → abre bottom sheet pesquisável
 *   B. motor pretendido     → abre bottom sheet pesquisável
 *   C. painel da combinação → dados + Restaurar / Salvar logo abaixo
 *   D. comparador           → painel recolhível, começa FECHADO
 *   O botão Salvar fica dentro do bloco C, junto dos dados que ele salva —
 *   o jogador não percorre mais a lista inteira para voltar até ele.
 *
 * MESMO ESTADO E MESMA LÓGICA nos dois layouts: é o mesmo componente, com os
 * mesmos `useState`. Não existe um segundo caminho de associação de motores.
 *
 * REGRA DE OURO: clicar num fornecedor NÃO grava nada. Ele monta a combinação
 * PRETENDIDA; "Salvar combinação" grava `lineups[teamId].engineId` no rascunho
 * da carreira. Nenhum contrato, custo ou movimentação financeira aqui.
 *
 * O QUE É DADO REAL: potência, confiabilidade, eficiência, potencial, país e a
 * faixa de custo (Baixo/Médio/Alto) — do catálogo `engines`.
 * "A DEFINIR": custo anual em dinheiro, vigência contratual e tipo de
 * fornecimento. Nenhum dos três existe no projeto, e inferir o tipo pelo nome
 * coincidir (Mercedes ≈ Mercedes) foi proibido nesta revisão — é palpite, não
 * classificação. Ficam em "A definir".
 */
import { useMemo, useState } from 'react'
import type { ReactNode } from 'react'
import { AlertTriangle, Check, ChevronDown, RotateCcw, Save, Search, X } from 'lucide-react'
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
  onSalvarCombinacao: (teamId: string, engineId: string) => void
  onUnsavedChange?: (dirty: boolean) => void
}

/* ------------------------------------------------------------------ */
/* Utilidades                                                          */
/* ------------------------------------------------------------------ */

function corDaNota(n: number): string {
  if (n >= 88) return CIANO
  if (n >= 78) return '#7dd3fc'
  if (n >= 68) return '#e2e8f0'
  return '#f59e0b'
}

/** Número do arquivo de carro no repositório (mesmo mapa canônico do resolver). */
const CAR_NUMBER: Record<string, string> = {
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

function carroUrl(teamId: string): string {
  const n = CAR_NUMBER[teamId] || teamId.replace(/\D/g, '').padStart(4, '0')
  return `https://raw.githubusercontent.com/marcelinobjr/apex-gp-manager-2-0-skuogw348/main/equipes/equipe_${n}.jpg`
}

function categoria(nota: string) {
  return nota === 'F1' ? { texto: 'F1', cor: VERMELHO_F1 } : { texto: 'Challenger', cor: DOURADO }
}

/** Logotipo do fornecedor sobre placa clara (os arquivos têm fundo branco). */
function LogoMotor({ en, h = 22 }: { en: Engine; h?: number }) {
  return (
    <span className="shrink-0 inline-flex items-center justify-center rounded bg-white px-1.5 py-1">
      <img
        src={en.imagem}
        alt={`Logotipo ${en.nome}`}
        className="object-contain"
        style={{ height: h }}
        loading="lazy"
        onError={(ev) => {
          ev.currentTarget.style.display = 'none'
        }}
      />
    </span>
  )
}

/* ------------------------------------------------------------------ */
/* Peças pequenas                                                      */
/* ------------------------------------------------------------------ */

function BarraNota({
  rotulo,
  valor,
  compacta,
}: {
  rotulo: string
  valor: number
  compacta?: boolean
}) {
  return (
    <div className="min-w-0">
      <div className="flex items-baseline justify-between gap-2">
        <span
          className={`${compacta ? 'text-[10px]' : 'text-[11px]'} text-muted-foreground truncate`}
        >
          {rotulo}
        </span>
        <span
          className={`${compacta ? 'text-[11px]' : 'text-xs'} font-mono shrink-0 font-semibold`}
          style={{ color: corDaNota(valor) }}
        >
          {valor}
        </span>
      </div>
      <div className="h-1.5 rounded-full mt-1 overflow-hidden bg-white/10">
        <div
          className="h-full rounded-full transition-all"
          style={{ width: `${Math.max(3, valor)}%`, background: corDaNota(valor) }}
        />
      </div>
    </div>
  )
}

/** Linha do catálogo (coluna direita do desktop). */
function LinhaFornecedor({
  en,
  ativo,
  gravado,
  onClick,
}: {
  en: Engine
  ativo: boolean
  gravado: boolean
  onClick: () => void
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="w-full text-left px-2.5 py-2 transition-colors hover:bg-white/[0.04]"
      style={{
        background: ativo ? 'rgba(34,211,238,0.09)' : 'transparent',
        boxShadow: ativo ? `inset 2px 0 0 ${CIANO}` : 'none',
      }}
    >
      <div className="flex items-center gap-2 min-w-0">
        <LogoMotor en={en} h={20} />
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-1.5 min-w-0">
            <span className="text-xs font-semibold truncate">{en.nome}</span>
            {gravado && (
              <span
                className="text-[8px] uppercase tracking-wider shrink-0"
                style={{ color: 'rgba(255,255,255,0.5)' }}
                title="Motor atual desta equipe"
              >
                atual
              </span>
            )}
          </div>
          <div className="text-[10px] text-muted-foreground truncate">{en.pais}</div>
        </div>
        <span
          className="text-[9px] uppercase tracking-wider rounded px-1.5 py-0.5 shrink-0 font-medium"
          style={{
            color: en.custo === 'Alto' ? DOURADO : CIANO,
            background: en.custo === 'Alto' ? 'rgba(224,179,65,0.16)' : 'rgba(34,211,238,0.12)',
          }}
        >
          {en.custo}
        </span>
      </div>
      <div className="mt-1.5 grid grid-cols-4 gap-1">
        {[
          { r: 'Pot', v: en.potencia },
          { r: 'Conf', v: en.confiabilidade },
          { r: 'Efic', v: en.eficiencia },
          { r: 'Potl', v: en.potencial },
        ].map((x) => (
          <div key={x.r} className="rounded bg-white/[0.04] px-1 py-0.5 text-center">
            <div className="text-[8px] uppercase text-muted-foreground leading-none">{x.r}</div>
            <div
              className="text-[11px] font-mono font-semibold leading-tight"
              style={{ color: corDaNota(x.v) }}
            >
              {x.v}
            </div>
          </div>
        ))}
      </div>
    </button>
  )
}

/* ------------------------------------------------------------------ */
/* Bottom sheet (mobile) / lista pesquisável                           */
/* ------------------------------------------------------------------ */

function Sheet({
  titulo,
  onFechar,
  children,
}: {
  titulo: string
  onFechar: () => void
  children: ReactNode
}) {
  return (
    <div
      className="fixed inset-0 z-[60] flex items-end sm:items-center justify-center bg-black/75"
      onClick={onFechar}
    >
      <div
        className="w-full sm:max-w-lg max-h-[85dvh] flex flex-col rounded-t-2xl sm:rounded-xl border border-white/12 bg-[#0b1220] shadow-2xl"
        onClick={(e) => e.stopPropagation()}
        style={{ paddingBottom: 'env(safe-area-inset-bottom, 0px)' }}
      >
        <div className="flex items-center justify-between gap-2 px-3 py-2.5 border-b border-white/10 shrink-0">
          <span className="text-[11px] uppercase tracking-wider text-muted-foreground font-semibold">
            {titulo}
          </span>
          <button
            type="button"
            onClick={onFechar}
            className="p-1.5 -mr-1 rounded text-muted-foreground hover:text-foreground hover:bg-white/5"
            aria-label="Fechar"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
        {children}
      </div>
    </div>
  )
}

function Busca({
  valor,
  onChange,
  placeholder,
}: {
  valor: string
  onChange: (v: string) => void
  placeholder: string
}) {
  return (
    <div className="relative px-3 py-2 border-b border-white/[0.07] shrink-0">
      <Search className="w-4 h-4 absolute left-5 top-1/2 -translate-y-1/2 text-muted-foreground" />
      <input
        autoFocus
        value={valor}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        className="w-full pl-8 pr-2 py-2 text-sm rounded-lg bg-white/5 border border-white/10 outline-none focus:border-cyan-400/50"
      />
    </div>
  )
}

/* ------------------------------------------------------------------ */
/* Painel                                                              */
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
  const [motorPretendido, setMotorPretendido] = useState<string>(
    () => motoresPorEquipe[equipes[0]?.teamId || ''] || '',
  )
  /** Troca pendente de confirmação (perda de alteração não salva). */
  const [pendente, setPendente] = useState<
    null | { tipo: 'equipe'; teamId: string } | { tipo: 'avancar' }
  >(null)

  // Mobile
  const [sheetEquipe, setSheetEquipe] = useState(false)
  const [sheetMotor, setSheetMotor] = useState(false)
  const [comparadorAberto, setComparadorAberto] = useState(false)

  // Comparador — estado próprio, não toca em equipe nenhuma.
  const [motorA, setMotorA] = useState<string>(engines[0]?.id || '')
  const [motorB, setMotorB] = useState<string>(engines[1]?.id || engines[0]?.id || '')

  const equipeAtual = teams.find((t) => t.id === equipeSel)
  const motorGravadoId = motoresPorEquipe[equipeSel] || equipeAtual?.engineId || ''
  const motorGravado = engines.find((e) => e.id === motorGravadoId)
  const motorNovo = engines.find((e) => e.id === motorPretendido)
  const alterado = motorPretendido !== motorGravadoId
  /** Atual e pretendido iguais: não repetir as mesmas informações duas vezes. */
  const mesmoMotor = !!motorGravadoId && motorPretendido === motorGravadoId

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

  const categorias = useMemo(() => Array.from(new Set(equipes.map((e) => e.nota))), [equipes])

  const aplicarEquipe = (teamId: string) => {
    setEquipeSel(teamId)
    setMotorPretendido(
      motoresPorEquipe[teamId] || teams.find((t) => t.id === teamId)?.engineId || '',
    )
    onUnsavedChange?.(false)
  }

  /** Troca de equipe: com alteração pendente, PERGUNTA primeiro. */
  const selecionarEquipe = (teamId: string) => {
    if (teamId === equipeSel) return
    if (alterado) {
      setPendente({ tipo: 'equipe', teamId })
      return
    }
    aplicarEquipe(teamId)
  }

  const confirmarPendente = () => {
    if (!pendente) return
    if (pendente.tipo === 'equipe') aplicarEquipe(pendente.teamId)
    setPendente(null)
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

  /* ---------------- blocos reutilizados ---------------- */

  const PainelCombinacao = (
    <section
      className="rounded-xl border p-3 min-w-0"
      style={{
        background: 'rgba(12,21,34,0.94)',
        borderColor: alterado ? CIANO : 'rgba(255,255,255,0.10)',
        boxShadow: alterado ? `0 0 0 1px ${CIANO}55, 0 0 22px -10px ${CIANO}` : 'none',
      }}
    >
      {!equipeAtual ? (
        <div className="py-8 text-center text-sm text-muted-foreground">
          Selecione uma equipe para ver a motorização.
        </div>
      ) : (
        <>
          {/* Cabeçalho: equipe + carro a 40% da largura */}
          <div className="flex items-center gap-3 min-w-0">
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-2 min-w-0">
                <TeamEmblemAvatar team={equipeAtual} />
                <div className="min-w-0">
                  <div className="font-heading font-bold text-sm uppercase tracking-wide truncate leading-tight">
                    {equipeAtual.nome}
                  </div>
                  <div className="text-[10px] text-muted-foreground truncate">
                    {equipeAtual.pais} ·{' '}
                    {
                      categoria(equipes.find((e) => e.teamId === equipeAtual.id)?.nota || 'F1')
                        .texto
                    }
                  </div>
                </div>
              </div>
              <div className="mt-2 flex flex-wrap items-center gap-1.5">
                {mesmoMotor ? (
                  <>
                    <LogoMotor en={motorNovo!} h={16} />
                    <span className="text-[11px] font-semibold">{motorNovo?.nome}</span>
                    <span
                      className="text-[9px] uppercase tracking-wider rounded px-1.5 py-0.5"
                      style={{
                        color: 'rgba(255,255,255,0.55)',
                        background: 'rgba(255,255,255,0.06)',
                      }}
                    >
                      motor atual
                    </span>
                  </>
                ) : (
                  <>
                    {motorGravado && (
                      <span className="inline-flex items-center gap-1 rounded bg-white/[0.05] px-1.5 py-1">
                        <span className="text-[8px] uppercase tracking-wider text-muted-foreground">
                          atual
                        </span>
                        <span className="text-[10px] line-through opacity-60">
                          {motorGravado.nome}
                        </span>
                      </span>
                    )}
                    <span className="text-[10px] text-muted-foreground">→</span>
                    {motorNovo && (
                      <span
                        className="inline-flex items-center gap-1 rounded px-1.5 py-1"
                        style={{ background: `${CIANO}1a`, border: `1px solid ${CIANO}55` }}
                      >
                        <LogoMotor en={motorNovo} h={14} />
                        <span className="text-[11px] font-semibold" style={{ color: CIANO }}>
                          {motorNovo.nome}
                        </span>
                      </span>
                    )}
                    <span
                      className="text-[9px] uppercase tracking-wider rounded px-1.5 py-0.5"
                      style={{ color: DOURADO, background: `${DOURADO}1f` }}
                    >
                      não salvo
                    </span>
                  </>
                )}
              </div>
            </div>
            {/* Carro: 40% da largura do cabeçalho, proporção original */}
            <div
              className="shrink-0 rounded-lg overflow-hidden border border-white/[0.08] bg-black/40"
              style={{ width: '40%', maxWidth: 260 }}
            >
              <img
                src={carroUrl(equipeAtual.id)}
                alt={`Carro da equipe ${equipeAtual.nome}`}
                className="w-full h-full object-cover"
                style={{ aspectRatio: '1774 / 887' }}
                loading="lazy"
                onError={(ev) => {
                  const box = ev.currentTarget.parentElement
                  if (box) box.style.display = 'none'
                }}
              />
            </div>
          </div>

          {/* Atributos técnicos do pretendido */}
          {motorNovo && (
            <div className="mt-3 grid grid-cols-2 gap-x-4 gap-y-2">
              <BarraNota rotulo="Potência" valor={motorNovo.potencia} />
              <BarraNota rotulo="Confiabilidade" valor={motorNovo.confiabilidade} />
              <BarraNota rotulo="Eficiência" valor={motorNovo.eficiencia} />
              <BarraNota rotulo="Potencial" valor={motorNovo.potencial} />
            </div>
          )}

          {/* Comercial em grade compacta */}
          {motorNovo && (
            <>
              {/* ERAM 5 CARDS NUM GRID DE 2 COLUNAS: sobrava um card orfao e o
                rotulo "Equipes atendidas" (92px a 10px) nao cabia no card
                estreito, vazando fora da borda. Agora 4 cards em 2x2 e a
                contagem de equipes virou nota de rodape, na largura inteira. */}
              <div className="mt-3 grid grid-cols-2 gap-1.5">
                {[
                  { r: 'Tipo', v: 'A definir' },
                  { r: 'Faixa de custo', v: motorNovo.custo, destaque: true },
                  { r: 'Custo anual', v: 'A definir' },
                  { r: 'Vigência', v: 'A definir' },
                ].map((c) => (
                  <div
                    key={c.r}
                    className="rounded-lg bg-white/[0.035] border border-white/[0.07] px-2 py-1.5 min-w-0"
                  >
                    <div className="text-[9px] uppercase tracking-wider text-muted-foreground leading-tight break-words">
                      {c.r}
                    </div>
                    <div
                      className="text-[11px] font-semibold truncate"
                      style={{
                        color: c.destaque
                          ? motorNovo.custo === 'Alto'
                            ? DOURADO
                            : CIANO
                          : undefined,
                      }}
                    >
                      {c.v}
                    </div>
                  </div>
                ))}
              </div>
              {/* Equipes atendidas saiu dos cards: o rótulo nao cabia na largura
                estreita. Aqui cabe inteiro, sem apertar nada. */}
              <p className="mt-1.5 text-[10px] text-muted-foreground leading-tight">
                Equipes atendidas:{' '}
                <span className="font-semibold" style={{ color: CIANO }}>
                  {equipesPorMotor[motorNovo.id] || 0}
                </span>
              </p>
            </>
          )}

          {/* Comandos */}
          <div className="mt-3 flex items-center gap-2">
            <Button
              size="sm"
              variant="outline"
              disabled={!alterado}
              onClick={restaurar}
              className="gap-1 h-10 sm:h-9"
            >
              <RotateCcw className="w-3.5 h-3.5" /> Restaurar
            </Button>
            <Button
              size="sm"
              disabled={!alterado}
              onClick={salvar}
              className="gap-1 h-10 sm:h-9 font-semibold flex-1 sm:flex-none"
              style={{
                background: alterado ? '#0891b2' : undefined,
                color: alterado ? '#04141c' : undefined,
              }}
            >
              <Save className="w-3.5 h-3.5" /> Salvar combinação
            </Button>
          </div>
        </>
      )}
    </section>
  )

  const Comparador = (
    <section
      className="rounded-xl border min-w-0"
      style={{ background: 'rgba(12,21,34,0.94)', borderColor: 'rgba(255,255,255,0.10)' }}
    >
      {/* No mobile é recolhível; no desktop o cabeçalho é estático. */}
      <button
        type="button"
        onClick={() => setComparadorAberto((v) => !v)}
        className="apx-engine-compare-head w-full flex items-center justify-between gap-2 px-3 py-2.5 text-left"
      >
        <span className="flex items-center gap-2 min-w-0">
          <span className="text-[11px] uppercase tracking-[0.12em] text-muted-foreground font-semibold truncate">
            Comparação entre motores
          </span>
          <span className="hidden sm:inline text-[9px] text-muted-foreground shrink-0">
            não altera nenhuma equipe
          </span>
        </span>
        <ChevronDown
          className={`w-4 h-4 shrink-0 text-muted-foreground transition-transform xl:hidden ${
            comparadorAberto ? 'rotate-180' : ''
          }`}
        />
      </button>

      <div className={`px-3 pb-3 ${comparadorAberto ? 'block' : 'hidden'} xl:block`}>
        <div className="grid grid-cols-2 gap-2">
          {[
            { rotulo: 'Motor A', valor: motorA, set: setMotorA },
            { rotulo: 'Motor B', valor: motorB, set: setMotorB },
          ].map((s) => (
            <label key={s.rotulo} className="block min-w-0">
              <span className="text-[9px] uppercase tracking-wider text-muted-foreground">
                {s.rotulo}
              </span>
              <select
                value={s.valor}
                onChange={(e) => s.set(e.target.value)}
                className="mt-0.5 w-full bg-background border border-white/12 rounded-lg px-2 py-2 text-xs"
              >
                {engines.map((en) => (
                  <option key={en.id} value={en.id}>
                    {en.nome}
                  </option>
                ))}
              </select>
            </label>
          ))}
        </div>

        {A && B && (
          <div className="mt-2.5">
            {/* Cabeçalho: logos e nomes */}
            <div className="grid grid-cols-[1fr_auto_1fr] items-center gap-2 pb-2 border-b border-white/[0.08]">
              <div className="flex items-center gap-1.5 min-w-0">
                <LogoMotor en={A} h={16} />
                <span className="text-[11px] font-semibold truncate">{A.nome}</span>
              </div>
              <span className="text-[9px] text-muted-foreground px-1">vs</span>
              <div className="flex items-center gap-1.5 min-w-0 justify-end">
                <span className="text-[11px] font-semibold truncate">{B.nome}</span>
                <LogoMotor en={B} h={16} />
              </div>
            </div>

            {/*
              BARRAS ESPELHADAS — mesma escala 0–100 para os dois motores.
              O eixo de A cresce para a esquerda e o de B para a direita, então
              o comprimento é comparável de imediato, sem ler número.
            */}
            {[
              { rotulo: 'Potência', a: A.potencia, b: B.potencia },
              { rotulo: 'Confiabilidade', a: A.confiabilidade, b: B.confiabilidade },
              { rotulo: 'Eficiência', a: A.eficiencia, b: B.eficiencia },
              { rotulo: 'Potencial', a: A.potencial, b: B.potencial },
            ].map((d) => {
              const dif = d.b - d.a
              const cor =
                dif > 0 ? VERDE_VANTAGEM : dif < 0 ? VERMELHO_DESVANTAGEM : 'rgba(255,255,255,0.55)'
              return (
                <div key={d.rotulo} className="py-1.5 border-b border-white/[0.04] last:border-0">
                  <div className="grid grid-cols-[1fr_auto_1fr] items-center gap-2">
                    <span
                      className="font-mono text-[11px] font-semibold"
                      style={{ color: corDaNota(d.a) }}
                    >
                      {d.a}
                    </span>
                    <div className="text-center min-w-[96px] max-w-[96px] px-1">
                      <div className="text-[9px] text-muted-foreground leading-none whitespace-normal break-words">
                        {d.rotulo}
                      </div>
                      <div
                        className="font-mono text-[10px] leading-none mt-0.5 font-semibold"
                        style={{ color: cor }}
                      >
                        B−A {dif > 0 ? `+${dif}` : dif}
                      </div>
                    </div>
                    <span
                      className="font-mono text-[11px] font-semibold text-right"
                      style={{ color: corDaNota(d.b) }}
                    >
                      {d.b}
                    </span>
                  </div>
                  <div className="grid grid-cols-2 gap-1.5 mt-1">
                    <div className="h-1.5 rounded-full bg-white/[0.07] overflow-hidden flex justify-end">
                      <div
                        className="h-full rounded-full"
                        style={{ width: `${Math.max(3, d.a)}%`, background: corDaNota(d.a) }}
                      />
                    </div>
                    <div className="h-1.5 rounded-full bg-white/[0.07] overflow-hidden">
                      <div
                        className="h-full rounded-full"
                        style={{ width: `${Math.max(3, d.b)}%`, background: corDaNota(d.b) }}
                      />
                    </div>
                  </div>
                </div>
              )
            })}

            {/* Faixa de custo — menor é vantagem */}
            <div className="grid grid-cols-[1fr_auto_1fr] items-center gap-2 pt-1.5">
              <span
                className="text-[10px] font-semibold"
                style={{ color: A.custo === 'Alto' ? DOURADO : CIANO }}
              >
                {A.custo}
              </span>
              <div className="text-center min-w-[96px]">
                <div className="text-[9px] text-muted-foreground leading-none">Custo</div>
                <div className="font-mono text-[10px] leading-none mt-0.5 text-muted-foreground">
                  {A.custo === B.custo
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
          </div>
        )}
      </div>
    </section>
  )

  return (
    <>
      {/* ===================== DESKTOP / TABLET LARGO ===================== */}
      <div className="hidden xl:grid grid-cols-[minmax(250px,25%)_minmax(0,1fr)_minmax(250px,25%)] gap-3 items-start">
        {/* ESQUERDA */}
        <section
          className="rounded-xl border min-w-0 flex flex-col"
          style={{ background: 'rgba(12,21,34,0.94)', borderColor: 'rgba(255,255,255,0.10)' }}
        >
          <div className="px-2.5 py-2 border-b border-white/[0.07] shrink-0">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-[11px] uppercase tracking-[0.12em] text-muted-foreground font-semibold">
                Equipes do campeonato
              </h3>
              <span className="text-[11px] font-mono" style={{ color: CIANO }}>
                {equipes.length}
              </span>
            </div>
            <div className="relative mt-1.5">
              <Search className="w-3.5 h-3.5 absolute left-2 top-1/2 -translate-y-1/2 text-muted-foreground" />
              <input
                value={buscaEquipe}
                onChange={(e) => setBuscaEquipe(e.target.value)}
                placeholder="Pesquisar equipe…"
                className="w-full pl-7 pr-2 py-1.5 text-xs rounded-lg bg-white/5 border border-white/10 outline-none focus:border-cyan-400/50"
              />
            </div>
            {categorias.length > 1 && (
              <div className="mt-1.5 flex gap-1">
                {(['todas', ...categorias] as const).map((c) => (
                  <button
                    key={c}
                    type="button"
                    onClick={() => setFiltroCategoria(c as 'todas' | 'F1' | 'APEX Challenger')}
                    className="px-2 py-0.5 rounded text-[9px] uppercase tracking-wider border transition-colors"
                    style={{
                      borderColor: filtroCategoria === c ? CIANO : 'rgba(255,255,255,0.12)',
                      color: filtroCategoria === c ? CIANO : 'rgba(255,255,255,0.5)',
                      background: filtroCategoria === c ? 'rgba(34,211,238,0.10)' : 'transparent',
                    }}
                  >
                    {c === 'todas' ? 'Todas' : c === 'F1' ? 'F1' : 'Challenger'}
                  </button>
                ))}
              </div>
            )}
          </div>

          <div className="apx-engine-scroll max-h-[520px] overflow-y-auto divide-y divide-white/[0.05]">
            {listaEquipes.length === 0 && (
              <div className="p-4 text-[11px] text-muted-foreground">
                Nenhuma equipe encontrada.
              </div>
            )}
            {listaEquipes.map((e) => {
              const t = teams.find((x) => x.id === e.teamId)
              const enId = motoresPorEquipe[e.teamId] || t?.engineId || ''
              const en = engines.find((x) => x.id === enId)
              const cat = categoria(e.nota)
              const ativa = e.teamId === equipeSel
              return (
                <button
                  key={e.teamId}
                  type="button"
                  onClick={() => selecionarEquipe(e.teamId)}
                  className="w-full text-left px-2.5 py-2 transition-colors hover:bg-white/[0.03]"
                  style={{
                    background: ativa ? 'rgba(34,211,238,0.09)' : 'transparent',
                    boxShadow: ativa ? `inset 2px 0 0 ${CIANO}` : 'none',
                  }}
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    {/* Emblema 40×40 */}
                    <div className="shrink-0" style={{ width: 40, height: 40 }}>
                      {t ? <TeamEmblemAvatar team={t} size="md" /> : null}
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="text-xs font-semibold truncate leading-tight">
                        {t?.nome || 'Equipe'}
                      </div>
                      <div className="flex items-center gap-1.5 mt-0.5 min-w-0">
                        <span
                          className="text-[9px] uppercase tracking-wider rounded px-1 py-0.5 shrink-0 font-medium"
                          style={{ color: cat.cor, background: `${cat.cor}22` }}
                        >
                          {cat.texto}
                        </span>
                        <span className="text-[10px] text-muted-foreground truncate">
                          {t?.pais || '—'}
                        </span>
                      </div>
                      <div className="flex items-center gap-1 mt-0.5 min-w-0">
                        {en ? (
                          <>
                            <img
                              src={en.imagem}
                              alt=""
                              className="h-3 object-contain rounded-sm bg-white px-0.5 shrink-0"
                              loading="lazy"
                              onError={(ev) => {
                                ev.currentTarget.style.display = 'none'
                              }}
                            />
                            <span className="text-[10px] text-muted-foreground truncate">
                              {en.nome}
                            </span>
                          </>
                        ) : (
                          <span className="text-[10px]" style={{ color: DOURADO }}>
                            Sem motor
                          </span>
                        )}
                      </div>
                    </div>
                    {ativa && <Check className="w-3.5 h-3.5 shrink-0" style={{ color: CIANO }} />}
                  </div>
                </button>
              )
            })}
          </div>
        </section>

        {/* CENTRO */}
        <div className="space-y-3 min-w-0">
          {PainelCombinacao}
          {Comparador}
        </div>

        {/* DIREITA */}
        <section
          className="rounded-xl border min-w-0 flex flex-col"
          style={{ background: 'rgba(12,21,34,0.94)', borderColor: 'rgba(255,255,255,0.10)' }}
        >
          <div className="px-2.5 py-2 border-b border-white/[0.07] shrink-0">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-[11px] uppercase tracking-[0.12em] text-muted-foreground font-semibold">
                Motores do catálogo
              </h3>
              <span className="text-[11px] font-mono" style={{ color: CIANO }}>
                {engines.length}
              </span>
            </div>
            <div className="relative mt-1.5">
              <Search className="w-3.5 h-3.5 absolute left-2 top-1/2 -translate-y-1/2 text-muted-foreground" />
              <input
                value={buscaMotor}
                onChange={(e) => setBuscaMotor(e.target.value)}
                placeholder="Pesquisar fornecedor…"
                className="w-full pl-7 pr-2 py-1.5 text-xs rounded-lg bg-white/5 border border-white/10 outline-none focus:border-cyan-400/50"
              />
            </div>
          </div>
          <div className="apx-engine-scroll max-h-[600px] overflow-y-auto divide-y divide-white/[0.05]">
            {listaMotores.map((en) => (
              <LinhaFornecedor
                key={en.id}
                en={en}
                ativo={en.id === motorPretendido}
                gravado={en.id === motorGravadoId}
                onClick={() => escolherFornecedor(en.id)}
              />
            ))}
          </div>
        </section>
      </div>

      {/* ============================ MOBILE / TABLET ============================ */}
      <div className="xl:hidden space-y-2.5">
        {/* A — equipe */}
        <button
          type="button"
          onClick={() => setSheetEquipe(true)}
          className="w-full flex items-center gap-2.5 rounded-xl border px-3 py-2.5 text-left"
          style={{
            background: 'rgba(12,21,34,0.94)',
            borderColor: equipeAtual ? `${CIANO}44` : 'rgba(255,255,255,0.10)',
          }}
        >
          {equipeAtual && <TeamEmblemAvatar team={equipeAtual} size="md" />}
          <div className="min-w-0 flex-1">
            <div className="text-[9px] uppercase tracking-wider text-muted-foreground">
              Equipe selecionada
            </div>
            <div className="text-sm font-semibold truncate leading-tight">
              {equipeAtual?.nome || 'Escolher equipe'}
            </div>
            <div className="flex items-center gap-1.5 mt-0.5">
              <span
                className="text-[9px] uppercase tracking-wider rounded px-1 py-0.5 font-medium"
                style={{
                  color: categoria(equipes.find((e) => e.teamId === equipeSel)?.nota || 'F1').cor,
                  background: `${categoria(equipes.find((e) => e.teamId === equipeSel)?.nota || 'F1').cor}22`,
                }}
              >
                {categoria(equipes.find((e) => e.teamId === equipeSel)?.nota || 'F1').texto}
              </span>
              <span className="text-[10px] text-muted-foreground truncate">
                {motorGravado?.nome || 'sem motor'}
              </span>
            </div>
          </div>
          <ChevronDown className="w-4 h-4 shrink-0 text-muted-foreground" />
        </button>

        {/* B — motor pretendido */}
        <button
          type="button"
          onClick={() => setSheetMotor(true)}
          className="w-full flex items-center gap-2.5 rounded-xl border px-3 py-2.5 text-left"
          style={{
            background: 'rgba(12,21,34,0.94)',
            borderColor: alterado ? CIANO : 'rgba(255,255,255,0.10)',
          }}
        >
          {motorNovo ? <LogoMotor en={motorNovo} h={22} /> : <span className="w-10" />}
          <div className="min-w-0 flex-1">
            <div className="text-[9px] uppercase tracking-wider text-muted-foreground">
              Motor pretendido
            </div>
            <div className="text-sm font-semibold truncate leading-tight">
              {motorNovo?.nome || 'Escolher fornecedor'}
            </div>
            <div className="text-[10px] text-muted-foreground truncate">
              {motorNovo ? `${motorNovo.pais} · custo ${motorNovo.custo}` : '—'}
            </div>
          </div>
          {alterado && (
            <span
              className="text-[9px] uppercase tracking-wider rounded px-1.5 py-0.5 shrink-0"
              style={{ color: DOURADO, background: `${DOURADO}1f` }}
            >
              não salvo
            </span>
          )}
          <ChevronDown className="w-4 h-4 shrink-0 text-muted-foreground" />
        </button>

        {/* C — combinação, com Salvar junto dos dados */}
        {PainelCombinacao}

        {/* D — comparador recolhido */}
        {Comparador}

        {/* Bottom sheets */}
        {sheetEquipe && (
          <Sheet titulo="Equipe" onFechar={() => setSheetEquipe(false)}>
            <Busca valor={buscaEquipe} onChange={setBuscaEquipe} placeholder="Pesquisar equipe…" />
            {categorias.length > 1 && (
              <div className="px-3 py-2 flex gap-1.5 border-b border-white/[0.07] shrink-0">
                {(['todas', ...categorias] as const).map((c) => (
                  <button
                    key={c}
                    type="button"
                    onClick={() => setFiltroCategoria(c as 'todas' | 'F1' | 'APEX Challenger')}
                    className="px-2.5 rounded-lg text-[10px] uppercase tracking-wider border transition-colors"
                    style={{
                      minHeight: 32,
                      borderColor: filtroCategoria === c ? CIANO : 'rgba(255,255,255,0.12)',
                      color: filtroCategoria === c ? CIANO : 'rgba(255,255,255,0.5)',
                      background: filtroCategoria === c ? 'rgba(34,211,238,0.10)' : 'transparent',
                    }}
                  >
                    {c === 'todas' ? 'Todas' : c === 'F1' ? 'F1' : 'Challenger'}
                  </button>
                ))}
              </div>
            )}
            <div className="overflow-y-auto">
              {listaEquipes.map((e) => {
                const t = teams.find((x) => x.id === e.teamId)
                const enId = motoresPorEquipe[e.teamId] || t?.engineId || ''
                const en = engines.find((x) => x.id === enId)
                const cat = categoria(e.nota)
                const ativa = e.teamId === equipeSel
                return (
                  <button
                    key={e.teamId}
                    type="button"
                    onClick={() => {
                      selecionarEquipe(e.teamId)
                      setSheetEquipe(false)
                    }}
                    className="w-full flex items-center gap-3 px-3 text-left border-b border-white/[0.05]"
                    style={{
                      minHeight: 56,
                      background: ativa ? 'rgba(34,211,238,0.09)' : undefined,
                    }}
                  >
                    <div className="shrink-0" style={{ width: 40, height: 40 }}>
                      {t ? <TeamEmblemAvatar team={t} size="md" /> : null}
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="text-sm font-semibold truncate">{t?.nome}</div>
                      <div className="flex items-center gap-1.5">
                        <span
                          className="text-[9px] uppercase tracking-wider rounded px-1 py-0.5"
                          style={{ color: cat.cor, background: `${cat.cor}22` }}
                        >
                          {cat.texto}
                        </span>
                        <span className="text-[10px] text-muted-foreground">
                          {t?.pais} · {en?.nome || 'sem motor'}
                        </span>
                      </div>
                    </div>
                    {ativa && <Check className="w-4 h-4 shrink-0" style={{ color: CIANO }} />}
                  </button>
                )
              })}
            </div>
          </Sheet>
        )}

        {sheetMotor && (
          <Sheet titulo="Fornecedor de motor" onFechar={() => setSheetMotor(false)}>
            <Busca
              valor={buscaMotor}
              onChange={setBuscaMotor}
              placeholder="Pesquisar fornecedor…"
            />
            <div className="overflow-y-auto">
              {listaMotores.map((en) => {
                const ativo = en.id === motorPretendido
                const gravado = en.id === motorGravadoId
                return (
                  <button
                    key={en.id}
                    type="button"
                    onClick={() => {
                      escolherFornecedor(en.id)
                      setSheetMotor(false)
                    }}
                    className="w-full px-3 py-2.5 text-left border-b border-white/[0.05]"
                    style={{ background: ativo ? 'rgba(34,211,238,0.09)' : undefined }}
                  >
                    <div className="flex items-center gap-2.5">
                      <LogoMotor en={en} h={20} />
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-1.5 min-w-0">
                          <span className="text-sm font-semibold truncate">{en.nome}</span>
                          {gravado && (
                            <span className="text-[9px] uppercase text-muted-foreground shrink-0">
                              atual
                            </span>
                          )}
                        </div>
                        <div className="text-[10px] text-muted-foreground truncate">{en.pais}</div>
                      </div>
                      <span
                        className="text-[9px] uppercase tracking-wider rounded px-1.5 py-0.5 shrink-0 font-medium"
                        style={{
                          color: en.custo === 'Alto' ? DOURADO : CIANO,
                          background:
                            en.custo === 'Alto' ? 'rgba(224,179,65,0.16)' : 'rgba(34,211,238,0.12)',
                        }}
                      >
                        {en.custo}
                      </span>
                      {ativo && <Check className="w-4 h-4 shrink-0" style={{ color: CIANO }} />}
                    </div>
                    <div className="mt-1.5 grid grid-cols-4 gap-1">
                      {[
                        { r: 'Pot', v: en.potencia },
                        { r: 'Conf', v: en.confiabilidade },
                        { r: 'Efic', v: en.eficiencia },
                        { r: 'Potl', v: en.potencial },
                      ].map((x) => (
                        <div key={x.r} className="rounded bg-white/[0.05] px-1 py-0.5 text-center">
                          <div className="text-[8px] uppercase text-muted-foreground leading-none">
                            {x.r}
                          </div>
                          <div
                            className="text-[11px] font-mono font-semibold leading-tight"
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
          </Sheet>
        )}
      </div>

      {/* Confirmação antes de descartar */}
      {pendente && (
        <div
          className="fixed inset-0 z-[70] flex items-center justify-center bg-black/75 p-4"
          onClick={() => setPendente(null)}
        >
          <div
            className="w-full max-w-sm rounded-xl border border-white/12 bg-[#0b1220] p-4"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center gap-2 mb-1.5">
              <AlertTriangle className="w-4 h-4 shrink-0" style={{ color: DOURADO }} />
              <span className="text-sm font-semibold">Alteração não salva</span>
            </div>
            <p className="text-[11px] leading-snug text-muted-foreground">
              {pendente.tipo === 'equipe' ? (
                <>
                  A troca de motor de{' '}
                  <strong className="text-foreground">
                    {teams.find((t) => t.id === equipeSel)?.nome || 'equipe'}
                  </strong>{' '}
                  ainda não foi salva. Se continuar, ela será descartada.
                </>
              ) : (
                <>A troca de motor ainda não foi salva. Avançar agora descarta a alteração.</>
              )}
            </p>
            <div className="mt-3 flex justify-end gap-2">
              <Button
                size="sm"
                variant="outline"
                className="h-10 sm:h-9"
                onClick={() => setPendente(null)}
              >
                Voltar
              </Button>
              <Button size="sm" className="h-10 sm:h-9" onClick={confirmarPendente}>
                Descartar e continuar
              </Button>
            </div>
          </div>
        </div>
      )}
    </>
  )
}

/** Ordem da faixa de custo (menor = mais barata). */
function custoOrdem(en: Engine): number {
  return en.custo === 'Baixo' ? 1 : en.custo === 'Médio' ? 2 : 3
}

export default EngineMarketPanel
