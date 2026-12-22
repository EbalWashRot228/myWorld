// Map windows for the six parts of the world: [west, south, east, north] in real degrees and the centre meridian
export const CROPS = {
  EU: { crop: [-25, 34, 45, 72], lon0: 10 },
  AS: { crop: [25, -12, 180, 78], lon0: 100 },
  AF: { crop: [-20, -36, 55, 38], lon0: 17 },
  NA: { crop: [-170, 5, -50, 84], lon0: -105 },
  SA: { crop: [-85, -57, -32, 14], lon0: -58 },
  OC: { crop: [100, -50, 215, 25], lon0: 160 },
};
export const PART_GEN = { EU: 'Европы', AS: 'Азии', AF: 'Африки', NA: 'Северной Америки', SA: 'Южной Америки', OC: 'Океании' };
