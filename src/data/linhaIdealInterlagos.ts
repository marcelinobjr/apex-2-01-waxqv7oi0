/**
 * LINHA IDEAL DE INTERLAGOS — gerada, não escrita à mão.
 *
 * FONTE: a prancha do dono ("Trajetória de Uma Volta"), que declara a geometria
 * de referência `bacinger/f1-circuits` (MIT). Baixei a geometria de lá e conferi
 * contra o traçado do jogo: são o MESMO circuito — correlação dos raios 1,000 e
 * razão média 1,001 — mas com ÁREAS ASSINADAS DE SINAIS OPOSTOS, ou seja, o
 * traçado do jogo é o desenho ESPELHADO. É por isso que o Bico de Pato saía do
 * lado errado quando eu derivava a linha direto do jogo.
 *
 * O QUE É: o deslocamento lateral, em metros a partir do EIXO, que a linha ideal
 * pede em cada ponto da volta. É REFERÊNCIA, não trilho: cada piloto varia
 * freada, ápice e saída em cima dela (`trajetoriaPiloto`), e sai dela para
 * atacar, defender ou desviar.
 *
 * Números medidos (01/01/2027): 4287 m de volta, 2143 amostras a cada 2 m,
 * lateral de -3,73 a +3,19 m, maior salto entre amostras 0,31 m. O ápice mais
 * forte é o Bico de Pato (s=2782 m, -3,73 m), a curva mais fechada do circuito
 * (raio 48,8 m).
 *
 * CODIFICAÇÃO: os 2.143 valores vão em base64 de inteiros de 16 bits
 * (centésimos de metro), little-endian, na ordem da volta. Foi a forma que
 * encontrei de gravar 2.143 números sem depender de 179 linhas de vírgulas —
 * a primeira tentativa de gravar perdeu os valores no meio do caminho.
 */
export const LINHA_IDEAL_INTERLAGOS = {
  circuito: 'interlagos',
  comprimentoM: 4286.5,
  passoM: 2,
  lateralMinM: -3.73,
  lateralMaxM: 3.19,
  amostras: 2143,
} as const

