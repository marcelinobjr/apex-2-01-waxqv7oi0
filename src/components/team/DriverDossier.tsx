import { X } from 'lucide-react'
import { bandeiraIso } from './dossierHelpers'
import type { DossierDriverData } from './dossierTypes'

/**
 * APEX201-UX-02 — PRANCHA 02.03: Ficha técnica do PILOTO (componente
 * compartilhado — MESMA implementação para todos os módulos; não criar
 * segunda versão).
 *
 * Esquerda: retrato, nome, nacionalidade, função atual, OVR, moral,
 * condição física, classificação e pontos oficiais no campeonato, equipe
 * atual + emblema. Direita: atributos em barras com valores reais
 * (respeitando as regras de visibilidade — valores ocultos chegam null),
 * vínculo atual (função, salário anual, vigência, status) e contrato
 * futuro quando existir.
 *
 * Informativa: NÃO altera contratos nem disparar negociações.
 */

export interface DriverDossierProps {
  dados: DossierDriverData
  onClose: () => void
}

const ATRIBUTOS: { chave: keyof DossierDriverData['atributos']; rotulo: string }[] = [
  { chave: 'ritmo', rotulo: 'Ritmo' },
  { chave: 'consistencia', rotulo: 'Consistência' },
  { chave: 'gestaoPneus', rotulo: 'Gestão de pneus' },
  { chave: 'feedbackTecnico', rotulo: 'Feedback técnico' },
]

export default function DriverDossier({ dados, onClose }: DriverDossierProps) {
  return (
    <div
      className="apx-dossier__backdrop"
      role="dialog"
      aria-modal="true"
      aria-labelledby="apx-dossier-driver-title"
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
            style={{ background: dados.corEquipe }}
            aria-hidden="true"
          />
          {dados.retrato ? (
            <img
              className="apx-dossier__retrato-grande"
              src={dados.retrato}
              alt={`Retrato oficial do piloto ${dados.nome}`}
              width={132}
              height={176}
            />
          ) : (
            <span
              className="apx-dossier__retrato-grande apx-dossier__retrato-grande--vazio"
              aria-hidden="true"
            >
              {dados.sigla}
            </span>
          )}
          <h2 id="apx-dossier-driver-title" className="apx-dossier__nome">
            {dados.nome}
          </h2>
          <p className="apx-dossier__pais">
            <span aria-hidden="true">{bandeiraIso(dados.codigoPais)}</span> {dados.nacionalidade}
          </p>
          {dados.funcao && <span className="apx-dossier__selo">{dados.funcao}</span>}

          <dl className="apx-dossier__resumo">
            <div className="apx-dossier__resumo-item">
              <dt>OVR</dt>
              <dd>{dados.ovr}</dd>
            </div>
            <div className="apx-dossier__resumo-item">
              <dt>Moral</dt>
              <dd>{dados.moralLabel ?? 'Indisponível'}</dd>
            </div>
            <div className="apx-dossier__resumo-item">
              <dt>Condição física</dt>
              <dd>{dados.condicaoLabel ?? 'Indisponível'}</dd>
            </div>
            <div className="apx-dossier__resumo-item">
              <dt>Campeonato</dt>
              <dd>
                {dados.campeonato ? (
                  <>
                    {dados.campeonato.posicao}º lugar
                    <span className="apx-dossier__resumo-pts">{dados.campeonato.pontos} pts</span>
                  </>
                ) : (
                  <span className="apx-dossier__nao-iniciado">
                    {dados.campeonatoIndisponivel ?? 'Temporada ainda não iniciada'}
                  </span>
                )}
              </dd>
            </div>
            <div className="apx-dossier__resumo-item">
              <dt>Equipe atual</dt>
              <dd className="apx-dossier__equipe-atuall">
                {dados.emblemaEquipe && (
                  <img
                    src={dados.emblemaEquipe}
                    alt={`Emblema da equipe ${dados.nomeEquipe}`}
                    width={26}
                    height={26}
                  />
                )}
                {dados.nomeEquipe}
              </dd>
            </div>
          </dl>
        </div>

        {/* ================= DIREITA: atributos + contratos ================= */}
        <div className="apx-dossier__conteudo">
          <section aria-labelledby="apx-dossier-driver-attr">
            <h3 id="apx-dossier-driver-attr" className="apx-dossier__secao">
              Atributos
            </h3>
            <ul className="apx-dossier__atributos">
              {ATRIBUTOS.map((a) => {
                const valor = dados.atributos[a.chave]
                return (
                  <li key={a.chave} className="apx-dossier__atributo">
                    <span className="apx-dossier__atributo-rotulo">{a.rotulo}</span>
                    {valor === null || valor === undefined ? (
                      <span className="apx-dossier__atributo-oculto">
                        Indisponível (regras de visibilidade)
                      </span>
                    ) : (
                      <>
                        <span className="apx-dossier__atributo-barra" aria-hidden="true">
                          <span style={{ width: `${Math.max(0, Math.min(100, valor))}%` }} />
                        </span>
                        <span className="apx-dossier__atributo-valor">{valor}</span>
                      </>
                    )}
                  </li>
                )
              })}
            </ul>
          </section>

          <section aria-labelledby="apx-dossier-driver-vinculo">
            <h3 id="apx-dossier-driver-vinculo" className="apx-dossier__secao">
              Vínculo atual
            </h3>
            {dados.vinculo ? (
              <dl className="apx-dossier__contrato">
                <div>
                  <dt>Função</dt>
                  <dd>{dados.vinculo.funcao}</dd>
                </div>
                <div>
                  <dt>Salário anual</dt>
                  <dd>{dados.vinculo.salarioAnual ?? 'Indisponível'}</dd>
                </div>
                <div>
                  <dt>Vigência</dt>
                  <dd>{dados.vinculo.vigencia ?? 'Indisponível'}</dd>
                </div>
                <div>
                  <dt>Status</dt>
                  <dd>{dados.vinculo.status ?? 'Indisponível'}</dd>
                </div>
              </dl>
            ) : (
              <p className="apx-dossier__vazio">Sem vínculo ativo com a equipe.</p>
            )}
          </section>

          <section aria-labelledby="apx-dossier-driver-futuro">
            <h3 id="apx-dossier-driver-futuro" className="apx-dossier__secao">
              Contrato futuro
            </h3>
            {dados.contratoFuturo ? (
              <dl className="apx-dossier__contrato">
                <div>
                  <dt>Equipe</dt>
                  <dd>{dados.contratoFuturo.equipe}</dd>
                </div>
                <div>
                  <dt>Início</dt>
                  <dd>{dados.contratoFuturo.temporadaInicio}</dd>
                </div>
                <div>
                  <dt>Duração</dt>
                  <dd>{dados.contratoFuturo.duracao}</dd>
                </div>
                <div>
                  <dt>Salário anual</dt>
                  <dd>{dados.contratoFuturo.salarioAnual ?? 'Indisponível'}</dd>
                </div>
                <div>
                  <dt>Status</dt>
                  <dd>{dados.contratoFuturo.status}</dd>
                </div>
              </dl>
            ) : (
              <p className="apx-dossier__vazio">Nenhum contrato futuro assinado.</p>
            )}
          </section>
        </div>
      </div>
    </div>
  )
}
