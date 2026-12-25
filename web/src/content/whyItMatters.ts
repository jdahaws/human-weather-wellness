export interface SourcedPoint {
  text: string;
  /** Indexes into `sources`. */
  sources: number[];
}

export interface WhyItMattersContent {
  title: string;
  intro: SourcedPoint;
  established: SourcedPoint[];
  uncertain: SourcedPoint[];
  helps: SourcedPoint[];
  scoreLimits: string;
  sources: { label: string; url: string }[];
  reviewed: string;
}

const WHO_DUST = 0;
const WHO_MENINGITIS = 1;
const NIGER_FORECAST = 2;
const NIAMEY = 3;
const AFRICA = 4;

/** Keyed by region id. Check every claim against its source before adding or changing one. */
export const WHY_IT_MATTERS: Record<string, WhyItMattersContent> = {
  sahel: {
    title: "Why dry, dusty air matters",
    intro: {
      text: "During the dry season, a wind called the Harmattan carries dry, dusty air from the Sahara across West Africa. Epidemics of meningococcal meningitis in sub-Saharan Africa are concentrated in the same season.",
      sources: [NIGER_FORECAST],
    },
    established: [
      {
        text: "Dust storms add to particle pollution. The World Health Organization describes them as a growing health concern, mainly for heart and lung disease.",
        sources: [WHO_DUST],
      },
      {
        text: "Meningitis cases in the region peak in the dry season, when humidity is low and dust is high.",
        sources: [AFRICA],
      },
    ],
    uncertain: [
      {
        text: "Which part of the weather matters most. In Niger, wind, dust and early cases predicted part of the difference between one meningitis season and the next, but not all of it.",
        sources: [NIGER_FORECAST],
      },
      {
        text: "How dust might contribute. In Niamey, meningitis was linked to high temperatures and dusty, low-visibility air. Experiments in mice suggest dust can weaken defenses against bacteria.",
        sources: [NIAMEY],
      },
      {
        text: "How much dry air matters by itself. An Africa-wide study linked outbreaks to rainfall, dust, wind and humidity together, which shows a pattern, not a cause.",
        sources: [AFRICA],
      },
    ],
    helps: [
      {
        text: "Vaccination. Mass campaigns cut confirmed group A meningitis by 99% in vaccinated populations. A newer vaccine covers five groups, and Niger held a preventive campaign with it in 2025.",
        sources: [WHO_MENINGITIS],
      },
      {
        text: "Early warning. Researchers in Niger concluded that wind and dust data could support an alert early in the season.",
        sources: [NIGER_FORECAST],
      },
      {
        text: "Breathing in less dust. The Niamey researchers suggest that simple ways to do this might reduce serious bacterial disease.",
        sources: [NIAMEY],
      },
    ],
    scoreLimits:
      "The score describes dust, dryness, wind and temperature swings. It does not know about vaccination, cases or access to care, and it does not predict outbreaks. How much each factor counts is this project's own judgment and has not been tested against health records.",
    sources: [
      {
        label: "World Health Organization, Sand and dust storms (fact sheet)",
        url: "https://www.who.int/news-room/fact-sheets/detail/sand-and-dust-storms",
      },
      {
        label: "World Health Organization, Meningitis (fact sheet)",
        url: "https://www.who.int/news-room/fact-sheets/detail/meningitis",
      },
      {
        label: "Pérez García-Pando et al., 2014, Environmental Health Perspectives (Niger, 1986–2006)",
        url: "https://doi.org/10.1289/ehp.1306640",
      },
      {
        label: "Jusot et al., 2017, Journal of Allergy and Clinical Immunology (Niamey, 2003–2010)",
        url: "https://doi.org/10.1016/j.jaci.2016.04.062",
      },
      {
        label: "Cliff et al., 2026, Wellcome Open Research (Africa, 2003–2022)",
        url: "https://doi.org/10.12688/wellcomeopenres.24771.2",
      },
    ],
    reviewed: "December 2026",
  },
};