const LATERAL_B64 =
  'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA' +
  'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA' +
  'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA' +
  'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA' +
  'AAAAAAAAAAD//////v/+//3//P/6//n/9//2//T/8v/w/+//7v/t/+3/7v/v//L/9f/6////BgAPABgAIwAvAD0ASwBbAGwA' +
  'fgCQAKMAtgDIANoA7AD7AAoBFgEgAScBLAEuAS0BKQEiARkBDgEBAfMA4wDTAMIAsACfAI4AfgBuAF8AUABCADUAKAAbAA8A' +
  'AwD4/+z/4f/V/8r/vv+y/6X/mP+K/3z/bv9e/0//P/8w/yH/Ev8F//n+7v7m/t/+2/7Z/tr+3v7k/uz+9/4D/xH/If8x/0L/' +
  'VP9l/3f/if+a/6r/uv/K/9j/5v/z//7/CQATAB0AJQAsADMAOQA+AEMARwBLAE8AUgBVAFgAWwBeAGEAZABnAGsAbgBxAHUA' +
  'eAB7AH0AgACCAIMAhACEAIQAgwCCAIAAfQB6AHcAcwBwAGsAZwBjAF4AWQBVAFAATABHAEIAPgA5ADUAMQAtACkAJQAhAB0A' +
  'GgAWABMAEAANAAoACAAFAAMAAQD///7//P/7//n/+P/4//f/9v/2//b/9v/2//b/9v/2//b/9//3//j/+f/5//r/+v/7//z/' +
  '/P/9//3//v/+////////////AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA' +
  'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA' +
  'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA' +
  'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA' +
  'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA' +
  'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA' +
  'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA' +
  'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA' +
  'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAP////////7//f/8//v/+v/5//f/9v/0//P/8f/w/+//' +
  '7v/u/+7/7v/v//H/9P/3//v/AAAFAAwAEwAbACUALwA5AEUAUQBeAGsAeQCHAJYApACzAMEAzwDbAOcA8gD7AAIBCAELAQwB' +
  'CwEIAQMB/ADzAOkA3QDRAMMAtQCmAJcAiAB5AGsAXQBQAEMANwArACAAFgANAAUA/v/4//L/7v/q/+f/5f/k/+P/4//k/+X/' +
  '5//p/+z/7v/x//T/9//7//7/AQAEAAgACwAOABIAFQAZAB0AIAAkACgALAAwADUAOQA9AEIARgBLAFAAVABZAF0AYgBmAGsA' +
  'bwBzAHcAegB9AH8AgQCDAIQAhACEAIMAggCAAH0AewB3AHQAcABsAGcAYwBeAFoAVQBQAEwARwBDAD4AOgA1ADEALQApACUA' +
  'IQAdABoAFgATABAADQAKAAgABQADAAEA///+//z/+//6//n/+P/3//b/9v/2//b/9v/2//b/9v/2//f/9//4//n/+f/6//r/' +
  '+//8//z//f/9//7//v///////////wAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA' +
  'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA' +
  'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAEAAQABAAIAAgADAAMABAAFAAYABgAHAAgACQAKAAsADAANAA0A' +
  'DgAPAA8ADwAPAA8ADwAOAA0ADAALAAoACAAGAAQAAQD///z/+P/1//H/7f/p/+T/3//a/9X/z//K/8T/vv+3/7H/q/+k/53/' +
  'lv+Q/4n/gv97/3T/bv9n/2H/XP9W/1L/Tv9L/0j/Rv9G/0b/R/9J/0z/UP9U/1n/X/9l/2z/cv95/4D/h/+O/5X/nP+i/6n/' +
  'r/+0/7r/v//E/8j/zP/P/9L/1f/X/9n/2v/b/9v/2v/a/9j/1//U/9L/z//L/8f/w/++/7n/tP+u/6j/ov+c/5X/jv+I/4H/' +
  'ev90/23/Z/9i/13/WP9V/1L/T/9O/07/Tv9Q/1L/Vf9Y/1z/Yf9m/2z/cv94/37/hP+L/5H/l/+e/6T/qv+w/7b/vP/C/8j/' +
  'zf/S/9f/3P/h/+X/6v/u//H/9f/4//v//v8BAAMABQAHAAkACgALAAwADQAOAA4ADgAPAA8ADwAPAA8ADwAQABEAEQASABMA' +
  'FAAWABYAFwAXABYAEwAQAAsABQD9//L/5v/X/8b/s/+e/4f/b/9V/zz/Iv8J//L+3f7K/rr+rv6m/qL+o/6p/rP+wP7Q/uP+' +
  '+f4Q/yf/QP9Y/3D/hv+b/67/wP/Q/97/6v/1////CAAPABYAHQAjACoAMQA4AD8ASABRAFsAZgBxAH0AiQCWAKQAsQC+AMoA' +
  '1gDhAOoA8wD5AP8AAgEDAQIBAAH7APUA7QDkANkAzgDBALUApwCaAIwAfwByAGUAWQBNAEIANwAtACQAGwAUAA0ABgABAPz/' +
  '+P/1//P/8f/w/+//7//w//H/8v/0//b/+P/6//z//v8AAAIABAAFAAcACAAJAAkACgAKAAoACgAKAAkACQAIAAcABgAEAAMA' +
  'AQD///3/+//5//b/9P/x/+7/6v/n/+T/4P/c/9j/1P/Q/8z/x//D/77/uv+1/7H/rP+n/6P/nv+a/5X/kf+N/4r/hv+D/4H/' +
  'f/99/3z/fP98/33/fv+A/4L/hf+J/4z/kP+U/5j/nf+h/6b/q/+v/7T/uP+9/8L/xv/L/9D/1f/a/9//5P/q/+//9f/6////' +
  'AwAGAAgACAAGAAEA+v/w/+L/0f+9/6X/iv9t/0//MP8R//P+2P6//qr+mv6P/ov+jP6U/qL+tP7K/uT+AP8e/zz/W/94/5P/' +
  'rP/B/9T/4//v//j///8DAAYABgAGAAUAAwABAP///v/8//v/+v/6//r/+//8//3///8BAAMABQAIAAoADQAQABMAFgAaAB4A' +
  'IQAlACkALgAyADYAOwA/AEQASABNAFIAVgBaAF8AYwBnAGsAbwBzAHYAeQB7AH0AfwCAAIAAgAB/AH4AfQB7AHgAdQByAG8A' +
  'awBoAGQAYABdAFkAVgBTAFAATQBLAEgARgBFAEMAQgBBAEAAQAA/AEAAQABBAEIAQwBFAEYASABLAE0AUABTAFYAWQBdAGAA' +
  'ZABnAGsAbgBxAHQAdgB5AHoAfAB8AH0AfAB8AHoAeAB2AHQAcQBtAGoAZgBiAF4AWgBVAFEATQBIAEQAPwA7ADYAMgAuACoA' +
  'JgAiAB4AGwAXABQAEQAOAAsACAAGAAMAAQD///7//P/7//r/+P/4//f/9v/2//b/9f/1//X/9v/2//b/9//3//j/+P/5//r/' +
  '+v/7//z//P/9//3//v/+//////////////////7//v/9//z/+v/5//f/9f/z//L/8P/u/+7/7f/u/+//8v/1//r/AQAJABMA' +
  'HwAsADsASwBdAHAAhQCaALAAxgDbAO8AAgETASIBLgE3AT0BPwE9ATcBLgEiARMBAgHvANsAxQCvAJkAgwBuAFoARwA2ACcA' +
  'GgAOAAQA/P/2//H/7//t/+3/7v/w//P/9v/7////BAAJAA4AEwAYABwAIQAmACsALwA0ADgAPQBBAEYASwBPAFQAWABdAGIA' +
  'ZgBqAG8AcwB2AHoAfQB/AIEAgwCEAIQAhACDAIIAgAB+AHsAeAB0AHAAbABoAGMAXwBaAFYAUQBMAEgAQwA/ADoANgAxAC0A' +
  'KQAlACEAHgAaABcAEwAQAA0ACwAIAAYAAwABAP///v/8//v/+v/5//j/9//2//b/9v/2//b/9v/2//b/9v/3//f/+P/4//n/' +
  '+v/6//v//P/8//z//f/9//3//f/9//3//f/9//z//P/7//v/+v/5//n/+P/4//f/9//2//b/9v/2//b/9v/2//b/9//3//j/' +
  '+f/6//z//f///wEAAwAFAAcACgAMAA8AEgAVABkAHAAgACQAKAAsADAANAA4AD0AQQBGAEoATwBUAFgAXQBhAGYAagBvAHMA' +
  'dgB6AH0AfwCBAIMAhACEAIQAgwCCAIAAfgB7AHgAdABwAGwAaABjAF8AWgBWAFEATABIAEMAPwA6ADYAMgAtACkAJQAhAB4A' +
  'GgAXABQAEAAOAAsACAAGAAMAAQAAAP7//P/7//r/+f/4//f/9v/2//b/9v/2//b/9v/2//b/9//3//j/+P/5//r/+v/7//z/' +
  '/P/9//3//v/+////////////AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA///////////+//7//v/9//3//P/7//v/' +
  '+v/5//n/+P/4//f/9//2//b/9v/2//b/9v/2//b/9//3//j/+f/6//z//f///wEAAwAFAAcACgAMAA8AEgAVABkAHAAgACQA' +
  'KAAsADAANAA4AD0AQQBGAEoATwBUAFgAXQBhAGYAagBuAHIAdgB5AHwAfwCBAIMAhACEAIQAgwCCAIAAfgB7AHgAdABwAGwA' +
  'aABjAF8AWgBWAFEATABIAEMAPwA6ADYAMgAtACkAJQAiAB4AGgAXABQAEQAOAAsACAAGAAQAAQAAAP7//P/7//r/+f/4//f/' +
  '9v/2//b/9v/2//b/9v/2//b/9//3//j/+P/5//r/+v/7//z//P/9//3//v/+////////////AAAAAAAAAAAAAAAAAAAAAAAA' +
  'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA' +
  'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA='

