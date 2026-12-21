const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const { setTimeout: delay } = require('node:timers/promises');
const { createHash } = require('node:crypto');
const { PrismaClient } = require('@prisma/client');
const testVaccinations = require('./vaccination.integration.cjs');
const testScheduledTasks = require('./scheduled-tasks.integration.cjs');

const connection = process.env.TEST_DATABASE_URL;
if (!connection || !new URL(connection).searchParams.get('schema')?.startsWith('test_wechat_')) {
  throw new Error('Use a disposable PostgreSQL schema named test_wechat_*');
}
const prisma = new PrismaClient({ datasources: { db: { url: connection } } });
const port = Number(process.env.TEST_API_PORT ?? '55671');
const origin = 'http://127.0.0.1:' + port;
const server = spawn(process.execPath, ['--require', './test/wechat-fixture.cjs', './dist/main.js'], {
  env: { ...process.env, NODE_ENV: 'test', APP_PORT: String(port), API_PREFIX: 'api/v1',
    DATABASE_URL: connection, DATABASE_HOST: '127.0.0.1', DATABASE_NAME: 'postgres', DATABASE_USERNAME: 'test',
    DATABASE_PASSWORD: 'test', BABY_RECORD_COOKIE_SECURE: 'false', WECHAT_APP_ID: 'fixture-app', WECHAT_APP_SECRET: 'fixture-secret',
    WECHAT_VACCINATION_7D_TEMPLATE_ID: 'fixture-vaccination-7', WECHAT_VACCINATION_3D_TEMPLATE_ID: 'fixture-vaccination-3',
    WECHAT_VACCINATION_0D_TEMPLATE_ID: 'fixture-vaccination-0',
    WECHAT_EXPIRY_TEMPLATE_ID: 'fixture-expiry', WECHAT_EXPIRY_NAME_KEY: 'thing3', WECHAT_EXPIRY_TIME_KEY: 'time7', WECHAT_ENV_VERSION: 'trial' },
  stdio: ['ignore', 'pipe', 'pipe'],
});
let serverLog = '';
server.stdout.on('data', (bytes) => { serverLog += bytes; });
server.stderr.on('data', (bytes) => { serverLog += bytes; });
const hash = (value) => createHash('sha256').update(value).digest('hex');

async function send(path, { body, token, cookie, scope, method = body === undefined ? 'GET' : 'POST' } = {}) {
  const response = await fetch(origin + '/api/v1' + path, {
    method,
    body: body instanceof FormData ? body : body === undefined ? undefined : JSON.stringify(body),
    headers: {
      ...(body !== undefined && !(body instanceof FormData) && { 'Content-Type': 'application/json' }),
      ...(token && { Authorization: 'Bearer ' + token }), ...(cookie && { Cookie: cookie }),
      ...(scope && { 'X-Baby-Id': String(scope) }),
    },
  });
  const parsed = response.headers.get('content-type')?.startsWith('image/') ? Buffer.from(await response.arrayBuffer()) : await response.json();
  return { response, parsed, data: parsed.data, code: parsed.code, cookie: response.headers.getSetCookie()[0]?.split(';')[0] };
}

async function okay(path, options) {
  const result = await send(path, options);
  assert.equal(result.code, 0, path + ' ' + JSON.stringify(result.parsed));
  return result.data;
}

async function blocked(path, options) {
  const result = await send(path, options);
  assert.notEqual(result.code, 0, path + ' should be inaccessible');
  assert.equal(result.data, null);
  return result;
}

