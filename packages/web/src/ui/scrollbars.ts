/**
 * The app's own scrollbars (#1367) replace only bars that take room beside the content. Where the
 * system lays its bar over the content (phones, macOS by default), a ::-webkit-scrollbar rule would
 * swap it for a fixed one and make every scrolling box narrower, so those keep the system's bar.
 * Call once before the first render: ui.css styles the bars under [data-classic-scrollbars].
 */
export function markClassicScrollbars(doc: Document = document): void {
  const probe = doc.createElement("div");
  probe.style.cssText = "position:absolute;visibility:hidden;width:50px;height:50px;overflow:scroll";
  doc.body.append(probe);
  const takesRoom = probe.offsetWidth > probe.clientWidth;
  probe.remove();
  doc.documentElement.toggleAttribute("data-classic-scrollbars", takesRoom);
}
