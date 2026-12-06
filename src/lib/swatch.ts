// shortcut: three colour names so far; a new colour name falls back to grey, add it here
export const SWATCH: Record<string, string> = { grey: "#8a8a93", clear: "#d7d9e4", white: "#f4f2f8", black: "#17161d" };
export const swatch = (colour: string) => SWATCH[colour.toLowerCase()] ?? "var(--muted)";
