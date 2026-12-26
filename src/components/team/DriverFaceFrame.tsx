/**
 * REL-01 / CARD-FACE-01 (26/12/2026)
 * src/components/team/DriverFaceFrame.tsx
 *
 * PEDIDO DO DONO:
 *   "sempre que tivermos um card do piloto redondo temos que alinhar pelo canto
 *    superior e centralizar na horizontal para mostrarmos os rostos dos pilotos,
 *    sempre."
 *
 * O PROBLEMA MEDIDO
 * -----------------
 * Os retratos do catálogo são de CORPO INTEIRO (943x1672). Com `object-cover`
 * centralizado num card quadrado, o que aparece é o TRONCO: a cabeça sai
 * cortada em cima. O foco do rosto fica entre 13% e 31% da altura — nunca no
 * meio.
 *
 * O QUE ESTE COMPONENTE FAZ
 * -------------------------
 * Usa `driverPortraitFocus` (que já existe, medido por detecção de pele nos 188
 * arquivos) e posiciona a imagem de modo que o ROSTO fique no centro horizontal
 * e no TERÇO SUPERIOR do card. É a mesma regra em todo lugar — daí o componente,
 * em vez de repetir estilo em cada tela.
 *
 * `zoom` replica o `PORTRAIT_ZOOM` do catálogo: 2.2 significa que a janela
 * visível é 1/2.2 da altura do retrato — cabeça e ombros.
 */

import React from 'react'
import { getPortraitFocus, PORTRAIT_ZOOM } from '@/data/driverPortraitFocus'

interface DriverFaceFrameProps {
  /** URL do retrato. */
  src: string
  /** Nome, para o `alt`. */
  alt: string
  /** Id do piloto — é o que escolhe o ponto do rosto. */
  driverId?: string | null
  /** Tamanho do card, em px. Os cards atuais usam 80 (titular) e 56 (lista). */
  size?: number
  /** Forma do card. `rounded` = quadrado arredondado (padrão); `circle` = redondo. */
  shape?: 'rounded' | 'circle'
  className?: string
  onClick?: () => void
  /** Fallback de imagem quebrada. */
  fallbackSrc?: string
}

export const DriverFaceFrame: React.FC<DriverFaceFrameProps> = ({
  src,
  alt,
  driverId,
  size = 80,
  shape = 'rounded',
  className = '',
  onClick,
  fallbackSrc,
}) => {
  const focus = getPortraitFocus(driverId)

  // A IMAGEM é maior que o card e deslocada de propósito:
  //   width  = size * zoom        (a janela mostra 1/zoom da largura)
  //   left   = -size * zoom * focus.x + size/2   → rosto no centro HORIZONTAL
  //   top    = -size * zoom * focus.y + size*0.38 → rosto no TERÇO SUPERIOR
  //
  // O 0.38 é a decisão de enquadramento pedida ("canto superior"): o rosto fica
  // um pouco acima do meio, com o ombro preenchendo a base do card. Com 0.5
  // (centro exato) o queixo encosta na borda de baixo.
  const zoom = PORTRAIT_ZOOM
  const imgSize = size * zoom
  const left = -imgSize * focus.x + size / 2
  const top = -imgSize * focus.y + size * 0.38

  return (
    <div
      className={`relative overflow-hidden shrink-0 border border-border/50 bg-black/40 ${
        shape === 'circle' ? 'rounded-full' : 'rounded-xl'
      } ${onClick ? 'cursor-pointer hover:ring-2 hover:ring-primary transition-all' : ''} ${className}`}
      style={{ width: size, height: size }}
      onClick={onClick}
      role={onClick ? 'button' : undefined}
      tabIndex={onClick ? 0 : undefined}
      onKeyDown={
        onClick
          ? (e) => {
              if (e.key === 'Enter' || e.key === ' ') onClick()
            }
          : undefined
      }
    >
      <img
        src={src}
        alt={alt}
        loading="lazy"
        className="absolute max-w-none select-none"
        style={{ width: imgSize, height: imgSize, left, top }}
        onError={(e) => {
          if (fallbackSrc) {
            e.currentTarget.onerror = null
            e.currentTarget.src = fallbackSrc
          }
        }}
        draggable={false}
      />
    </div>
  )
}

export default DriverFaceFrame
