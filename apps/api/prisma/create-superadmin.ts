import { randomBytes } from 'crypto';
import * as fs from 'fs';
import * as path from 'path';
import { AccountStatus, PrismaClient, UserRole } from '@prisma/client';
import * as argon2 from 'argon2';

// Charger .env racine si DATABASE_URL n'est pas deja defini
if (!process.env.DATABASE_URL) {
  const rootEnv = path.resolve(__dirname, '../../../.env');
  if (fs.existsSync(rootEnv)) {
    for (const line of fs.readFileSync(rootEnv, 'utf8').split(/\r?\n/)) {
      const m = line.match(/^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)\s*$/);
      if (m && !process.env[m[1]]) {
        process.env[m[1]] = m[2].replace(/^["']|["']$/g, '');
      }
    }
  }
}

const prisma = new PrismaClient();

function generateStrongPassword(): string {
  const raw = randomBytes(15).toString('base64url');
  return `UT@${raw}!9`;
}

async function main() {
  const ifMissingOnly = process.argv.includes('--if-missing');
  if (ifMissingOnly) {
    const existingSuperAdmin = await prisma.user.findFirst({
      where: { role: UserRole.SUPER_ADMIN },
      select: { id: true, email: true },
    });
    if (existingSuperAdmin) {
      console.log(`SUPERADMIN_ALREADY_EXISTS (${existingSuperAdmin.email})`);
      return;
    }
  }

  const email = (
    process.env.SUPERADMIN_EMAIL || 'chakirunisphereai@gmail.com'
  )
    .trim()
    .toLowerCase();
  const firstName = (process.env.SUPERADMIN_FIRST_NAME || 'Moussa').trim();
  const lastName = (process.env.SUPERADMIN_LAST_NAME || 'Coulibaly').trim();
  const phone = (process.env.SUPERADMIN_PHONE || '+22370000000').trim();
  const providedPassword = process.env.SUPERADMIN_PASSWORD?.trim();
  const password = providedPassword || generateStrongPassword();

  if (password.length < 12) {
    throw new Error('SUPERADMIN_PASSWORD doit contenir au moins 12 caractères');
  }

  const passwordHash = await argon2.hash(password, { type: argon2.argon2id });

  const user = await prisma.user.upsert({
    where: { email },
    update: {
      passwordHash,
      firstName,
      lastName,
      phone,
      role: UserRole.SUPER_ADMIN,
      status: AccountStatus.ACTIVE,
      failedLoginAttempts: 0,
      lockedUntil: null,
    },
    create: {
      email,
      passwordHash,
      firstName,
      lastName,
      phone,
      role: UserRole.SUPER_ADMIN,
      status: AccountStatus.ACTIVE,
    },
  });

  await prisma.auditLog.create({
    data: {
      actorId: user.id,
      actorRole: UserRole.SUPER_ADMIN,
      action: 'SUPERADMIN_ACCOUNT_PROVISIONED',
      entityType: 'User',
      entityId: user.id,
      afterJson: { email: user.email, role: user.role, status: user.status },
      reason: 'Création / mise à jour du compte Super Admin via CLI',
    },
  });

  console.log('SUPERADMIN_READY');
  console.log(`EMAIL=${user.email}`);
  if (!ifMissingOnly) {
    console.log(`PASSWORD=${password}`);
  }
  console.log(`ROLE=${user.role}`);
}

main()
  .catch((err) => {
    console.error(err);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