async function main() {
  for (let attempt = 0; ; attempt++) {
    try { await fetch(origin + '/api/v1/auth/status'); break; }
    catch (error) {
      if (attempt === 60 || server.exitCode !== null) throw error;
      await delay(100);
    }
  }
  const legacy = await prisma.baby.findMany({ where: { name: { startsWith: 'Legacy' } }, orderBy: { name: 'asc' } });
  assert.equal(legacy.length, 2);
  assert.match(legacy[0].id, /^[a-f0-9]{16}$/);
  assert.match(legacy[1].id, /^[a-f0-9]{16}$/);
  const history = await prisma.feeding.findMany({
    where: { babyId: { in: legacy.map((item) => item.id) } },
    include: { creator: true, foods: { include: { food: true } } }, orderBy: { id: 'asc' },
  });
  assert.equal(history.length, 2);
  for (const feeding of history) {
    assert.equal(feeding.creator.name, '历史记录人');
    assert.equal(feeding.foods[0].food.name, '历史辅食');
    assert.equal(feeding.foods[0].food.babyId, feeding.babyId);
  }
  const alphaFeeding = history.find((feeding) => feeding.babyId === legacy[0].id);
  assert.equal(await prisma.foodAllergyRecord.count({ where: { babyId: legacy[0].id, foodId: alphaFeeding.foods[0].foodId } }), 1);
  assert.equal(await prisma.supplementConfig.count({ where: { babyId: legacy[0].id, name: '历史补剂' } }), 1);
  assert.equal(await prisma.exerciseConfig.count({ where: { babyId: legacy[1].id, name: '历史运动' } }), 1);

  const [dad, mom, outsider] = await Promise.all(['dad', 'mom', 'outsider'].map((role) =>
    okay('/auth/wechat', { body: { code: 'fixture-' + role } })));
  const dadAuth = { token: dad.token };
  const momAuth = { token: mom.token };
  const otherAuth = { token: outsider.token };
  assert.deepEqual(await okay('/babies', dadAuth), []);
  assert.equal((await send('/babies', { cookie: 'baby_record_session=obsolete' })).response.status, 401);

  const enrollment = { gender: 'MALE', birthday: '2025-01-01', memberName: '家长', role: 'DAD' };
  const baby = await okay('/babies', { ...dadAuth, body: { ...enrollment, name: '宝宝甲' } });
  const otherBaby = await okay('/babies', { ...otherAuth, body: { ...enrollment, name: '宝宝乙' } });
  assert.match(baby.id, /^[a-f0-9]{16}$/);
  assert.match(otherBaby.id, /^[a-f0-9]{16}$/);
  assert.equal((await okay('/babies', dadAuth))[0].membership.isAdmin, true);
  assert.equal((await okay('/babies', otherAuth)).length, 1);
  await blocked('/babies/' + baby.id, otherAuth);

  const itemScope = { ...dadAuth, scope: baby.id };
  const otherScope = { ...otherAuth, scope: otherBaby.id };
  const opened = { name: '奶粉', openedAt: '2024-01-31T08:30:00+08:00', shelfLife: 1, unit: 'month' };
  const grant = { templateId: 'fixture-expiry' };
  assert.deepEqual(await okay('/opened-items', itemScope), { items: [], templateId: grant.templateId });
  await blocked('/opened-items', { ...itemScope, body: { ...opened, shelfLife: 0 } });
  await blocked('/opened-items', { ...itemScope, body: { ...opened, openedAt: '2050-01-01T00:00:00Z' } });
  const item = await okay('/opened-items', { ...itemScope, body: opened });
  const itemPath = '/opened-items/' + item.id;
  assert.equal(item.expiresAt, '2024-02-29T00:30:00.000Z');
  assert.equal((await okay('/dashboard?babyId=' + baby.id, dadAuth)).expiredItemCount, 1);
  await blocked(itemPath, { ...otherScope, method: 'PATCH', body: opened });
  await blocked(itemPath, { ...otherScope, method: 'DELETE' });
  await blocked(itemPath + '/subscribe', { ...otherScope, body: grant });
  await blocked(itemPath + '/subscribe', { ...itemScope, body: { templateId: 'unknown' } });
  await Promise.all([1, 2].map(() => okay(itemPath + '/subscribe', { ...itemScope, body: grant })));
  const subscription = { itemId_accountId: { itemId: item.id, accountId: dad.accountId } };
  async function waitStatus(where, status, timeout = 5000) {
    const until = Date.now() + timeout;
    while (Date.now() < until) {
      if ((await prisma.expirySubscription.findUnique({ where }))?.status === status) return;
      await delay(100);
    }
    assert.equal((await prisma.expirySubscription.findUnique({ where }))?.status, status);
  }
  await waitStatus(subscription, 'SENT');
  await okay(itemPath + '/subscribe', { ...itemScope, body: grant });
  assert.equal((await prisma.expirySubscription.findUnique({ where: subscription })).attempts, 1);
  // An edited future deadline needs a fresh grant after the previous reminder was sent.
  const future = { name: '核桃油', openedAt: new Date().toISOString(), shelfLife: 1, unit: 'day' };
  await okay(itemPath, { ...itemScope, method: 'PATCH', body: future });
  assert.equal((await okay('/opened-items', itemScope)).items[0].notification, 'NONE');
  assert.equal((await okay('/dashboard?babyId=' + baby.id, dadAuth)).expiredItemCount, 0);
  await okay(itemPath + '/subscribe', { ...itemScope, body: grant });
  assert.equal((await prisma.expirySubscription.findUnique({ where: subscription })).status, 'PENDING');
  // Move the deadline past while already subscribed. Delivery must happen on the timer without another client request.
  await okay(itemPath, { ...itemScope, method: 'PATCH', body: { ...opened, name: '核桃油', unit: 'hour' } });
  await waitStatus(subscription, 'SENT', 70000);
  assert.equal((await okay('/opened-items', itemScope)).items[0].notification, 'SENT');
  await okay(itemPath, { ...itemScope, method: 'DELETE' });
  assert.equal(await prisma.expirySubscription.count({ where: { itemId: item.id } }), 0);

  const planned = await okay('/opened-items', { ...itemScope, body: future });
  const plannedPath = '/opened-items/' + planned.id;
  const plannedSubscription = { itemId_accountId: { itemId: planned.id, accountId: dad.accountId } };
  const tomorrow = new Date(planned.expiresAt);
  const reminder = (hours) => new Date(+tomorrow - hours * 3600000).toISOString();
  await blocked(plannedPath + '/subscribe', { ...itemScope, body: { ...grant, remindAt: reminder(-1) } });
  await blocked(plannedPath + '/subscribe', { ...itemScope, body: { ...grant, remindAt: reminder(25) } });
  await okay(plannedPath + '/subscribe', { ...itemScope, body: { ...grant, remindAt: reminder(3) } });
  await blocked(plannedPath + '/subscribe', { ...otherScope, method: 'PATCH', body: { remindAt: reminder(2) } });
  await okay(plannedPath + '/subscribe', { ...itemScope, method: 'PATCH', body: { remindAt: reminder(2) } });
  assert.equal((await okay('/opened-items', itemScope)).items[0].remindAt, reminder(2));
  const { ExpiryNotifier } = require('../dist/modules/opened-items/expiry-notifier');
  const values = { 'auth.wechatAppId': 'fixture-app', 'auth.wechatAppSecret': 'fixture-secret',
    WECHAT_EXPIRY_TEMPLATE_ID: grant.templateId };
  const deliveries = [];
  const worker = new ExpiryNotifier(prisma, { get: (key) => values[key] }, {
    sendSubscription: async (...args) => { deliveries.push(args); return 0; },
  });
  await worker.drain();
  assert.deepEqual(deliveries, []);
  await prisma.expirySubscription.update({ where: plannedSubscription, data: { remindAt: new Date(0) } });
  await worker.drain();
  assert.equal(deliveries.length, 1);
  assert.equal(deliveries[0][2], 'pages/opened-items/index?babyId=' + baby.id + '&filter=all');
  assert.equal((await prisma.expirySubscription.findUnique({ where: plannedSubscription })).status, 'SENT');
  await worker.drain();
  assert.equal(deliveries.length, 1);
  const updated = await okay(plannedPath, { ...itemScope, method: 'PATCH', body: { ...future, shelfLife: 2 } });
  await okay(plannedPath + '/subscribe', { ...itemScope, body: { ...grant, remindAt: updated.expiresAt } });
  await okay(plannedPath, { ...itemScope, method: 'PATCH', body: { ...future, shelfLife: 3 } });
  assert.equal((await okay('/opened-items', itemScope)).items[0].notification, 'NONE');
  await okay(plannedPath, { ...itemScope, method: 'DELETE' });

  for (const [name, expected] of [['限流测试', 'RETRYING'], ['授权失效测试', 'FAILED'], ['响应丢失测试', 'UNKNOWN']]) {
    const failureItem = await okay('/opened-items', { ...itemScope, body: { ...opened, name } });
    const path = '/opened-items/' + failureItem.id;
    const where = { itemId_accountId: { itemId: failureItem.id, accountId: dad.accountId } };
    await okay(path + '/subscribe', { ...itemScope, body: grant });
    for (let attempt = 0; attempt < 50; attempt++) {
      if ((await prisma.expirySubscription.findUnique({ where }))?.attempts === 1) break;
      await delay(100);
    }
    assert.equal((await okay('/opened-items', itemScope)).items[0].notification, expected);
    const { ExpiryNotifier } = require('../dist/modules/opened-items/expiry-notifier');
    const values = { 'auth.wechatAppId': 'fixture-app', 'auth.wechatAppSecret': 'fixture-secret',
      WECHAT_EXPIRY_TEMPLATE_ID: grant.templateId };
    let sends = 0;
    const worker = () => new ExpiryNotifier(prisma, { get: (key) => values[key] }, {
      sendSubscription: async () => { sends++; return 0; },
    });
    await worker().drain();
    assert.equal(sends, 0);
    if (expected === 'RETRYING') {
      const sub = await prisma.expirySubscription.findUnique({ where });
      assert.ok(sub.retryAt > new Date());
      // Advance the retry deadline in this isolated schema and wake two workers.
      await prisma.expirySubscription.update({ where, data: { retryAt: new Date(0) } });
      await Promise.all([worker().drain(), worker().drain()]);
      assert.equal(sends, 1);
    } else {
      await okay(path + '/subscribe', { ...itemScope, body: grant });
    }
    await waitStatus(where, 'SENT');
    await okay(path, { ...itemScope, method: 'DELETE' });
  }

  const [startResult, createResult] = await Promise.all([
    send('/sleeps/start', { ...dadAuth, body: { babyId: baby.id } }),
    send('/sleeps', { ...dadAuth, body: { babyId: baby.id, startTime: new Date().toISOString() } }),
  ]);
  assert.equal([startResult, createResult].filter((result) => result.code === 0).length, 1);
  const activeSleep = startResult.code === 0 ? startResult.data : createResult.data;
  const firstDay = '2026-01-10';
  const secondDay = '2026-01-11';
  await okay('/sleeps', { ...dadAuth, body: {
    babyId: baby.id, startTime: firstDay + 'T22:00:00+08:00', endTime: secondDay + 'T06:00:00+08:00',
  } });
  const ongoingDay = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Shanghai' }).format(new Date(activeSleep.startTime));
  const ongoingHistory = await okay('/records/daily?babyId=' + baby.id + '&date=' + ongoingDay, dadAuth);
  assert.equal(ongoingHistory.sleep.find((item) => item.id === activeSleep.id)?.ongoing, true);
  const range = '&range=custom&startDate=' + firstDay + '&endDate=' + secondDay;
  assert.deepEqual((await okay('/charts/sleep?babyId=' + baby.id + range, dadAuth)).series[0].data, [120, 360]);
  const lastDayOnly = '&range=custom&startDate=' + secondDay + '&endDate=' + secondDay;
  assert.equal((await okay('/statistics/sleep?babyId=' + baby.id + lastDayOnly, dadAuth)).totalMinutes, 360);

  await okay('/growths', { ...dadAuth, body: { babyId: baby.id, height: 72, measureTime: firstDay + 'T12:00:00+08:00' } });
  await okay('/growths', { ...dadAuth, body: { babyId: baby.id, weight: 8, measureTime: secondDay + 'T12:00:00+08:00' } });
  const summary = await okay('/dashboard?babyId=' + baby.id, dadAuth);
  assert.equal(summary.latestGrowth.height, 72);
  assert.equal(summary.latestGrowth.weight, 8);
  const latestPath = '/growths/latest?babyId=' + baby.id;
  assert.equal((await okay(latestPath + '&metric=height', dadAuth)).height, 72);
  assert.equal((await okay(latestPath + '&metric=weight', dadAuth)).weight, 8);
  assert.equal((await okay(latestPath, dadAuth)).height, null);
  const growthHistory = await okay('/records/range?babyId=' + baby.id + range.replace('&range=custom', ''), dadAuth);
  assert.deepEqual(growthHistory.growth.map(({ height, weight }) => [height, weight]), [[null, 8], [72, null]]);
  const measurement = await okay('/growths', { ...dadAuth, body: { babyId: baby.id, height: 74, weight: 9, measureTime: new Date().toISOString() } });
  const editPath = '/growths/' + measurement.id;
  const edits = await Promise.all(['height', 'weight'].map((field) =>
    send(editPath, { ...dadAuth, method: 'PATCH', body: { [field]: null } })));
  assert.equal(edits.filter((edit) => edit.code === 0).length, 1);
  const edited = await okay(editPath, dadAuth);
  assert.equal([edited.height, edited.weight].filter((value) => value !== null).length, 1);
  await blocked('/dashboard?babyId=' + baby.id, otherAuth);
  await blocked('/statistics/overview?babyId=' + baby.id, otherAuth);
  await blocked('/foods', { ...otherAuth, scope: baby.id });
  await blocked('/family/' + baby.id + '/members', otherAuth);
  const record = await okay('/feedings', {
    ...dadAuth, body: { babyId: baby.id, creatorId: 9999, feedingType: 'FORMULA', feedingTime: '2026-11-20T01:00:00Z', amountMl: 120 },
  });
  assert.equal(record.creatorId, (await okay('/babies', dadAuth))[0].membership.creatorId);
  await blocked('/feedings/' + record.id, otherAuth);
  await blocked('/feedings/' + record.id, { ...otherAuth, method: 'PATCH', body: { babyId: otherBaby.id, amountMl: 3 } });
  await blocked('/feedings/' + record.id, { ...otherAuth, method: 'DELETE' });
  await blocked('/feedings', dadAuth);
  const scopedFoods = await okay('/foods', { ...otherAuth, scope: otherBaby.id });
  await blocked('/foods/' + scopedFoods[0].id, { ...dadAuth, scope: baby.id, method: 'PATCH', body: { name: '越权' } });
  await blocked('/feedings', { ...dadAuth, body: {
    babyId: baby.id, feedingType: 'COMPLEMENTARY_FOOD', foodIds: [scopedFoods[0].id], feedingTime: '2026-11-20T01:00:00Z',
  } });
  await blocked('/users', dadAuth);

  const profileImage = new FormData();
  profileImage.append('file', new Blob([Buffer.from('89504e470d0a1a0a', 'hex'), Buffer.alloc(230_000)], { type: 'image/png' }), 'test.png');
  const avatar = await okay('/babies/' + baby.id + '/avatar', { ...dadAuth, body: profileImage });
  assert.match(avatar.avatar, /^babies\/[a-f0-9]{16}\/avatar/);
  await blocked('/' + avatar.avatar, otherAuth);
  assert.equal((await send('/' + avatar.avatar, dadAuth)).response.headers.get('Cache-Control'), 'private, no-store');

  const application = { babyId: baby.id, memberName: '妈妈', role: 'MOM' };
  await Promise.all([okay('/family/applications', { ...momAuth, body: application }), okay('/family/applications', { ...momAuth, body: application })]);
  assert.equal((await okay('/family/applications', momAuth)).length, 1);
  await blocked('/feedings/' + record.id, momAuth);
  const memberPath = '/family/' + baby.id + '/members/' + mom.accountId;
  await okay(memberPath, { ...dadAuth, method: 'PATCH', body: { status: 'APPROVED' } });
  assert.equal((await okay('/babies', momAuth))[0].membership.role, 'MOM');
  await okay('/feedings/' + record.id, { ...momAuth, method: 'PATCH', body: { amountMl: 130 } });
  await blocked('/babies/' + baby.id, { ...momAuth, method: 'PATCH', body: { name: '非管理员' } });

  await okay('/family/applications', { ...momAuth, body: { ...application, babyId: otherBaby.id, role: 'GRANDMA_P' } });
  await okay('/family/' + otherBaby.id + '/members/' + mom.accountId, { ...otherAuth, method: 'PATCH', body: { status: 'APPROVED' } });
  const identities = await okay('/babies', momAuth);
  assert.deepEqual(identities.map((item) => item.membership.role), ['MOM', 'GRANDMA_P']);
  const sharedItem = await okay('/opened-items', { ...itemScope, body: future });
  await okay('/opened-items/' + sharedItem.id + '/subscribe', { ...momAuth, scope: baby.id, body: grant });
  assert.equal((await okay('/opened-items', itemScope)).items[0].notification, 'NONE');
  await okay(memberPath, { ...dadAuth, method: 'DELETE' });
  await blocked('/feedings/' + record.id, momAuth);
  assert.equal(await prisma.expirySubscription.count({ where: { itemId: sharedItem.id } }), 0);
  await blocked('/' + avatar.avatar, momAuth);
  await blocked('/foods', { ...momAuth, scope: baby.id });
  await okay('/family/applications', { ...otherAuth, body: { ...application, role: 'DAD' } });
  await okay('/family/' + baby.id + '/members/' + outsider.accountId, { ...dadAuth, method: 'PATCH', body: { status: 'REJECTED' } });
  assert.equal((await okay('/family/applications', otherAuth))[0].status, 'REJECTED');
  await blocked('/babies/' + baby.id, otherAuth);
  await okay('/family/applications', { ...otherAuth, body: { ...application, role: 'DAD' } });
  assert.equal((await okay('/family/applications', otherAuth))[0].status, 'PENDING');
  await okay('/family/applications', { ...momAuth, body: application });
  assert.equal((await okay('/family/applications', momAuth))[0].status, 'PENDING');

  const code = '0123456789abcdef0123456789abcdef';
  await prisma.babyClaim.create({ data: { babyId: legacy[0].id, codeHash: hash(code), expiresAt: new Date(Date.now() + 60000) } });
  const claim = { ...application, babyId: legacy[0].id, code };
  const claimResults = await Promise.all([send('/family/claim', { ...dadAuth, body: claim }), send('/family/claim', { ...otherAuth, body: claim })]);
  assert.equal(claimResults.filter((result) => result.code === 0).length, 1);
  assert.equal(await prisma.babyMember.count({ where: { babyId: legacy[0].id, isAdmin: true } }), 1);
  await blocked('/family/claim', { ...momAuth, body: claim });
  await prisma.babyClaim.create({ data: { babyId: legacy[1].id, codeHash: hash(code), expiresAt: new Date(Date.now() - 1000) } });
  await blocked('/family/claim', { ...momAuth, body: { ...claim, babyId: legacy[1].id } });

  const challenge = await send('/auth/web/start', { method: 'POST' });
  assert.ok(challenge.cookie);
  const scene = { scene: challenge.data.scene };
  assert.equal((await okay('/auth/web/inspect', { ...momAuth, body: scene })).verificationCode, challenge.data.verificationCode);
  await okay('/auth/web/confirm', { ...momAuth, body: scene });
  assert.equal((await okay('/auth/web/exchange', { body: scene })).status, 'EXPIRED');
  const exchange = await send('/auth/web/exchange', { body: scene, cookie: challenge.cookie });
  assert.equal(exchange.data.status, 'APPROVED');
  assert.equal((await okay('/babies', { cookie: exchange.cookie }))[0].id, otherBaby.id);
  assert.equal((await okay('/auth/web/exchange', { body: scene, cookie: challenge.cookie })).status, 'EXPIRED');
  const pending = await send('/auth/web/start', { method: 'POST' });
  const pendingScene = { scene: pending.data.scene };
  await okay('/auth/web/cancel', { body: pendingScene, cookie: pending.cookie });
  await blocked('/auth/web/confirm', { ...momAuth, body: pendingScene });
  await testScheduledTasks({ prisma, okay, blocked, dad, mom, outsider, otherBaby });
  await testVaccinations({ prisma, send, okay, blocked, dad, mom, outsider, otherBaby });
  await okay('/auth/logout', { ...momAuth, method: 'POST' });
  assert.equal((await send('/babies', momAuth)).response.status, 401);
  console.log('PASS expiry scheduling, duplicate grants, retries, uncertain delivery, migration, three accounts, isolated data, creator attribution, approval/rejection/removal, protected avatar, claim contention, Web login and login replay');
}

main().catch((error) => {
  console.error(error);
  console.error(serverLog);
  process.exitCode = 1;
}).finally(async () => {
  server.kill();
  await prisma.$disconnect();
});
