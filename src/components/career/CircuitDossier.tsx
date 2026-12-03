/**
 * CircuitDossier — ficha individual do circuito (APEX201-REDESIGN-CALENDARIO).
 *
 * Abre de qualquer lista/catálogo da etapa 5 sem sair da etapa. Apresenta a
 * FOTO oficial (circuitos_imagens/ do repo oficial da 2.01, via
 * circuitCalendarData) e o TRAÇADO original do catálogo (Circuit.svgPath) como
 * elementos INDEPENDENTES — os campos imagem/svgPath da ficha técnica do jogo
 * nunca são substituídos (APEX-ASSET-CANON-01).
 *
 * Nenhum dado é inventado: campo ausente aparece como estado neutro ("—").
 *
 * Desktop: modal centralizado. Mobile (≤767px): tela cheia / bottom sheet.
 * Overlay próprio com foco no painel ao abrir, fechamento por Escape e
 * devolução do foco ao elemento que abriu (requisito de acessibilidade para
 * sobreposições próprias).
 */
import { useEffect, useRef, useState } from 'react'
import { X } from 'lucide-react'
import type { Circuit } from '@/data/game'
import { circuitPhotoUrl, circuitHistory } from '@/data/circuitCalendarData'
import { CountryFlag } from '@/components/career/CountryFlag'
import { Button } from '@/components/ui/button'

const ROTULO_SENTIDO: Record<Circuit['sentidoCorrida'], string> = {
  horario: 'Horário',
  'anti-horario': 'Anti-horário',
  misto: 'Misto',
}

/** 79.8 → "1:19.8" (convenção de tempo de volta do projeto). */
function formatoTempoRef(segundos: number): string {
  const m = Math.floor(segundos / 60)
  const s = segundos - m * 60
  return `${m}:${s.toFixed(1).padStart(4, '0')}`
}

const formatoKm = (n: number) =>
  n.toLocaleString('pt-BR', { minimumFractionDigits: 1, maximumFractionDigits: 1 })

function Campo({ rotulo, valor }: { rotulo: string; valor: string }) {
  return (
    <div className="apx-ds-campo">
      <dt>{rotulo}</dt>
      <dd className="apx-ds-campo-valor">{valor}</dd>
    </div>
  )
}

interface Props {
  circuit: Circuit
  /** Posição (1-based) quando o circuito já está no calendário. */
  posicaoNoCalendario: number | null
  /** Presente só quando o circuito é elegível e ainda não está no calendário. */
  onAdicionar?: () => void
  onClose: () => void
}

