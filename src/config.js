const required = [
  'SUPABASE_URL',
  'SUPABASE_SERVICE_ROLE_KEY',
  'JWT_SECRET',
  'TYPESAFE_API_KEY',
  'ALLOWED_EMAIL_DOMAIN',
  'EXTENSION_ORIGIN',
];

const missing = required.filter((name) => !process.env[name]);
if (missing.length) throw new Error(`Missing env vars: ${missing.join(', ')}`);

export const config = {
  port: process.env.PORT || 3000,
  supabaseUrl: process.env.SUPABASE_URL,
  supabaseServiceRoleKey: process.env.SUPABASE_SERVICE_ROLE_KEY,
  jwtSecret: process.env.JWT_SECRET,
  typesafeApiKey: process.env.TYPESAFE_API_KEY,
  allowedEmailDomain: process.env.ALLOWED_EMAIL_DOMAIN.toLowerCase(),
  extensionOrigin: process.env.EXTENSION_ORIGIN,
};
