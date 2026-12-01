import { useLayoutEffect, useRef } from 'react'

/* Right column with ONE scrollbar only (user, 30-Nov-26: "don't do two scrolls").
   The column has no scrollbar of its own. When it fits in the window it stays at the top while you scroll;
   when it is taller than the window it scrolls with the page and stops when its BOTTOM reaches the window edge,
   so every box (Approval route, Drafts, Summary) can still be reached. */
export default function useStickySide(top = 92, gap = 16) {
  const ref = useRef(null)
  useLayoutEffect(() => {
    const el = ref.current
    if (!el) return undefined
    const fit = () => {
      const room = window.innerHeight - top - gap
      el.style.top = el.offsetHeight > room ? `${window.innerHeight - el.offsetHeight - gap}px` : `${top}px`
    }
    fit()
    const ro = new ResizeObserver(fit)
    ro.observe(el)
    window.addEventListener('resize', fit)
    return () => { ro.disconnect(); window.removeEventListener('resize', fit) }
  }, [top, gap])
  return ref
}
