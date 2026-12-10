// src/components/team/rd/RdVersionsTab.tsx
// APEX 2.01 — RD-UI: aba VERSÕES DE PROJETO (V2).
//
// CATÁLOGO TECNOLÓGICO das oito famílias físicas com V1, V2, V3 e posteriores:
// predecessora, temporada/regulamento de origem, projeto de origem, resultado
// tecnológico, ganhos e perdas por atributo, acumulado, estado de liberação e
// disponibilidade para fabricação.
//
// COMPARAÇÃO: duas especificações da MESMA família, lado a lado. A UI NÃO
// supõe que a versão mais recente é a melhor — mostra o acumulado e destaca
// quando uma versão superior tem resultado PIOR que a anterior.
//
// Nada é fabricado nem instalado aqui. Liberar/arquivar usa contrato do
// servidor; sem contrato autorizado, a ação aparece INDISPONÍVEL com o motivo.

import { useCallback, useEffect, useMemo, useState } from 'react'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'
import { rdV2Service, RD_V2_ATTRIBUTE_LABELS, type RdV2Specification } from '@/services/rdV2Service'

const ORDEM_FAMILIAS = [
  { id: 'assoalho', label: 'Assoalho' },
  { id: 'difusor_traseiro', label: 'Difusor traseiro' },
  { id: 'asa_dianteira', label: 'Asa dianteira' },
  { id: 'asa_traseira', label: 'Asa traseira' },
  { id: 'freios', label: 'Freios' },
  { id: 'transmissao', label: 'Transmissão' },
  { id: 'laterais_radiadores', label: 'Laterais e radiadores' },
  { id: 'suspensao', label: 'Suspensão' },
]

type Estado = 'loading' | 'ready' | 'error'

function SeloLiberacao({ s }: { s: string }) {
  if (s === 'LIBERADA') return <span className="apx2rdns-badge is-ok">Liberada</span>
  if (s === 'AGUARDANDO_LIBERACAO')
    return <span className="apx2rdns-badge is-warn">Aguardando liberação</span>
  return <span className="apx2rdns-badge is-off">Não liberada</span>
}

function formatNum(v: number): string {
  return `${v > 0 ? '+' : ''}${v.toFixed(2)}`
}

