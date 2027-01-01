/**
 * DYN-UX01B — OS TRÊS MODOS E A BARRA INFERIOR (01/01/2027).
 *
 * PEDIDO DO DONO: "transformar a pista no elemento predominante", com
 * transmissão como padrão, gerenciamento e engenharia em painéis retráteis, e
 * uma barra inferior com piloto, posição, velocidade, pausa, 1x/2x/4x, câmeras e
 * zoom.
 *
 * ESTE COMPONENTE NÃO TEM ESTADO DE CORRIDA. Recebe tudo do pai e devolve
 * intenções por callback. É por isso que trocar de modo NÃO reinicia nada: o
 * motor vive no PistaFisica, que continua montado; aqui só muda o que se vê.
 */
export type ModoCorrida = 'transmissao' | 'gerenciamento' | 'engenharia'

const MODOS: Array<{ id: ModoCorrida; rotulo: string; dica: string }> = [
  {
    id: 'transmissao',
    rotulo: 'TRANSMISSÃO',
    dica: 'Só a corrida: pista ampliada, sem painel sobre o traçado',
  },
  {
    id: 'gerenciamento',
    rotulo: 'GERENCIAMENTO',
    dica: 'Classificação, pilotos, estratégias, pneus, boxes e narração',
  },
  {
    id: 'engenharia',
    rotulo: 'ENGENHARIA',
    dica: 'DIAG, telemetria detalhada, clima artificial e safety car manual',
  },
]

export function SeletorDeModo({
  modo,
  aoMudar,
  className = '',
}: {
  modo: ModoCorrida
  aoMudar: (m: ModoCorrida) => void
  className?: string
}) {
  return (
    <div
      className={`flex gap-0.5 rounded-lg border border-border/50 bg-black/50 p-0.5 ${className}`}
      role="tablist"
      aria-label="Modo de visualização da corrida"
    >
      {MODOS.map((m) => {
        const ativo = modo === m.id
        return (
          <button
            key={m.id}
            type="button"
            role="tab"
            aria-selected={ativo}
            title={m.dica}
            onClick={() => aoMudar(m.id)}
            className={`rounded px-1.5 py-1 font-mono text-[9px] font-black tracking-wide transition-colors ${
              ativo
                ? 'bg-primary text-primary-foreground'
                : 'text-slate-400 hover:bg-white/10 hover:text-slate-200'
            }`}
          >
            {m.rotulo}
          </button>
        )
      })}
    </div>
  )
}

/**
 * A BARRA INFERIOR — o único cromo permanente na transmissão.
 *
 * Segue a prancha: piloto · posição · velocidade à esquerda; pausa, 1x/2x/4x,
 * câmera e o botão de mais controles à direita. Altura ~40 px.
 */
export function BarraInferior({
  sigla,
  posicao,
  velKmh,
  tocando,
  velocidade,
  aoAlternarPausa,
  aoMudarVelocidade,
  aoTrocarCamera,
  aoMaisControles,
  aoMenosControles,
  painelAberto,
  className = '',
}: {
  sigla: string
  posicao: number | null
  velKmh: number | null
  tocando: boolean
  velocidade: number
  aoAlternarPausa: () => void
  aoMudarVelocidade: (v: number) => void
  aoTrocarCamera: () => void
  aoMaisControles: () => void
  aoMenosControles: () => void
  painelAberto: boolean
  className?: string
}) {
  return (
    <div
      className={`flex items-center gap-1.5 rounded-xl border border-border/60 bg-black/75 px-2 py-1 backdrop-blur ${className}`}
    >
      <div className="flex min-w-0 items-baseline gap-1.5">
        <span className="font-mono text-[11px] font-black text-white">{sigla}</span>
        <span className="font-mono text-[9px] text-cyan-300">
          {posicao != null ? `P${posicao}` : '—'}
        </span>
        <span className="font-mono text-[10px] tabular-nums text-slate-300">
          {velKmh != null ? `${Math.round(velKmh)} km/h` : '—'}
        </span>
      </div>

      <div className="ml-auto flex items-center gap-1">
        <button
          type="button"
          onClick={aoAlternarPausa}
          title={tocando ? 'Pausar' : 'Correr'}
          className="rounded border border-white/15 px-1.5 py-0.5 font-mono text-[10px] font-bold text-slate-200 hover:bg-white/10"
        >
          {tocando ? '❚❚' : '▶'}
        </button>

        <div className="flex gap-0.5 rounded border border-white/15 p-0.5">
          {[1, 2, 4].map((v) => (
            <button
              key={v}
              type="button"
              onClick={() => aoMudarVelocidade(v)}
              className={`rounded px-1 py-0.5 font-mono text-[9px] font-bold ${
                velocidade === v ? 'bg-primary text-primary-foreground' : 'text-slate-400'
              }`}
            >
              {v}x
            </button>
          ))}
        </div>

        <button
          type="button"
          onClick={aoTrocarCamera}
          title="Trocar a câmera (tecla C)"
          className="rounded border border-white/15 px-1.5 py-0.5 font-mono text-[9px] font-bold text-slate-200 hover:bg-white/10"
        >
          CÂM
        </button>

        <button
          type="button"
          onClick={painelAberto ? aoMenosControles : aoMaisControles}
          title={painelAberto ? 'Recolher os painéis' : 'Abrir os painéis'}
          className={`rounded border px-1.5 py-0.5 font-mono text-[10px] font-bold ${
            painelAberto
              ? 'border-cyan-400/60 bg-cyan-500/20 text-cyan-200'
              : 'border-white/15 text-slate-300 hover:bg-white/10'
          }`}
        >
          ⋯
        </button>
      </div>
    </div>
  )
}

export default SeletorDeModo
