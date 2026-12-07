const assert = require('node:assert/strict');
const { existsSync, readFileSync } = require('node:fs');
const { dirname, join } = require('node:path');
const { test } = require('node:test');

const root = join(__dirname, '../dist');
const requests = [];
const navigation = [];
const storage = new Map();
global.wx = {
  getStorageSync: (key) => storage.get(key),
  setStorageSync: (key, value) => storage.set(key, value),
  removeStorageSync: (key) => storage.delete(key),
  reLaunch: ({ url }) => navigation.push(url),
  login: ({ success }) => success({ code: 'wx-code' }),
  request: (options) => requests.push(options),
};
const { api, babyContext, login, selectBaby } = require('../dist/lib/api.js');
const { avatarCover, avatarCropSource, prepareAvatar } = require('../dist/lib/avatar.js');
const respond = (request, data, code = 0) => request.success({ statusCode: 200, data: { code, data } });

function templateWithIncludes(file) {
  return readFileSync(file, 'utf8').replace(/<include src="([^"]+)"\s*\/>/g, (_, include) =>
    templateWithIncludes(join(dirname(file), include)));
}

test('the native package registers all declared pages and their template events', () => {
  const manifest = require('../dist/app.json');
  assert.equal(manifest.lazyCodeLoading, 'requiredComponents');
  assert.deepEqual(manifest.tabBar.list.map((item) => item.text), ['首页', '记录', '统计', '我的']);
  for (const tab of manifest.tabBar.list) {
    assert.ok(existsSync(join(root, tab.iconPath)));
    assert.ok(existsSync(join(root, tab.selectedIconPath)));
  }
  for (const page of manifest.pages) {
    let registration;
    global.Page = (value) => { registration = value; };
    require(join(root, page + '.js'));
    assert.ok(registration, page);
    assert.ok(existsSync(join(root, page + '.json')), page);
    const template = templateWithIncludes(join(root, page + '.wxml'));
    for (const event of template.matchAll(/\b(?:bind|catch)(?::)?[\w-]+="([\w]+)"/g)) {
      assert.equal(typeof registration[event[1]], 'function', page + ' ' + event[1]);
    }
  }
});

test('login stores the bearer session and switching babies discards earlier responses', async () => {
  assert.equal(await babyContext(), null);
  assert.equal(navigation.pop(), '/pages/login/index');
  const signedIn = login();
  await Promise.resolve();
  assert.equal(requests[0].url.endsWith('/auth/wechat'), true);
  assert.deepEqual(requests[0].data, { code: 'wx-code' });
  respond(requests.shift(), { token: 'fixture-session' });
  await signedIn;

  const load = babyContext(false);
  const membership = { id: 1, name: '示例' };
  assert.equal(requests[0].header.Authorization, 'Bearer fixture-session');
  respond(requests.shift(), [membership]);
  assert.equal((await load).baby.id, 1);

  const previous = api('/foods');
  assert.equal(requests[0].header['X-Baby-Id'], '1');
  selectBaby(2);
  const rejected = assert.rejects(previous, /页面已切换/);
  respond(requests.shift(), [{ name: '原宝宝的配置' }]);
  await rejected;
  const current = api('/foods');
  assert.equal(requests[0].header['X-Baby-Id'], '2');
  respond(requests.shift(), [{ name: '新宝宝的配置' }]);
  assert.deepEqual(await current, [{ name: '新宝宝的配置' }]);

  const reload = babyContext(false);
  respond(requests.shift(), [{ id: 1, name: '示例' }, { id: 2, name: '二号' }]);
  assert.equal((await reload).baby.id, 2);
  const afterReload = api('/foods');
  assert.equal(requests[0].header['X-Baby-Id'], '2');
  respond(requests.shift(), []);
  assert.deepEqual(await afterReload, []);
});

