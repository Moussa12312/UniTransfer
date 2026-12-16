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

  const email = (process.env.SUPERADMIN_EMAIL || '').trim().toLowerCase();
  const firstName = (process.env.SUPERADMIN_FIRST_NAME || '').trim();
  const lastName = (process.env.SUPERADMIN_LAST_NAME || '').trim();
  const phone = (process.env.SUPERADMIN_PHONE || '').trim();
  const password = (process.env.SUPERADMIN_PASSWORD || '').trim();

  // Re-Audit N15 : aucune valeur personnelle en dur, variables obligatoires, pas d'ecrasement silencieux
  if (!email || !firstName || !lastName || !phone || !password) {
    throw new Error(
      'Variables obligatoires manquantes : SUPERADMIN_EMAIL, SUPERADMIN_PASSWORD, SUPERADMIN_FIRST_NAME, SUPERADMIN_LAST_NAME, SUPERADMIN_PHONE',
    );
  }

  if (password.length < 12) {
    throw new Error('SUPERADMIN_PASSWORD doit contenir au moins 12 caractères');
  }

  const existingByEmail = await prisma.user.findUnique({
    where: { email },
    select: { id: true, role: true },
  });
  if (existingByEmail) {
    throw new Error(
      `Un compte existe déjà pour ${email} (rôle=${existingByEmail.role}). Opération annulée pour éviter tout écrasement.`,
    );
  }

  const passwordHash = await argon2.hash(password, { type: argon2.argon2id });

  const user = await prisma.user.create({
    data: {
      email,
      passwordHash,
      firstName,
      lastName,
      phone,
      role: UserRole.SUPER_ADMIN,
      status: AccountStatus.ACTIVE,
      mustChangePassword: false,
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
      reason: 'Création initiale du compte Super Admin via CLI',
    },
  });

  console.log('SUPERADMIN_CREATED');
  console.log(`EMAIL=${user.email}`);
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
