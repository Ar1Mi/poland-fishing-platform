import { addDays, type DateOnly, fromWarsawDateTimeLocal, warsawDate } from '@lowisko/shared';
import type { PrismaClient } from '../src/generated/prisma/client';
import { PasswordHasher } from '../src/modules/auth/password-hasher';
import { toDbDate } from '../src/modules/permits/permit-dates';
import {
  DEMO_ORGANIZATIONS,
  DEMO_PERMIT_TYPES,
  DEMO_USERS,
  DEMO_WATERS,
  demoId,
} from './demo-data';
import {
  assertDemoPassword,
  insertCheckedCatches,
  insertPaidPermit,
  signOutEverywhere,
  type SeedCatch,
  type SeedPermit,
  type Tx,
} from './seed-demo';
import {
  SHOWCASE_ANGLERS,
  SHOWCASE_CATCH_SPECIES,
  SHOWCASE_ORGANIZATIONS,
  SHOWCASE_PENDING_ORGANIZATION,
  SHOWCASE_SUGGESTIONS,
  SHOWCASE_WATER_DESCRIPTION,
  type ShowcasePermitType,
} from './showcase-data';

/**
 * Showcase data of the local demo stand (SEED_SHOWCASE=true, T-34, scripts/demo.sh): on top of
 * seedDemoData, organizations on real waters of the OpenStreetMap catalogue (imported before),
 * anglers with a season of permits and catches, inspections, a pending organization and water
 * suggestions — so the map, the statistics and the queues of the super admin are not empty.
 * The season is generated from a fixed seed: every run produces the same people and the same
 * days, counted back from the Warsaw day of the run. Never in production (seed.ts refuses it).
 *
 * A second run, like seedDemoData, sets the setup again (organizations, accounts with the demo
 * password and signed out, permit types, rules) and creates only the permits, catches and
 * inspections whose fixed id is missing. Unlike it, a showcase water taken by another
 * organization stops the run: the showcase cannot sell permits on it.
 */
export async function seedShowcaseData(
  prisma: PrismaClient,
  options: { password: string; now: Date },
): Promise<void> {
  assertDemoPassword(options.password);
  await assertShowcaseCatalogue(prisma);
  const passwordHash = await new PasswordHasher().hash(options.password);
  const today = warsawDate(options.now);

  await prisma.$transaction(
    async (tx) => {
      const waterIds = await connectWaters(tx, options.now);
      await seedPendingOrganization(tx);
      const userIds = await seedUsers(tx, passwordHash, options.now);
      await seedPermitTypes(tx, waterIds);
      await seedRules(tx, waterIds);
      await seedSuggestions(tx);
      const season = await planSeason(tx, userIds, today);
      // Numbered in the order of purchase, as the shop would have numbered them.
      const byPurchase = [...season.permits].sort((a, b) => a.validFrom.localeCompare(b.validFrom));
      for (const permit of byPurchase) {
        await insertPaidPermit(tx, permit);
      }
      await insertCheckedCatches(tx, season.catches, options.now);
      await seedInspections(tx, season, userIds, today);
    },
    // Hundreds of rows, each catch checked against those before it.
    { timeout: 120_000 },
  );
}

const missingCatalogue = (missing: string[]) =>
  `Waters OSM ${missing.join(', ')} are missing: import data/waters/poland-osm.csv before SEED_SHOWCASE`;

/** Before any write: the showcase organizations sell permits on these catalogue rows. */
export async function assertShowcaseCatalogue(prisma: PrismaClient | Tx): Promise<void> {
  const wanted = SHOWCASE_ORGANIZATIONS.flatMap((org) => org.waters);
  const found = await prisma.fishingWater.findMany({
    where: { source: 'OSM', sourceRef: { in: wanted } },
    select: { sourceRef: true },
  });
  const missing = wanted.filter((ref) => !found.some((row) => row.sourceRef === ref));
  if (missing.length > 0) {
    throw new Error(missingCatalogue(missing));
  }
}

/** Deterministic PRNG (mulberry32): the same season on every run and every machine. */
function random(seed: number) {
  let state = seed;
  const next = () => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  return {
    next,
    int: (min: number, max: number) => min + Math.floor(next() * (max - min + 1)),
    pick: <T>(items: readonly T[]): T => items[Math.floor(next() * items.length)]!,
    weighted: <T extends { weight: number }>(items: readonly T[]): T => {
      let roll = next() * items.reduce((sum, item) => sum + item.weight, 0);
      for (const item of items) {
        roll -= item.weight;
        if (roll < 0) return item;
      }
      return items[items.length - 1]!;
    },
  };
}