test('missing backend routes are reported in Chinese', async () => {
  const pending = api('/babies/1', 'DELETE');
  const request = requests.shift();
  request.success({
    statusCode: 200,
    data: { code: 40004, message: 'Cannot DELETE /api/v1/babies/1' },
  });
  await assert.rejects(pending, /删除功能暂不可用/);
});

test('avatar cropping maps the visible viewport back to source pixels', () => {
  const viewport = 200;
  assert.deepEqual(avatarCover(1000, 1000, viewport), {
    displayWidth: 200,
    displayHeight: 200,
    left: 0,
    top: 0,
    maxOffsetX: 0,
    maxOffsetY: 0,
  });
  assert.deepEqual(
    avatarCropSource(1000, 1000, { viewport, offsetX: 0, offsetY: 0, scale: 1 }),
    { x: 0, y: 0, size: 1000 },
  );

  const landscape = { viewport, offsetX: 0, offsetY: 0, scale: 1 };
  assert.deepEqual(avatarCropSource(2000, 1000, landscape), { x: 500, y: 0, size: 1000 });
  assert.deepEqual(
    avatarCropSource(2000, 1000, { ...landscape, offsetX: 100 }),
    { x: 0, y: 0, size: 1000 },
  );

  const zoomed = { viewport, offsetX: 0, offsetY: 0, scale: 2 };
  assert.deepEqual(
    avatarCropSource(1000, 1000, zoomed),
    { x: 250, y: 250, size: 500 },
  );
});

test('avatar preparation exports the dragged and zoomed crop or reports failure', async (t) => {
  const originalWx = global.wx;
  t.after(() => { global.wx = originalWx; });
  const crop = { viewport: 200, offsetX: 100, offsetY: -50, scale: 2 };
  const original = 'original.jpg';
  const cropped = 'cropped.jpg';
  global.wx = {
    getImageInfo: ({ success }) => success({ path: original, width: 2000, height: 1000 }),
    createCanvasContext: () => ({
      drawImage: (...args) => assert.deepEqual(args, [original, 500, 375, 500, 500, 0, 0, 512, 512]),
      draw: (_reserve, callback) => callback(),
    }),
    canvasToTempFilePath: ({ success }) => success({ tempFilePath: cropped }),
  };
  assert.equal(await prepareAvatar(original, crop), cropped);

  global.wx.canvasToTempFilePath = ({ fail }) => fail({ errMsg: 'export failed' });
  await assert.rejects(prepareAvatar(original, crop), /头像裁剪失败/);

  global.wx.canvasToTempFilePath = ({ success }) => success({ tempFilePath: '' });
  await assert.rejects(prepareAvatar(original, crop), /头像裁剪失败/);
});

