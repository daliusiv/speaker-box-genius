/**
 * The calculators' dropdowns, drawn as the app's (the kit's MenuSelect): a field that shows the
 * choice with a chevron; its choices open under it, or on a phone (a window narrower than 768 px)
 * in a small window in the middle of the screen. The page's own <select> stays in the form,
 * hidden, as the value the rest of the script reads and the page's link keeps: picking a choice
 * sets it and fires the input and change events a pick in the select would.
 */
import { esc } from "./common.ts";

const NARROW = "(max-width: 767.98px)";
const svg = (d: string) => `<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="${d}"></path></svg>`;
const CHEVRON = svg("m6 9 6 6 6-6");
const CHECK = svg("M20 6 9 17l-5-5");
const CLOSE = svg("M18 6 6 18 M6 6l12 12");

/** The choices a select offers now (an option the page has hidden is not one). */
export const choicesOf = (select: HTMLSelectElement) => [...select.options].filter((o) => !o.hidden).map((o) => ({ value: o.value, text: o.textContent ?? "", picked: o.selected }));

/** Turns every select of the calculators on the page into the app's dropdown. */
export function dropdowns(root: ParentNode = document) {
  for (const select of root.querySelectorAll<HTMLSelectElement>(".calc select")) enhance(select);
}

function enhance(select: HTMLSelectElement) {
  if (select.dataset.dropdown) return;
  select.dataset.dropdown = "1";
  // The field's name is read when it is needed: a page may rename a field (Box volume's "Ratio" becomes "Solve for" with the shape).
  const label = select.closest("label")?.querySelector("span") ?? null;
  const name = () => label?.textContent?.trim() ?? select.getAttribute("aria-label") ?? "";
  const wrap = document.createElement("span");
  wrap.className = "calc-select";
  const field = document.createElement("button");
  field.type = "button";
  field.className = "calc-select-field";
  field.setAttribute("aria-haspopup", "menu");
  field.setAttribute("aria-expanded", "false");
  field.innerHTML = `<span class="calc-select-value"></span>${CHEVRON}`;
  wrap.append(field);
  select.before(wrap);
  select.hidden = true;
  select.tabIndex = -1;

  const sync = () => {
    const text = select.selectedOptions[0]?.textContent ?? "";
    field.firstElementChild!.textContent = text;
    field.title = text;
    field.setAttribute("aria-label", name() ? `${name()}: ${text}` : text);
  };
  // The page's script sets the select's value itself (the link's values, a choice that went away): the field follows.
  const own = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, "value")!;
  Object.defineProperty(select, "value", {
    configurable: true,
    get: () => own.get!.call(select) as string,
    set: (v: string) => {
      own.set!.call(select, v);
      sync();
    },
  });
  select.addEventListener("change", sync);
  new MutationObserver(sync).observe(select, { childList: true, subtree: true, attributes: true, characterData: true });
  if (label) new MutationObserver(sync).observe(label, { childList: true, subtree: true, characterData: true });
  sync();

  let list: HTMLElement | null = null;
  let win: HTMLDialogElement | null = null;
  const rows = () =>
    choicesOf(select)
      .map((c) => `<button type="button" class="calc-select-item" role="menuitemradio" aria-checked="${c.picked}" data-value="${esc(c.value)}"><span>${esc(c.text)}</span><span class="calc-select-check">${c.picked ? CHECK : ""}</span></button>`)
      .join("");
  const pick = (value: string) => {
    if (value === select.value) return;
    select.value = value;
    select.dispatchEvent(new Event("input", { bubbles: true }));
    select.dispatchEvent(new Event("change", { bubbles: true }));
  };
  const close = (focus = true) => {
    list?.remove();
    list = null;
    if (win?.open) win.close();
    win?.remove();
    win = null;
    field.setAttribute("aria-expanded", "false");
    document.removeEventListener("pointerdown", away);
    if (focus) field.focus();
  };
  const away = (e: PointerEvent) => {
    if (!wrap.contains(e.target as Node)) close(false);
  };
  const onPick = (e: Event) => {
    const item = (e.target as HTMLElement).closest<HTMLElement>(".calc-select-item");
    if (!item) return;
    const value = item.dataset.value!;
    close();
    pick(value);
  };
  const move = (e: KeyboardEvent, box: HTMLElement) => {
    const items = [...box.querySelectorAll<HTMLElement>(".calc-select-item")];
    const at = items.indexOf(document.activeElement as HTMLElement);
    const go = (i: number) => items[(i + items.length) % items.length]?.focus();
    if (e.key === "ArrowDown") go(at + 1);
    else if (e.key === "ArrowUp") go(at - 1);
    else if (e.key === "Home") go(0);
    else if (e.key === "End") go(items.length - 1);
    else return false;
    e.preventDefault();
    return true;
  };
  const open = () => {
    field.setAttribute("aria-expanded", "true");
    if (window.matchMedia?.(NARROW).matches && typeof HTMLDialogElement !== "undefined") {
      win = document.createElement("dialog");
      win.className = "calc-select-window";
      win.setAttribute("aria-label", name());
      win.innerHTML = `<header><h2>${esc(name())}</h2><button type="button" class="calc-select-close" aria-label="Close">${CLOSE}</button></header><div class="calc-select-rows" role="menu" aria-label="${esc(name())}">${rows()}</div>`;
      wrap.append(win);
      const w = win;
      w.addEventListener("click", (e) => {
        if (e.target === w || (e.target as HTMLElement).closest(".calc-select-close")) close();
        else onPick(e);
      });
      w.addEventListener("close", () => close());
      w.addEventListener("keydown", (e) => void move(e, w));
      w.showModal();
      w.querySelector<HTMLElement>('[aria-checked="true"]')?.focus();
      return;
    }
    list = document.createElement("div");
    list.className = "calc-select-list";
    list.setAttribute("role", "menu");
    list.setAttribute("aria-label", name());
    list.innerHTML = rows();
    list.addEventListener("click", onPick);
    wrap.append(list);
    // Over the field when there is more room above it than below.
    const f = field.getBoundingClientRect();
    if (list.offsetHeight > innerHeight - f.bottom - 12 && f.top > innerHeight - f.bottom) list.classList.add("up");
    document.addEventListener("pointerdown", away);
    list.querySelector<HTMLElement>('[aria-checked="true"]')?.focus();
  };
  field.addEventListener("click", (e) => {
    // Inside the field's <label>, a click would also be passed on to the label's control.
    e.preventDefault();
    if (list || win) close();
    else open();
  });
  wrap.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && list) {
      e.preventDefault();
      close();
    } else if (list) {
      if (!move(e, list) && e.key === "Tab") close(false);
    } else if (!win && e.key === "ArrowDown" && e.target === field) {
      e.preventDefault();
      open();
    }
  });
}
