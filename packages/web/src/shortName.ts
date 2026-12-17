/** Shorter design names where space is tight (the values box, the summary table): "Passive radiators" → "PR", "Transmission line" → "TL". */
export const shortName = (label: string) =>
  label
    .replace(/passive radiators?/gi, "PR")
    .replace(/\bPRs?:/g, "PR:")
    .replace(/transmission line/gi, "TL");
