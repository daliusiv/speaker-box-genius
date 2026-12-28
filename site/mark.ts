/**
 * The logo at small sizes: flat shapes, a light cabinet with a thick orange ring and no card,
 * so it stays clear at 16 px. It is the browser tab's icon, the website's header mark and the one on
 * the share pictures; Logo.tsx draws the same shapes in the app (brand.test.ts checks).
 */
const MARK = `<rect x="139" y="87" width="234" height="338" rx="32" fill="#3d4459" stroke="#656e88" stroke-width="6"/>
<circle cx="256" cy="158" r="34" fill="#dde2ec"/>
<circle cx="256" cy="310" r="80" fill="#1a1e28" stroke="#f97316" stroke-width="32"/>
<circle cx="256" cy="310" r="32" fill="#dde2ec"/>`;

/** The flat logo on a transparent square (the browser tab's icon, the website's header and the share pictures). */
export function markSvg(size: number): string {
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="84 84 344 344">
${MARK}
</svg>
`;
}
