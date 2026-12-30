/**
 * UX-CENTRAL-02 — FATIA 3: LINHA 5 (Minha equipe / Próximos GPs / Paddock).
 *
 * Componente de apresentação: recebe os dados prontos da página (CareerCentralPage)
 * e desenha os três painéis da linha inferior da prancha.
 *
 * - MINHA EQUIPE: pilotos titulares do contrato (rota /equipe/pilotos), retrato
 *   canônico via resolveDriverPortrait (assetsResolver.driver NÃO existe), carro
 *   2D em vista superior com a livery do próximo GP (carLiveryService, bico à
 *   direita), número estampado, vigência do contrato.
 * - PRÓXIMOS GPs: 4 próximos GPs do calendário vigente (jamais os 12), bandeira
 *   por país (CountryFlag com prop codigo), data resumida, link para /temporada.
 * - PADDOCK: até 3 notícias recentes com imagem real (retrato/emblema), título
 *   editorial curto e resumo — sem repetir pódio.
 *
 * NADA aqui calcula esporte: só formata o que veio.
 */
import { Link } from 'react-router-dom'
import { ChevronRight, ExternalLink, Users } from 'lucide-react'
import CountryFlag from '@/components/career/CountryFlag'

export interface Linha5Piloto {
  id: string
  nome: string
  papel: 'TITULAR' | 'RESERVA'
  numero: string
  retrato: string
  carroUrl: string | null
  vigencia: string
}

export interface Linha5Gp {
  id: string
  round: number | null
  nome: string
  paisIso: string
  pais: string
  dataCurta: string
  href: string
}

export interface Linha5Noticia {
  id: string
  titulo: string
  resumo: string
  imagem: string | null
  href: string | null
}

export interface Linha5Props {
  pilotos: Linha5Piloto[]
  gpProximoCircuitId: string
  gps: Linha5Gp[]
  noticias: Linha5Noticia[]
  pilotosIndisponivel: string | null
}

const rotuloPapel = (p: Linha5Piloto['papel']) => (p === 'TITULAR' ? 'Titular' : 'Reserva')