test('the profile keeps the card during photo selection and can save or cancel repeatedly', async (t) => {
  const profilePath = require.resolve('../dist/pages/profile/index.js');
  delete require.cache[profilePath];
  let profile;
  let picker;
  let uploads = 0;
  const originalPage = global.Page;
  global.Page = (definition) => { profile = definition; };
  t.after(() => { global.Page = originalPage; });
  require(profilePath);
  const baby = { id: 'avatar-sample', membership: { isAdmin: true } };
  selectBaby(baby.id);
  Object.assign(profile.data, { baby, avatar: 'existing.jpg' });
  profile.setData = (patch) => Object.assign(profile.data, patch);
  t.mock.method(profile, 'refresh', async () => assert.fail('opening the picker must not reload the profile'));
  const originalWx = global.wx;
  t.after(() => { global.wx = originalWx; });
  global.wx = {
    ...originalWx,
    chooseMedia: (options) => { picker = options; },
    getWindowInfo: () => ({ windowWidth: 390 }),
    setTabBarStyle: () => {},
    getImageInfo: ({ success }) => success({ path: 'picked.jpg', width: 800, height: 600 }),
    createCanvasContext: () => ({ drawImage: () => {}, draw: (_reserve, done) => done() }),
    canvasToTempFilePath: ({ success }) => success({ tempFilePath: 'cropped.jpg' }),
    uploadFile: ({ filePath, success }) => {
      uploads++;
      assert.equal(filePath, 'cropped.jpg');
      success({ data: JSON.stringify({ code: 0 }) });
    },
    showToast: () => {},
  };
  profile.chooseAvatar();
  profile.onHide();
  profile.onShow();
  assert.equal(profile.data.baby, baby);
  assert.equal(profile.data.avatar, 'existing.jpg');
  picker.fail({ errMsg: 'chooseMedia:fail cancel' });
  profile.chooseAvatar();
  profile.onHide();
  picker.fail({ errMsg: 'chooseMedia:fail cancel' });
  profile.onShow();
  assert.equal(profile.data.baby, baby);
  profile.chooseAvatar();
  profile.onHide();
  await picker.success({ tempFiles: [{ tempFilePath: 'picked.jpg' }] });
  profile.onShow();
  assert.equal(profile.data.avatarEditor.open, true);
  await profile.confirmAvatarEdit();
  assert.equal(profile.data.avatar, 'cropped.jpg');
  assert.equal(profile.data.avatarUploading, false);
  assert.equal(profile.data.avatarEditor.open, false);
  assert.equal(uploads, 1);

  for (const fail of [false, true]) {
    selectBaby(baby.id);
    Object.assign(profile.data, { baby, avatar: 'existing.jpg' });
    profile.chooseAvatar();
    await picker.success({ tempFiles: [{ tempFilePath: 'picked.jpg' }] });
    let finishUpload;
    const started = new Promise((resolve) => {
      global.wx.uploadFile = ({ success, fail: reject }) => {
        finishUpload = () => fail ? reject({ errMsg: 'upload failed' }) : success({ data: '{"code":0}' });
        resolve();
      };
    });
    const saving = profile.confirmAvatarEdit();
    await started;
    profile.onHide();
    selectBaby('second-baby');
    profile.refresh.mock.mockImplementation(async () => {
      profile.setData({ baby: { ...baby, id: 'second-baby' }, avatar: 'second.jpg' });
    });
    profile.onShow();
    assert.equal(profile.data.avatarEditor.open, false);
    const generation = profile.active;
    finishUpload();
    await saving;
    assert.equal(profile.active, generation);
    assert.equal(profile.data.avatar, 'second.jpg');
    assert.equal(profile.data.avatarUploading, false);
    assert.equal(profile.data.avatarEditor.open, false);
  }
});

test('new growth forms save only the entered measurement once, and history retains editable values', async (t) => {
  let definition;
  const original = global.Component;
  global.Component = (value) => { definition = value; };
  t.after(() => { global.Component = original; });
  require('../dist/components/record-form/index.js');
  const methods = definition.methods;
  const babyId = 'growth-sample';
  const lib = require('../dist/lib/api.js');
  selectBaby(babyId);
  t.mock.method(lib, 'babyContext', async () => ({ baby: { id: babyId } }));
  t.mock.method(lib, 'report', () => {});
  const originalWx = global.wx;
  global.wx = { ...originalWx, showToast: () => {} };
  t.after(() => { global.wx = originalWx; });
  const writes = [];
  t.mock.method(lib, 'api', async (path, method, payload) => {
    if (path === '/growths/1' && !method) return { babyId, height: 71, weight: 8, measureTime: '2026-01-10T00:00:00Z' };
    assert.ok(['PATCH', 'POST'].includes(method), 'unexpected request ' + path);
    writes.push({ path, payload });
  });
  function mount(entry, recordId = 0, embedded = false) {
    return { ...methods, data: { ...structuredClone(definition.data), entry, recordId, embedded },
      setData(patch) { Object.assign(this.data, patch); }, triggerEvent() {} };
  }
  for (const [metric, value] of [['height', '72'], ['weight', '8.2']]) {
    const form = mount(metric, 0, true);
    await form.initialize();
    assert.equal(form.data.ready, true);
    const before = writes.length;
    await form.submit();
    assert.equal(writes.length, before);
    form.field({ currentTarget: { dataset: { key: metric } }, detail: { value } });
    await form.submit();
    await form.submit();
    assert.equal(writes.length, before + 1);
    const payload = writes.at(-1).payload;
    assert.equal(payload[metric], Number(value));
    assert.equal(payload[metric === 'height' ? 'weight' : 'height'], undefined);
  }
  const edit = mount('growth', 1);
  await edit.initialize();
  assert.equal(edit.data.height, '71');
  assert.equal(edit.data.weight, '8');
  const other = mount('other');
  await other.initialize();
  assert.equal(other.data.kind, 'activity');
  assert.equal(other.data.other[other.data.otherIndex].event, '其他');
});

