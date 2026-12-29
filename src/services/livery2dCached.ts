import { useEffect, useState } from 'react'
import {
  CARRO_BASE,
  PADROES,
  lerPintura,
  pintar,
  segmentar,
  type CoresDoJogador,
  type Padrao,
} from '@/services/garagem2d'

/**
 * GARAGEM-2D-02 (29/12/2026) — A LIVERY PINTADA, PRONTA PARA A CORRIDA.
 *
 * Por que existe: a corrida 2D desenhava os carros escolhendo, entre 33 artes do
 * acervo, a de cor mais parecida com a equipe (`car2dSprite`). Era aproximação.
 * Agora que o jogador pinta o carro na garagem, a corrida usa AQUELA pintura.
 *
 * COMO EVITA PESO: a pintura é feita UMA vez por combinação (padrão + cores),
 * num canvas, e vira um `data:` URL. A corrida desenha a imagem — não repinta
 * 22 carros por volta.
 */

const cache = new Map<string, string>()
let originalPromise: Promise<{ dados: ImageData; seg: Uint8Array }> | null = null

function carregarBase(): Promise<{ dados: ImageData; seg: Uint8Array }> {
  if (originalPromise) return originalPromise
  originalPromise = (async () => {
    const img = new Image()
    img.crossOrigin = 'anonymous'
    await new Promise<void>((ok, falha) => {
      img.onload = () => ok()
      img.onerror = () => falha(new Error('carro base indisponível'))
      img.src = CARRO_BASE.url
    })
    const c = document.createElement('canvas')
    c.width = img.naturalWidth || CARRO_BASE.largura
    c.height = img.naturalHeight || CARRO_BASE.altura
    const ctx = c.getContext('2d', { willReadFrequently: true })
    if (!ctx) throw new Error('canvas 2d indisponível')
    ctx.drawImage(img, 0, 0)
    const dados = ctx.getImageData(0, 0, c.width, c.height)
    return { dados, seg: segmentar(dados) }
  })()
  return originalPromise
}

/** Gera (ou devolve do cache) a imagem do carro pintado. */
export async function liveryDoJogador(
  padraoId: number,
  cores: CoresDoJogador,
): Promise<string | null> {
  const padrao: Padrao = PADROES.find((p) => p.id === padraoId) || PADROES[0]
  const chave = `${padrao.id}|${cores.principal}|${cores.secundaria}|${cores.destaque}`
  const pronto = cache.get(chave)
  if (pronto) return pronto
  try {
    const { dados, seg } = await carregarBase()
    const pintado = pintar(dados, seg, padrao, cores)
    const c = document.createElement('canvas')
    c.width = pintado.width
    c.height = pintado.height
    c.getContext('2d')?.putImageData(pintado, 0, 0)
    const url = c.toDataURL('image/webp', 0.92)
    cache.set(chave, url)
    return url
  } catch {
    return null
  }
}

/** Hook: a livery da equipe do jogador, pronta para usar na corrida. */
export function useLiveryDoJogador(equipeId: string | null | undefined): string | null {
  const [url, setUrl] = useState<string | null>(() => {
    if (!equipeId) return null
    const salva = lerPintura(equipeId)
    return salva ? null : null
  })

  useEffect(() => {
    let ativo = true
    if (!equipeId) {
      setUrl(null)
      return
    }
    const salva = lerPintura(equipeId)
    if (!salva) {
      setUrl(null)
      return
    }
    void liveryDoJogador(salva.padraoId, salva.cores).then((u) => {
      if (ativo) setUrl(u)
    })
    return () => {
      ativo = false
    }
  }, [equipeId])

  return url
}
