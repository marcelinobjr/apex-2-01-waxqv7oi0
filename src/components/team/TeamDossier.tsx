import { X } from 'lucide-react'
import { bandeiraIso } from './dossierHelpers'
import type { DossierDriverLine, DossierTeamData } from './dossierTypes'

/**
 * APEX201-UX-02 — PRANCHA 02.02: Ficha técnica da EQUIPE (componente
 * compartilhado, reutilizável por catálogos, campeonatos e mercado).
 *
 * Esquerda: emblema, nome, nacionalidade, selo "equipe gerenciada" quando
 * aplicável, posição/pontos no Mundial de Construtores, vitórias, temporada
 * e etapa. Direita: escalação vigente (titulares), reserva (ou "vaga
 * disponível") e Temporada atual — contribuição INDIVIDUAL de cada piloto
 * para o Mundial de Construtores (pontos conquistados POR esta equipe,
 * incluindo transferências/substituições — NUNCA a pontuação total
 * individual como contribuição; quando indisponível, estado explícito).
 *
 * Componente de APRESENTAÇÃO: não calcula classificação, não altera
 * contratos — recebe tudo pronto de quem o abre.
 */

export interface TeamDossierProps {
  dados: DossierTeamData
  onClose: () => void
}

export default function TeamDossier({ dados, onClose }: TeamDossierProps) {
  const construtores = dados.construtores
  const temporadaAtiva = Boolean(construtores?.posicao)

  return (
    <div
      className="apx-dossier__backdrop"
      role="dialog"
      aria-modal="true"
      aria-labelledby="apx-dossier-team-title"
      onClick={onClose}
    >
      <div className="apx-dossier" onClick={(e) => e.stopPropagation()}>
        <button
          type="button"
          className="apx-dossier__fechar"
          onClick={onClose}
          aria-label="Fechar ficha técnica"
        >
          <X size={18} aria-hidden="true" />
        </button>

        {/* ================= ESQUERDA: identidade ================= */}
        <div className="apx-dossier__identidade">
          <span
            className="apx-dossier__faixa"
            style={{ background: dados.corPrimaria }}
            aria-hidden="true"
          />
          {dados.emblema ? (
            <img
              className="apx-dossier__emblema"
              src={dados.emblema}
              alt={`Emblema oficial da equipe ${dados.nome}`}
              width={96}
              height={96}
            />
          ) : (
            <span className="apx-dossier__emblema apx-dossier__emblema--vazio" aria-hidden="true">
              {dados.sigla}
            </span>
          )}
          <h2 id="apx-dossier-team-title" className="apx-dossier__nome">
            {dados.nome}
          </h2>
          <p className="apx-dossier__pais">
            <span aria-hidden="true">{bandeiraIso(dados.codigoPais)}</span> {dados.nacionalidade}
          </p>
          {dados.gerenciada && <span className="apx-dossier__selo">Equipe gerenciada</span>}

          <dl className="apx-dossier__resumo">
            <div className="apx-dossier__resumo-item">
              <dt>Mundial de Construtores</dt>
              <dd>
                {temporadaAtiva ? (
                  <>
                    {construtores?.posicao}º lugar
                    <span className="apx-dossier__resumo-pts">{construtores?.pontos} pts</span>
                  </>
                ) : (
                  <span className="apx-dossier__nao-iniciado">
                    {construtores?.naoIniciada ?? 'Temporada ainda não iniciada'}
                  </span>
                )}
              </dd>
            </div>
            <div className="apx-dossier__resumo-item">
              <dt>Vitórias</dt>
              <dd>{dados.vitorias}</dd>
            </div>
            {dados.temporada && (
              <div className="apx-dossier__resumo-item">
                <dt>Temporada</dt>
                <dd>
                  {dados.temporada.ano} · etapa {dados.temporada.etapaAtual}/
                  {dados.temporada.etapasTotal}
                </dd>
              </div>
            )}
          </dl>
        </div>

        {/* ================= DIREITA: escalação + temporada ================= */}
        <div className="apx-dossier__conteudo">
          <section aria-labelledby="apx-dossier-team-esc">
            <h3 id="apx-dossier-team-esc" className="apx-dossier__secao">
              Escalação
            </h3>
            {dados.escalacao.length === 0 && (
              <p className="apx-dossier__vazio">Sem titulares contratados.</p>
            )}
            <ul className="apx-dossier__linhas">
              {dados.escalacao.map((p) => (
                <PilotoLinha key={p.id} piloto={p} onAbrirPiloto={dados.onAbrirPiloto} />
              ))}
            </ul>
          </section>

          <section aria-labelledby="apx-dossier-team-reserva">
            <h3 id="apx-dossier-team-reserva" className="apx-dossier__secao">
              Reserva
            </h3>
            {dados.reserva ? (
              <ul className="apx-dossier__linhas">
                <PilotoLinha piloto={dados.reserva} onAbrirPiloto={dados.onAbrirPiloto} />
              </ul>
            ) : (
              <p className="apx-dossier__vazio apx-dossier__vazio--destaque">Vaga disponível</p>
            )}
          </section>

          <section aria-labelledby="apx-dossier-team-temp">
            <h3 id="apx-dossier-team-temp" className="apx-dossier__secao">
              Temporada atual — contribuição para o Mundial de Construtores
            </h3>
            {dados.contribuicao.length === 0 ? (
              <p className="apx-dossier__nao-iniciado">
                {construtores?.naoIniciada ?? 'Temporada ainda não iniciada'}
              </p>
            ) : (
              <ul className="apx-dossier__contrib">
                {dados.contribuicao.map((c) => {
                  const pct = c.percentual ?? (c.maxPontos > 0 ? (c.pontos / c.maxPontos) * 100 : 0)
                  return (
                    <li key={c.pilotoId} className="apx-dossier__contrib-linha">
                      <button
                        type="button"
                        className="apx-dossier__contrib-btn"
                        onClick={() => dados.onAbrirPiloto?.(c.pilotoId)}
                      >
                        <span className="apx-dossier__contrib-nome">{c.pilotoNome}</span>
                        <span className="apx-dossier__contrib-pts">{c.pontos} pts</span>
                      </button>
                      <span
                        className="apx-dossier__contrib-barra"
                        style={{ width: `${Math.max(0, Math.min(100, pct))}%` }}
                        aria-hidden="true"
                      />
                    </li>
                  )
                })}
                <li className="apx-dossier__contrib-total">
                  <span>Total da equipe</span>
                  <span>{dados.contribuicao.reduce((s, c) => s + c.pontos, 0)} pts</span>
                </li>
              </ul>
            )}
            <p className="apx-dossier__nota">
              Pontos conquistados por esta equipe na temporada (inclui trocas de pilotos).
            </p>
          </section>
        </div>
      </div>
    </div>
  )
}

