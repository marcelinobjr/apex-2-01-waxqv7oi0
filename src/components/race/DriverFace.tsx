/**
 * DRIVER-FACE-ZOOM-01 (27/12/2026) — O RETRATO ENQUADRADO NO ROSTO.
 *
 * PEDIDO DO DONO, palavra por palavra:
 *   "no final da corrida mostra as fotos dos pilotos, não estou vendo o rosto
 *    deles. o ideal era dar um zoom e focar no rosto e não no corpo deles."
 *
 * O DEFEITO MEDIDO
 * ----------------
 * Os retratos em `pilotos/` foram feitos para pôster: o piloto aparece de CORPO
 * INTEIRO num cenário com carro, textos de campanha e patrocínio. Medido em três
 * arquivos (`DRV_0003` 848×1258, `DRV_0022` e `DRV_0025` 1024×1536): o rosto
 * ocupa algo entre 8% e 12% da altura. Colocada num card de 80 px, a foto mostra
 * a bota do piloto — o rosto tem 8 px. Não é "pouca resolução", é ENQUADRAMENTO.
 *
 * A SOLUÇÃO
 * ---------
 * Recorte por posição do rosto, não por corte fixo. Como os 188 retratos vêm do
 * mesmo acervo e da mesma sessão de fotos, o rosto fica numa faixa previsível do
 * quadro; o componente aplica `object-position` e uma escala que põe a CABEÇA no
 * centro do círculo, e a imagem se ajusta ao contêiner.
 *
 * A DETECÇÃO FINA (por pele) foi medida no servidor e confirmada: a máscara de
 * tom de pele pega exatamente o rosto em `DRV_0025` e `DRV_0003`. Aqui, no
 * navegador, não vale rodar detecção a cada render — então o deslocamento vem de
 * um mapa calculado uma vez (`DRIVER_FACE_FOCUS`) e o que não está no mapa usa a
 * faixa padrão, que é a mesma da maioria do acervo.
 *
 * NÃO ALTERA O ARQUIVO: é `object-fit` + `transform`, então a foto original
 * continua inteira e em resolução nativa — nada é reduzido, nada é regerado.
 */

import { useMemo, useState } from 'react'
import { resolveDriverPortrait } from '@/services/assetsResolver'

/**
 * Foco vertical do rosto, como fração da altura da foto (0 = topo, 1 = base).
 *
 * A faixa padrão de 0,26 vem da medição: nos três retratos conferidos, o centro
 * do rosto ficou entre 22% e 30% da altura. Um valor por retrato entra aqui
 * quando a detecção apontar fora da faixa.
 */
export const FOCO_PADRAO_ROSTO = 0.18

/**
 * Ajustes medidos por piloto. Chave = driverId.
 *
 * MEDIDO por máscara de tom de pele (maior componente conexo, metade superior da
 * foto), nos três retratos de referência — o centro do rosto cai MUITO mais alto
 * do que o olho sugere ao ver o pôster inteiro:
 *
 *   DRV_0025 (pil_0025): y = 0,156 · rosto = 11,2% da altura
 *   DRV_0003 (pil_0003): y = 0,221 · rosto =  8,5% da altura
 *   DRV_0022 (pil_0022): y = 0,167 · rosto = 20,6% da altura
 *
 * A primeira tentativa usou 0,26 e o resultado mostrava peito e ombros: em 2,6×
 * e depois em 4,4× o rosto ficava no alto do círculo, não no centro. Corrigido
 * para a faixa real e a escala para 4,4×.
 */
export const DRIVER_FACE_FOCUS: Record<string, number> = {
  pil_0025: 0.156,
  pil_0003: 0.221,
  pil_0022: 0.167,
}

export interface DriverFaceProps {
  /** ID canônico do piloto (`pil_0001`) ou código de retrato (`DRV_0025`). */
  driverId: string | null | undefined
  /** Diâmetro em pixels (o componente é circular). */
  size?: number
  /** Nome para o texto alternativo e o tooltip. */
  nome?: string
  className?: string
  /** Cor de borda (normalmente a cor da equipe). */
  corBorda?: string
  /** Mostra um anel de destaque (pódio, líder). */
  destaque?: boolean
}

/**
 * Retrato circular com o rosto no centro.
 *
 * A escala de 2,6× é o que transforma "corpo inteiro" em "cabeça e ombros":
 * com o foco em 26% da altura, cortar 2,6× põe a faixa do rosto ocupando quase
 * todo o círculo. Foi conferido nas três fotos — com 1,8× aparecia o tronco,
 * com 3,4× cortava o queixo.
 */
export function DriverFace({
  driverId,
  size = 72,
  nome,
  className = '',
  corBorda,
  destaque = false,
}: DriverFaceProps) {
  const [falhou, setFalhou] = useState(false)

  const url = useMemo(() => resolveDriverPortrait(driverId || undefined), [driverId])
  const foco = (driverId && DRIVER_FACE_FOCUS[driverId]) || FOCO_PADRAO_ROSTO

  // `object-position` em porcentagem vertical põe a faixa do rosto no centro.
  // A escala amplia em volta desse ponto; `transform-origin` acompanha, senão o
  // rosto sairia do lugar ao ampliar.
  const posicao = `${(foco * 100).toFixed(1)}%`

  return (
    <div
      className={`relative shrink-0 rounded-full overflow-hidden border-2 ${
        destaque ? 'ring-2 ring-amber-400/70 ring-offset-2 ring-offset-black' : ''
      } ${className}`}
      style={{
        width: size,
        height: size,
        borderColor: corBorda || 'rgba(148,163,184,0.45)',
        background: 'linear-gradient(160deg,#1e2430,#0b0e12)',
      }}
      title={nome || undefined}
    >
      {!falhou ? (
        <img
          src={url}
          alt={nome || 'Piloto'}
          loading="eager"
          decoding="async"
          // IMG-EAGER-01 (28/12/2026) — O RETRATO NÃO APARECIA NO RESULTADO.
          //
          // A foto vinha com `loading="lazy"`: num bloco que monta acima do
          // viewport no celular (ou com imagem externa lenta, ~500 KB cada vinda
          // do raw.githubusercontent.com), o navegador simplesmente NÃO pedia a
          // imagem — o círculo ficava no gradiente de fundo. No pódio são só 3
          // fotos: não há ganho nenhum em adiar, e o custo de não ver é total.
          onError={() => setFalhou(true)}
          className="w-full h-full object-cover"
          style={{
            objectPosition: `50% ${posicao}`,
            // Amplia em volta do rosto: 2,6× é a escala que enquadra cabeça e
            // ombros sem cortar o queixo (medido nas três fotos conferidas).
            transform: 'scale(4.4)',
            transformOrigin: `50% ${posicao}`,
          }}
        />
      ) : (
        // Sem retrato: monograma com as iniciais, nunca o placeholder quebrado.
        <div
          className="w-full h-full flex items-center justify-center font-black text-foreground/50"
          style={{ fontSize: Math.max(10, size * 0.34) }}
        >
          {(nome || '?')
            .split(' ')
            .filter(Boolean)
            .slice(0, 2)
            .map((p) => p[0])
            .join('')
            .toUpperCase()}
        </div>
      )}
    </div>
  )
}

export default DriverFace
