export type Child = Node | string | null | false;

export function h<K extends keyof HTMLElementTagNameMap>(tag: K, props: Record<string, unknown> = {}, ...children: Child[]): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (k.startsWith("on")) el.addEventListener(k.slice(2), v as EventListener);
    else if (v !== false && v != null) el.setAttribute(k, v === true ? "" : String(v));
  }
  el.append(...children.filter((c): c is Node | string => c !== null && c !== false));
  return el;
}

export const count = (n: number, one: string, many: string): string => `${n} ${n === 1 ? one : many}`;

const endings = new Intl.PluralRules("en", { type: "ordinal" });
export const nth = (n: number): string => `${n}${{ one: "st", two: "nd", few: "rd" }[endings.select(n) as string] ?? "th"}`;
