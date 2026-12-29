/**
 * src/pages/ChallengerHubPage.tsx
 * APEX GP Manager 2.0 — CHALLENGER-MERGE-01 (28/12/2026)
 *
 * A PÁGINA DA CHALLENGER, COM AS DUAS COMPETIÇÕES DENTRO DELA.
 *
 * PEDIDO DO DONO: "esta f1 academy na verdade é a mesma coisa que a challenge,
 * logo, pode remover a f1 academy da categoria de base e renomeá-la para
 * challenger e deixar na página challenger".
 *
 * O QUE EXISTIA ANTES (e o problema)
 * ----------------------------------
 * `ChallengerPage` lia `contracts_ledger.challengerState` e, quando a carreira não
 * tinha esse registro, mostrava "Esta carreira não tem Challenger" — que é
 * exatamente o que aparece hoje na tela do dono. Só que a categoria PARALELA
 * existia e estava rodando em outro lugar: `contracts_ledger.academyState`, com
 * 22 equipes, 44 pilotos e 3 de 12 rodadas disputadas, exibida em Categorias de
 * Base sob o nome "F1 Academy".
 *
 * Ou seja: duas abas na tela, um único campeonato nos dados, e a que o jogador
 * abria dizia que o campeonato não existia.
 *
 * O DESENHO AGORA
 * ---------------
 * Uma página, uma categoria, duas visões — porque os dois formatos convivem:
 *
 *   "Challenger"  → a competição que está rodando nesta carreira
 *                   (`academyState`), com classificação, calendário e equipes.
 *   "Temporada"   → o campeonato independente (`challengerState`), que só existe
 *                   quando a carreira foi criada com ele. Sem ele, a aba explica
 *                   em vez de ser uma tela morta.
 *
 * O rótulo da primeira aba é só "Challenger": o jogador não precisa saber que o
 * nome interno da chave é `academyState`, e "F1 Academy" não é mais usado em
 * lugar nenhum da interface.
 */
import { useState } from 'react'
import { Crown } from 'lucide-react'
import { NavigationTabs, type NavigationTabItem } from '@/components/ds'
import AcademySeriesPage from '@/pages/AcademySeriesPage'
import ChallengerPage from '@/pages/ChallengerPage'

const CHALLENGER_GOLD = '#D4AF37'

const TABS: NavigationTabItem[] = [
  { value: 'principal', label: 'Challenger' },
  { value: 'temporada', label: 'Temporada independente' },
]

export default function ChallengerHubPage() {
  const [aba, setAba] = useState<string>('principal')

  return (
    <div className="max-w-7xl mx-auto px-4 py-4 min-w-0">
      {/* Cabeçalho da categoria — o X dourado identifica a Challenger */}
      <div className="flex items-center gap-2 mb-3">
        <span
          className="text-2xl font-heading font-black leading-none"
          style={{ color: CHALLENGER_GOLD }}
          aria-hidden
        >
          ✕
        </span>
        <div className="min-w-0">
          <h1 className="text-xl md:text-2xl font-heading font-bold tracking-tight leading-tight">
            APEX <span style={{ color: CHALLENGER_GOLD }}>Challenger</span>
          </h1>
          <p className="text-[11px] text-muted-foreground">
            Campeonato paralelo à F1 · equipes fora do grid principal · motor padronizado
          </p>
        </div>
        <Crown className="w-5 h-5 ml-auto shrink-0" style={{ color: CHALLENGER_GOLD }} />
      </div>

      <NavigationTabs
        items={TABS}
        value={aba}
        aria-label="Competições da Challenger"
        onValueChange={(v) => setAba(v)}
      />

      <div className="mt-4">
        {aba === 'principal' && <AcademySeriesPage />}
        {aba === 'temporada' && <ChallengerPage />}
      </div>
    </div>
  )
}
