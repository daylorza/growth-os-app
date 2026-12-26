// jsdom has no layout, media queries or canvas. The effects only need them to exist.
if (typeof window !== 'undefined') {
  const idle = () => undefined
  class Observer {
    observe = idle
    unobserve = idle
    disconnect = idle
  }
  Object.assign(window, { ResizeObserver: window.ResizeObserver ?? Observer, IntersectionObserver: window.IntersectionObserver ?? Observer })
  Object.assign(globalThis, { ResizeObserver: window.ResizeObserver, IntersectionObserver: window.IntersectionObserver })
  window.matchMedia ??= (query: string) => ({ matches: false, media: query, onchange: null, addEventListener: idle, removeEventListener: idle, addListener: idle, removeListener: idle, dispatchEvent: () => false })
  HTMLCanvasElement.prototype.getContext = () => null
}
