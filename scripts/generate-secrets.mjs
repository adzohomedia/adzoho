import crypto from 'node:crypto';

const messageEncryptionKey = crypto.randomBytes(32).toString('base64');
const inviteSigningSecret = crypto.randomBytes(32).toString('base64');
const adminSetupSecret = crypto.randomBytes(24).toString('base64url');
const cronSecret = crypto.randomBytes(24).toString('base64url');

console.log('# Copy these server secrets into .env.local and Vercel Project Settings:');
console.log(`MESSAGE_ENCRYPTION_KEY=${messageEncryptionKey}`);
console.log(`INVITE_SIGNING_SECRET=${inviteSigningSecret}`);
console.log(`ADMIN_SETUP_SECRET=${adminSetupSecret}`);
console.log(`CRON_SECRET=${cronSecret}`);
