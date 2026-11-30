import {
  addDays,
  type CatchContext,
  type DateOnly,
  fromWarsawDateTimeLocal,
  PASSWORD_MAX_LENGTH,
  PASSWORD_MIN_LENGTH,
  permitValidTo,
  resolveEffectiveRule,
  type SameDayCatch,
  validateCatch,
  warsawDate,
} from '@lowisko/shared';
import type { Prisma, PrismaClient } from '../src/generated/prisma/client';
import { PasswordHasher } from '../src/modules/auth/password-hasher';
import { lockUserTokens } from '../src/modules/auth/refresh-token.service';
import { fromDbDate, toDbDate } from '../src/modules/permits/permit-dates';
import {
  DEMO_CATCHES,
  DEMO_INSPECTION,
  DEMO_ORGANIZATIONS,
  DEMO_PERMIT_TYPES,
  DEMO_PERMITS,
  DEMO_RULES,
  DEMO_USERS,
  DEMO_WATER_DESCRIPTION,
  DEMO_WATERS,
} from './demo-data';

export type Tx = Prisma.TransactionClient;

export interface DemoSeedOptions {
  /** SEED_DEMO_PASSWORD: every demo account gets it on each run. */
  password: string;
  /** The moment of the run; permits and catches are dated back from its Warsaw day. */
  now: Date;
}

/**
 * A public deployment shares the demo password with everyone who gets the accounts, superadmin
 * included (docs/07-security.md), so it must be harder to guess there.
 */
export const DEMO_PASSWORD_MIN_LENGTH_IN_PRODUCTION = 16;

/** Within the registration rules, so the login form accepts it. */
export function assertDemoPassword(
  password: string | undefined,
  { production = false }: { production?: boolean } = {},
): asserts password is string {
  const min = production ? DEMO_PASSWORD_MIN_LENGTH_IN_PRODUCTION : PASSWORD_MIN_LENGTH;
  if (password === undefined || password.length < min || password.length > PASSWORD_MAX_LENGTH) {
    throw new Error(
      `SEED_DEMO_PASSWORD must be set to ${min}–${PASSWORD_MAX_LENGTH} characters with SEED_DEMO=true`,
    );
  }
}

/**
 * Idempotent like the reference data: accounts, organizations, waters, permit types and rules
 * are upserted to the values of demo-data.ts, and every run signs the demo accounts out (the
 * password may have changed). Permits, catches and the inspection protocol are created when
 * their fixed id is missing and are otherwise left as the app changed them; a catch the angler
 * deleted comes back, dated from the day of the new run. Needs seedReferenceData first.
 */
export async function seedDemoData(prisma: PrismaClient, options: DemoSeedOptions): Promise<void> {
  assertDemoPassword(options.password);
  // argon2 is slow on purpose: hashed before the transaction holds its locks.
  const passwordHash = await new PasswordHasher().hash(options.password);
  const today = warsawDate(options.now);

  await prisma.$transaction(
    async (tx) => {
      const orgIds = await seedOrganizations(tx);
      const waterIds = await seedWaters(tx, orgIds, options.now);
      const userIds = await seedUsers(tx, orgIds, passwordHash, options.now);
      await seedPermitTypes(tx, orgIds, waterIds);
      await seedRules(tx, orgIds, waterIds);
      await seedPermits(tx, userIds, today);
      await seedCatches(tx, userIds, waterIds, today, options.now);
      await seedInspection(tx, userIds, today);
    },
    // Dozens of sequential statements; the default 5 s is tight on a cold CI database.
    { timeout: 30_000 },
  );
}

const byKey = <K extends string>(entries: [K, string][]): Record<K, string> =>
  Object.fromEntries(entries) as Record<K, string>;

/**
 * By the fixed id, not by the NIP: the NIPs are public in the repository, and an application
 * filed with one before the first demo run must not be renamed, activated past the superadmin
 * (FR-03) and handed the demo waters.
 */
async function seedOrganizations(tx: Tx) {
  const rows: [(typeof DEMO_ORGANIZATIONS)[number]['key'], string][] = [];
  for (const { key, id, ...org } of DEMO_ORGANIZATIONS) {
    const holder = await tx.organization.findUnique({ where: { nip: org.nip } });
    if (holder && holder.id !== id) {
      throw new Error(
        `NIP ${org.nip} of the demo organization belongs to organization ${holder.id}; the demo seed does not take it over`,
      );
    }
    const data = { ...org, status: 'ACTIVE' as const };
    await tx.organization.upsert({ where: { id }, create: { ...data, id }, update: data });
    rows.push([key, id]);
  }
  return byKey(rows);
}

