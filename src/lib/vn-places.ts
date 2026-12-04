// Vietnam's two-level division (province, then ward), as the public provinces.open-api.vn v2 data had it in Dec 2026.
// Refresh: fetch https://provinces.open-api.vn/api/v2/?depth=2 and keep [province.name, ward names] pairs.
import data from "../data/vn-admin.json";

export const PROVINCES: readonly (readonly [string, readonly string[]])[] = data as [string, string[]][];
const wards = new Map(PROVINCES.map(([name, list]) => [name, new Set(list)]));

/** True when the ward is one of the province's own. */
export const inList = (province: string, ward: string) => wards.get(province)?.has(ward) ?? false;
