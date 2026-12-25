/**
 * WEEKEND-HUB-CORRIDA-01 (23/11/2026)
 *
 * Painel do Weekend Hub para currentStage === 'Corrida'.
 *
 * Antes, esse estágio não tinha painel próprio e caía no fallback
 * "Treinos Livres Concluídos", que oferecia "Iniciar Classificação — Q1"
 * — rebobinando o fim de semana de volta ao Q1 (por cima do currentStage
 * já salvo como 'Corrida').
 *
 * Este painel NÃO reescreve estado algum: o grid já está homologado; a
 * única ação é navegar para a corrida live, onde o gate de estratégia
 * (StrategyEditorPanel no RaceLivePage) cuida do plano antes da largada.
 *
 * ORDEM CORRIGIDA (25/12/2026, pedido do dono):
 *
 *   classificação homologada -> ENGENHARIA DE PNEUS -> grid -> corrida
 *
 * ANTES este painel mandava direto para a corrida ao vivo, que exigia plano de
 * estratégia e, sem ele, oferecia "Ir para a Engenharia de Pneus" — que voltava
 * para cá. Era um laço fechado: o jogador não conseguia largar.
 *
 * AGORA ele manda para a ENGENHARIA DE PNEUS, que é a etapa seguinte de fato. O
 * painel antigo continua servindo de resumo do estado quando o fim de semana já
 * passou pela engenharia.
 */

import React from 'react'
import { useNavigate } from 'react-router-dom'
import { Flag, ChevronRight, CheckCircle2 } from 'lucide-react'
import { Card, CardContent } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'

interface RaceGridHomologatedPanelProps {
  eventId: string
  trackName: string
  isSprintWeekend: boolean
}

export const RaceGridHomologatedPanel: React.FC<RaceGridHomologatedPanelProps> = ({
  eventId,
  trackName,
  isSprintWeekend,
}) => {
  const navigate = useNavigate()

  return (
    <Card className="max-w-3xl mx-auto bg-slate-900 border border-amber-500/40 rounded-xl shadow-lg shadow-amber-950/20 animate-in fade-in">
      <CardContent className="p-6 sm:p-8 text-center space-y-5">
        <div className="h-16 w-16 bg-amber-950/80 border border-amber-500/50 rounded-full flex items-center justify-center mx-auto text-amber-400">
          <Flag className="h-8 w-8" />
        </div>

        <div className="space-y-2">
          <div className="flex flex-wrap items-center justify-center gap-2">
            <Badge className="bg-amber-600 text-white font-black text-xs uppercase tracking-wider">
              Grid Homologado
            </Badge>
            {isSprintWeekend && (
              <Badge
                variant="outline"
                className="border-cyan-500/40 text-cyan-300 text-[10px] font-bold"
              >
                Sprint Weekend
              </Badge>
            )}
          </div>
          <h2 className="text-xl sm:text-2xl font-bold text-white">
            Classificação homologada — próxima etapa: engenharia de pneus
          </h2>
          <p className="text-sm text-slate-400 max-w-xl mx-auto">
            A classificação do GP de {trackName} foi concluída e o grid oficial de largada está
            montado. A ordem do fim de semana é: classificação, engenharia de pneus, grid e corrida
            — defina a estratégia dos dois carros na engenharia antes de ir ao grid.
          </p>
        </div>

        <div className="bg-slate-950 p-3 rounded-xl border border-slate-800 max-w-md mx-auto text-left text-xs font-mono space-y-1.5 text-slate-300">
          <span className="flex items-center gap-1.5 text-emerald-400">
            <CheckCircle2 className="h-4 w-4 shrink-0" />
            Classificação homologada — nenhuma sessão anterior será reaberta.
          </span>
          <span className="flex items-center gap-1.5 text-amber-300">
            <Flag className="h-4 w-4 shrink-0" />
            Estratégia ainda não definida — o plano é feito na engenharia de pneus.
          </span>
        </div>

        <Button
          size="lg"
          className="w-full sm:w-auto bg-amber-500 hover:bg-amber-400 text-neutral-950 font-bold px-8 shadow-lg shadow-amber-900/30"
          onClick={() => navigate(`/temporada/fim-de-semana/${eventId}?etapa=Strategy`)}
        >
          Ir para a Engenharia de Pneus
          <ChevronRight className="h-5 w-5 ml-2" />
        </Button>
      </CardContent>
    </Card>
  )
}
