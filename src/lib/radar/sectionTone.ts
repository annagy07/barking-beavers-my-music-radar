import type { RadarSections } from "./types";

export type SectionTone = "pink" | "blue";

/** Color-codes each radar section by content type — pink for music content,
 * blue for event content — so categories are distinguishable by more than
 * just their box, even out of the corner of your eye while scrolling.
 * Shared between the web radar (RadarSections.tsx) and the newsletter
 * (email/render.ts) so the two never drift apart. */
export const SECTION_TONE: Record<keyof RadarSections, SectionTone> = {
  justReleased: "pink",
  upcoming: "pink",
  liveNearYou: "blue",
  tours: "blue",
  presales: "blue",
  videos: "pink",
  interviews: "pink",
  collaborations: "pink",
  facts: "pink",
  discovery: "pink",
};