let cache: number[] | null = null

/** Decodifica os valores uma única vez e guarda. */
function valores(): number[] {
  if (cache) return cache
  const bruto = atob(LATERAL_B64)
  const n = bruto.length / 2
  const out: number[] = new Array(n)
  for (let i = 0; i < n; i++) {
    const lo = bruto.charCodeAt(i * 2)
    const hi = bruto.charCodeAt(i * 2 + 1)
    let x = lo | (hi << 8)
    if (x >= 0x8000) x -= 0x10000
    out[i] = x / 100
  }
  cache = out
  return out
}

/**
 * Deslocamento lateral (m) da linha ideal na posição `sM` da volta.
 *
 * Interpola entre as duas amostras vizinhas. Aceita qualquer `sM`: negativo ou
 * além de uma volta dá a volta no circuito.
 */
export function lateralDaLinhaIdeal(sM: number): number {
  const v = valores()
  const n = v.length
  if (!Number.isFinite(sM) || n === 0) return 0
  let bruto = sM / LINHA_IDEAL_INTERLAGOS.passoM
  bruto = ((bruto % n) + n) % n
  const i0 = Math.floor(bruto) % n
  const i1 = (i0 + 1) % n
  const t = bruto - Math.floor(bruto)
  return v[i0] + (v[i1] - v[i0]) * t
}