/** The catalogue rows of the showcase organizations become theirs, as an approved claim does. */
async function connectWaters(tx: Tx, now: Date) {
  const waterIds: Record<string, string> = {};
  for (const org of SHOWCASE_ORGANIZATIONS) {
    const data = { ...org.organization, status: 'ACTIVE' as const };
    const holder = await tx.organization.findUnique({ where: { nip: data.nip } });
    if (holder && holder.id !== org.id) {
      throw new Error(`NIP ${data.nip} of a showcase organization belongs to ${holder.id}`);
    }
    await tx.organization.upsert({
      where: { id: org.id },
      create: { ...data, id: org.id },
      update: data,
    });

    for (const sourceRef of org.waters) {
      const water = await tx.fishingWater.findUnique({
        where: { source_sourceRef: { source: 'OSM', sourceRef } },
      });
      if (!water) {
        throw new Error(missingCatalogue([sourceRef]));
      }
      if (water.organizationId && water.organizationId !== org.id) {
        throw new Error(`Water OSM ${sourceRef} belongs to organization ${water.organizationId}`);
      }
      await tx.fishingWater.update({
        where: { id: water.id },
        data: {
          status: 'CONNECTED',
          organizationId: org.id,
          isPublished: true,
          // Set once: the organization may have written its own since (FR-05).
          description: water.description ?? SHOWCASE_WATER_DESCRIPTION,
          seasonInfo: water.seasonInfo ?? org.season,
          importedAt: water.importedAt ?? now,
        },
      });
      waterIds[sourceRef] = water.id;
    }
  }
  return waterIds;
}

async function seedUsers(tx: Tx, passwordHash: string, now: Date) {
  const people = [
    ...SHOWCASE_ORGANIZATIONS.flatMap((org) =>
      org.staff.map((person) => ({ ...person, organizationId: org.id })),
    ),
    {
      ...SHOWCASE_PENDING_ORGANIZATION.admin,
      role: 'ORG_ADMIN' as const,
      organizationId: SHOWCASE_PENDING_ORGANIZATION.id,
    },
    // Only the person: the season plan (home, outings, trips) is not a column of User.
    ...SHOWCASE_ANGLERS.map(({ key, email, firstName, lastName, birthDate }) => ({
      key,
      email,
      firstName,
      lastName,
      birthDate,
      role: null,
      organizationId: null,
    })),
  ];
  const userIds: Record<string, string> = {};
  for (const { key, role, organizationId, birthDate, ...person } of people) {
    const data = {
      ...person,
      birthDate: toDbDate(birthDate),
      passwordHash,
      locale: 'pl' as const,
      emailVerifiedAt: now,
    };
    const { id } = await tx.user.upsert({
      where: { email: person.email },
      create: data,
      update: data,
    });
    await signOutEverywhere(tx, id, now);
    if (role && organizationId) {
      await tx.membership.upsert({
        where: { userId_organizationId_role: { userId: id, organizationId, role } },
        create: { userId: id, organizationId, role },
        update: {},
      });
    }
    userIds[key] = id;
  }
  return userIds;
}

async function seedPermitTypes(tx: Tx, waterIds: Record<string, string>) {
  for (const org of SHOWCASE_ORGANIZATIONS) {
    for (const type of org.permitTypes) {
      const connect = org.waters.map((sourceRef) => ({ id: waterIds[sourceRef]! }));
      const sold = (await tx.permit.count({ where: { permitTypeId: type.id } })) > 0;
      const onSale = { name: type.name, priceGrosze: type.priceGrosze, isActive: true };
      const terms = {
        durationDays: type.durationDays,
        discountKind: type.discountKind,
        organizationId: org.id,
      };
      await tx.permitType.upsert({
        where: { id: type.id },
        create: { ...onSale, ...terms, id: type.id, waters: { connect } },
        update: sold ? onSale : { ...onSale, ...terms, waters: { set: connect } },
      });
    }
  }
}

async function seedRules(tx: Tx, waterIds: Record<string, string>) {
  for (const org of SHOWCASE_ORGANIZATIONS) {
    for (const { latinName, water, ...values } of org.rules) {
      const { id: speciesId } = await tx.species.findUniqueOrThrow({ where: { latinName } });
      const level = {
        speciesId,
        organizationId: org.id,
        fishingWaterId: water ? waterIds[water]! : null,
      };
      const parameters = {
        minLengthCm: values.minLengthCm ?? null,
        closedFrom: null,
        closedTo: null,
        dailyLimitCount: values.dailyLimitCount ?? null,
        dailyLimitWeightG: null,
      };
      const existing = await tx.speciesRule.findFirst({ where: level });
      if (existing) {
        await tx.speciesRule.update({ where: { id: existing.id }, data: parameters });
      } else {
        await tx.speciesRule.create({ data: { ...level, ...parameters } });
      }
    }
  }
}