export default function CentralLinha5({
  pilotos,
  gpProximoCircuitId,
  gps,
  noticias,
  pilotosIndisponivel,
}: Linha5Props) {
  const titulares = pilotos.filter((p) => p.papel === 'TITULAR')
  const reservas = pilotos.filter((p) => p.papel === 'RESERVA')

  return (
    <div className="apxcc-l5">
      {/* ---------------------- MINHA EQUIPE ---------------------- */}
      <section className="apxcc-card apxcc-l5-equipe" aria-labelledby="cc-l5-equipe">
        <div className="apxcc-sec-head">
          <span className="apxcc-slash" aria-hidden="true" />
          <h2 className="apxcc-sec-title" id="cc-l5-equipe">
            Minha equipe
          </h2>
          <Users size={16} aria-hidden="true" />
        </div>

        {pilotosIndisponivel ? (
          <p className="apxcc-muted">{pilotosIndisponivel}</p>
        ) : titulares.length === 0 ? (
          <p className="apxcc-muted">Sem pilotos contratados no momento.</p>
        ) : (
          <ul className="apxcc-l5-drivers">
            {titulares.map((p) => (
              <li key={p.id} className="apxcc-l5-driver">
                <img
                  className="apxcc-l5-portrait"
                  src={p.retrato}
                  alt={`Retrato de ${p.nome}`}
                  width={64}
                  height={64}
                  loading="lazy"
                />
                <div className="apxcc-l5-driver-info">
                  <p className="apxcc-l5-driver-name">
                    <span className="apxcc-l5-num">{p.numero || '—'}</span> {p.nome}
                  </p>
                  <p className="apxcc-l5-driver-role">{rotuloPapel(p.papel)}</p>
                  <p className="apxcc-l5-driver-contrato">{p.vigencia}</p>
                </div>
                {p.carroUrl ? (
                  <img
                    className="apxcc-l5-car"
                    src={p.carroUrl}
                    alt={`Carro de ${p.nome} — vista superior, bico à direita`}
                    width={196}
                    height={65}
                    loading="lazy"
                  />
                ) : (
                  <span className="apxcc-l5-car-ph" aria-hidden="true" />
                )}
              </li>
            ))}
            {reservas.map((p) => (
              <li key={p.id} className="apxcc-l5-driver apxcc-l5-driver--reserva">
                <img
                  className="apxcc-l5-portrait"
                  src={p.retrato}
                  alt={`Retrato de ${p.nome}`}
                  width={48}
                  height={48}
                  loading="lazy"
                />
                <div className="apxcc-l5-driver-info">
                  <p className="apxcc-l5-driver-name">
                    <span className="apxcc-l5-num">{p.numero || '—'}</span> {p.nome}
                  </p>
                  <p className="apxcc-l5-driver-role">{rotuloPapel(p.papel)}</p>
                  <p className="apxcc-l5-driver-contrato">{p.vigencia}</p>
                </div>
              </li>
            ))}
          </ul>
        )}

        <div className="apxcc-row apxcc-row--start">
          <Link className="apxcc-btn" to="/equipe/financas">
            Finanças
          </Link>
          <Link className="apxcc-btn" to="/equipe/carro">
            Carro
          </Link>
          <Link className="apxcc-btn" to="/equipe/estruturas">
            Instalações
          </Link>
        </div>
      </section>

      {/* ---------------------- PRÓXIMOS GPs ---------------------- */}
      <section className="apxcc-card apxcc-l5-gps" aria-labelledby="cc-l5-gps">
        <div className="apxcc-sec-head">
          <span className="apxcc-slash" aria-hidden="true" />
          <h2 className="apxcc-sec-title" id="cc-l5-gps">
            Próximos GPs
          </h2>
        </div>
        {gps.length === 0 ? (
          <p className="apxcc-muted">
            Nenhum GP futuro no calendário desta temporada.
            {gpProximoCircuitId ? '' : ''}
          </p>
        ) : (
          <ol className="apxcc-l5-gps-list">
            {gps.map((g) => (
              <li key={g.id} className="apxcc-l5-gp">
                {g.paisIso ? (
                  <CountryFlag codigo={g.paisIso} width={28} className="apxcc-l5-gp-flag" />
                ) : (
                  <span className="apxcc-l5-gp-flag-ph" aria-hidden="true" />
                )}
                <div className="apxcc-l5-gp-info">
                  <p className="apxcc-l5-gp-name">
                    {g.nome}
                    {g.round != null ? <span className="apxcc-l5-gp-r">R{g.round}</span> : null}
                  </p>
                  <p className="apxcc-l5-gp-date">{g.dataCurta}</p>
                </div>
                <Link className="apxcc-l5-gp-link" to={g.href} aria-label={`Abrir ${g.nome}`}>
                  <ChevronRight size={15} aria-hidden="true" />
                </Link>
              </li>
            ))}
          </ol>
        )}
        <Link className="apxcc-link" to="/temporada">
          Calendário completo <ChevronRight size={13} aria-hidden="true" />
        </Link>
      </section>

      {/* ---------------------- PADDOCK / NOTÍCIAS ---------------------- */}
      <section className="apxcc-card apxcc-l5-news" aria-labelledby="cc-l5-news">
        <div className="apxcc-sec-head">
          <span className="apxcc-slash" aria-hidden="true" />
          <h2 className="apxcc-sec-title" id="cc-l5-news">
            Paddock — notícias
          </h2>
        </div>
        {noticias.length === 0 ? (
          <p className="apxcc-muted">
            Nenhuma notícia publicada nesta temporada. O feed é alimentado pelo que acontece nas
            provas — nada é inventado aqui.
          </p>
        ) : (
          <div className="apxcc-l5-news-list">
            {noticias.map((n) => (
              <article key={n.id} className="apxcc-l5-news-item">
                {n.imagem ? (
                  <img
                    className="apxcc-l5-news-img"
                    src={n.imagem}
                    alt={`Imagem da notícia: ${n.titulo}`}
                    width={64}
                    height={64}
                    loading="lazy"
                  />
                ) : null}
                <div className="apxcc-l5-news-body">
                  <h3 className="apxcc-l5-news-title">{n.titulo}</h3>
                  <p className="apxcc-l5-news-resumo">{n.resumo}</p>
                  {n.href ? (
                    <Link className="apxcc-l5-news-link" to={n.href}>
                      Ler mais <ExternalLink size={12} aria-hidden="true" />
                    </Link>
                  ) : null}
                </div>
              </article>
            ))}
          </div>
        )}
        <Link className="apxcc-link" to="/noticias">
          Ver todas as notícias <ChevronRight size={13} aria-hidden="true" />
        </Link>
      </section>
    </div>
  )
}
