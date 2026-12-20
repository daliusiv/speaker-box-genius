/** The flat logo, for small sizes (site/mark.ts draws the same shapes for the browser tab, the website and the share pictures). */
export function Logo(props: { className?: string }) {
  return (
    <svg className={props.className ?? "logo"} viewBox="136 84 240 344" aria-hidden="true">
      <rect x="139" y="87" width="234" height="338" rx="32" fill="#3d4459" stroke="#656e88" strokeWidth="6" />
      <circle cx="256" cy="158" r="34" fill="#dde2ec" />
      <circle cx="256" cy="310" r="80" fill="#1a1e28" stroke="#f97316" strokeWidth="32" />
      <circle cx="256" cy="310" r="32" fill="#dde2ec" />
    </svg>
  );
}

/** Line icons for the assistant's "What are you building?" tiles (24 × 24, drawn in currentColor). */
export function UseIcon({ use }: { use: "car" | "home" | "hifi" | "tower" | "other" | "driver" | "speaker" | "search" | "demo" }) {
  const common = { fill: "none", stroke: "currentColor", strokeWidth: 1.6, strokeLinecap: "round" as const, strokeLinejoin: "round" as const };
  return (
    <svg className="use-icon" viewBox="0 0 24 24" aria-hidden="true">
      {use === "speaker" && (
        <g {...common}>
          {/* A two-way speaker: cabinet, tweeter above the woofer. */}
          <rect x="6" y="2.5" width="12" height="19" rx="1.5" />
          <circle cx="12" cy="7" r="1.8" />
          <circle cx="12" cy="15" r="4" />
          <circle cx="12" cy="15" r="1.2" />
        </g>
      )}
      {use === "car" && (
        <g {...common}>
          {/* A car from the side: roof, windows, body and two wheels. */}
          <path d="M3 15.5v-2.8c0-.7.4-1.3 1-1.6l2.2-1 2.3-3.1c.4-.6 1.1-1 1.9-1h4.1c.7 0 1.4.3 1.8.9l2.4 3.2 1.7.5c.9.3 1.6 1.1 1.6 2.1v2.8" />
          <path d="M3 15.5h1.6M9.4 15.5h5.2M19.4 15.5H21" />
          <circle cx="7" cy="15.5" r="2.2" />
          <circle cx="17" cy="15.5" r="2.2" />
          <path d="M7.2 10.1h11.3" />
        </g>
      )}
      {use === "home" && (
        <g {...common}>
          {/* A house with a subwoofer inside. */}
          <path d="M3.5 10.5 12 3.5l8.5 7" />
          <path d="M5.5 9v11h13V9" />
          <rect x="8.5" y="11.5" width="7" height="7" rx="1" />
          <circle cx="12" cy="15" r="2" />
        </g>
      )}
      {use === "hifi" && (
        <g {...common}>
          {/* A two-way bookshelf speaker: tweeter above a woofer. */}
          <rect x="6" y="2.5" width="12" height="19" rx="1.6" />
          <circle cx="12" cy="7" r="1.6" />
          <circle cx="12" cy="14.5" r="4" />
          <circle cx="12" cy="14.5" r="1.3" />
        </g>
      )}
      {use === "tower" && (
        <g {...common}>
          {/* A tall floor-standing speaker: tweeter over two woofers, on feet. */}
          <rect x="7.5" y="1.5" width="9" height="19.5" rx="1.4" />
          <circle cx="12" cy="4.6" r="1.1" />
          <circle cx="12" cy="9.4" r="2.6" />
          <circle cx="12" cy="15.6" r="2.6" />
          <path d="M8.5 21v1.5M15.5 21v1.5" />
        </g>
      )}
      {use === "driver" && (
        <g {...common}>
          {/* A driver from the front: the basket with four bolt holes, the cone and its dust cap. */}
          <circle cx="12" cy="12" r="9.5" />
          <circle cx="12" cy="12" r="6.5" />
          <circle cx="12" cy="12" r="2.4" />
          <circle cx="6.35" cy="6.35" r="0.6" />
          <circle cx="17.65" cy="6.35" r="0.6" />
          <circle cx="6.35" cy="17.65" r="0.6" />
          <circle cx="17.65" cy="17.65" r="0.6" />
        </g>
      )}
      {use === "search" && (
        <g {...common}>
          {/* A magnifier over a small driver: find one. */}
          <circle cx="10.5" cy="10.5" r="6.5" />
          <circle cx="10.5" cy="10.5" r="2.8" />
          <path d="M15.3 15.3 21 21" />
        </g>
      )}
      {use === "demo" && (
        <g {...common}>
          {/* Three response curves on a chart: the example's sealed, ported and PR boxes. */}
          <path d="M3 3.5v17h18" />
          <path d="M5.5 17c3-6 5.5-9 14-9.5" />
          <path d="M5.5 18.5c3.5-1 4.5-9 7.5-9.5 2-.3 3.5-.8 6.5-1" />
          <path d="M5.5 19.5c4-.5 5.5-10 8.5-10.5" strokeDasharray="1.6 2" />
        </g>
      )}
      {use === "other" && (
        <g {...common}>
          {/* Sliders: set your own. */}
          <path d="M4 6h9M17 6h3M4 12h3M11 12h9M4 18h11M19 18h1" />
          <circle cx="15" cy="6" r="2" />
          <circle cx="9" cy="12" r="2" />
          <circle cx="17" cy="18" r="2" />
        </g>
      )}
    </svg>
  );
}

/**
 * The assistant's mark: on every button that works something out for you (sizes, tunes, finds,
 * fits). Drawn in the button's own text colour.
 */
export function Sparkle() {
  return (
    <svg className="sparkle" viewBox="0 0 16 16" aria-hidden="true">
      {/* A large four-point star with curved sides, and a small one above right. */}
      <path d="M6.5 2.5Q7.2 7.3 11 8.5 7.2 9.7 6.5 14.5 5.8 9.7 2 8.5 5.8 7.3 6.5 2.5Z" fill="currentColor" />
      <path d="M12.5 0.8Q12.8 2.7 14.6 3.2 12.8 3.7 12.5 5.6 12.2 3.7 10.4 3.2 12.2 2.7 12.5 0.8Z" fill="currentColor" />
    </svg>
  );
}
