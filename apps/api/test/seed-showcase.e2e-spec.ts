import { spawnSync } from 'node:child_process';
import path from 'node:path';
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

  const seed = () => seedShowcaseData(db.prisma, { password: PASSWORD, now: NOVEMBER });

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

  it('gives every angler a season of paid permits and catches checked by the CatchValidator', async () => {
    await importCatalogue();
    await seed();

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

  it('is idempotent: a second run adds nothing', async () => {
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

    await seed();

    expect(await count()).toEqual(first);
  });
});

describe('prisma db seed with SEED_SHOWCASE=true', () => {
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

    const run = spawnSync('pnpm', ['exec', 'tsx', 'prisma/seed.ts'], {
      cwd: path.join(__dirname, '..'),
      env,
      encoding: 'utf8',
    });

    expect(run.status).not.toBe(0);
    expect(run.stderr).toContain('SEED_DEMO=true');
    expect(await db.prisma.species.count()).toBe(0);
  }, 60_000);
});