export function CircuitDossier({ circuit, posicaoNoCalendario, onAdicionar, onClose }: Props) {
  const [fotoFalhou, setFotoFalhou] = useState(false)
  const painelRef = useRef<HTMLDivElement | null>(null)

  // Evita reinjetar foco a cada render do pai enquanto a ficha está aberta.
  const aoFecharRef = useRef(onClose)
  useEffect(() => {
    aoFecharRef.current = onClose
  }, [onClose])

  useEffect(() => {
    const antes = document.activeElement as HTMLElement | null
    painelRef.current?.focus()
    const noKey = (ev: KeyboardEvent) => {
      if (ev.key === 'Escape') aoFecharRef.current()
    }
    document.addEventListener('keydown', noKey)
    const overflowAnterior = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    return () => {
      document.removeEventListener('keydown', noKey)
      document.body.style.overflow = overflowAnterior
      antes?.focus?.()
    }
  }, [circuit])

  const foto = circuitPhotoUrl(circuit.id)
  const historia = circuitHistory(circuit.id)

  return (
    <div className="apx-ds-overlay" onClick={onClose}>
      <div
        ref={painelRef}
        role="dialog"
        aria-modal="true"
        aria-label={`Ficha do circuito ${circuit.nome}`}
        tabIndex={-1}
        className="apx-ds-panel"
        onClick={(e) => e.stopPropagation()}
      >
        <header className="apx-ds-cabecalho">
          <div className="apx-ds-cabecalho-titulo">
            <CountryFlag codigo={circuit.codigoPais} width={22} />
            <div>
              <h3 className="apx-ds-nome">{circuit.nome}</h3>
              <p className="apx-ds-local">
                {circuit.cidade} · {circuit.pais}
              </p>
            </div>
          </div>
          <button
            type="button"
            className="apx-ds-fechar"
            onClick={onClose}
            aria-label="Fechar ficha do circuito"
          >
            <X className="w-4 h-4" />
          </button>
        </header>

        <div className="apx-ds-corpo">
          {/* Foto oficial 16:9 — independente do traçado. */}
          <figure className="apx-ds-foto">
            {foto && !fotoFalhou ? (
              <img
                src={foto}
                alt={`Foto panorâmica de ${circuit.nome}`}
                loading="lazy"
                width={880}
                height={495}
                onError={() => setFotoFalhou(true)}
              />
            ) : (
              <div className="apx-ds-foto-fallback" aria-hidden="true">
                Foto indisponível
              </div>
            )}
          </figure>

          <dl className="apx-ds-campos">
            <Campo rotulo="Extensão" valor={`${formatoKm(circuit.extensaoKm)} km`} />
            <Campo rotulo="Voltas" valor={String(circuit.voltas)} />
            <Campo
              rotulo="Distância total"
              valor={`${formatoKm(circuit.extensaoKm * circuit.voltas)} km`}
            />
            <Campo rotulo="Tipo" valor={circuit.tipo} />
            <Campo rotulo="Sentido" valor={ROTULO_SENTIDO[circuit.sentidoCorrida]} />
            <Campo rotulo="Altitude" valor={`${circuit.altitudeM} m`} />
            <Campo rotulo="Tempo de referência" valor={formatoTempoRef(circuit.tempoVoltaRefS)} />
            <Campo
              rotulo="Perda nos boxes"
              valor={`${circuit.perdaPitStopS.toLocaleString('pt-BR', { minimumFractionDigits: 1 })} s`}
            />
            <Campo
              rotulo="Probabilidade de chuva"
              valor={
                typeof circuit.rain_probability === 'number'
                  ? `${Math.round(circuit.rain_probability)}%`
                  : '—'
              }
            />
          </dl>

          {/* Traçado original do catálogo — separado da fotografia. */}
          <section className="apx-ds-tracado" aria-label="Traçado oficial">
            <h4 className="apx-ds-secao-titulo">Traçado oficial</h4>
            <img
              src={circuit.svgPath}
              alt={`Traçado de ${circuit.nome}`}
              loading="lazy"
              className="apx-ds-tracado-img"
            />
          </section>

          <section className="apx-ds-historia" aria-label="História do circuito">
            <h4 className="apx-ds-secao-titulo">História</h4>
            {historia ? (
              <p>{historia}</p>
            ) : (
              <p className="apx-ds-neutro">Histórico não registrado para este circuito.</p>
            )}
          </section>

          <details className="apx-ds-complementar">
            <summary>Dados complementares</summary>
            <dl className="apx-ds-campos apx-ds-campos--complementar">
              <Campo rotulo="Cidade" valor={circuit.cidade} />
              <Campo rotulo="Identificador" valor={circuit.id} />
              {circuit.observacoes ? (
                <Campo rotulo="Observações técnicas" valor={circuit.observacoes} />
              ) : null}
            </dl>
          </details>
        </div>

        <footer className="apx-ds-rodape">
          {posicaoNoCalendario !== null ? (
            <p className="apx-ds-situacao">Já está no calendário — Etapa {posicaoNoCalendario}</p>
          ) : onAdicionar ? (
            <Button type="button" onClick={onAdicionar}>
              Adicionar ao calendário
            </Button>
          ) : (
            <p className="apx-ds-situacao apx-ds-situacao--neutra">
              Circuito inativo — não disponível para novos calendários.
            </p>
          )}
        </footer>
      </div>
    </div>
  )
}

export default CircuitDossier
