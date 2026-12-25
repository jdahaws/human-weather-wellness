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
  "south-asia-heat": {
    title: "Why humid heat matters",
    intro: {
      text: "People cool down mainly by sweating, and humid air makes that harder. When days are hot, the air is damp and nights stay warm, the body gets little chance to recover.",
      sources: [0],
    },
    established: [
      {
        text: "Heat stress is a leading cause of weather-related deaths. It can worsen heart disease, diabetes and asthma, and deaths can rise the same day or in the days that follow.",
        sources: [0],
      },
      {
        text: "The strain adds up when both days and nights stay hot. Outdoor workers, older people and people in poor housing are among the most exposed or vulnerable.",
        sources: [0],
      },
      {
        text: "Deaths rise with heat in this region. In Delhi, daily deaths were about 6% higher on the most oppressive days than on comfortable ones.",
        sources: [1],
      },
    ],
    uncertain: [
      {
        text: "Where the limit is. A wet-bulb temperature (a measure that combines heat and humidity) of 35°C was long treated as the limit people could adapt to. In lab tests, young, healthy adults reached theirs near 31°C in humid heat, and lower still in hotter, drier air.",
        sources: [2],
      },
      {
        text: "How much humidity adds. A study of 739 cities found that counting humidity predicted deaths better in some places, while temperature alone worked well in others.",
        sources: [3],
      },
    ],
    helps: [
      {
        text: "Heat action plans. After Ahmedabad, India, adopted South Asia's first plan, researchers estimated about 1,190 fewer deaths a year. The range was wide, from about 160 to 2,200, and other changes over those years may have played a part.",
        sources: [4],
      },
      {
        text: "Cooling and checking in. The World Health Organization advises spending 2 to 3 hours a day somewhere cool, drinking water regularly, and checking on people who are older, ill or living alone.",
        sources: [0],
      },
      {
        text: "Acting quickly. Because deaths rise so soon after extreme heat, help has to start as soon as a warning is issued.",
        sources: [0],
      },
    ],
    scoreLimits:
      "The score describes outdoor heat, humidity, warm nights and sun. It does not know who has shade, water, electricity or a choice about working outside, and homes can be hotter than the air outdoors. How much each factor counts is this project's own judgment and has not been tested against health records.",
    sources: [
      {
        label: "World Health Organization, Heat and health (fact sheet)",
        url: "https://www.who.int/news-room/fact-sheets/detail/climate-change-heat-and-health",
      },
      {
        label: "Choudhary et al., 2024, Environmental Science & Technology (Delhi, Varanasi and Chennai)",
        url: "https://doi.org/10.1021/acs.est.3c05218",
      },
      {
        label: "Vecellio et al., 2022, Journal of Applied Physiology (laboratory study)",
        url: "https://doi.org/10.1152/japplphysiol.00738.2021",
      },
      {
        label: "Guo et al., 2024, PNAS Nexus (739 cities)",
        url: "https://doi.org/10.1093/pnasnexus/pgae290",
      },
      {
        label: "Hess et al., 2018, Journal of Environmental and Public Health (Ahmedabad)",
        url: "https://doi.org/10.1155/2018/7973519",
      },
    ],
    reviewed: "December 2026",
  },
  "tropical-arbovirus": {
    title: "Why mosquito-friendly weather matters",
    intro: {
      text: "Dengue, Zika and chikungunya are spread by Aedes mosquitoes. Temperature affects how easily these viruses pass between mosquitoes and people, and rain can leave behind the standing water where mosquitoes breed.",
      sources: [0, 1],
    },
    established: [
      {
        text: "Temperature matters. Models and human case data both show spread between about 18 and 34°C, with a peak around 26 to 29°C.",
        sources: [1],
      },
      {
        text: "Dengue is widespread. About half the world's people are at risk. Most infections are mild or cause no symptoms, but some become severe and can be fatal.",
        sources: [0],
      },
    ],
    uncertain: [
      {
        text: "When rain raises risk. In Brazil, dengue risk rose within three months of extremely wet weather. It also rose three to five months after drought, especially in cities.",
        sources: [2],
      },
      {
        text: "Why drought raises risk. In Brazil the effect was stronger where water shortages were common. One possible reason is that people store water at home, where mosquitoes can breed.",
        sources: [2],
      },
      {
        text: "Whether good mosquito weather leads to an outbreak. That also depends on which viruses are circulating, who is already immune, how people live and travel, and local health services.",
        sources: [0],
      },
    ],
    helps: [
      {
        text: "Removing standing water. The World Health Organization advises covering, emptying and cleaning water containers every week.",
        sources: [0],
      },
      {
        text: "Avoiding bites, especially by day, with covering clothes, window screens and repellent.",
        sources: [0],
      },
      {
        text: "Mosquitoes that carry Wolbachia, a bacterium that makes them less able to pass on dengue. In a trial in Yogyakarta, Indonesia, releasing them cut confirmed dengue by 77%.",
        sources: [3],
      },
    ],
    scoreLimits:
      "A high score means the weather suits mosquitoes, not that people are getting sick. The score looks at temperature, humidity and the last 14 days of rain, so it misses the delayed effect of drought. It does not know about cases, immunity or mosquito control. How much each factor counts is this project's own judgment and has not been tested against health records.",
    sources: [
      {
        label: "World Health Organization, Dengue (fact sheet)",
        url: "https://www.who.int/news-room/fact-sheets/detail/dengue-and-severe-dengue",
      },
      {
        label: "Mordecai et al., 2017, PLoS Neglected Tropical Diseases",
        url: "https://doi.org/10.1371/journal.pntd.0005568",
      },
      {
        label: "Lowe et al., 2021, The Lancet Planetary Health (Brazil, 2001–2019)",
        url: "https://doi.org/10.1016/S2542-5196(20)30292-8",
      },
      {
        label: "Utarini et al., 2021, New England Journal of Medicine (Yogyakarta)",
        url: "https://doi.org/10.1056/NEJMoa2030243",
      },
    ],
    reviewed: "December 2026",
  },
  "urban-smoke-basins": {
    title: "Why smoke and trapped air matter",
    intro: {
      text: "Smoke becomes more harmful when it has nowhere to go. In a temperature inversion, warm air sits like a lid over cooler air and holds pollution near the ground. In Hanoi, inversions are most common from November to March. In northern Thailand, smoke from burning land peaks from late February to early April.",
      sources: [1, 2],
    },
    established: [
      {
        text: "Air pollution shortens lives. Outdoor air pollution was linked to an estimated 4.5 million early deaths worldwide in 2023, most of them from heart disease and stroke.",
        sources: [0],
      },
      {
        text: "Children are affected within days. In Hanoi, hospital admissions for breathing problems rose about 1% for each 10 µg/m³ increase in fine particles (PM2.5).",
        sources: [3],
      },
      {
        text: "Adults are affected too. In the Kathmandu Valley, hospital admissions for heart and breathing problems rose with particle pollution.",
        sources: [4],
      },
    ],
    uncertain: [
      {
        text: "How much inversions add. In Hanoi, stronger inversions came with more pollution and more hospital visits. That shows a pattern, not how much the inversions themselves caused.",
        sources: [1],
      },
      {
        text: "Whether all smoke is equally harmful. In Chiang Mai Province, a farming area had less particle pollution than the city but a higher estimated risk from the metals in it.",
        sources: [5],
      },
    ],
    helps: [
      {
        text: "Cutting pollution at the source. The World Health Organization points to cleaner transport, energy and industry, and to alternatives to burning waste. Most of this is beyond what one person can control.",
        sources: [0],
      },
      {
        text: "Timing burns. Researchers in northern Thailand suggest using daily smoke estimates to decide when burning is allowed.",
        sources: [2],
      },
      {
        text: "Well-fitting masks. In a small study of 53 traffic police in Kathmandu, wearing N95 masks reduced the loss of lung function linked to pollution.",
        sources: [6],
      },
    ],
    scoreLimits:
      "The score combines estimated smoke with wind, rain and signs of trapped air. The smoke figures come from a global model, not street-level monitors, so they can miss local peaks. After the air quality forecast ends, the score shows only whether weather could trap smoke, not whether smoke is there. It does not include smoke inside homes. How much each factor counts is this project's own judgment and has not been tested against health records.",
    sources: [
      {
        label: "World Health Organization, Ambient (outdoor) air pollution (fact sheet)",
        url: "https://www.who.int/news-room/fact-sheets/detail/ambient-(outdoor)-air-quality-and-health",
      },
      {
        label: "Trinh et al., 2019, Environmental Geochemistry and Health (Hanoi, 2011–2015)",
        url: "https://doi.org/10.1007/s10653-018-0190-0",
      },
      {
        label: "Chotamonsak et al., 2026, Toxics (northern Thailand, 2024)",
        url: "https://doi.org/10.3390/toxics14010084",
      },
      {
        label: "Nguyen et al., 2024, Environmental Research (Hanoi, 2007–2019)",
        url: "https://doi.org/10.1016/j.envres.2023.117633",
      },
      {
        label: "Gurung et al., 2017, American Journal of Epidemiology (Kathmandu Valley, 2004–2007)",
        url: "https://doi.org/10.1093/aje/kwx135",
      },
      {
        label: "Somsunun et al., 2026, Toxics (Chiang Mai Province, 2020)",
        url: "https://doi.org/10.3390/toxics14100869",
      },
      {
        label: "Shakya et al., 2016, Journal of Occupational and Environmental Medicine (Kathmandu)",
        url: "https://doi.org/10.1097/JOM.0000000000000753",
      },
    ],
    reviewed: "December 2026",
  },
};
