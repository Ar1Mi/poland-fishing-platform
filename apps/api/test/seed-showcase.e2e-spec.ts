import { spawnSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import path from 'node:path';
import { warsawDate } from '@lowisko/shared';
import { seedDemoData } from '../prisma/seed-demo';
import { seedReferenceData } from '../prisma/seed-reference';
import { seedShowcaseData } from '../prisma/seed-showcase';
import {
  SHOWCASE_ANGLERS,
  SHOWCASE_ORGANIZATIONS,
  SHOWCASE_PENDING_ORGANIZATION,
  SHOWCASE_SUGGESTIONS,
} from '../prisma/showcase-data';
import { createTestDatabase, type TestDatabase } from './db/test-database';

const PASSWORD = 'demo-password-1';
const NOVEMBER = new Date('2026-11-30T10:00:00.000Z');
// The season then starts the year before, in the closed seasons of pike and zander.
const JANUARY = new Date('2027-01-05T10:00:00.000Z');
// The day the clocks go forward (Europe/Warsaw): 02:00–03:00 does not exist.
const SPRING_FORWARD = new Date('2027-03-28T10:00:00.000Z');
const DAY = 24 * 60 * 60 * 1000;

describe('seedShowcaseData', () => {
  let db: TestDatabase;

  beforeEach(async () => {
    db = await createTestDatabase();
    await seedReferenceData(db.prisma);
    await seedDemoData(db.prisma, { password: PASSWORD, now: NOVEMBER });
  });

  afterEach(async () => {
    await db.drop();
  });

  /** What importing data/waters/poland-osm.csv leaves for the waters the showcase connects. */
  const importCatalogue = async () => {
    for (const org of SHOWCASE_ORGANIZATIONS) {
      for (const [i, sourceRef] of org.waters.entries()) {
        await db.prisma.fishingWater.create({
          data: {
            source: 'OSM',
            sourceRef,
            name: `${sourceRef} lake`,
            type: 'LAKE',
            region: 'mazowieckie',
            lat: 52 + i / 100,
            lng: 21,
            isPublished: true,
          },
        });
      }
    }
  };

  const seed = (now = NOVEMBER) => seedShowcaseData(db.prisma, { password: PASSWORD, now });

  it('stops with a hint when the OSM catalogue was not imported', async () => {
    await expect(seed()).rejects.toThrow('import data/waters/poland-osm.csv');
    expect(await db.prisma.organization.count()).toBe(2);
  });

  it('connects the catalogue waters to the active showcase organizations with permits on sale', async () => {
    await importCatalogue();
    await seed();

    for (const org of SHOWCASE_ORGANIZATIONS) {
      const row = await db.prisma.organization.findUniqueOrThrow({
        where: { id: org.id },
        include: { waters: true, permitTypes: { include: { waters: true } } },
      });
      expect(row.status).toBe('ACTIVE');
      expect(row.waters.map((water) => water.sourceRef).sort()).toEqual([...org.waters].sort());
      expect(row.waters.every((water) => water.status === 'CONNECTED')).toBe(true);
      expect(row.permitTypes).toHaveLength(org.permitTypes.length);
      expect(row.permitTypes.every((type) => type.waters.length === org.waters.length)).toBe(true);
    }
  });

  it('leaves an application and water suggestions for the super admin', async () => {
    await importCatalogue();
    await seed();

    const pending = await db.prisma.organization.findUniqueOrThrow({
      where: { id: SHOWCASE_PENDING_ORGANIZATION.id },
      include: { memberships: { include: { user: true } } },
    });
    expect(pending.status).toBe('PENDING');
    expect(pending.memberships.map((m) => [m.user.email, m.role])).toEqual([
      [SHOWCASE_PENDING_ORGANIZATION.admin.email, 'ORG_ADMIN'],
    ]);
    const suggestions = await db.prisma.fishingWater.findMany({ where: { source: 'USER' } });
    expect(suggestions.map((water) => [water.name, water.isPublished])).toEqual(
      SHOWCASE_SUGGESTIONS.map((water) => [water.name, false]),
    );
  });

  it.each([
    ['in November', NOVEMBER],
    ['in January', JANUARY],
    ['on the day the clocks go forward', SPRING_FORWARD],
  ])('gives every angler a season of paid permits and checked catches %s', async (_, now) => {
    await importCatalogue();
    await seed(now);

    for (const angler of SHOWCASE_ANGLERS) {
      const user = await db.prisma.user.findUniqueOrThrow({
        where: { email: angler.email },
        include: { permits: { include: { payments: true } }, catches: true },
      });
      expect(user.emailVerifiedAt).not.toBeNull();
      expect(user.permits.length).toBeGreaterThan(angler.trips);
      expect(user.permits.every((permit) => permit.payments[0]?.status === 'SUCCEEDED')).toBe(true);
      expect(user.catches.length).toBeGreaterThan(0);
    }
    const catches = await db.prisma.catchRecord.findMany({
      where: { user: { email: { in: SHOWCASE_ANGLERS.map((angler) => angler.email) } } },
    });
    expect(catches.some((fish) => fish.syncStatus === 'ACCEPTED')).toBe(true);
    expect(catches.some((fish) => fish.syncStatus === 'REJECTED')).toBe(true);
    // Rejected for the fish, never for a permit or a water the season planned wrongly.
    const codes = catches.flatMap((fish) =>
      ((fish.violations ?? []) as { code: string }[]).map((violation) => violation.code),
    );
    expect(codes).not.toContain('PERMIT_NOT_ACTIVE');
    expect(codes).not.toContain('PERMIT_WATER_MISMATCH');
    expect(codes).not.toContain('CATCH_IN_FUTURE');
    expect(catches.every((fish) => fish.caughtAt < now)).toBe(true);
  });

  it('catches after the purchase of the permit, inspects after the last catch of the outing', async () => {
    await importCatalogue();
    await seed();

    const permits = await db.prisma.permit.findMany({
      where: { user: { email: { in: SHOWCASE_ANGLERS.map((angler) => angler.email) } } },
      include: { catches: true, inspections: true },
    });
    for (const permit of permits) {
      for (const fish of permit.catches) {
        expect(fish.caughtAt.getTime()).toBeGreaterThan(permit.createdAt.getTime());
      }
      for (const inspection of permit.inspections) {
        expect(inspection.performedAt.getTime()).toBeGreaterThan(permit.createdAt.getTime());
        const sameDay = permit.catches.filter(
          (fish) => warsawDate(fish.caughtAt) === warsawDate(inspection.performedAt),
        );
        expect(sameDay.length).toBeGreaterThan(0);
        expect(sameDay.every((fish) => fish.caughtAt < inspection.performedAt)).toBe(true);
        expect(inspection.result).toBe(
          sameDay.some((fish) => fish.syncStatus === 'REJECTED') ? 'VIOLATION' : 'OK',
        );
      }
    }
  });

  it('numbers the permits in the order they were bought', async () => {
    await importCatalogue();
    await seed();

    const permits = await db.prisma.permit.findMany({
      where: { user: { email: { in: SHOWCASE_ANGLERS.map((angler) => angler.email) } } },
      orderBy: { number: 'asc' },
    });
    const bought = permits.map((permit) => permit.createdAt.getTime());
    expect(bought).toEqual([...bought].sort((a, b) => a - b));
  });

  it('signs the showcase accounts out on every run, as a password change does', async () => {
    await importCatalogue();
    await seed();
    const angler = await db.prisma.user.findUniqueOrThrow({
      where: { email: SHOWCASE_ANGLERS[0]!.email },
    });
    await db.prisma.refreshToken.create({
      data: {
        userId: angler.id,
        tokenHash: 'showcase-session',
        familyId: randomUUID(),
        expiresAt: new Date(NOVEMBER.getTime() + 30 * DAY),
      },
    });

    await seed();

    const token = await db.prisma.refreshToken.findFirstOrThrow({ where: { userId: angler.id } });
    expect(token.revokedAt).not.toBeNull();
  });

  it('records inspections only by inspectors of the organization that sold the permit', async () => {
    await importCatalogue();
    await seed();

    const inspections = await db.prisma.inspection.findMany({
      include: {
        permit: { include: { permitType: true } },
        inspector: { include: { memberships: true } },
      },
    });
    expect(inspections.length).toBeGreaterThan(1);
    for (const inspection of inspections) {
      expect(inspection.organizationId).toBe(inspection.permit.permitType.organizationId);
      expect(inspection.inspector.memberships).toContainEqual(
        expect.objectContaining({ organizationId: inspection.organizationId, role: 'INSPECTOR' }),
      );
    }
  });

  it.each([
    ['the same day', NOVEMBER],
    ['the next day', new Date(NOVEMBER.getTime() + DAY)],
  ])('is idempotent: a second run %s adds nothing', async (_, secondRun) => {
    await importCatalogue();
    await seed();
    const count = async () =>
      Promise.all([
        db.prisma.user.count(),
        db.prisma.permit.count(),
        db.prisma.catchRecord.count(),
        db.prisma.inspection.count(),
        db.prisma.fishingWater.count(),
        db.prisma.organization.count(),
      ]);
    const first = await count();

    await seed(secondRun);

    expect(await count()).toEqual(first);
  });
});

describe('prisma db seed with SEED_SHOWCASE=true', () => {
  const runSeed = (env: NodeJS.ProcessEnv) =>
    spawnSync('pnpm', ['exec', 'tsx', 'prisma/seed.ts'], {
      cwd: path.join(__dirname, '..'),
      env,
      encoding: 'utf8',
    });

  let db: TestDatabase;

  beforeEach(async () => {
    db = await createTestDatabase();
  });

  afterEach(async () => {
    await db.drop();
  });

  it('refuses the showcase without the demo data it builds on', async () => {
    const env: NodeJS.ProcessEnv = { ...process.env, DATABASE_URL: db.url, SEED_SHOWCASE: 'true' };
    delete env.SEED_DEMO;

    const run = runSeed(env);

    expect(run.status).not.toBe(0);
    expect(run.stderr).toContain('SEED_DEMO=true');
    expect(await db.prisma.species.count()).toBe(0);
  }, 60_000);

  it('refuses the showcase in production before writing anything', async () => {
    const run = runSeed({
      ...process.env,
      DATABASE_URL: db.url,
      NODE_ENV: 'production',
      SEED_DEMO: 'true',
      SEED_SHOWCASE: 'true',
      SEED_DEMO_PASSWORD: 'a-long-production-password',
    });

    expect(run.status).not.toBe(0);
    expect(run.stderr).toContain('not for NODE_ENV=production');
    expect(await db.prisma.species.count()).toBe(0);
  }, 60_000);

  it('stops before writing anything when the OSM catalogue was not imported', async () => {
    const run = runSeed({
      ...process.env,
      DATABASE_URL: db.url,
      SEED_DEMO: 'true',
      SEED_SHOWCASE: 'true',
      SEED_DEMO_PASSWORD: PASSWORD,
    });

    expect(run.status).not.toBe(0);
    expect(run.stderr).toContain('import data/waters/poland-osm.csv');
    expect(await db.prisma.species.count()).toBe(0);
  }, 60_000);
});
