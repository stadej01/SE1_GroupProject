import type { Diagnostic } from "../graph/contract";
import { paintedSegments } from "./highlight";
import type { SearchMatch } from "./search";

export function mountSearchHighlight(source: HTMLTextAreaElement, gutter: HTMLElement) {
  const layer = document.createElement("div");
  layer.className = "search-highlight";
  layer.setAttribute("aria-hidden", "true");
  const content = document.createElement("div");
  layer.append(content);
  const ruler = document.createElement("div");
  ruler.className = "search-ruler";
  ruler.setAttribute("aria-hidden", "true");
  source.after(layer, ruler);
  function position() {
    layer.style.left = source.offsetLeft + "px";
    layer.style.width = source.clientWidth + "px";
    layer.style.height = source.clientHeight + "px";
    content.style.transform = `translate(${-source.scrollLeft}px, ${-source.scrollTop}px)`;
  }
  source.addEventListener("scroll", position);
  new ResizeObserver(position).observe(source);
  return (active: SearchMatch | null, hits: SearchMatch[], problems: ReadonlyMap<number, Diagnostic["severity"]>) => {
    const byLine = new Map<number, SearchMatch[]>();
    for (const hit of hits) {
      if (hit.line === null) continue;
      const group = byLine.get(hit.line);
      if (group) group.push(hit); else byLine.set(hit.line, [hit]);
    }
    const lines = source.value.split("\n");
    const fragment = document.createDocumentFragment();
    let first: HTMLElement | undefined, last: HTMLElement | undefined;
    gutter.querySelector(".current-line")?.classList.remove("current-line");
    if (active?.line) gutter.children[active.line - 1]?.classList.add("current-line");
    for (const [i, text] of lines.entries()) {
      const line = document.createElement("div");
      const severity = problems.get(i + 1);
      const number = gutter.children[i] as HTMLElement | undefined;
      if (severity) {
        line.dataset.severity = severity;
        if (number) number.dataset.severity = severity;
      } else if (number?.hasAttribute("data-severity")) number.removeAttribute("data-severity");
      if (active?.line === i + 1) line.className = "current-line";
      for (const part of paintedSegments(text, byLine.get(i + 1) ?? [], active)) {
        if (!part.color && !part.hit) { line.append(part.text); continue; }
        const span = document.createElement(part.hit ? "mark" : "span");
        span.className = part.current ? "current" : part.color;
        span.textContent = part.text;
        if (part.current) { first ??= span; last = span; }
        line.append(span);
      }
      fragment.append(line);
    }
    content.replaceChildren(fragment);
    ruler.replaceChildren(...[...byLine.keys()].map(n => {
      const tick = document.createElement("i");
      tick.classList.toggle("current", n === active?.line);
      tick.style.top = `calc(${(n - 1) / lines.length * 100}% + 2px)`;
      return tick;
    }));
    position();
    if (!first || !last || !active?.line || document.activeElement === source) return;
    const area = layer.getBoundingClientRect(), rect = first.getBoundingClientRect();
    const right = last.getBoundingClientRect().right;
    if (rect.top < area.top) source.scrollTop += rect.top - area.top - 8;
    else if (rect.bottom > area.bottom) source.scrollTop += rect.bottom - area.bottom + 8;
    const startX = source.scrollLeft + rect.left - area.left;
    const endX = source.scrollLeft + right - area.left;
    source.scrollLeft = Math.max(0, Math.min(Math.floor(startX), Math.ceil(endX - area.width)));
    position();
  };
}
