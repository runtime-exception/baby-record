const test = require('node:test');
const assert = require('node:assert/strict');
const { ConfigService } = require('@nestjs/config');
const { validationSchema } = require('../dist/config/validation');
const { VaccinationService } = require('../dist/modules/vaccination/vaccination.service');
const { VaccinationNotifier } = require('../dist/modules/vaccination/vaccination-notifier');
const { reminderWindow } = require('../dist/modules/vaccination/program');

const target = '2026-12-17';
const schedule = validationSchema.extract('WECHAT_VACCINATION_SCHEDULE_TEMPLATE_ID').validate(undefined).value;

async function deliver(daysBefore, overrides = {}) {
  const config = new ConfigService({
    auth: { wechatAppId: 'app', wechatAppSecret: 'secret' },
    WECHAT_VACCINATION_SCHEDULE_TEMPLATE_ID: schedule,
    WECHAT_VACCINATION_7D_TEMPLATE_ID: '',
    WECHAT_VACCINATION_3D_TEMPLATE_ID: '',
    WECHAT_VACCINATION_0D_TEMPLATE_ID: '',
    ...overrides,
  });
  const service = new VaccinationService(null, config);
  service.lockBaby = async () => {};
  const templateId = service.templateId(daysBefore);
  const row = {
    status: 'SENDING', templateId, daysBefore, targetDate: new Date(target), attempts: 0,
    account: { appId: 'app', openId: 'user' }, accountId: 1,
    dose: { id: 2, number: 1, appointment: new Date(target), planId: 9, plan: { name: '麻腮风疫苗' } },
  };
  const prefs = { enabled: true, week: true, prepare: true, today: true, time: '08:35' };
  const db = {
    babyMember: { findUnique: async () => ({ status: 'APPROVED' }) },
    vaccinationPreference: { findUnique: async () => prefs },
    vaccinationSubscription: {
      findUnique: async () => row, findFirst: async () => null,
      update: async ({ data }) => { row.status = data.status; },
    },
  };
  const sent = [];
  const auth = { sendSubscription: async (...args) => { sent.push(args); return 0; } };
  const worker = new VaccinationNotifier({ $transaction: fn => fn(db) }, auth, config, service);
  await worker.deliver(1, 'baby', reminderWindow(target, daysBefore, prefs.time).start);
  assert.equal(row.status, 'SENT');
  assert.equal(sent.length, 1);
  return sent[0];
}

for (const days of [7, 3, 0]) {
  test('schedule 571 payload at ' + days + ' days', async () => {
    const [user, template, page, data] = await deliver(days);
    assert.equal(user, 'user');
    assert.equal(template, 'EL8MEAwnWrpv2S-n3AS5tslMQDJK8QH5Uol9jq-uK48');
    assert.equal(page, 'pages/vaccinations/index?babyId=baby&id=9');
    assert.deepEqual(data, {
      date4: { value: target }, thing5: { value: '麻腮风疫苗 第1剂' },
      time6: { value: days ? '09:00' : '08:35' },
      thing2: { value: (days ? '接种前' + days + '天' : '今日接种') + '，开始时间为提醒时间' },
    });
  });
}

test('a per-day template keeps its own field mapping', async () => {
  const [, template, , data] = await deliver(3, { WECHAT_VACCINATION_3D_TEMPLATE_ID: 'custom',
    WECHAT_VACCINATION_3D_DOSE_KEY: 'number4' });
  assert.equal(template, 'custom');
  assert.equal(data.number4.value, '1');
  assert.equal(data.date2.value, target);
  assert.equal(data.time6, undefined);
});
