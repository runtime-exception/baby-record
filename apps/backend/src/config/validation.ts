import * as Joi from 'joi';

const databaseField = Joi.string().when('DATABASE_URL', {
  is: Joi.string().min(1).required(),
  then: Joi.string().allow('').optional(),
  otherwise: Joi.string().required(),
});

/**
 * 环境变量校验：启动期即发现配置缺失/非法
 */
export const validationSchema = Joi.object({
  NODE_ENV: Joi.string().valid('development', 'production', 'test').default('development'),
  APP_PORT: Joi.number().default(3000),
  APP_TIME_ZONE: Joi.string()
    .custom((value, helpers) => {
      try {
        Intl.DateTimeFormat(undefined, { timeZone: value });
        return value;
      } catch {
        return helpers.error('any.invalid');
      }
    })
    .default('Asia/Shanghai'),
  API_PREFIX: Joi.string().default('api/v1'),
  SWAGGER_PATH: Joi.string().default('docs'),
  CORS_ORIGIN: Joi.string().default('http://localhost:5173'),

  WECHAT_APP_ID: Joi.string().allow("").optional(),
  WECHAT_APP_SECRET: Joi.string().allow("").optional(),
  WECHAT_EXPIRY_TEMPLATE_ID: Joi.string().allow('').optional(),
  WECHAT_VACCINATION_SCHEDULE_TEMPLATE_ID: Joi.string().trim().allow('').default('EL8MEAwnWrpv2S-n3AS5tslMQDJK8QH5Uol9jq-uK48'),
  WECHAT_EXPIRY_NAME_KEY: Joi.string().pattern(/^thing[1-9]\d*$/).optional(),
  WECHAT_EXPIRY_TIME_KEY: Joi.string().pattern(/^(time|date)[1-9]\d*$/).optional(),
  WECHAT_ENV_VERSION: Joi.string().valid("develop", "trial", "release").default("release"),
  BABY_RECORD_SESSION_DAYS: Joi.number().integer().min(1).max(365).default(30),
  BABY_RECORD_COOKIE_SECURE: Joi.boolean().optional(),

  DATABASE_HOST: databaseField,
  DATABASE_PORT: Joi.number().default(5432),
  DATABASE_NAME: databaseField,
  DATABASE_USERNAME: databaseField,
  DATABASE_PASSWORD: databaseField,
  DATABASE_URL: Joi.string().uri({ scheme: ['postgresql', 'postgres'] }).optional().allow(''),
});
