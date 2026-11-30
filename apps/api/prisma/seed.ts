// `pnpm --filter api prisma db seed`: species and general rules on every run; with
// SEED_DEMO=true also the demo organizations, waters and accounts (prisma/demo-data.ts), whose
// password is SEED_DEMO_PASSWORD; with SEED_SHOWCASE=true as well the showcase data of the local
// demo stand (prisma/showcase-data.ts, scripts/demo.sh) — after importing data/waters/poland-osm.csv.
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '../src/generated/prisma/client';
import { assertDemoPassword, seedDemoData } from './seed-demo';
import { seedReferenceData } from './seed-reference';
import { assertShowcaseCatalogue, seedShowcaseData } from './seed-showcase';

async function main(): Promise<void> {
  const connectionString = process.env.DATABASE_URL;
  if (!connectionString) {
    throw new Error('DATABASE_URL is not set');
  }
  const demo = process.env.SEED_DEMO === 'true';
  const password = process.env.SEED_DEMO_PASSWORD;
  const showcase = process.env.SEED_SHOWCASE === 'true';
  if (showcase && !demo) {
    throw new Error('SEED_SHOWCASE=true builds on the demo data: set SEED_DEMO=true as well');
  }
  // Fictional organizations, paid permits and inspections: the local demo stand only.
  if (showcase && process.env.NODE_ENV === 'production') {
    throw new Error('SEED_SHOWCASE=true is for the local demo stand, not for NODE_ENV=production');
  }
  // Before any write: a demo run without its password must not leave half the data.
  if (demo) {
    assertDemoPassword(password, { production: process.env.NODE_ENV === 'production' });
  }

  const prisma = new PrismaClient({ adapter: new PrismaPg({ connectionString }) });
  try {
    // Before any write: without the catalogue the showcase would stop after the demo data.
    if (showcase) {
      await assertShowcaseCatalogue(prisma);
    }
    await seedReferenceData(prisma);
    const [species, rules] = await Promise.all([
      prisma.species.count(),
      prisma.speciesRule.count(),
    ]);
    console.log(`Seeded ${species} species, ${rules} rules.`);

    if (demo) {
      await seedDemoData(prisma, { password: password!, now: new Date() });
      console.log('Seeded demo data (SEED_DEMO=true).');
    }
    if (showcase) {
      await seedShowcaseData(prisma, { password: password!, now: new Date() });
      console.log('Seeded showcase data (SEED_SHOWCASE=true).');
    }
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((error: unknown) => {
  console.error(error);
  process.exitCode = 1;
});