/** An application waiting for the super admin; once decided during a demo, it stays decided. */
async function seedPendingOrganization(tx: Tx) {
  const { id, organization } = SHOWCASE_PENDING_ORGANIZATION;
  const holder = await tx.organization.findUnique({ where: { nip: organization.nip } });
  if (holder && holder.id !== id) {
    throw new Error(`NIP ${organization.nip} of a showcase organization belongs to ${holder.id}`);
  }
  if (!holder) {
    await tx.organization.create({ data: { ...organization, id, status: 'PENDING' } });
  }
}

/**
 * Anglers' suggestions in the super admin's queue. A published one stays published; a rejected
 * one (rejecting deletes the row) comes back on the next run, ready for the next demo.
 */
async function seedSuggestions(tx: Tx) {
  for (const { sourceRef, ...water } of SHOWCASE_SUGGESTIONS) {
    const existing = await tx.fishingWater.findUnique({
      where: { source_sourceRef: { source: 'USER', sourceRef } },
    });
    if (!existing) {
      await tx.fishingWater.create({
        data: { ...water, source: 'USER', sourceRef, isPublished: false },
      });
    }
  }
}

interface PlannedSeason {
  permits: SeedPermit[];
  catches: SeedCatch[];
  /** Days with catches on a permit: where an inspector may have met the angler. */
  outings: {
    permitId: string;
    organizationId: string;
    day: DateOnly;
    userId: string;
    /** Warsaw wall-clock minutes of the last catch of the outing. */
    lastMinute: number;
  }[];
}

interface Seller {
  organizationId: string;
  waters: { source: 'MANUAL' | 'OSM'; sourceRef: string }[];
  types: ShowcasePermitType[];
}

/** Every permit type an angler may buy: the demo organization Sielawa and the showcase ones. */
function sellers(): Seller[] {
  const sielawa = DEMO_ORGANIZATIONS.find((org) => org.key === 'sielawa')!;
  const sielawaWaters = DEMO_WATERS.filter((water) => water.organization === 'sielawa');
  return [
    {
      organizationId: sielawa.id,
      waters: sielawaWaters.map((water) => ({
        source: 'MANUAL',
        sourceRef: water.sourceRef,
      })),
      types: DEMO_PERMIT_TYPES.filter(
        (type) => type.organization === 'sielawa' && type.discountKind === 'NONE',
      ).map(({ id, name, durationDays, priceGrosze, discountKind }) => ({
        id,
        name,
        durationDays,
        priceGrosze,
        discountKind,
      })),
    },
    ...SHOWCASE_ORGANIZATIONS.map((org): Seller => ({
      organizationId: org.id,
      waters: org.waters.map((sourceRef) => ({ source: 'OSM', sourceRef })),
      types: org.permitTypes.filter((type) => type.discountKind === 'NONE'),
    })),
  ];
}

const DAWN = 5 * 60 + 30;
const AFTER_PURCHASE = 12 * 60 + 30;
const LAST_CAST = 21 * 60 + 30;

