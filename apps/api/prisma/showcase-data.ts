/**
 * Showcase data of the local demo stand (SEED_SHOWCASE=true, T-34): fictional organizations on
 * real waters of the OpenStreetMap catalogue (data/waters/poland-osm.csv, imported first) and
 * fictional anglers. Names say «(demo)»; e-mails are in the reserved `.test` domain; NIPs have
 * a valid checksum in the 999 prefix, which no tax office issues. Every account logs in with
 * SEED_DEMO_PASSWORD. The regulamin rules are invented for the demo (no external source).
 */
import type {
  DiscountKind,
  OrgRole,
  OrganizationKind,
  WaterType,
} from '../src/generated/prisma/client';
import { DEMO_EMAIL_DOMAIN, demoId } from './demo-data';

export interface ShowcasePermitType {
  id: string;
  name: string;
  durationDays: number;
  priceGrosze: number;
  discountKind: DiscountKind;
}

interface ShowcasePerson {
  key: string;
  email: string;
  firstName: string;
  lastName: string;
  birthDate: string;
}

export interface ShowcaseOrganization {
  id: string;
  organization: { name: string; nip: string; kind: OrganizationKind; contactEmail: string };
  /** `sourceRef` of OSM rows of the catalogue: `way/123`, `relation/456`. */
  waters: readonly string[];
  season: string;
  staff: readonly (ShowcasePerson & { role: OrgRole })[];
  permitTypes: readonly ShowcasePermitType[];
  /** Regulamin of the organization (water: a sourceRef of its waters). */
  rules: readonly {
    latinName: string;
    water?: string;
    minLengthCm?: number;
    dailyLimitCount?: number;
  }[];
}

const email = (local: string) => `${local}@${DEMO_EMAIL_DOMAIN}`;

const types = (group: number, prices: [number, number, number]): ShowcasePermitType[] => [
  {
    id: demoId(group, 1),
    name: 'Dzienne',
    durationDays: 1,
    priceGrosze: prices[0],
    discountKind: 'NONE',
  },
  {
    id: demoId(group, 2),
    name: 'Tygodniowe',
    durationDays: 7,
    priceGrosze: prices[1],
    discountKind: 'NONE',
  },
  {
    id: demoId(group, 3),
    name: 'Roczne',
    durationDays: 365,
    priceGrosze: prices[2],
    discountKind: 'NONE',
  },
  {
    id: demoId(group, 4),
    name: 'Roczne — młodzież',
    durationDays: 365,
    priceGrosze: Math.round(prices[2] / 2),
    discountKind: 'JUNIOR',
  },
];

export const SHOWCASE_WATER_DESCRIPTION =
  'Łowisko z katalogu OpenStreetMap. Organizacja, zezwolenia i zasady są fikcyjne — dane demonstracyjne.';

export const SHOWCASE_ORGANIZATIONS: readonly ShowcaseOrganization[] = [
  {
    id: demoId(11, 1),
    organization: {
      name: 'Okręg PZW „Wielkie Jeziora” (demo)',
      nip: '9990000037',
      kind: 'PZW',
      contactEmail: email('wielkie.jeziora'),
    },
    // Śniardwy, Mamry, Niegocin, Jezioro Mikołajskie, Bełdany
    waters: [
      'relation/70800',
      'relation/76386',
      'relation/74443',
      'way/81886672',
      'relation/1716758',
    ],
    season: 'Cały rok; z łodzi 1 V – 31 X, 5:00–21:00',
    staff: [
      {
        key: 'adminJeziora',
        role: 'ORG_ADMIN',
        email: email('admin.jeziora'),
        firstName: 'Grzegorz',
        lastName: 'Sikora',
        birthDate: '1974-03-19',
      },
      {
        key: 'straznikJeziora',
        role: 'INSPECTOR',
        email: email('straznik.jeziora'),
        firstName: 'Dariusz',
        lastName: 'Pawlak',
        birthDate: '1966-10-07',
      },
    ],
    permitTypes: types(12, [3500, 12000, 42000]),
    // regulamin: invented for the demo, no external source
    rules: [{ latinName: 'Sander lucioperca', minLengthCm: 50, dailyLimitCount: 2 }],
  },
  {
    id: demoId(11, 2),
    organization: {
      name: 'Gospodarstwo Rybackie „Górskie Zalewy” (demo)',
      nip: '9990000043',
      kind: 'PRIVATE',
      contactEmail: email('gorskie.zalewy'),
    },
    // Zalew Soliński, Jezioro Myczkowskie, Jezioro Rożnowskie, Jezioro Czorsztyńskie
    waters: ['relation/1373159', 'way/5366250', 'relation/2335068', 'relation/2346004'],
    season: '1 III – 31 XII, od świtu do zmierzchu',
    staff: [
      {
        key: 'adminZalewy',
        role: 'ORG_ADMIN',
        email: email('admin.zalewy'),
        firstName: 'Małgorzata',
        lastName: 'Krawczyk',
        birthDate: '1979-01-25',
      },
    ],
    permitTypes: types(13, [4500, 15000, 50000]),
    // regulamin: invented for the demo, no external source
    rules: [{ latinName: 'Esox lucius', minLengthCm: 60, dailyLimitCount: 1 }],
  },
  {
    id: demoId(11, 3),
    organization: {
      name: 'Koło PZW „Pomorska Sieja” (demo)',
      nip: '9990000066',
      kind: 'PZW',
      contactEmail: email('pomorska.sieja'),
    },
    // Wdzydze, Gołuń, Jezioro Karsińskie
    waters: ['relation/1159502', 'relation/7656788', 'relation/12092603'],
    season: 'Cały rok; zimą tylko z brzegu',
    staff: [
      {
        key: 'adminSieja',
        role: 'ORG_ADMIN',
        email: email('admin.sieja'),
        firstName: 'Andrzej',
        lastName: 'Szymański',
        birthDate: '1969-07-12',
      },
      {
        key: 'straznikSieja',
        role: 'INSPECTOR',
        email: email('straznik.sieja'),
        firstName: 'Robert',
        lastName: 'Kubiak',
        birthDate: '1981-12-03',
      },
    ],
    permitTypes: types(18, [2500, 8000, 30000]),
    // regulamin: invented for the demo, no external source
    rules: [{ latinName: 'Abramis brama', minLengthCm: 30 }],
  },
];

