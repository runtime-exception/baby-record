const assert = require('node:assert/strict');
const { ConfigService } = require('@nestjs/config');
const { VaccinationService } = require('../dist/modules/vaccination/vaccination.service');
const { VaccinationNotifier } = require('../dist/modules/vaccination/vaccination-notifier');
const { addDate, reminderWindow } = require('../dist/modules/vaccination/program');
const { localDay } = require('../dist/modules/scheduled-tasks/schedule');

module.exports = async function testVaccinations({ prisma, send, okay, blocked, dad, mom, outsider, otherBaby }) {
  const route = '/vaccinations';
  const baby = await okay('/babies', { token: dad.token, body: {
    name: '疫苗宝宝', gender: 'FEMALE', birthday: '2025-01-01', memberName: '爸爸', role: 'DAD',
  } });
  const creator = await prisma.user.create({ data: { name: '妈妈', role: 'MOM' } });
  await prisma.babyMember.create({
    data: { babyId: baby.id, accountId: mom.accountId, creatorId: creator.id, name: '妈妈', role: 'MOM', status: 'APPROVED' },
  });
  const dadScope = { token: dad.token, scope: baby.id };
  const momScope = { token: mom.token, scope: baby.id };
  const outsiderScope = { token: outsider.token, scope: otherBaby.id };
  const challenge = await send('/auth/web/start', { method: 'POST' });
  const scene = { scene: challenge.data.scene };
  await okay('/auth/web/confirm', { token: dad.token, body: scene });
  const browser = await send('/auth/web/exchange', { body: scene, cookie: challenge.cookie });
  assert.equal(browser.data.status, 'APPROVED');
  const webScope = { cookie: browser.cookie, scope: baby.id };

  const templates = await okay(route + '/templates', webScope);
  assert.deepEqual(templates.find((item) => item.key === 'hepb').doses.map((dose) => dose.label),
    ['出生后 24 小时内', '1 月龄', '6 月龄']);
  assert.equal(templates.find((item) => item.key === 'rv5').doses.every((dose) => dose.oral), true);
  assert.equal(templates.filter((item) => item.key.startsWith('pcv13')).length, 4);

  const created = await okay(route, { ...webScope, body: {
    name: '四剂疫苗', doseCount: 4, firstDate: '2025-01-31',
    intervals: [{ unit: 'month', amount: 1 }, {}, { unit: 'week', amount: 3 }],
  } });
  const getPlan = async (scope = momScope) => (await okay(route, scope)).find((item) => item.id === created.id);
  const initial = await getPlan();
  assert.equal(initial.next.date, '2025-01-31');
  const [one, two, three, four] = initial.doses.map((dose) => route + '/doses/' + dose.id);
  await blocked(one, { ...outsiderScope, body: { administeredAt: '2025-01-31T01:00:00Z' } });
  await okay(two, { ...momScope, body: { administeredAt: '2025-01-31T01:00:00Z' } });
  assert.equal((await getPlan()).next.doseId, initial.doses[0].id);
  await blocked(one, { ...momScope, body: { administeredAt: '2025-02-01T01:00:00Z' } });
  await okay(two, { ...momScope, method: 'DELETE' });
  assert.equal(initial.settings.time, '08:00');
  assert.equal(initial.settings.enabled, false);
  await okay(three + '/appointment', { ...momScope, method: 'PATCH', body: { date: '2025-03-06' } });
  const booked = await getPlan();
  assert.equal(booked.doses[0].appointment, '2025-01-31');
  assert.equal(booked.doses[1].appointment, null);
  assert.equal(booked.doses[2].appointment, '2025-03-06');
  assert.equal(booked.doses[2].expired, true);
  await blocked(two + '/appointment', { ...momScope, method: 'PATCH', body: { date: '2025-03-10' } });
  await blocked(three + '/subscribe', { ...dadScope, body: {
    daysBefore: 0, targetDate: '2025-03-06', templateId: 'fixture-vaccination-0',
  } });
  await okay(three + '/appointment', { ...momScope, method: 'PATCH', body: { date: null } });
  const concurrent = await Promise.all([
    send(one, { ...momScope, body: { administeredAt: '2025-01-31T01:00:00Z' } }),
    send(one, { ...dadScope, body: { administeredAt: '2025-01-31T02:00:00Z' } }),
  ]);
  assert.equal(concurrent.filter((result) => result.code === 0).length, 1);
  assert.equal(await prisma.vaccinationDose.count({ where: { planId: created.id, administeredAt: { not: null } } }), 1);
  assert.equal((await getPlan(webScope)).next.date, '2025-02-28');

  await okay(two, { ...momScope, body: { administeredAt: '2025-02-28T02:00:00Z' } });
  assert.equal((await getPlan()).next.date, null);
  await okay(three, { ...momScope, body: { administeredAt: '2025-03-06T02:00:00Z' } });
  const threeOfFour = await getPlan(webScope);
  assert.equal(threeOfFour.completed, 3);
  assert.equal(threeOfFour.doses[3].administeredAt, null);
  assert.equal(threeOfFour.next.date, '2025-03-27');
  await blocked(two, { ...momScope, method: 'DELETE' });
  const day = await okay('/records/daily?babyId=' + baby.id + '&date=2025-03-06', momScope);
  assert.equal(day.vaccination[0].creator.name, '妈妈');
  assert.equal(day.vaccination[0].number, 3);
  const dashboard = await okay('/dashboard?babyId=' + baby.id, webScope);
  assert.equal(dashboard.vaccinationReminders.find((item) => item.id === created.id).phase, 'unbooked');

  const targetDate = addDate(localDay(new Date()), { unit: 'day', amount: 12 });
  const laterDate = addDate(targetDate, { unit: 'day', amount: 2 });
  const dateBody = (date) => ({ ...momScope, method: 'PATCH', body: { date } });
  const grant = (daysBefore, target) => ({ daysBefore, targetDate: target, templateId: 'fixture-vaccination-' + daysBefore });
  const subscribe = (daysBefore, target) => okay(four + '/subscribe', { ...dadScope, body: grant(daysBefore, target) });
  await okay(four + '/appointment', dateBody(targetDate));
  await blocked(four + '/subscribe', { ...webScope, body: grant(7, targetDate) });
  await subscribe(7, targetDate);
  await okay(four + '/appointment', dateBody(laterDate));
  assert.equal((await prisma.vaccinationSubscription.findFirst({ where: { doseId: threeOfFour.next.doseId, targetDate: new Date(targetDate) } })).status, 'CANCELLED');
  await blocked(four + '/subscribe', { ...dadScope, body: grant(3, targetDate) });
  const settingsPath = route + '/' + created.id + '/reminders';
  const settings = (body) => okay(settingsPath, { ...dadScope, method: 'PATCH', body });
  await blocked(settingsPath, { ...outsiderScope, method: 'PATCH', body: { enabled: false } });
  await blocked(settingsPath, { ...dadScope, method: 'PATCH', body: { time: '25:60' } });
  assert.equal((await getPlan(dadScope)).next.notifications[0].active, true);
  assert.equal((await getPlan(momScope)).settings.enabled, false);
  await Promise.all([subscribe(0, laterDate), subscribe(3, laterDate), subscribe(3, laterDate)]);
  await settings({ prepare: false, time: '08:15' });
  await settings({ enabled: false });
  assert.ok((await getPlan(dadScope)).next.notifications.every((item) => !item.active));
  await settings({ enabled: true });
  const restored = await getPlan(dadScope);
  assert.equal(restored.settings.prepare, false);
  assert.deepEqual(restored.next.notifications.map((item) => item.active), [true, false, true]);
  assert.equal(restored.next.notifications[2].scheduled, laterDate + ' 08:15');
  await settings({ prepare: true });

  const deliveries = [];
  const config = new ConfigService({
    auth: { wechatAppId: 'fixture-app', wechatAppSecret: 'fixture-secret' },
    WECHAT_VACCINATION_7D_TEMPLATE_ID: 'fixture-vaccination-7',
    WECHAT_VACCINATION_3D_TEMPLATE_ID: 'fixture-vaccination-3',
    WECHAT_VACCINATION_0D_TEMPLATE_ID: 'fixture-vaccination-0',
    WECHAT_VACCINATION_0D_DOSE_KEY: 'number4',
  });
  const auth = { sendSubscription: async (...args) => { deliveries.push(args); return 0; } };
  const service = new VaccinationService(prisma, config);
  const worker = new VaccinationNotifier(prisma, auth, config, service);
  const secondWorker = new VaccinationNotifier(prisma, auth, config, service);
  const firstWindow = reminderWindow(laterDate, 7).start;
  await Promise.all([worker.drain(firstWindow), secondWorker.drain(firstWindow)]);
  assert.equal(deliveries.length, 1);
  assert.equal(deliveries[0][1], 'fixture-vaccination-7');
  assert.equal(deliveries[0][2], 'pages/vaccinations/index?babyId=' + baby.id + '&id=' + created.id);
  await worker.drain(reminderWindow(laterDate, 3).start);
  assert.equal(deliveries.length, 2);
  assert.equal(deliveries[1][1], 'fixture-vaccination-3');
  assert.match(deliveries[1][3].thing3.value, /洗澡/);

  await worker.drain(reminderWindow(laterDate, 0).start);
  assert.equal(deliveries.length, 2);
  await worker.drain(reminderWindow(laterDate, 0, '08:15').start);
  assert.equal(deliveries.length, 3);
  assert.equal(deliveries[2][1], 'fixture-vaccination-0');
  assert.equal(deliveries[2][3].number4.value, '4');
  await okay(four + '/appointment', dateBody(targetDate));
  await blocked(four + '/subscribe', { ...dadScope, body: grant(0, targetDate) });
  await okay(four, { ...momScope, body: { administeredAt: '2025-04-06T02:00:00Z' } });
  const complete = await getPlan(webScope);
  assert.equal(complete.completed, 4);
  assert.equal(complete.next, null);
  assert.equal((await okay('/dashboard?babyId=' + baby.id, webScope)).vaccinationReminders.some((item) => item.id === created.id), false);
  await okay(four, { ...momScope, method: 'DELETE' });
  await okay(four + '/appointment', dateBody(null));
  await okay(three, { ...momScope, method: 'PATCH', body: { administeredAt: '2025-03-07T02:00:00Z' } });
  assert.equal((await getPlan()).next.date, '2025-03-28');

  const planPath = route + '/' + created.id;
  const keep = await okay(route, { ...momScope, body: { templateKey: 'hepb' } });
  const preset = (await okay(route, webScope)).find(plan => plan.id === keep.id);
  const editPath = route + '/' + keep.id + '/plan';
  const edit = { method: 'PATCH', body: { name: '宝宝的乙肝计划',
    appointments: [{ doseId: preset.doses[0].id, date: '2025-02-01' }] } };
  await blocked(editPath, { ...outsiderScope, ...edit });
  await okay(editPath, { ...momScope, ...edit });
  const updated = (await okay(route, webScope)).find(plan => plan.id === keep.id);
  assert.equal(updated.name, edit.body.name);
  assert.equal(updated.doses[0].appointment, '2025-02-01');
  assert.deepEqual(await okay(route + '/templates', webScope), templates);
  const resize = (name, originalDoseCount, doseCount) => ({ ...momScope, method: 'PATCH',
    body: { name, originalDoseCount, doseCount, appointments: [] } });
  await okay(editPath, resize(updated.name, 3, 2));
  assert.equal((await okay(route, webScope)).find(plan => plan.id === keep.id).doses.length, 2);
  await okay(editPath, resize(updated.name, 2, 3));
  assert.equal((await okay(route, webScope)).find(plan => plan.id === keep.id).doses[2].label, preset.doses[2].label);
  const beforeAppend = await getPlan();
  await blocked(planPath + '/plan', resize(beforeAppend.name, 4, 3));
  const append = resize(beforeAppend.name, 4, 5);
  append.body.addedAppointments = [{ date: '2027-04-02' }];
  await okay(planPath + '/plan', append);
  await blocked(planPath + '/plan', append);
  const appended = await getPlan();
  assert.equal(appended.completed, 3);
  assert.equal(appended.doses.length, 5);
  assert.equal(appended.doses[4].appointment, '2027-04-02');
  assert.equal(appended.next.doseId, beforeAppend.next.doseId);
  assert.deepEqual(appended.doses.slice(0, 4), beforeAppend.doses);
  await blocked(planPath + '/plan', { ...momScope, ...edit });
  await blocked(planPath + '/plan', { ...momScope, method: 'PATCH', body: { name: '不可编辑已接种针次',
    appointments: [{ doseId: initial.doses[0].id, date: null }] } });
  await blocked(planPath, { ...outsiderScope, method: 'DELETE' });
  assert.equal((await getPlan()).completed, 3);
  const subscriptions = { where: { doseId: { in: initial.doses.map(dose => dose.id) } } };
  assert.ok(await prisma.vaccinationSubscription.count(subscriptions));
  await okay(planPath, { ...webScope, method: 'DELETE' });
  assert.equal(await getPlan(), undefined);
  assert.equal(await prisma.vaccinationDose.count({ where: { planId: created.id } }), 0);
  assert.equal(await prisma.vaccinationPreference.count({ where: { planId: created.id } }), 0);
  assert.equal(await prisma.vaccinationSubscription.count(subscriptions), 0);
  const after = await okay('/records/daily?babyId=' + baby.id + '&date=2025-03-07', momScope);
  assert.deepEqual(after.vaccination, []);
  assert.ok((await okay(route, dadScope)).some(plan => plan.id === keep.id));
  await blocked(planPath, { ...momScope, method: 'DELETE' });

  const lateMonth = '2025-12-31';
  assert.equal(addDate(lateMonth, { unit: 'month', amount: 2 }), '2026-02-28');
  assert.equal(reminderWindow('2026-01-04', 7).start.toISOString(), '2025-12-28T01:00:00.000Z');
  console.log('PASS vaccination templates, Web and WeChat API parity, dose contention, backfill, timeline, rescheduling, reminder delivery, and completion');
};
