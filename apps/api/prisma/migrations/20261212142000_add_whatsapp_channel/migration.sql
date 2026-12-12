-- Ajout du canal WHATSAPP pour l'envoi automatique via Meta WhatsApp Cloud API
ALTER TYPE "NotificationChannel" ADD VALUE IF NOT EXISTS 'WHATSAPP';
