const assert = require('node:assert/strict');
const { FeedingService } = require('../dist/modules/feeding/feeding.service');
const { SupplementService } = require('../dist/modules/supplement/supplement.service');
const { ScheduledTasksService } = require('../dist/modules/scheduled-tasks/scheduled-tasks.service');

module.exports = async function testScheduledTasks({ prisma, okay, blocked, dad, mom, outsider, otherBaby }) {
  process.env.TZ = 'Asia/Shanghai';
  const route = '/scheduled-tasks';
  const baby = await okay('/babies', { token: dad.token, body: {
    name: '定时任务宝宝', gender: 'MALE', birthday: '2025-01-01', memberName: '爸爸', role: 'DAD',
  } });
  const admin = { token: dad.token, scope: baby.id };
  const owner = { token: mom.token, scope: baby.id };
  const viewer = { token: outsider.token, scope: baby.id };
  const other = { token: outsider.token, scope: otherBaby.id };
  const identities = await Promise.all([mom, outsider].map(async ({ accountId }, index) => {
    const creator = await prisma.user.create({ data: { name: index === 0 ? '妈妈' : '外公', role: index === 0 ? 'MOM' : 'GRANDPA_M' } });
    await prisma.babyMember.create({ data: { accountId, babyId: baby.id, creatorId: creator.id,
      name: creator.name, role: creator.role, status: 'APPROVED' } });
    return creator;
  }));
  const food = await prisma.food.create({ data: { babyId: baby.id, name: '南瓜泥' } });
  const config = await prisma.supplementConfig.create({ data: { babyId: baby.id, name: '维生素测试', defaultAmount: '1', defaultUnit: '滴' } });
  const foodData = { kind: 'COMPLEMENTARY_FOOD', time: '12:00', foodIds: [food.id], remark: '午餐' };
  const supplementData = { kind: 'SUPPLEMENT', time: '12:00', supplementConfigId: config.id, amount: '1', unit: '滴' };
  await blocked(route, { ...owner, body: { ...foodData, creatorId: identities[1].id } });
  await blocked(route, { ...other, body: foodData });
  await blocked(route, { ...owner, body: { ...foodData, time: '24:00' } });
  const feedingTask = await okay(route, { ...owner, body: foodData });
  const servingTask = await okay(route, { ...owner, body: supplementData });
  const feedPath = route + '/' + feedingTask.id;
  const dosePath = route + '/' + servingTask.id;
  assert.equal(feedingTask.creatorName, '妈妈');
  assert.equal(feedingTask.babyName, baby.name);
  assert.equal((await okay(route, viewer)).length, 2);
  assert.equal((await okay(feedPath, viewer)).canManage, false);
  assert.equal((await blocked(feedPath, { ...viewer, method: 'PATCH', body: foodData })).response.status, 403);
  await blocked(feedPath, other);
  await blocked(feedPath + '/runs', other);
  await okay(feedPath, { ...admin, method: 'PATCH', body: { ...foodData, time: '12:15' } });
  await okay(dosePath + '/status', { ...owner, method: 'PATCH', body: { active: false } });
  assert.equal((await okay(dosePath + '/runs', owner)).total, 0);
  assert.equal((await okay(dosePath, owner)).active, false);
  await okay(dosePath + '/status', { ...owner, method: 'PATCH', body: { active: true } });

  const feeding = new FeedingService(prisma);
  const supplements = new SupplementService(prisma);
  const worker = new ScheduledTasksService(prisma, feeding, supplements);
  const secondWorker = new ScheduledTasksService(prisma, feeding, supplements);
  const mockNow = new Date('2040-04-03T05:00:00Z');
  await prisma.scheduledTask.update({ where: { id: feedingTask.id }, data: { nextRunAt: '2040-04-01T04:15:00Z' } });
  await prisma.scheduledTask.update({ where: { id: servingTask.id }, data: { nextRunAt: '2040-04-03T04:00:00Z' } });
  await Promise.all([worker.runDue(mockNow), secondWorker.runDue(mockNow)]);
  await worker.runDue(mockNow);
  const feedingRuns = (await okay(feedPath + '/runs', viewer)).list;
  assert.deepEqual(feedingRuns.map((item) => [item.localDate, item.result]), [
    ['2040-04-03', 'SUCCEEDED'], ['2040-04-02', 'SKIPPED'], ['2040-04-01', 'SKIPPED'],
  ]);
  const [doseRun] = (await okay(dosePath + '/runs', owner)).list;
  assert.equal(feedingRuns[0].snapshot.creatorName, '妈妈');
  assert.equal(feedingRuns[0].snapshot.label, '南瓜泥');
  const feedingRecord = await okay('/feedings/' + feedingRuns[0].recordId, viewer);
  const doseRecord = await okay('/supplements/' + doseRun.recordId, owner);
  assert.equal(feedingRecord.creatorId, identities[0].id);
  assert.equal(doseRecord.creatorId, identities[0].id);
  assert.equal(feedingRecord.feedingTime, '2040-04-03T04:15:00.000Z');
  assert.equal(doseRecord.takeTime, '2040-04-03T04:00:00.000Z');
  assert.equal(doseRecord.amount, '1');
  assert.equal(doseRecord.unit, '滴');
  assert.equal(await prisma.feeding.count({ where: { babyId: baby.id } }), 1);
  assert.equal(await prisma.supplement.count({ where: { babyId: baby.id } }), 1);

  // Reaching the same occurrence again cannot create a second record, even if its cursor was reset.
  await prisma.scheduledTask.update({ where: { id: feedingTask.id }, data: { nextRunAt: '2040-04-03T04:45:00Z', time: '12:45' } });
  await worker.runDue(mockNow);
  assert.equal(await prisma.feeding.count({ where: { babyId: baby.id } }), 1);
  assert.equal((await okay(feedPath + '/runs?page=2&pageSize=1', viewer)).list[0].localDate, '2040-04-02');

  await prisma.food.update({ where: { id: food.id }, data: { isActive: false } });
  await prisma.babyMember.update({ where: { accountId_babyId: { accountId: mom.accountId, babyId: baby.id } }, data: { status: 'REMOVED' } });
  await worker.runDue(new Date('2040-04-04T05:00:00Z'));
  const [failed] = (await okay(dosePath + '/runs', admin)).list;
  assert.equal(failed.result, 'FAILED');
  assert.match(failed.reason, /身份已失效/);
  assert.equal((await okay(dosePath, admin)).active, false);
  await blocked(dosePath + '/status', { ...admin, method: 'PATCH', body: { active: true } });
  await blocked(dosePath, owner);

  const invalidFood = await prisma.food.create({ data: { babyId: baby.id, name: '即将停用的辅食' } });
  const invalidTask = await okay(route, { ...admin, body: { ...foodData, foodIds: [invalidFood.id] } });
  await prisma.scheduledTask.update({ where: { id: invalidTask.id }, data: { nextRunAt: '2040-04-05T04:00:00Z' } });
  await prisma.food.update({ where: { id: invalidFood.id }, data: { isActive: false } });
  await worker.runDue(new Date('2040-04-05T05:00:00Z'));
  const [invalidRun] = (await okay(route + '/' + invalidTask.id + '/runs', admin)).list;
  assert.equal(invalidRun.result, 'FAILED');
  assert.match(invalidRun.reason, /辅食不存在或已停用/);
  assert.equal(await prisma.feeding.count({ where: { babyId: baby.id } }), 1);
  console.log('PASS scheduled task API, baby isolation, creator attribution, catch-up, pause/resume, invalid configuration and concurrent execution');
};