async function seedWaters(tx: Tx, orgIds: Record<string, string>, now: Date) {
  const rows: [(typeof DEMO_WATERS)[number]['key'], string][] = [];
  for (const { key, organization, externalOwnerName, sourceRef, ...water } of DEMO_WATERS) {
    const catalog = {
      ...water,
      region: 'mazowieckie',
      externalOwnerName: externalOwnerName ?? null,
      isPublished: true,
      // The seed is the source of these rows, as an import is of the catalogue's (ADR-0007).
      importedAt: now,
    };
    const data = { ...catalog, description: DEMO_WATER_DESCRIPTION };
    const owner = organization
      ? { status: 'CONNECTED' as const, organizationId: orgIds[organization] }
      : { status: 'UNCLAIMED' as const, organizationId: null };
    const { id } = await tx.fishingWater.upsert({
      where: { source_sourceRef: { source: 'MANUAL', sourceRef } },
      create: { ...data, ...owner, source: 'MANUAL', sourceRef },
      // An unconnected demo water may be claimed during a demo (scenario Д): a new run keeps
      // its owner, or the organization's permit types would cover a water it no longer has, and
      // its description, which belongs to that organization then (FR-05).
      update: organization ? { ...data, ...owner } : catalog,
    });
    rows.push([key, id]);
  }
  return byKey(rows);
}

async function seedUsers(tx: Tx, orgIds: Record<string, string>, passwordHash: string, now: Date) {
  const rows: [(typeof DEMO_USERS)[number]['key'], string][] = [];
  for (const { key, memberships = [], birthDate, ...user } of DEMO_USERS) {
    const data = {
      ...user,
      anglerCardNo: user.anglerCardNo ?? null,
      isSuperAdmin: user.isSuperAdmin ?? false,
      birthDate: toDbDate(birthDate),
      passwordHash,
      locale: 'pl' as const,
    };
    const { id, emailVerifiedAt } = await tx.user.upsert({
      where: { email: user.email },
      create: { ...data, emailVerifiedAt: now },
      update: data,
    });
    if (!emailVerifiedAt) {
      await tx.user.update({ where: { id }, data: { emailVerifiedAt: now } });
    }
    await signOutEverywhere(tx, id, now);
    for (const { organization, role } of memberships) {
      const organizationId = orgIds[organization]!;
      await tx.membership.upsert({
        where: { userId_organizationId_role: { userId: id, organizationId, role } },
        create: { userId: id, organizationId, role },
        update: {},
      });
    }
    rows.push([key, id]);
  }
  return byKey(rows);
}

/**
 * Like a password change (docs/07-security.md): sessions and links of the old password end.
 * Every seed run sets the demo password again, so it signs the account out.
 */
export async function signOutEverywhere(tx: Tx, userId: string, now: Date): Promise<void> {
  await lockUserTokens(tx, userId);
  await tx.refreshToken.updateMany({
    where: { userId, revokedAt: null },
    data: { revokedAt: now },
  });
  await tx.oneTimeToken.deleteMany({ where: { userId, usedAt: null } });
}

async function seedPermitTypes(
  tx: Tx,
  orgIds: Record<string, string>,
  waterIds: Record<string, string>,
) {
  for (const type of DEMO_PERMIT_TYPES) {
    const onSale = { name: type.name, priceGrosze: type.priceGrosze, isActive: true };
    const terms = {
      durationDays: type.durationDays,
      discountKind: type.discountKind,
      organizationId: orgIds[type.organization]!,
    };
    const connect = type.waters.map((water) => ({ id: waterIds[water]! }));
    // A sold type keeps its validity, discount and waters (02-business-rules.md, T-12).
    const sold = (await tx.permit.count({ where: { permitTypeId: type.id } })) > 0;
    await tx.permitType.upsert({
      where: { id: type.id },
      create: { ...onSale, ...terms, id: type.id, waters: { connect } },
      update: sold ? onSale : { ...onSale, ...terms, waters: { set: connect } },
    });
  }
}

