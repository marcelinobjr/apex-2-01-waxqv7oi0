/**
 * ArchetypeCard — card de arquétipo de gestor (AJUSTE DE INTERFACE 06)
 *
 * O QUE ELE RESOLVE
 * -----------------
 * O wizard mostrava o arquétipo com nome e um trecho de descrição, e nada mais.
 * O jogador escolhia às cegas: não sabia o que mudava na gestão da equipe.
 *
 * Este card apresenta, do MESMO dado que o motor já usa (`managers` em
 * `src/data/game.ts`):
 *   - imagem oficial (arquivo real do GitHub, conferido um a um);
 *   - nome;
 *   - descrição completa (`profileText`);
 *   - características (`idealFor`);
 *   - vantagens e desvantagens (os `modifiers`: bonus = vantagem, penalty =
 *     desvantagem);
 *   - efeito prático, derivado dos mesmos modificadores.
 *
 * NADA FOI INVENTADO E NADA FOI REBALANCEADO: os números vêm de `modifiers`,
 * que é exatamente o que o motor aplica. Se o balanceamento mudar no catálogo,
 * este card acompanha sozinho.
 */
import { Check, Minus, X } from 'lucide-react'
import type { ManagerArchetype } from '@/data/game'
import { getDriverPortrait } from '@/data/driverResolver'