function PilotoLinha({
  piloto,
  onAbrirPiloto,
}: {
  piloto: DossierDriverLine
  onAbrirPiloto?: (id: string) => void
}) {
  return (
    <li>
      <button
        type="button"
        className="apx-dossier__linha"
        onClick={() => onAbrirPiloto?.(piloto.id)}
      >
        {piloto.retrato ? (
          <img
            className="apx-dossier__retrato"
            src={piloto.retrato}
            alt={`Retrato oficial do piloto ${piloto.nome}`}
            width={44}
            height={44}
            loading="lazy"
          />
        ) : (
          <span className="apx-dossier__retrato apx-dossier__retrato--vazio" aria-hidden="true">
            {piloto.sigla}
          </span>
        )}
        <span className="apx-dossier__linha-info">
          <span className="apx-dossier__linha-nome">{piloto.nome}</span>
          <span className="apx-dossier__linha-sub">
            <span aria-hidden="true">{bandeiraIso(piloto.codigoPais)}</span> {piloto.pais} ·{' '}
            {piloto.funcao}
          </span>
        </span>
        <span className="apx-dossier__linha-dados">
          <span className="apx-dossier__linha-ovr">OVR {piloto.ovr}</span>
          {piloto.campeonato ? (
            <span className="apx-dossier__linha-pts">
              {piloto.campeonato.posicao}º · {piloto.campeonato.pontos} pts
            </span>
          ) : (
            <span className="apx-dossier__linha-pts apx-dossier__linha-pts--neutro">
              {piloto.campeonatoIndisponivel ?? 'Sem pontuação'}
            </span>
          )}
        </span>
      </button>
    </li>
  )
}
