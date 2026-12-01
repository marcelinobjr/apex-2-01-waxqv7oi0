/**
 * CareerModeSelectPage — seleção de modalidade (ENTREGA-05)
 *
 * `/carreira/nova` deixa de abrir o wizard legado e passa a ser escolha entre as
 * duas modalidades aprovadas: Carreira Rápida e Carreira Personalizada.
 *
 * O WIZARD LEGADO NÃO FOI APAGADO. Ele sai da rota `/carreira/nova` e passa a
 * viver em `/carreira/legada`, acessível só por URL direta — carreiras criadas
 * por ele continuam válidas, e quem já está no meio de uma não perde nada. Ele
 * não aparece em nenhum menu nem nesta tela, que é o que "desativar o acesso"
 * significa aqui: ninguém encontra o caminho antigo navegando.
 *
 * IDENTIDADE: usa os mesmos tokens e componentes do APEX 2.01 — fundo, cards com
 * borda, cor de destaque primária, tipografia de heading. Nada inventado.
 */
import { useNavigate } from 'react-router-dom'
import { ArrowRight, Crown, Flag, Settings2, Sparkles, Zap } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'

/** Um card de modalidade: resumo do que aquela escolha entrega. */
interface Modo {
  id: string
  titulo: string
  subtitulo: string
  destino: string
  icone: typeof Zap
  destaque?: boolean
  itens: string[]
}

const MODOS: Modo[] = [
  {
    id: 'rapida',
    titulo: 'Carreira Rápida',
    subtitulo: 'Comece agora, com o mundo 2026 pronto',
    destino: '/carreira/rapida',
    icone: Zap,
    destaque: true,
    itens: [
      'Temporada 2026',
      'F1 com 11 equipes',
      'Challenger com 22 equipes',
      'Escalações, calendário e regulamento predefinidos',
    ],
  },
  {
    id: 'personalizada',
    titulo: 'Carreira Personalizada',
    subtitulo: 'Monte o campeonato do seu jeito',
    destino: '/carreira/personalizada',
    icone: Settings2,
    itens: [
      'Seleção de equipes, pilotos e fornecedores',
      'Distribuição entre F1 e Challenger',
      'Calendário e regulamento personalizados',
      'Pilotos lendários opcionais',
    ],
  },
]

export default function CareerModeSelectPage() {
  const navigate = useNavigate()

  return (
    <div className="max-w-5xl mx-auto px-4 py-10 min-w-0">
      {/* Cabeçalho */}
      <div className="text-center mb-9">
        <Badge variant="outline" className="mb-3 font-mono text-[10px] uppercase tracking-[0.18em]">
          Novo campeonato
        </Badge>
        <h1 className="text-3xl sm:text-4xl font-heading font-bold tracking-tight leading-tight">
          Escolha a <span className="text-primary">modalidade</span>
        </h1>
        <p className="text-muted-foreground mt-3 text-sm max-w-xl mx-auto">
          As duas modalidades correm no mesmo universo: a F1 e a APEX Challenger, com mundiais
          próprios.
        </p>
      </div>

      {/* Dois cards */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
        {MODOS.map((modo) => {
          const Icone = modo.icone
          return (
            <div
              key={modo.id}
              className={[
                'group relative rounded-xl border bg-card/40 p-6 flex flex-col',
                'transition-colors duration-200',
                modo.destaque
                  ? 'border-primary/50 hover:border-primary'
                  : 'border-border/40 hover:border-border',
              ].join(' ')}
            >
              {modo.destaque && (
                <Badge className="absolute top-4 right-4 text-[9px] uppercase tracking-wider gap-1">
                  <Sparkles className="w-2.5 h-2.5" />
                  Mais direta
                </Badge>
              )}

              <div
                className={[
                  'w-11 h-11 rounded-lg flex items-center justify-center mb-4',
                  modo.destaque ? 'bg-primary/15 text-primary' : 'bg-muted text-foreground',
                ].join(' ')}
              >
                <Icone className="w-5 h-5" />
              </div>

              <h2 className="text-xl font-heading font-bold tracking-tight">{modo.titulo}</h2>
              <p className="text-xs text-muted-foreground mt-1 mb-4">{modo.subtitulo}</p>

              <ul className="space-y-2 mb-6 flex-1">
                {modo.itens.map((item) => (
                  <li key={item} className="flex items-start gap-2 text-sm">
                    <span
                      className={[
                        'mt-1.5 w-1 h-1 rounded-full shrink-0',
                        modo.destaque ? 'bg-primary' : 'bg-muted-foreground',
                      ].join(' ')}
                    />
                    <span className="text-muted-foreground">{item}</span>
                  </li>
                ))}
              </ul>

              <Button
                onClick={() => navigate(modo.destino)}
                variant={modo.destaque ? 'default' : 'outline'}
                size="lg"
                className="w-full gap-2 font-semibold"
              >
                Começar
                <ArrowRight className="w-4 h-4" />
              </Button>
            </div>
          )
        })}
      </div>

      {/* Rodapé informativo */}
      <div className="mt-8 rounded-xl border border-border/30 bg-card/20 p-4 flex items-start gap-3">
        <div className="flex gap-2 shrink-0 pt-0.5">
          <Flag className="w-4 h-4 text-muted-foreground" />
          <Crown className="w-4 h-4 text-muted-foreground" />
        </div>
        <p className="text-[11px] text-muted-foreground leading-relaxed">
          Nas duas modalidades a F1 e a Challenger têm calendários, pontuações e mundiais
          independentes — a Challenger corre nas etapas pares da F1. A Challenger não substitui F2,
          F3 nem F1 Academy: as categorias de base continuam existindo.
        </p>
      </div>
    </div>
  )
}