/** Avatar neutro quando o arquivo oficial não existe. */
const AVATAR_NEUTRO =
  'data:image/svg+xml;utf8,' +
  encodeURIComponent(
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><rect width="64" height="64" fill="#27272a"/><circle cx="32" cy="24" r="11" fill="#52525b"/><path d="M10 60c0-12 10-19 22-19s22 7 22 19z" fill="#52525b"/></svg>`,
  )

/**
 * Traduz o alvo do modificador para a consequência prática na gestão.
 *
 * É tradução, não invenção: cada alvo do catálogo tem um efeito descrito em
 * linguagem de jogo. Alvo desconhecido cai no texto genérico — nunca lança.
 */
const EFEITO_PRATICO: Record<string, string> = {
  Estratégia: 'mais acerto na escolha de pneus, janela de parada e leitura de corrida.',
  Finanças: 'orçamento rende mais: menos desperdício e melhor controle do teto.',
  Negociação: 'contratos e patrocínios fecham em condições melhores.',
  'Gestão de pessoas': 'equipe mais estável e menos atrito interno no dia a dia.',
  'Desenvolvimento (P&D)': 'o carro evolui mais rápido a cada janela de desenvolvimento.',
  Desenvolvimento: 'o carro evolui mais rápido ao longo da temporada.',
  'Desenvolvimento técnico': 'o carro evolui mais rápido ao longo da temporada.',
  'Unidade de potência': 'o motor rende mais e perde menos ao longo do ano.',
  Confiabilidade: 'menos abandonos por falha mecânica.',
  'Gestão de pilotos': 'pilotos rendem menos do que o carro permitiria.',
  'Estabilidade da equipe': 'menos oscilação de moral e de rendimento entre etapas.',
  'Tolerância a riscos': 'evita apostas agressivas — o ganho vem devagar.',
  'Patrocínio e receita': 'mais dinheiro entrando por temporada.',
  'Contratação de talentos': 'consegue contratar melhor com o mesmo dinheiro.',
  'Marketing e exposição': 'mais visibilidade, o que puxa patrocínio.',
  'Talentos e contratações': 'contrata melhor: nomes fortes aceitam mais fácil.',
  'Organização e processos': 'menos retrabalho e execução mais consistente.',
  'Paciência com resultados':
    'a diretoria cobra resultado rápido — tolerância curta com seca de pontos.',
  // Alvos de "O Competidor" — conferidos no catálogo, não deduzidos.
  Pilotos: 'os pilotos rendem mais: extrai resultado de quem já está na equipe.',
  'Desempenho em corrida': 'a equipe converte melhor o ritmo do carro em resultado de domingo.',
  'Motivação da equipe': 'o grupo mantém moral alta por mais tempo, mesmo em fase ruim.',
  'Relacionamento político': 'menos jogo político com a diretoria e com as outras equipes.',
}

/**
 * Tradução do efeito prático. Cobre TODOS os alvos do catálogo — conferi a lista
 * completa em `src/data/game.ts` (22 alvos). Alvo novo que alguém acrescente no
 * futuro cai no texto neutro; nenhum alvo atual cai.
 */
function efeitoDe(alvo: string): string {
  return EFEITO_PRATICO[alvo] || 'atua nesta área da gestão da equipe.'
}

/** URL da imagem oficial do arquétipo, com avatar neutro de reserva. */
function imagemDoArquetipo(m: ManagerArchetype): string {
  // `m.image` já é a URL montada por `assets.manager(...)` sobre o arquivo real
  // do repositório. Vazio/indefinido cai no avatar neutro.
  return m.image || AVATAR_NEUTRO
}

interface Props {
  manager: ManagerArchetype
  selected: boolean
  onSelect: () => void
}

export function ArchetypeCard({ manager, selected, onSelect }: Props) {
  const vantagens = manager.modifiers.filter((x) => x.kind === 'bonus')
  const desvantagens = manager.modifiers.filter((x) => x.kind === 'penalty')

  return (
    <button
      type="button"
      onClick={onSelect}
      aria-pressed={selected}
      className={[
        'text-left rounded-xl border p-4 transition-colors flex flex-col gap-3 w-full',
        selected ? 'border-primary bg-primary/10' : 'border-border/40 hover:border-border',
      ].join(' ')}
    >
      {/* Imagem + identidade */}
      <div className="flex items-start gap-3">
        <img
          src={imagemDoArquetipo(manager)}
          alt={manager.displayName}
          loading="lazy"
          className="w-16 h-16 rounded-lg object-cover shrink-0 bg-muted"
          onError={(e) => {
            const img = e.currentTarget
            if (img.dataset.fallback !== '1') {
              img.dataset.fallback = '1'
              img.src = AVATAR_NEUTRO
            }
          }}
        />
        <div className="min-w-0">
          <div className="font-heading font-bold text-sm leading-tight">{manager.displayName}</div>
          <p className="text-[11px] italic text-muted-foreground mt-1 line-clamp-2">
            “{manager.headlineQuote}”
          </p>
        </div>
      </div>

      {/* Descrição completa */}
      <p className="text-xs text-muted-foreground leading-relaxed">{manager.profileText}</p>

      {/* Características */}
      <div>
        <div className="text-[10px] uppercase tracking-wider text-muted-foreground mb-1">
          Características
        </div>
        <ul className="space-y-0.5">
          {manager.idealFor.map((c) => (
            <li key={c} className="text-[11px] flex items-start gap-1.5">
              <Check className="w-3 h-3 mt-0.5 shrink-0 text-primary" />
              <span>{c}</span>
            </li>
          ))}
        </ul>
      </div>

      {/* Vantagens e desvantagens — os mesmos números que o motor aplica */}
      <div className="grid grid-cols-2 gap-2">
        <div>
          <div className="text-[10px] uppercase tracking-wider text-emerald-400 mb-1">
            Vantagens
          </div>
          <ul className="space-y-0.5">
            {vantagens.map((v) => (
              <li key={v.slot} className="text-[11px] flex items-center gap-1">
                <span className="font-mono text-emerald-400">+{v.value}</span>
                <span className="truncate">{v.target}</span>
              </li>
            ))}
          </ul>
        </div>
        <div>
          <div className="text-[10px] uppercase tracking-wider text-amber-400 mb-1">
            Desvantagens
          </div>
          <ul className="space-y-0.5">
            {desvantagens.map((d) => (
              <li key={d.slot} className="text-[11px] flex items-center gap-1">
                <span className="font-mono text-amber-400">{d.value}</span>
                <span className="truncate">{d.target}</span>
              </li>
            ))}
          </ul>
        </div>
      </div>

      {/* Efeito prático */}
      <div className="border-t border-border/30 pt-2">
        <div className="text-[10px] uppercase tracking-wider text-muted-foreground mb-1">
          O que muda na sua gestão
        </div>
        <ul className="space-y-1">
          {vantagens.map((v) => (
            <li key={`e-${v.slot}`} className="text-[11px] flex items-start gap-1.5">
              <Minus className="w-2.5 h-2.5 mt-1 shrink-0 text-emerald-400" />
              <span className="text-muted-foreground">
                <strong className="text-foreground">{v.target}:</strong> {efeitoDe(v.target)}
              </span>
            </li>
          ))}
          {desvantagens.map((d) => (
            <li key={`p-${d.slot}`} className="text-[11px] flex items-start gap-1.5">
              <X className="w-2.5 h-2.5 mt-1 shrink-0 text-amber-400" />
              <span className="text-muted-foreground">
                <strong className="text-foreground">{d.target}:</strong> {efeitoDe(d.target)}
              </span>
            </li>
          ))}
        </ul>
      </div>
    </button>
  )
}

export { AVATAR_NEUTRO }
