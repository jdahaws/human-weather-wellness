import type { NormalComparison } from "../../../schemas/types";

type Comparison = Partial<NormalComparison> | null | undefined;

const capitalize = (s: string) => s[0].toUpperCase() + s.slice(1);
const side = (departure: number) => (departure >= 0 ? "above" : "below");

/** Short card line, e.g. "Much warmer (+5.3°C)". Null when there is no trustworthy comparison. */
export function normalShort(c: Comparison): string | null {
  if (c?.temp_departure_c == null || !c.temp_comparison) return null;
  const d = c.temp_departure_c;
  const label = capitalize(c.temp_comparison.replace(" than normal", ""));
  return `${label} (${d > 0 ? "+" : d < 0 ? "−" : ""}${Math.abs(d).toFixed(1)}°C)`;
}

/** Full comparison for the city page. Leaves out whichever of temperature or humidity is unknown. */
export function normalSentence(c: Comparison): string | null {
  const parts: string[] = [];
  if (c?.temp_departure_c != null && c.temp_normal_c != null && c.temp_comparison) {
    const d = c.temp_departure_c;
    const subject = c.temp_comparison === "near normal" ? "Temperature is" : "It is";
    parts.push(
      `${subject} ${c.temp_comparison}, ${Math.abs(d).toFixed(1)}°C ${side(d)} the usual ${c.temp_normal_c.toFixed(1)}°C.`
    );
  }
  if (c?.rh_departure_pts != null && c.rh_normal_pct != null && c.rh_comparison) {
    const d = c.rh_departure_pts;
    const verb = c.rh_comparison === "near normal" ? "Humidity is" : "The air is";
    const points = Math.abs(d).toFixed(0);
    parts.push(
      `${verb} ${c.rh_comparison}, ${points} ${points === "1" ? "point" : "points"} ${side(d)} the usual ${c.rh_normal_pct.toFixed(0)}%.`
    );
  }
  return parts.length ? parts.join(" ") : null;
}

/** Added to shared text only when the temperature is unusual. Dateless: the sentence before it names the day. */
export function normalShareSuffix(c: Comparison): string {
  if (c?.temp_departure_c == null || !c.temp_comparison || c.temp_comparison === "near normal") return "";
  const d = c.temp_departure_c;
  return ` The day's average temperature was ${Math.abs(d).toFixed(1)}°C ${side(d)} normal for the time of year.`;
}
