import Joi from 'joi';

export const envValidationSchema = Joi.object({
  NODE_ENV: Joi.string().valid('development', 'production', 'test').default('development'),
  PORT: Joi.number().port().default(3001),
  API_PREFIX: Joi.string().default('api/v1'),
  CORS_ORIGIN: Joi.string().default('http://localhost:3000'),
  FRONTEND_URL: Joi.string().uri({ scheme: ['http', 'https'] }).allow('').optional(),
  TRUST_PROXY: Joi.string().allow('').optional(),
  // Prisma connection URL (takes precedence for Prisma; built from parts for raw SQL if needed)
  DATABASE_URL: Joi.string().uri({ scheme: ['postgresql', 'postgres'] }).required(),
  // Individual parts kept for non-Prisma usage / health checks (optional when DATABASE_URL is set)
  DATABASE_HOST: Joi.string()
    .hostname()
    .when('DATABASE_URL', {
      is: Joi.exist(),
      then: Joi.optional(),
      otherwise: Joi.string().hostname().default('localhost'),
    }),
  DATABASE_PORT: Joi.number()
    .port()
    .when('DATABASE_URL', {
      is: Joi.exist(),
      then: Joi.optional(),
      otherwise: Joi.number().port().default(6432),
    }),
  DATABASE_USER: Joi.string().when('DATABASE_URL', {
    is: Joi.exist(),
    then: Joi.optional(),
    otherwise: Joi.string().default('nkc_user'),
  }),
  DATABASE_PASSWORD: Joi.string().when('DATABASE_URL', {
    is: Joi.exist(),
    then: Joi.optional(),
    otherwise: Joi.when('NODE_ENV', {
      is: 'production',
      then: Joi.string().invalid('changeme').required().messages({
        'any.invalid': 'DATABASE_PASSWORD cannot use default "changeme" in production',
      }),
      otherwise: Joi.string().default('changeme'),
    }),
  }),
  DATABASE_NAME: Joi.string().when('DATABASE_URL', {
    is: Joi.exist(),
    then: Joi.optional(),
    otherwise: Joi.string().default('nkc_db'),
  }),
  REDIS_URL: Joi.string().uri({ scheme: ['redis', 'rediss'] }).optional(),
  REDIS_HOST: Joi.string()
    .hostname()
    .when('REDIS_URL', {
      is: Joi.exist(),
      then: Joi.optional(),
      otherwise: Joi.when('NODE_ENV', {
        is: 'production',
        then: Joi.required(),
        otherwise: Joi.string().hostname().default('localhost'),
      }),
    }),
  REDIS_PORT: Joi.number()
    .port()
    .when('REDIS_URL', {
      is: Joi.exist(),
      then: Joi.optional(),
      otherwise: Joi.when('NODE_ENV', {
        is: 'production',
        then: Joi.required(),
        otherwise: Joi.number().port().default(6379),
      }),
    }),
  JWT_ACCESS_SECRET: Joi.string()
    .when('NODE_ENV', {
      is: 'production',
      then: Joi.string().min(32).required().messages({
        'string.min': 'JWT_ACCESS_SECRET must be at least 32 characters long in production',
      }),
      otherwise: Joi.string().required(),
    }),
  JWT_REFRESH_SECRET: Joi.string()
    .when('NODE_ENV', {
      is: 'production',
      then: Joi.string().min(32).required().messages({
        'string.min': 'JWT_REFRESH_SECRET must be at least 32 characters long in production',
      }),
      otherwise: Joi.string().required(),
    }),
  COOKIE_SECRET: Joi.string().optional(),
  // Storage (Cloudflare R2 primary, optional custom S3 endpoint override)
  R2_ENDPOINT: Joi.string().uri({ scheme: ['http', 'https'] }).allow('').optional(),
  S3_ENDPOINT: Joi.string().allow('').optional(),
  S3_REGION: Joi.string().allow('').default('auto'),
  R2_ACCOUNT_ID: Joi.string().allow('').optional(),
  R2_ACCESS_KEY_ID: Joi.string().required(),
  R2_SECRET_ACCESS_KEY: Joi.string().required(),
  R2_BUCKET_NAME: Joi.string().default('nkc-ims-vault'),
  // Mailer (Resend primary, legacy SMTP optional)
  RESEND_API_KEY: Joi.string().when('NODE_ENV', {
    is: 'production',
    then: Joi.string().min(1).required().messages({
      'any.required': 'RESEND_API_KEY is required in production',
      'string.empty': 'RESEND_API_KEY cannot be empty in production',
    }),
    otherwise: Joi.string().allow('').optional(),
  }),
  MAIL_FROM: Joi.string().default('noreply@nkcims.com'),
  SMTP_HOST: Joi.string().allow('').optional(),
  SMTP_PORT: Joi.number().default(587).optional(),
  SMTP_USER: Joi.string().allow('').optional(),
  SMTP_PASS: Joi.string().allow('').optional(),
  // WhatsApp Messaging (MOCK | CLOUD_API)
  WHATSAPP_PROVIDER: Joi.string().valid('MOCK', 'CLOUD_API').default('MOCK'),
  WHATSAPP_ACCESS_TOKEN: Joi.string().allow('').optional(),
  WHATSAPP_PHONE_NUMBER_ID: Joi.string().allow('').optional(),
  WHATSAPP_WABA_ID: Joi.string().allow('').optional(),
  WHATSAPP_APP_SECRET: Joi.string().allow('').optional(),
  WHATSAPP_VERIFY_TOKEN: Joi.string().allow('').optional(),
});

export interface EnvVars {
  NODE_ENV: 'development' | 'production' | 'test';
  PORT: number;
  API_PREFIX: string;
  CORS_ORIGIN: string;
  FRONTEND_URL?: string;
  TRUST_PROXY?: string;
  DATABASE_URL: string;
  DATABASE_HOST?: string;
  DATABASE_PORT?: number;
  DATABASE_USER?: string;
  DATABASE_PASSWORD?: string;
  DATABASE_NAME?: string;
  REDIS_URL?: string;
  REDIS_HOST?: string;
  REDIS_PORT?: number;
  JWT_ACCESS_SECRET: string;
  JWT_REFRESH_SECRET: string;
  COOKIE_SECRET?: string;
  R2_ENDPOINT?: string;
  S3_ENDPOINT?: string;
  S3_REGION: string;
  R2_ACCOUNT_ID?: string;
  R2_ACCESS_KEY_ID: string;
  R2_SECRET_ACCESS_KEY: string;
  R2_BUCKET_NAME: string;
  // Mailer (Resend primary, legacy SMTP optional)
  RESEND_API_KEY?: string;
  MAIL_FROM: string;
  SMTP_HOST?: string;
  SMTP_PORT?: number;
  SMTP_USER?: string;
  SMTP_PASS?: string;
  WHATSAPP_PROVIDER: 'MOCK' | 'CLOUD_API';
  WHATSAPP_ACCESS_TOKEN?: string;
  WHATSAPP_PHONE_NUMBER_ID?: string;
  WHATSAPP_WABA_ID?: string;
  WHATSAPP_APP_SECRET?: string;
  WHATSAPP_VERIFY_TOKEN?: string;
}