async function seedRules(tx: Tx, orgIds: Record<string, string>, waterIds: Record<string, string>) {
  for (const { latinName, organization, water, ...values } of DEMO_RULES) {
    const { id: speciesId } = await tx.species.findUniqueOrThrow({ where: { latinName } });
    // A water rule belongs to the organization that owns the water (rule_water_requires_org).
    const owner = water
      ? DEMO_WATERS.find((candidate) => candidate.key === water)!.organization
      : organization!;
    if (!owner) {
      throw new Error(`Demo rule on ${water}: an unconnected water has no rules of its own`);
    }
    const level = {
      speciesId,
      organizationId: orgIds[owner]!,
      fishingWaterId: water ? waterIds[water]! : null,
    };
    const parameters = {
      minLengthCm: values.minLengthCm ?? null,
      closedFrom: null,
      closedTo: null,
      dailyLimitCount: values.dailyLimitCount ?? null,
      dailyLimitWeightG: values.dailyLimitWeightG ?? null,
    };
    const existing = await tx.speciesRule.findFirst({ where: level });
    if (existing) {
      await tx.speciesRule.update({ where: { id: existing.id }, data: parameters });
    } else {
      await tx.speciesRule.create({ data: { ...level, ...parameters } });
    }
  }
}

async function seedPermits(tx: Tx, userIds: Record<string, string>, today: DateOnly) {
  for (const permit of DEMO_PERMITS) {
    const type = DEMO_PERMIT_TYPES.find((candidate) => candidate.key === permit.type)!;
    await insertPaidPermit(tx, {
      id: permit.id,
      paymentSessionId: permit.paymentSessionId,
      userId: userIds[permit.holder]!,
      type,
      validFrom: addDays(today, -permit.startsDaysAgo),
    });
  }
}

export interface SeedPermit {
  id: string;
  /** Payment session of the FAKE provider that paid the permit. */
  paymentSessionId: string;
  userId: string;
  type: { id: string; durationDays: number; priceGrosze: number };
  validFrom: DateOnly;
}

/**
 * A permit bought on its first day at noon and paid with FakePaymentProvider, as the purchase
 * leaves it. Created when its id is missing; an existing one is left as the app changed it.
 */
export async function insertPaidPermit(tx: Tx, permit: SeedPermit): Promise<void> {
  if (await tx.permit.findUnique({ where: { id: permit.id } })) {
    return;
  }
  const { type, validFrom } = permit;
  // Bought on its first day, at noon: the number belongs to that year.
  const boughtAt = fromWarsawDateTimeLocal(`${validFrom}T12:00`)!;
  // The sequence behind PermitNumberService (docs/04-data-model.md).
  const [{ number }] = await tx.$queryRaw<[{ number: string }]>`
    SELECT next_permit_number(${Number(validFrom.slice(0, 4))}::integer) AS number`;
  await tx.permit.create({
    data: {
      id: permit.id,
      number,
      userId: permit.userId,
      permitTypeId: type.id,
      validFrom: toDbDate(validFrom),
      validTo: toDbDate(permitValidTo(validFrom, type.durationDays)),
      status: 'PAID',
      pricePaidGrosze: type.priceGrosze,
      createdAt: boughtAt,
      // As PaymentsService leaves a payment confirmed by FakePaymentProvider.
      payments: {
        create: {
          provider: 'FAKE',
          sessionId: permit.paymentSessionId,
          providerOrderId: `FAKE-${permit.paymentSessionId}`,
          amountGrosze: type.priceGrosze,
          status: 'SUCCEEDED',
          rawNotification: {
            sessionId: permit.paymentSessionId,
            providerOrderId: `FAKE-${permit.paymentSessionId}`,
            amountGrosze: type.priceGrosze,
          },
          createdAt: boughtAt,
        },
      },
    },
  });
}

/** Jan's register (DEMO_CATCHES), dated back from the Warsaw day of the run. */
async function seedCatches(
  tx: Tx,
  userIds: Record<string, string>,
  waterIds: Record<string, string>,
  today: DateOnly,
  now: Date,
) {
  await insertCheckedCatches(
    tx,
    DEMO_CATCHES.map((fish) => ({
      clientId: fish.clientId,
      userId: userIds.jan!,
      permitId: fish.permit,
      waterId: waterIds[fish.water]!,
      latinName: fish.latinName,
      caughtAt: fromWarsawDateTimeLocal(`${addDays(today, -fish.daysAgo)}T${fish.time}`)!,
      lengthCm: fish.lengthCm,
      weightG: fish.weightG,
      kept: fish.kept,
    })),
    now,
  );
}

