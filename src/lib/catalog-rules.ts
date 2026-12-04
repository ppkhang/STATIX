/** The catalog is test-only unless CATALOG=1 (K7): placeholder items with made-up prices must not go on sale by accident. */
export const catalogOn = (env: Record<string, string | undefined> = process.env): boolean => env.CATALOG === "1";