test('exercise forms save the measurement and remark without overwriting old descriptions', async (t) => {
  let definition;
  const path = require.resolve('../dist/components/record-form/index.js');
  const originalComponent = global.Component;
  const originalWx = global.wx;
  global.Component = (value) => { definition = value; };
  global.wx = { ...originalWx, showToast() {} };
  t.after(() => { global.Component = originalComponent; global.wx = originalWx; });
  delete require.cache[path];
  require(path);

  const babyId = 'exercise-sample';
  selectBaby(babyId);
  const lib = require('../dist/lib/api.js');
  const fixture = { babyId, eventType: '运动', eventTime: '2026-01-10T00:00:00.000Z',
    exerciseTypes: ['抬头'], amount: '4', unit: '秒', description: '旧描述', remark: '旧备注' };
  const writes = [];
  t.mock.method(lib, 'babyContext', async () => ({ baby: { id: babyId } }));
  t.mock.method(lib, 'api', async (url, method, data) => {
    if (url === '/exercise-configs') return [{ id: 1, name: '抬头', defaultAmount: '3', defaultUnit: '秒' }];
    if (url === '/activities/5' && !method) return fixture;
    writes.push({ url, method, data });
  });
  const mount = (entry, recordId = 0) => ({
    ...definition.methods,
    data: { ...structuredClone(definition.data), entry, recordId, embedded: true },
    setData(patch) { Object.assign(this.data, patch); },
    triggerEvent() {},
  });

  const create = mount('exercise');
  await create.initialize();
  create.toggleItem({ currentTarget: { dataset: { key: 'exerciseTypes', value: '抬头' } } });
  create.setData({ remark: ' 新增备注 ' });
  await create.submit();
  assert.deepEqual(writes[0], { url: '/activities', method: 'POST', data: {
    babyId, eventType: '运动', eventTime: new Date(create.data.date + 'T' + create.data.time + ':00').toISOString(),
    exerciseTypes: ['抬头'], amount: '3', unit: '秒', remark: '新增备注',
  } });

  const edit = mount('activity', 5);
  await edit.initialize();
  edit.setData({ amount: '6', remark: '修改备注' });
  await edit.submit();
  assert.deepEqual(writes[1], { url: '/activities/5', method: 'PATCH', data: {
    eventType: '运动', eventTime: fixture.eventTime, exerciseTypes: ['抬头'], amount: '6', unit: '秒', remark: '修改备注',
  } });

  const bath = mount('bath');
  await bath.initialize();
  bath.setData({ description: '洗澡描述' });
  await bath.submit();
  assert.equal(writes[2].data.description, '洗澡描述');
});

