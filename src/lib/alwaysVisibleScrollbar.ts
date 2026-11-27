/**
 * SCROLLBAR-ALWAYS-01 (v0.0.786) — indicador de rolagem SEMPRE VISÍVEL para
 * mobile. Navegadores móveis usam scrollbar overlay que some após inatividade
 * e não pode ser forçada nativamente; este módulo monta um indicador
 * personalizado sincronizado com a rolagem REAL do contêiner (evento scroll +
 * ResizeObserver + verificação de transbordo), então NUNCA cria barra
 * decorativa: só aparece onde há conteúdo rolável de verdade.
 *
 * Desktop não precisa: as regras `*::-webkit-scrollbar` + `scrollbar-color`
 * de src/main.css já mantêm a barra nativa permanentemente visível.
 */

const HOST_CLASS = 'apx-scroll-host'
const INDICATOR_CLASS = 'apx-scroll-mobile-indicator'
const BAR_CLASS = 'apx-scroll-mobile-indicator-bar'
const SHADOW_TOP_CLASS = 'apx-scroll-shadow-top'
const SHADOW_BOTTOM_CLASS = 'apx-scroll-shadow-bottom'

function sync(el: HTMLElement): void {
  // A barra só existe quando há transbordo real (nunca decorativa).
  const overflowY = el.scrollHeight - el.clientHeight
  const overflowX = el.scrollWidth - el.clientWidth
  const indicator = el.querySelector('.' + INDICATOR_CLASS) as HTMLElement | null
  const bar = el.querySelector('.' + BAR_CLASS) as HTMLElement | null

  if (indicator && bar) {
    if (overflowY > 2) {
      const trackH = el.clientHeight
      const thumbH = Math.max(24, (trackH / el.scrollHeight) * trackH)
      const maxScroll = overflowY
      const y = maxScroll > 0 ? el.scrollTop / maxScroll : 0
      bar.style.height = `${thumbH}px`
      bar.style.top = `${y * (trackH - thumbH)}px`
      indicator.style.display = 'block'
    } else {
      indicator.style.display = 'none'
    }
  }
  el.classList.toggle(SHADOW_TOP_CLASS, el.scrollTop > 2 && overflowY > 2)
  el.classList.toggle(SHADOW_BOTTOM_CLASS, el.scrollTop < overflowY - 2 && overflowY > 2)

  // Horizontal: sem indicador próprio (a barra nativa cobre); apenas evita
  // transbordo decorativo — nada a fazer quando não há transbordo.
  if (overflowX <= 2) {
    el.style.removeProperty('--apx-scroll-x')
  } else {
    el.style.setProperty('--apx-scroll-x', '1')
  }
}

function attach(el: HTMLElement): void {
  el.classList.add(HOST_CLASS)
  if (!el.querySelector('.' + INDICATOR_CLASS)) {
    const indicator = document.createElement('div')
    indicator.className = INDICATOR_CLASS
    indicator.style.display = 'none'
    const bar = document.createElement('div')
    bar.className = BAR_CLASS
    indicator.appendChild(bar)
    el.appendChild(indicator)
  }
  const onScroll = () => sync(el)
  el.addEventListener('scroll', onScroll, { passive: true })
  if (typeof ResizeObserver !== 'undefined') {
    const ro = new ResizeObserver(() => sync(el))
    ro.observe(el)
  }
  sync(el)
}

/**
 * Observa toda a árvore e instala o indicador em cada elemento que se torna
 * rolável (inclui conteúdos montados depois — diálogos shadcn, por exemplo).
 */
export function installAlwaysVisibleScrollbar(): void {
  if (typeof window === 'undefined' || typeof document === 'undefined') return
  const isCandidate = (el: HTMLElement) => {
    const s = getComputedStyle(el)
    return (
      (s.overflowY === 'auto' || s.overflowY === 'scroll') && el.scrollHeight - el.clientHeight > 2
    )
  }
  const scan = () => {
    document.querySelectorAll<HTMLElement>('*').forEach((el) => {
      if (!el.classList.contains(HOST_CLASS) && isCandidate(el)) attach(el)
    })
  }
  scan()
  const mo = new MutationObserver(() => scan())
  mo.observe(document.body, { childList: true, subtree: true })
  // Reescaneia em resize (conteúdo muda de altura, área deixa de transbordar).
  window.addEventListener('resize', scan, { passive: true })
}
