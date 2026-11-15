"use client";

import { useState } from "react";
import { RadarItem } from "@/lib/radar/types";
import { SectionTone } from "@/lib/radar/sectionTone";
import { RadarItemCard } from "./RadarItemCard";
import { useLocale } from "@/components/i18n/LocaleProvider";

const COLLAPSED_COUNT = 6;

const TONE_CLASSES: Record<SectionTone, { bg: string; heading: string }> = {
  pink: { bg: "bg-paper-raised", heading: "text-accent" },
  blue: { bg: "bg-paper-raised-blue", heading: "text-accent-blue" },
};

export function RadarSection({
  heading,
  items,
  tone,
}: {
  heading: string;
  items: RadarItem[];
  tone: SectionTone;
}) {
  const { t } = useLocale();
  const [expanded, setExpanded] = useState(false);

  if (items.length === 0) return null;

  const visible = expanded ? items : items.slice(0, COLLAPSED_COUNT);
  const hiddenCount = items.length - visible.length;
  const toneClasses = TONE_CLASSES[tone];

  return (
    <section className={`mt-7 border border-line px-5 py-6 first:mt-0 sm:px-6 ${toneClasses.bg}`}>
      <p className={`border-b border-line pb-2 font-mono text-xs uppercase tracking-[0.14em] ${toneClasses.heading}`}>
        {heading}
      </p>
      <div className="mt-5 space-y-6">
        {visible.map((item) => (
          <RadarItemCard key={item.id} item={item} tone={tone} />
        ))}
      </div>
      {items.length > COLLAPSED_COUNT && (
        <button
          type="button"
          onClick={() => setExpanded((v) => !v)}
          className="mt-6 w-full border border-ink px-4 py-2.5 text-center font-mono text-xs uppercase tracking-wide transition-colors hover:bg-ink hover:text-paper sm:w-auto"
        >
          {expanded ? t.radarSections.showFewer : `${t.radarSections.showMore(hiddenCount)} →`}
        </button>
      )}
    </section>
  );
}