test('allergy recording offers only untested foods and keeps the original food when editing', async (t) => {
  let definition;
  const path = require.resolve('../dist/components/record-form/index.js');
  const originalComponent = global.Component;
  global.Component = (value) => { definition = value; };
  t.after(() => { global.Component = originalComponent; });
  delete require.cache[path];
  require(path);

  const babyId = 'allergy-sample';
  selectBaby(babyId);
  const lib = require('../dist/lib/api.js');
  const foods = ['南瓜', '花生', '牛奶', '鸡蛋'].map((name, index) => ({ id: index + 1, name }));
  const originalFood = { id: 5, name: '玉米', isActive: false };
  const summary = { allergic: [{ foodId: 2 }], possible: [{ foodId: 3 }], notAllergic: [{ foodId: 4 }, { foodId: 5 }] };
  t.mock.method(lib, 'babyContext', async () => ({ baby: { id: babyId } }));
  t.mock.method(lib, 'api', async (url, method, data) => {
    if (url === '/foods') return foods;
    if (url === '/dashboard') {
      assert.deepEqual(data, { babyId });
      return { foodAllergySummary: summary };
    }
    if (url === '/food-allergies/9') return {
      babyId, food: originalFood, foodId: originalFood.id, exposureTime: '2026-01-10T00:00:00.000Z',
    };
    assert.fail('unexpected request ' + url);
  });
  const mount = (recordId = 0) => ({
    ...definition.methods,
    data: { ...structuredClone(definition.data), entry: 'foodAllergy', recordId, embedded: true },
    setData(patch) { Object.assign(this.data, patch); },
  });

  const create = mount();
  await create.initialize();
  assert.equal(create.data.error, '');
  assert.deepEqual(create.data.foodOptions, ['选择辅食', '南瓜']);
  assert.equal(create.data.foodId, 0);
  create.chooseFood({ detail: { value: '1' } });
  assert.equal(create.data.foodId, 1);
  assert.equal(create.data.foodName, '南瓜');

  const edit = mount(9);
  await edit.initialize();
  assert.equal(edit.data.error, '');
  assert.deepEqual(edit.data.foodOptions, ['选择辅食', '南瓜', '玉米']);
  assert.equal(edit.data.foodId, originalFood.id);
  assert.equal(edit.data.foodOptions[edit.data.foodPickerIndex], originalFood.name);

  summary.notAllergic.push({ foodId: 1 });
  await create.initialize();
  assert.deepEqual(create.data.foods, []);
  assert.equal(create.data.foodId, 0);
});

test('only an accepted grant subscribes the tapped item for the selected baby', async (t) => {
  const path = require.resolve('../dist/pages/opened-items/index.js');
  delete require.cache[path];
  const originalWx = global.wx;
  const originalPage = global.Page;
  t.after(() => { global.Page = originalPage; global.wx = originalWx; });
  let page, prompt;
  global.Page = (definition) => { page = definition; };
  require(path);
  global.wx = { ...originalWx, requestSubscribeMessage: (options) => { prompt = options; }, showToast() {} };
  selectBaby('1234567890abcdef');
  Object.assign(page.data, { babyId: '1234567890abcdef', templateId: 'fixture', items: [{ id: 7, canSubscribe: true }] });
  page.setData = (patch) => Object.assign(page.data, patch);
  t.mock.method(page, 'refresh', async () => {});
  const tap = { currentTarget: { dataset: { id: 7 } } };
  const declined = page.subscribe(tap);
  assert.deepEqual(prompt.tmplIds, ['fixture']);
  prompt.success({ fixture: 'reject' });
  await declined;
  assert.equal(requests.length, 0);
  const accepted = page.subscribe(tap);
  await page.subscribe(tap);
  prompt.success({ fixture: 'accept' });
  await Promise.resolve();
  const post = requests.shift();
  assert.ok(post.url.endsWith('/opened-items/7/subscribe'));
  assert.equal(post.header['X-Baby-Id'], page.data.babyId);
  assert.deepEqual(post.data, { templateId: 'fixture' });
  respond(post, { subscribed: true });
  await accepted;
  const switched = page.subscribe(tap);
  selectBaby('fedcba0987654321');
  prompt.success({ fixture: 'accept' });
  await switched;
  assert.equal(requests.length, 0);
});