async function planSeason(
  tx: Tx,
  userIds: Record<string, string>,
  today: DateOnly,
): Promise<PlannedSeason> {
  const shops = sellers();
  const waterRows = await tx.fishingWater.findMany({
    where: {
      OR: shops.flatMap((shop) =>
        shop.waters.map((water) => ({ source: water.source, sourceRef: water.sourceRef })),
      ),
    },
    select: { id: true, source: true, sourceRef: true },
  });
  const waterId = (source: string, sourceRef: string) =>
    waterRows.find((row) => row.source === source && row.sourceRef === sourceRef)!.id;

  const rng = random(20261130);
  const season: PlannedSeason = { permits: [], catches: [], outings: [] };
  let permitNo = 0;
  let catchNo = 0;

  const buy = (
    userId: string,
    shop: (typeof shops)[number],
    type: ShowcasePermitType,
    validFrom: DateOnly,
  ) => {
    permitNo += 1;
    const permit: SeedPermit = {
      id: demoId(14, permitNo),
      paymentSessionId: demoId(15, permitNo),
      userId,
      type,
      validFrom,
    };
    season.permits.push(permit);
    return permit;
  };

  const clock = (minutes: number) =>
    `${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`;

  /**
   * An outing: up to `count` fish from `earliest` on (minutes after Warsaw midnight), in the
   * order of the day and not after 21:30 — after the purchase, before the inspector.
   */
  const fish = (
    userId: string,
    permit: SeedPermit,
    shop: (typeof shops)[number],
    day: DateOnly,
    count: number,
    earliest: number,
  ) => {
    const water = rng.pick(shop.waters);
    let minute = rng.int(earliest, 18 * 60);
    let lastMinute = minute;
    for (let i = 0; i < count && minute <= LAST_CAST; i += 1) {
      const species = rng.weighted(SHOWCASE_CATCH_SPECIES);
      const lengthCm = rng.int(species.minCm, species.maxCm);
      const kept = rng.next() < species.keptShare;
      const weightG = kept || rng.next() < 0.5 ? Math.round(species.k * lengthCm ** 3) : null;
      catchNo += 1;
      season.catches.push({
        clientId: demoId(16, catchNo),
        userId,
        permitId: permit.id,
        waterId: waterId(water.source, water.sourceRef),
        latinName: species.latinName,
        caughtAt: fromWarsawDateTimeLocal(`${day}T${clock(minute)}`)!,
        lengthCm,
        weightG,
        kept,
      });
      lastMinute = minute;
      minute += rng.int(15, 70);
    }
    season.outings.push({
      permitId: permit.id,
      organizationId: shop.organizationId,
      day,
      userId,
      lastMinute,
    });
  };

  for (const angler of SHOWCASE_ANGLERS) {
    const userId = userIds[angler.key]!;
    // A season permit of the home organization, bought in spring.
    const home = shops[angler.home]!;
    const seasonType = home.types.reduce((a, b) => (b.durationDays > a.durationDays ? b : a));
    const seasonStart = rng.int(150, 240);
    const yearly = buy(userId, home, seasonType, addDays(today, -seasonStart));
    const outings = rng.int(angler.outings - 3, angler.outings + 3);
    const days = new Set<number>();
    while (days.size < outings) days.add(rng.int(1, seasonStart - 1));
    for (const daysAgo of days) {
      fish(userId, yearly, home, addDays(today, -daysAgo), rng.int(1, 4), DAWN);
    }
    // Day and week permits anywhere: trips.
    for (let trip = 0; trip < angler.trips; trip += 1) {
      const shop = rng.pick(shops);
      // A day or a week permit, bought on the day of the trip.
      const short = rng.pick(shop.types.filter((type) => type.durationDays < 365));
      const daysAgo = rng.int(2, 230);
      const permit = buy(userId, shop, short, addDays(today, -daysAgo));
      // insertPaidPermit buys it at noon of its first day: the fishing starts after that.
      fish(userId, permit, shop, addDays(today, -daysAgo), rng.int(1, 3), AFTER_PURCHASE);
    }
  }
  return season;
}

/**
 * About one outing in six met an inspector of the selling organization, if it has one: 20
 * minutes after the last fish, so the protocol sees the whole outing (VIOLATION when any of its
 * catches was rejected).
 */
async function seedInspections(
  tx: Tx,
  season: PlannedSeason,
  userIds: Record<string, string>,
  today: DateOnly,
) {
  const inspectors = new Map<string, string>();
  for (const org of SHOWCASE_ORGANIZATIONS) {
    const inspector = org.staff.find((person) => person.role === 'INSPECTOR');
    if (inspector) inspectors.set(org.id, userIds[inspector.key]!);
  }
  const sielawa = DEMO_ORGANIZATIONS.find((org) => org.key === 'sielawa')!;
  const sielawaInspector = DEMO_USERS.find((user) => user.key === 'inspector')!;
  const { id: sielawaInspectorId } = await tx.user.findUniqueOrThrow({
    where: { email: sielawaInspector.email },
  });
  inspectors.set(sielawa.id, sielawaInspectorId);

  const rng = random(7);
  let n = 0;
  for (const outing of season.outings) {
    if (rng.next() > 1 / 6) continue;
    const inspectorId = inspectors.get(outing.organizationId);
    if (!inspectorId || outing.day >= today) continue;
    n += 1;
    const id = demoId(17, n);
    if (await tx.inspection.findUnique({ where: { id } })) continue;
    const performedAt = fromWarsawDateTimeLocal(
      `${outing.day}T${String(Math.floor((outing.lastMinute + 20) / 60)).padStart(2, '0')}:${String((outing.lastMinute + 20) % 60).padStart(2, '0')}`,
    )!;
    const rejected = await tx.catchRecord.count({
      where: {
        permitId: outing.permitId,
        syncStatus: 'REJECTED',
        caughtAt: { gte: fromWarsawDateTimeLocal(`${outing.day}T00:00`)!, lte: performedAt },
      },
    });
    await tx.inspection.create({
      data: {
        id,
        permitId: outing.permitId,
        inspectorId,
        organizationId: outing.organizationId,
        performedAt,
        result: rejected ? 'VIOLATION' : 'OK',
        notes: rejected ? 'Ryba niezgodna z zasadami łowiska — pouczenie.' : null,
      },
    });
  }
}