/** An application waiting for the super admin's decision (FR-03). */
export const SHOWCASE_PENDING_ORGANIZATION = {
  id: demoId(11, 4),
  organization: {
    name: 'Koło PZW „Złoty Lin” (demo)',
    nip: '9990000072',
    kind: 'PZW' as OrganizationKind,
    contactEmail: email('zloty.lin'),
  },
  admin: {
    key: 'adminLin',
    email: email('admin.lin'),
    firstName: 'Paweł',
    lastName: 'Jabłoński',
    birthDate: '1983-05-16',
  },
};

/**
 * Anglers with a season permit of their home organization (index into the sellers: 0 is the
 * demo Sielawa, then the showcase organizations in order), outings on it and day trips.
 */
export const SHOWCASE_ANGLERS: readonly (ShowcasePerson & {
  home: number;
  outings: number;
  trips: number;
})[] = [
  {
    key: 'tomasz',
    email: email('tomasz.mazur'),
    firstName: 'Tomasz',
    lastName: 'Mazur',
    birthDate: '1979-04-02',
    home: 1,
    outings: 18,
    trips: 12,
  },
  {
    key: 'katarzyna',
    email: email('katarzyna.dabrowska'),
    firstName: 'Katarzyna',
    lastName: 'Dąbrowska',
    birthDate: '1990-11-21',
    home: 0,
    outings: 12,
    trips: 9,
  },
  {
    key: 'michal',
    email: email('michal.zajac'),
    firstName: 'Michał',
    lastName: 'Zając',
    birthDate: '1987-02-14',
    home: 2,
    outings: 14,
    trips: 15,
  },
  {
    key: 'agnieszka',
    email: email('agnieszka.krol'),
    firstName: 'Agnieszka',
    lastName: 'Król',
    birthDate: '1995-08-30',
    home: 3,
    outings: 10,
    trips: 9,
  },
  {
    key: 'stanislaw',
    email: email('stanislaw.wieczorek'),
    firstName: 'Stanisław',
    lastName: 'Wieczorek',
    birthDate: '1956-06-09',
    home: 1,
    outings: 22,
    trips: 6,
  },
  {
    key: 'joanna',
    email: email('joanna.lis'),
    firstName: 'Joanna',
    lastName: 'Lis',
    birthDate: '1984-12-17',
    home: 0,
    outings: 9,
    trips: 18,
  },
  {
    key: 'krzysztof',
    email: email('krzysztof.baran'),
    firstName: 'Krzysztof',
    lastName: 'Baran',
    birthDate: '1972-09-05',
    home: 3,
    outings: 16,
    trips: 12,
  },
  {
    key: 'wojciech',
    email: email('wojciech.grabowski'),
    firstName: 'Wojciech',
    lastName: 'Grabowski',
    birthDate: '2001-03-28',
    home: 2,
    outings: 11,
    trips: 15,
  },
];

/**
 * What the anglers catch: a weight per species, a length range (cm) that crosses the protective
 * sizes now and then, the share of kept fish and k of weight ≈ k·L³ (grams).
 */
export const SHOWCASE_CATCH_SPECIES = [
  { latinName: 'Perca fluviatilis', weight: 28, minCm: 14, maxCm: 36, keptShare: 0.6, k: 0.0125 },
  { latinName: 'Rutilus rutilus', weight: 22, minCm: 12, maxCm: 32, keptShare: 0.35, k: 0.011 },
  { latinName: 'Abramis brama', weight: 14, minCm: 22, maxCm: 58, keptShare: 0.55, k: 0.01 },
  { latinName: 'Esox lucius', weight: 12, minCm: 38, maxCm: 95, keptShare: 0.5, k: 0.006 },
  { latinName: 'Sander lucioperca', weight: 8, minCm: 36, maxCm: 78, keptShare: 0.6, k: 0.008 },
  { latinName: 'Cyprinus carpio', weight: 8, minCm: 30, maxCm: 78, keptShare: 0.45, k: 0.016 },
  { latinName: 'Tinca tinca', weight: 6, minCm: 20, maxCm: 46, keptShare: 0.6, k: 0.015 },
  { latinName: 'Silurus glanis', weight: 2, minCm: 55, maxCm: 140, keptShare: 0.3, k: 0.005 },
] as const;

/** Anglers' suggestions in the super admin's queue (source USER, unpublished). */
export const SHOWCASE_SUGGESTIONS: readonly {
  sourceRef: string;
  name: string;
  type: WaterType;
  region: string;
  lat: number;
  lng: number;
}[] = [
  {
    sourceRef: demoId(19, 1),
    name: 'Glinianki pod Lasem (demo)',
    type: 'POND',
    region: 'łódzkie',
    lat: 51.7104,
    lng: 19.3721,
  },
  {
    sourceRef: demoId(19, 2),
    name: 'Staw Młyński (demo)',
    type: 'POND',
    region: 'opolskie',
    lat: 50.6152,
    lng: 17.8433,
  },
];