test('the open item list refreshes pending deliveries at expiry and preserves the editor', (t) => {
  const path = require.resolve('../dist/pages/opened-items/index.js');
  delete require.cache[path];
  let page;
  const originalPage = global.Page;
  t.after(() => { global.Page = originalPage; });
  global.Page = (definition) => { page = definition; };
  require(path);
  page.setData = (patch) => Object.assign(page.data, patch);
  const refresh = t.mock.method(page, 'refresh', async () => {});
  const now = new Date();
  const row = { id: 1, name: '米粉', openedAt: now.toISOString(), expiresAt: new Date(+now + 60000).toISOString(),
    shelfLife: 1, unit: 'day', notification: 'PENDING' };
  page.setData({ form: true, name: '正在编辑', items: [row] });
  page.tick();
  assert.equal(refresh.mock.callCount(), 0);
  row.expiresAt = now.toISOString();
  row.notification = 'RETRYING';
  page.setData({ items: [row] });
  page.tick();
  assert.equal(refresh.mock.callCount(), 1);
  assert.equal(page.data.items[0].state, '稍后自动重试');
  assert.equal(page.data.items[0].overdue, true);
  assert.equal(page.data.name, '正在编辑');
  row.notification = 'UNKNOWN';
  page.setData({ items: [row] });
  page.tick();
  assert.equal(refresh.mock.callCount(), 1);
  assert.equal(page.data.items[0].canSubscribe, true);
});

test('scheduled tasks are reachable from the bottom of record configuration', async () => {
  const manifest = require('../dist/app.json');
  assert.ok(manifest.pages.includes('pages/scheduled-tasks/index'));
  assert.ok(manifest.pages.includes('pages/scheduled-task/index'));
  const profile = readFileSync(join(root, 'pages/profile/index.wxml'), 'utf8');
  assert.match(profile, /bindtap="openScheduledTasks"[\s\S]*?定时任务/);
  assert.ok(profile.indexOf('bindtap="openConfig"') < profile.indexOf('bindtap="openScheduledTasks"'));
  assert.match(readFileSync(join(root, 'pages/scheduled-task/index.wxml'), 'utf8'), /mode="time"/);
});

test('a scheduled supplement uses its defaults and saves once for the selected baby', async (t) => {
  const path = require.resolve('../dist/pages/scheduled-task/index.js');
  const originalPage = global.Page;
  let page;
  global.Page = (definition) => { page = definition; };
  t.after(() => { global.Page = originalPage; });
  delete require.cache[path];
  require(path);
  page.setData = (patch) => Object.assign(page.data, patch);
  const babyId = '1234567890abcdef';
  page.setData({ babyId });
  selectBaby(babyId);
  const lib = require('../dist/lib/api.js');
  const calls = [];
  t.mock.method(lib, 'api', async (url, method, data, scope) => {
    assert.equal(scope, babyId);
    if (url === '/supplement-configs') return [{ id: 7, name: '维生素D', defaultAmount: '1', defaultUnit: '滴' }];
    if (url === '/foods') return [];
    if (url === '/scheduled-tasks/9/runs') return { list: [], pageSize: 20, total: 0 };
    calls.push({ url, method, data });
    return { id: 9, creatorName: '妈妈', canManage: true };
  });
  await page.editor();
  assert.equal(page.data.supplementIndex, 0);
  page.chooseSupplement({ detail: { value: '1' } });
  page.field({ currentTarget: { dataset: { key: 'time' } }, detail: { value: '09:00' } });
  await Promise.all([page.save(), page.save()]);
  assert.deepEqual(calls, [{ url: '/scheduled-tasks', method: 'POST', data: {
    kind: 'SUPPLEMENT', time: '09:00', remark: '', supplementConfigId: 7, amount: '1', unit: '滴',
  } }]);
  assert.equal(page.data.creatorName, '妈妈');
  selectBaby('fedcba0987654321');
  await page.save();
  assert.equal(calls.length, 1);
});