export interface SeedCatch {
  clientId: string;
  userId: string;
  permitId: string;
  waterId: string;
  latinName: string;
  caughtAt: Date;
  lengthCm: number;
  weightG: number | null;
  kept: boolean;
}

/**
 * Catches in the order of `caughtAt`, each checked like `POST /catches/sync` does it: the
 * effective rule of its water, and the catches of the same angler already accepted for the
 * daily limits. A catch whose clientId exists is left alone.
 */
export async function insertCheckedCatches(tx: Tx, input: SeedCatch[], now: Date): Promise<void> {
  const catches = [...input].sort((a, b) => a.caughtAt.getTime() - b.caughtAt.getTime());
  const userIds = [...new Set(catches.map((fish) => fish.userId))];
  const [species, rules, permits, waters, acceptedRows] = await Promise.all([
    tx.species.findMany({
      where: { latinName: { in: catches.map((fish) => fish.latinName) } },
    }),
    tx.speciesRule.findMany(),
    tx.permit.findMany({
      where: { id: { in: [...new Set(catches.map((fish) => fish.permitId))] } },
      include: { permitType: { include: { waters: { select: { id: true } } } } },
    }),
    tx.fishingWater.findMany({
      where: { id: { in: [...new Set(catches.map((fish) => fish.waterId))] } },
    }),
    tx.catchRecord.findMany({
      where: { userId: { in: userIds }, syncStatus: 'ACCEPTED', kept: true },
      select: { userId: true, speciesId: true, caughtAt: true, weightG: true, kept: true },
    }),
  ]);
  const accepted = new Map<string, SameDayCatch[]>(userIds.map((id) => [id, []]));
  for (const { userId, ...fish } of acceptedRows) {
    accepted.get(userId)!.push(fish);
  }

  for (const fish of catches) {
    if (await tx.catchRecord.findUnique({ where: { clientId: fish.clientId } })) {
      continue;
    }
    const { id: speciesId, isProtected } = species.find(
      (candidate) => candidate.latinName === fish.latinName,
    )!;
    const permit = permits.find((candidate) => candidate.id === fish.permitId)!;
    const water = waters.find((candidate) => candidate.id === fish.waterId)!;
    const record = {
      speciesId,
      fishingWaterId: water.id,
      caughtAt: fish.caughtAt,
      lengthCm: fish.lengthCm,
      weightG: fish.weightG,
      kept: fish.kept,
    };
    const sameDayKept = accepted.get(fish.userId)!;
    const context: CatchContext = {
      catch: record,
      permit: {
        kind: 'PLATFORM',
        status: permit.status,
        validFrom: fromDbDate(permit.validFrom),
        validTo: fromDbDate(permit.validTo),
        waterIds: permit.permitType.waters.map(({ id }) => id),
      },
      species: { id: speciesId, isProtected },
      // The levels SpeciesRulesService.effectiveOnWaters takes for the water (ADR-0008).
      effectiveRule: resolveEffectiveRule(
        rules.filter(
          (rule) =>
            rule.speciesId === speciesId &&
            (rule.organizationId === null ||
              (rule.organizationId === water.organizationId &&
                (rule.fishingWaterId === null || rule.fishingWaterId === water.id))),
        ),
      ),
      sameDayKept,
      now,
    };
    const violations = validateCatch(context);
    await tx.catchRecord.create({
      data: {
        ...record,
        clientId: fish.clientId,
        userId: fish.userId,
        permitId: permit.id,
        syncStatus: violations.length === 0 ? 'ACCEPTED' : 'REJECTED',
        violations:
          violations.length === 0 ? undefined : (violations as unknown as Prisma.InputJsonArray),
        createdAt: fish.caughtAt,
      },
    });
    if (violations.length === 0 && fish.kept) {
      sameDayKept.push(record);
    }
  }
}

async function seedInspection(tx: Tx, userIds: Record<string, string>, today: DateOnly) {
  const { id, permit, inspector, daysAgo, time, ...protocol } = DEMO_INSPECTION;
  if (await tx.inspection.findUnique({ where: { id } })) {
    return;
  }
  const { permitType } = await tx.permit.findUniqueOrThrow({
    where: { id: permit },
    select: { permitType: { select: { organizationId: true } } },
  });
  await tx.inspection.create({
    data: {
      ...protocol,
      id,
      permitId: permit,
      inspectorId: userIds[inspector]!,
      organizationId: permitType.organizationId,
      performedAt: fromWarsawDateTimeLocal(`${addDays(today, -daysAgo)}T${time}`)!,
    },
  });
}
