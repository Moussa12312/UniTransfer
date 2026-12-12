-- Ajout du role SUPER_ADMIN (Espace Developpeur / Controle Plateforme)
ALTER TYPE "UserRole" ADD VALUE IF NOT EXISTS 'SUPER_ADMIN';