export function RdVersionsTab({ careerId }: { careerId: string }) {
  const [estado, setEstado] = useState<Estado>('loading')
  const [erro, setErro] = useState('')
  const [porFamilia, setPorFamilia] = useState<Record<string, RdV2Specification[]>>({})
  const [familia, setFamilia] = useState('')
  const [selA, setSelA] = useState<string>('')
  const [selB, setSelB] = useState<string>('')

  const carregar = useCallback(async () => {
    setEstado('loading')
    setErro('')
    try {
      const r = await rdV2Service.specifications(careerId)
      setPorFamilia(r.by_family || {})
      setEstado('ready')
    } catch (e) {
      setErro(e instanceof Error ? e.message : 'Falha ao consultar versões de projeto.')
      setEstado('error')
    }
  }, [careerId])

  useEffect(() => {
    void carregar()
  }, [carregar])

  const versoes = useMemo(() => {
    const lista = (porFamilia[familia] || []).slice()
    lista.sort((a, b) => a.version_number - b.version_number)
    return lista
  }, [porFamilia, familia])

  const specA = versoes.find((v) => v.specification_id === selA) ?? null
  const specB = versoes.find((v) => v.specification_id === selB) ?? null

  // Detecta atrito: uma versão superior com acumulado menor que a anterior.
  const regressoes = useMemo(() => {
    const out: { from: RdV2Specification; to: RdV2Specification }[] = []
    for (let i = 1; i < versoes.length; i++) {
      if (versoes[i].accumulated < versoes[i - 1].accumulated) {
        out.push({ from: versoes[i - 1], to: versoes[i] })
      }
    }
    return out
  }, [versoes])

  if (estado === 'loading') {
    return (
      <div className="apx2rdns-state" role="status" aria-live="polite">
        <p className="apx2rdns-state__title">Carregando versões de projeto…</p>
        <p className="apx2rdns-state__text">Consultando especificações da carreira.</p>
      </div>
    )
  }
  if (estado === 'error') {
    return (
      <div className="apx2rdns-state apx2rdns-state--error" role="alert">
        <p className="apx2rdns-state__title">Versões indisponíveis</p>
        <p className="apx2rdns-state__text">{erro}</p>
        <Button variant="outline" size="sm" onClick={() => void carregar()}>
          Tentar novamente
        </Button>
      </div>
    )
  }

  const totalSpecs = Object.values(porFamilia).reduce((n, l) => n + l.length, 0)

  return (
    <div className="apx2rdns-versions">
      <section className="apx2rdns-panel" aria-labelledby="rdns-cat">
        <header className="apx2rdns-panel__head">
          <h3 id="rdns-cat" className="apx2rdns-panel__title">
            Catálogo tecnológico
          </h3>
          <p className="apx2rdns-panel__hint">
            {totalSpecs === 0
              ? 'Nenhuma especificação registrada nesta carreira.'
              : `${totalSpecs} especificação(ões) nesta carreira.`}
          </p>
        </header>

        <div className="apx2rdns-field-grid">
          <div className="apx2rdns-field">
            <label htmlFor="rdns-fam">Família física</label>
            <select
              id="rdns-fam"
              className="apx2rdns-select"
              value={familia}
              onChange={(e) => {
                setFamilia(e.target.value)
                setSelA('')
                setSelB('')
              }}
            >
              <option value="">Selecione…</option>
              {ORDEM_FAMILIAS.map((f) => {
                const n = (porFamilia[f.id] || []).length
                return (
                  <option key={f.id} value={f.id}>
                    {f.label} ({n})
                  </option>
                )
              })}
            </select>
          </div>
        </div>

        {familia && versoes.length === 0 && (
          <p className="apx2rdns-empty">
            Esta família ainda não tem versões registradas. Elas aparecem aqui quando um projeto de
            P&amp;D desta família for concluído.
          </p>
        )}

        {versoes.length > 0 && (
          <>
            {regressoes.length > 0 && (
              <div className="apx2rdns-callout" role="note">
                <strong>Atenção:</strong> versão mais recente não é automaticamente melhor.
                {regressoes.map((r) => (
                  <div key={r.to.specification_id} className="apx2rdns-callout__row">
                    {r.to.version_label} tem acumulado {r.to.accumulated.toFixed(2)}, abaixo de{' '}
                    {r.from.version_label} ({r.from.accumulated.toFixed(2)}).
                  </div>
                ))}
              </div>
            )}

            <ul className="apx2rdns-list">
              {versoes.map((s) => (
                <SpecRow key={s.id} s={s} careerId={careerId} onChanged={carregar} />
              ))}
            </ul>

            <div className="apx2rdns-compare">
              <h4 className="apx2rdns-compare__title">Comparar duas versões</h4>
              <div className="apx2rdns-field-grid">
                <div className="apx2rdns-field">
                  <label htmlFor="rdns-a">Versão A</label>
                  <select
                    id="rdns-a"
                    className="apx2rdns-select"
                    value={selA}
                    onChange={(e) => setSelA(e.target.value)}
                  >
                    <option value="">Selecione…</option>
                    {versoes.map((v) => (
                      <option key={v.id} value={v.specification_id}>
                        {v.version_label} · acumulado {v.accumulated.toFixed(2)}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="apx2rdns-field">
                  <label htmlFor="rdns-b">Versão B</label>
                  <select
                    id="rdns-b"
                    className="apx2rdns-select"
                    value={selB}
                    onChange={(e) => setSelB(e.target.value)}
                  >
                    <option value="">Selecione…</option>
                    {versoes.map((v) => (
                      <option key={v.id} value={v.specification_id}>
                        {v.version_label} · acumulado {v.accumulated.toFixed(2)}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              {specA && specB && <Comparacao a={specA} b={specB} />}
            </div>
          </>
        )}
      </section>
    </div>
  )
}

function SpecRow({
  s,
  careerId,
  onChanged,
}: {
  s: RdV2Specification
  careerId: string
  onChanged: () => void
}) {
  const [busy, setBusy] = useState(false)
  const atributos = Object.entries(s.deltas)

  // Liberar ≠ fabricar ≠ instalar ≠ ganho esportivo. Só muda o ciclo de vida.
  const mudarEstado = async (action: 'RELEASE' | 'ARCHIVE') => {
    setBusy(true)
    try {
      await rdV2Service.releaseSpecification(careerId, s.specification_id, action)
      onChanged()
    } catch (e) {
      // erro do servidor é mostrado; nada é inventado localmente
      alert(e instanceof Error ? e.message : 'Falha ao alterar o estado de liberação.')
    } finally {
      setBusy(false)
    }
  }
  return (
    <li className="apx2rdns-item">
      <div className="apx2rdns-item__head">
        <div className="apx2rdns-item__id">
          <strong>{s.version_label}</strong>
          <span className="apx2rdns-item__meta">
            {s.family_label} · temporada {s.season_year}
            {s.predecessor_specification_id
              ? ` · predecessora ${s.predecessor_specification_id}`
              : ' · primeira versão'}
          </span>
        </div>
        <SeloLiberacao s={s.release_state} />
      </div>

      <dl className="apx2rdns-item__grid">
        <div>
          <dt>Acumulado</dt>
          <dd className={s.accumulated >= 0 ? 'is-up' : 'is-down'}>{formatNum(s.accumulated)}</dd>
        </div>
        <div>
          <dt>Projeto de origem</dt>
          <dd>{s.origin_project_id ? 'Projeto de P&D concluído' : '—'}</dd>
        </div>
        <div>
          <dt>Fabricação</dt>
          <dd>{s.available_for_fabrication ? 'Disponível' : 'Indisponível'}</dd>
        </div>
        <div>
          <dt>Custo unitário</dt>
          <dd>{s.unit_fabrication_cost.toLocaleString('pt-BR')}</dd>
        </div>
      </dl>

      {atributos.length > 0 && (
        <div className="apx2rdns-deltas">
          <span className="apx2rdns-deltas__title">Ganhos e perdas por atributo</span>
          <ul>
            {atributos.map(([k, v]) => (
              <li key={k} className={v >= 0 ? 'is-up' : 'is-down'}>
                {RD_V2_ATTRIBUTE_LABELS[k] ?? k}: {formatNum(v)}
              </li>
            ))}
          </ul>
        </div>
      )}

      {s.technical_result_text && <p className="apx2rdns-note">{s.technical_result_text}</p>}

      <div className="apx2rdns-actions">
        {s.release_state !== 'LIBERADA' && (
          <Button size="sm" disabled={busy} onClick={() => void mudarEstado('RELEASE')}>
            {busy ? 'Aplicando…' : 'Liberar para fabricação'}
          </Button>
        )}
        {s.release_state === 'LIBERADA' && (
          <Button
            variant="outline"
            size="sm"
            disabled={busy}
            onClick={() => void mudarEstado('ARCHIVE')}
          >
            {busy ? 'Aplicando…' : 'Arquivar'}
          </Button>
        )}
        <span className="apx2rdns-note">
          Liberar não fabrica nem instala; arquivar não apaga o histórico.
        </span>
      </div>
    </li>
  )
}

function Comparacao({ a, b }: { a: RdV2Specification; b: RdV2Specification }) {
  const chaves = Array.from(new Set([...Object.keys(a.deltas), ...Object.keys(b.deltas)])).sort()

  // Quem é melhor NÃO é a maior versão: é o maior acumulado.
  const melhor =
    a.accumulated === b.accumulated ? 'empate' : a.accumulated > b.accumulated ? 'A' : 'B'

  return (
    <div className="apx2rdns-compare__table" role="table" aria-label="Comparação de versões">
      <div className="apx2rdns-compare__row apx2rdns-compare__row--head" role="row">
        <span role="columnheader">Atributo</span>
        <span role="columnheader">{a.version_label}</span>
        <span role="columnheader">{b.version_label}</span>
      </div>
      {chaves.map((k) => {
        const va = a.deltas[k] ?? 0
        const vb = b.deltas[k] ?? 0
        return (
          <div key={k} className="apx2rdns-compare__row" role="row">
            <span role="cell">{RD_V2_ATTRIBUTE_LABELS[k] ?? k}</span>
            <span role="cell" className={va >= 0 ? 'is-up' : 'is-down'}>
              {formatNum(va)}
            </span>
            <span role="cell" className={vb >= 0 ? 'is-up' : 'is-down'}>
              {formatNum(vb)}
            </span>
          </div>
        )
      })}
      <div className="apx2rdns-compare__row apx2rdns-compare__row--total" role="row">
        <span role="cell">Acumulado</span>
        <span role="cell">{formatNum(a.accumulated)}</span>
        <span role="cell">{formatNum(b.accumulated)}</span>
      </div>
      <p className="apx2rdns-note">
        {melhor === 'empate'
          ? 'As duas versões têm o mesmo acumulado.'
          : `Versão ${melhor} entrega mais no total — independentemente de ser a mais nova.`}
      </p>
    </div>
  )
}
