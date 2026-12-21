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

function loadPage(name) {
  const path = require.resolve('../dist/pages/' + name + '/index.js');
  const originalPage = global.Page;
  let page;
  global.Page = (value) => { page = value; };
  delete require.cache[path];
  try { require(path); }
  finally { global.Page = originalPage; }
  page.setData = (patch) => Object.assign(page.data, patch);
  return page;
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

test('the packaged API uses the deployed HTTPS endpoint unless a build override is supplied', () => {
  const { apiBase } = require('../dist/lib/config.js');
  const configuredApi = process.env.MINIPROGRAM_API_BASE_URL;
  const expectedApi = configuredApi
    ? new URL(configuredApi).href.replace(/\/$/, '')
    : 'https://baby-new.pixellife.fun/api/v1';
  assert.equal(apiBase, expectedApi);
  assert.equal(require('../dist/project.config.json').setting.urlCheck, expectedApi.startsWith('https:'));
});

test('onboarding offers binding below baby creation', (t) => {
  const manifest = require('../dist/app.json');
  assert.ok(manifest.pages.includes('pages/family/index'));
  assert.ok(manifest.pages.includes('pages/baby/index'));
  const onboarding = readFileSync(join(root, 'pages/onboarding/index.wxml'), 'utf8');
  assert.match(onboarding, /bindtap="add"[\s\S]*?创建宝宝档案[\s\S]*?bindtap="bindBaby"[\s\S]*?关联宝宝档案[\s\S]*?已有档案，申请访问权限/);
  const originalWx = global.wx;
  let target;
  global.wx = { ...originalWx, navigateTo: ({ url }) => { target = url; } };
  t.after(() => { global.wx = originalWx; });
  loadPage('onboarding').bindBaby();
  assert.equal(target, '/pages/family/index');
});

test('welcome illustrations are packaged and creation keeps collapsed measurements', async (t) => {
  for (const file of ['baby.png', 'family.png', 'join.png', 'create.png', 'shield.svg']) {
    assert.ok(existsSync(join(root, 'assets/welcome', file)));
  }
  const page = loadPage('baby');
  const original = global.wx;
  const lib = require('../dist/lib/api.js');
  let submitted;
  global.wx = { ...original, showToast() {}, switchTab() {} };
  t.after(() => { global.wx = original; });
  t.mock.method(lib, 'selectBaby', () => {});
  t.mock.method(lib, 'api', async (url, method, body) => {
    assert.equal(url, '/babies');
    assert.equal(method, 'POST');
    submitted = body;
    return { id: '1234567890abcdef' };
  });
  page.setData({ ready: true, values: { name: '宝宝', birthWeight: '3.5' } });
  page.setRole({ detail: { value: String(page.data.labels.indexOf('妈妈')) } });
  page.toggleBirth();
  assert.equal(page.data.birthOpen, false);
  await page.submit();
  assert.equal(submitted, undefined);
  page.setGender({ currentTarget: { dataset: { value: 'FEMALE' } } });
  await page.submit();
  assert.equal(submitted, undefined);
  page.setBirthday({ detail: { value: '2026-01-01' } });
  await page.submit();
  assert.equal(submitted.birthWeight, 3.5);
  assert.equal(submitted.birthday, '2026-01-01');
  assert.equal(submitted.role, 'MOM');
  assert.equal(submitted.gender, 'FEMALE');
});

test('joining a family only pastes valid IDs and explains how to obtain one', (t) => {
  const page = loadPage('family');
  const original = global.wx;
  let modal, clipboard;
  global.wx = { ...original, showToast() {}, showModal: options => { modal = options; },
    getClipboardData: options => { clipboard = options; } };
  t.after(() => { global.wx = original; });
  page.explainId();
  assert.match(modal.content, /编辑宝宝.*复制/);
  assert.equal(clipboard, undefined);
  page.pasteId();
  clipboard.success({ data: ' ABCDEF0123456789 ' });
  assert.equal(page.data.babyId, 'abcdef0123456789');
  page.pasteId();
  clipboard.success({ data: '不相关的内容' });
  assert.equal(page.data.babyId, 'abcdef0123456789');
  page.pasteId();
  clipboard.fail();
  assert.equal(page.data.babyId, 'abcdef0123456789');
});

test('binding validates the ID and relationship, then submits one application and refreshes its status', async (t) => {
  const page = loadPage('family');
  const originalWx = global.wx;
  const notices = [];
  global.wx = { ...originalWx, showToast: ({ title }) => notices.push(title) };
  t.after(() => { global.wx = originalWx; });
  const lib = require('../dist/lib/api.js');
  t.mock.method(lib, 'babyContext', async () => ({ baby: null, list: [] }));
  const babyId = 'abcdef0123456789';
  let writes = 0;
  let finish;
  t.mock.method(lib, 'api', async (url, method, payload) => {
    assert.equal(url, '/family/applications');
    if (method === 'POST') {
      writes++;
      assert.deepEqual(payload, { babyId, role: 'MOM' });
      await new Promise((resolve) => { finish = resolve; });
      return { submitted: true };
    }
    return [{ babyId, status: 'PENDING', role: 'MOM' }];
  });

  page.field({ detail: { value: 'incorrect' } });
  await page.submit();
  assert.equal(writes, 0);
  page.field({ detail: { value: ' ABCDEF0123456789 ' } });
  await page.submit();
  assert.equal(writes, 0);
  page.setRole({ detail: { value: String(page.data.labels.indexOf('妈妈')) } });
  const saving = page.submit();
  await page.submit();
  assert.equal(writes, 1);
  finish();
  await saving;
  assert.equal(page.data.applications[0].label, '等待审批');
  assert.equal(page.data.busy, false);
  assert.ok(notices.includes('申请已提交'));
});

test('family cards map six portraits, count approved members and confirm removal', async (t) => {
  const page = loadPage('members');
  const lib = require('../dist/lib/api.js');
  const baby = { id: 'sample', nickname: '麦麦', age: { years: 1, months: 2 }, membership: { isAdmin: true } };
  const members = ['DAD', 'MOM', 'GRANDPA_P', 'GRANDMA_P', 'GRANDMA_M', 'GRANDPA_M'].map((role, index) => ({
    accountId: index + 1, name: '', role, isAdmin: index === 0, status: index === 5 ? 'PENDING' : 'APPROVED',
  }));
  t.mock.method(lib, 'babyContext', async () => ({ baby }));
  t.mock.method(lib, 'isCurrentBaby', id => id === baby.id);
  const writes = [];
  t.mock.method(lib, 'api', async (path, method = 'GET') => {
    if (method === 'GET') return members;
    writes.push([path, method]);
  });
  let accepted = false;
  t.mock.method(require('../dist/lib/format.js'), 'confirm', async () => accepted);
  await page.refresh();
  assert.equal(page.data.age, '1岁2个月');
  assert.equal(page.data.count, 5);
  assert.deepEqual(page.data.members.map(row => row.title), ['爸爸', '妈妈', '爷爷', '奶奶', '姥姥', '姥爷']);
  const portraits = new Set(page.data.members.map(row => row.avatar));
  assert.equal(portraits.size, 6);
  for (const asset of [...portraits, '/assets/members/family.jpg']) {
    assert.ok(readFileSync(join(root, asset)).length < 200000);
  }
  const remove = account => page.change({ currentTarget: { dataset: { account, status: 'REMOVED' } } });
  await remove(2);
  accepted = true;
  await remove(1);
  await remove(6);
  assert.deepEqual(writes, []);
  await remove(2);
  assert.deepEqual(writes, [['/family/sample/members/2', 'DELETE']]);
});

test('record filtering applies multiple categories only on confirmation and can return to all records', () => {
  const template = templateWithIncludes(join(root, 'pages/history/index.wxml'));
  assert.match(template, /bindtap="openFilters">筛选/);
  assert.doesNotMatch(template, /scroll-x/);
  const history = loadPage('history');
  const records = [
    { key: 'diaper-1', kind: 'diaper', date: '2026-12-08' },
    { key: 'feeding-1', kind: 'feeding', date: '2026-12-08' },
    { key: 'sleep-1', kind: 'sleep', date: '2026-12-08' },
    { key: 'feeding-2', kind: 'feeding', date: '2026-12-07' },
    { key: 'temperature-1', kind: 'temperature', date: '2026-12-06' },
  ];
  history.setData({ records });
  history.filter();
  const choose = (kind) => history.toggleFilterKind({ currentTarget: { dataset: { kind } } });
  const keys = () => history.data.filtered.map((record) => record.key);

  history.openFilters();
  choose('feeding');
  choose('sleep');
  assert.deepEqual(keys(), records.map((record) => record.key));
  history.applyFilters();
  assert.deepEqual(keys(), ['feeding-1', 'sleep-1', 'feeding-2']);
  assert.deepEqual(history.data.filtered.map((record) => record.dateLabel), ['12月8日', '', '12月7日']);
  history.applyFilters();
  assert.deepEqual(keys(), ['feeding-1', 'sleep-1', 'feeding-2']);

  history.openFilters();
  choose('feeding');
  choose('temperature');
  history.cancelFilters();
  assert.deepEqual(keys(), ['feeding-1', 'sleep-1', 'feeding-2']);

  history.openFilters();
  assert.equal(history.data.draftKinds.feeding, true);
  choose('feeding');
  choose('sleep');
  history.applyFilters();
  assert.deepEqual(keys(), records.map((record) => record.key));

  history.openFilters();
  choose('temperature');
  history.applyFilters();
  assert.deepEqual(keys(), ['temperature-1']);
  history.showAllRecords();
  assert.deepEqual(keys(), records.map((record) => record.key));
});

test('the home baby header reserves space using the current WeChat menu button position', (t) => {
  const home = loadPage('home');
  const originalWx = global.wx;
  let windowWidth = 440;
  let menuLeft = 347;
  global.wx = {
    ...originalWx,
    getWindowInfo: () => ({ windowWidth, statusBarHeight: 57 }),
    getMenuButtonBoundingClientRect: () => ({ left: menuLeft, width: 86 }),
    setTabBarStyle: () => {},
  };
  t.after(() => { global.wx = originalWx; });
  t.mock.method(home, 'refresh', async () => {});

  home.onShow();
  assert.equal(home.data.introPadding, '79px');

  windowWidth = 375;
  menuLeft = 280;
  home.onResize();
  assert.equal(home.data.introPadding, '84px');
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

test('the avatar export canvas only mounts during saving and sits outside the viewport', () => {
  const template = templateWithIncludes(join(root, 'pages/profile/index.wxml'));
  const styles = readFileSync(join(root, 'pages/profile/index.wxss'), 'utf8');
  const canvas = template.match(/<canvas\b[^>]*canvas-id="avatarCanvas"[^>]*>/)?.[0];
  assert.ok(canvas);
  assert.match(canvas, /wx:if="{{avatarEditor\.saving}}"/);
  const rule = styles.match(/\.avatarCanvas\s*{([^}]+)}/)?.[1];
  assert.ok(rule);
  assert.match(rule, /position:\s*absolute\s*;/);
  const left = Number(rule.match(/\bleft:\s*(-?\d+)px\s*;/)?.[1]);
  const width = Number(rule.match(/\bwidth:\s*(\d+)px\s*;/)?.[1]);
  assert.ok(left + width <= 0, 'the canvas must sit entirely to the left of the page');
});

test('the profile keeps the card during photo selection and can save or cancel repeatedly', async (t) => {
  const profilePath = require.resolve('../dist/pages/profile/index.js');
  delete require.cache[profilePath];
  let profile;
  let picker;
  let uploads = 0;
  let canvasReady = false;
  const originalPage = global.Page;
  global.Page = (definition) => { profile = definition; };
  t.after(() => { global.Page = originalPage; });
  require(profilePath);
  const baby = { id: 'avatar-sample', membership: { isAdmin: true } };
  selectBaby(baby.id);
  Object.assign(profile.data, { baby, avatar: 'existing.jpg' });
  profile.setData = (patch, done) => {
    if (patch.avatarEditor) canvasReady = false;
    Object.assign(profile.data, patch);
    if (patch.avatarEditor?.saving) {
      setImmediate(() => {
        canvasReady = true;
        done?.();
      });
    } else {
      done?.();
    }
  };
  t.mock.method(profile, 'refresh', async () => assert.fail('opening the picker must not reload the profile'));
  const originalWx = global.wx;
  t.after(() => { global.wx = originalWx; });
  global.wx = {
    ...originalWx,
    chooseMedia: (options) => { picker = options; },
    getWindowInfo: () => ({ windowWidth: 390 }),
    setTabBarStyle: () => {},
    getImageInfo: ({ success }) => success({ path: 'picked.jpg', width: 800, height: 600 }),
    createCanvasContext: () => {
      assert.ok(canvasReady, 'the crop must wait for the native canvas to render');
      return { drawImage: () => {}, draw: (_reserve, done) => done() };
    },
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
  const exportCrop = global.wx.canvasToTempFilePath;
  global.wx.canvasToTempFilePath = ({ fail }) => fail({ errMsg: 'export failed' });
  await profile.confirmAvatarEdit();
  assert.equal(profile.data.avatarEditor.open, true);
  assert.equal(profile.data.avatarEditor.saving, false);
  assert.equal(profile.data.avatarUploading, false);
  assert.equal(uploads, 0);
  global.wx.canvasToTempFilePath = exportCrop;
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

test('allergy and feeding grids show the latest status for every available food', async (t) => {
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
  let failSummary = false;
  t.mock.method(lib, 'babyContext', async () => ({ baby: { id: babyId } }));
  t.mock.method(lib, 'api', async (url, method, data) => {
    if (url === '/foods') return foods;
    if (url === '/supplement-configs') return [];
    if (url === '/dashboard') {
      assert.deepEqual(data, { babyId });
      if (failSummary) throw new Error('dashboard unavailable');
      return { foodAllergySummary: summary };
    }
    if (url === '/food-allergies/9') return {
      babyId, food: originalFood, foodId: originalFood.id, exposureTime: '2026-01-10T00:00:00.000Z',
    };
    assert.fail('unexpected request ' + url);
  });
  const mount = (entry, recordId = 0) => ({
    ...definition.methods,
    data: { ...structuredClone(definition.data), entry, recordId, embedded: true },
    setData(patch) { Object.assign(this.data, patch); },
  });

  const create = mount('foodAllergy');
  await create.initialize();
  assert.equal(create.data.error, '');
  const states = (page) => page.data.foodChoices.map((food) => [food.name, food.conclusion]);
  const options = [['南瓜', ''], ['花生', 'ALLERGIC'], ['牛奶', 'POSSIBLE'], ['鸡蛋', 'NOT_ALLERGIC']];
  const select = (page, id) => page.chooseFood({ currentTarget: { dataset: { id } } });
  assert.deepEqual(states(create), options);
  assert.equal(create.data.foodId, 0);
  select(create, 2);
  select(create, 4);
  assert.equal(create.data.foodId, 4);
  assert.deepEqual(create.data.foodChoices.filter((food) => food.selected).map((food) => food.id), [4]);

  const edit = mount('foodAllergy', 9);
  await edit.initialize();
  assert.equal(edit.data.error, '');
  assert.deepEqual(states(edit), [...options, ['玉米', 'NOT_ALLERGIC']]);
  assert.equal(edit.data.foodId, originalFood.id);
  assert.equal(edit.data.foodChoices.find((food) => food.selected).name, originalFood.name);

  const feeding = mount('feeding');
  await feeding.initialize();
  assert.deepEqual(states(feeding), options);
  select(feeding, 3);
  select(feeding, 4);
  assert.deepEqual(feeding.data.foodIds, [3, 4]);
  select(feeding, 3);
  assert.deepEqual(feeding.data.foodIds, [4]);

  failSummary = true;
  await feeding.initialize();
  assert.equal(feeding.data.ready, true);
  assert.equal(feeding.data.allergyUnavailable, true);
  assert.deepEqual(states(feeding), options.map(([name]) => [name, '']));
});

test('management pages list records and mount their editor only on demand', () => {
  const template = readFileSync(join(root, 'pages/opened-items/index.wxml'), 'utf8');
  assert.match(template, /class="panel configList"\s*>\s*<view wx:for="{{visibleItems}}"/);
  for (const page of ['opened-items', 'config', 'scheduled-tasks']) {
    const markup = readFileSync(join(root, 'pages', page, 'index.wxml'), 'utf8');
    assert.match(markup, /class="panel configList"[\s\S]*?bindtap="add"[\s\S]*?wx:if="{{formOpen}}" class="managementOverlay"/);
    const sheet = join(root, 'pages', page, 'index.wxss');
    const shared = readFileSync(sheet, 'utf8').match(/@import "([^"]+)"/);
    assert.ok(shared);
    assert.equal(join(dirname(sheet), shared[1]), join(root, 'styles/config-layout.wxss'));
    assert.ok(existsSync(join(dirname(sheet), shared[1])));
  }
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
  const expiresAt = new Date(Date.now() + 7 * 86400000).toISOString();
  const item = { id: 7, canSubscribe: true, supportsScheduling: true, expiresAt, remindAt: null };
  Object.assign(page.data, { babyId: '1234567890abcdef', templateId: 'fixture', items: [item] });
  page.setData = (patch) => Object.assign(page.data, patch);
  t.mock.method(page, 'refresh', async () => {});
  const tap = { currentTarget: { dataset: { id: 7 } } };
  page.openReminder(tap);
  assert.equal(page.data.reminderDays, 3);
  assert.equal(page.data.reminderTime, '08:00');
  const declined = page.subscribe();
  assert.deepEqual(prompt.tmplIds, ['fixture']);
  prompt.success({ fixture: 'reject' });
  await declined;
  assert.equal(requests.length, 0);
  page.chooseReminderDay({ currentTarget: { dataset: { days: 1 } } });
  page.changeReminderTime({ detail: { value: '09:30' } });
  const remindAt = page.data.reminderAt;
  const accepted = page.subscribe();
  await page.subscribe();
  prompt.success({ fixture: 'accept' });
  await Promise.resolve();
  const post = requests.shift();
  assert.ok(post.url.endsWith('/opened-items/7/subscribe'));
  assert.equal(post.header['X-Baby-Id'], page.data.babyId);
  assert.deepEqual(post.data, { templateId: 'fixture', remindAt });
  respond(post, { subscribed: true });
  await accepted;
  assert.equal(page.data.reminder, null);
  page.setData({ items: [{ ...item, canSubscribe: false, canReschedule: true, remindAt }] });
  page.openReminder(tap);
  assert.equal(page.data.reminderDays, 1);
  assert.equal(page.data.reminderTime, '09:30');
  page.changeReminderTime({ detail: { value: '10:00' } });
  prompt = null;
  const rescheduled = page.subscribe();
  const patch = requests.shift();
  assert.equal(prompt, null);
  assert.equal(patch.method, 'PATCH');
  assert.deepEqual(patch.data, { remindAt: page.data.reminderAt });
  respond(patch, { subscribed: true });
  await rescheduled;
  page.setData({ items: [item] });
  page.openReminder(tap);
  const switched = page.subscribe();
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
  const other = { ...row, id: 2, name: '奶粉' };
  page.setData({ editing: 1, name: '正在编辑', items: [row, other] });
  page.searchItems({ detail: { value: ' 米 ' } });
  assert.deepEqual(page.data.visibleItems.map((item) => item.name), ['米粉']);
  page.chooseFilter({ currentTarget: { dataset: { key: 'active' } } });
  page.tick();
  assert.equal(refresh.mock.callCount(), 0);
  row.expiresAt = now.toISOString();
  row.notification = 'RETRYING';
  page.setData({ items: [row, other] });
  page.tick();
  assert.equal(refresh.mock.callCount(), 1);
  assert.equal(page.data.items[0].state, '稍后自动重试');
  assert.equal(page.data.items[0].overdue, true);
  assert.equal(page.data.name, '正在编辑');
  assert.deepEqual(page.data.visibleItems, []);
  assert.deepEqual(page.data.tabs.map(tab => tab.count), [0, 1, 1]);
  page.chooseFilter({ currentTarget: { dataset: { key: 'expired' } } });
  assert.equal(page.data.visibleItems[0].progress, 100);
  page.chooseFilter({ currentTarget: { dataset: { key: 'active' } } });
  page.clearSearch();
  assert.deepEqual(page.data.visibleItems.map((item) => item.name), ['奶粉']);
  row.notification = 'UNKNOWN';
  page.setData({ items: [row] });
  page.tick();
  assert.equal(refresh.mock.callCount(), 1);
  assert.equal(page.data.items[0].canSubscribe, false);
});

test('the opened item form opens on demand and closes after adding or editing', async (t) => {
  const path = require.resolve('../dist/pages/opened-items/index.js');
  const originalPage = global.Page;
  const originalWx = global.wx;
  let page;
  global.Page = (definition) => { page = definition; };
  global.wx = { ...originalWx, pageScrollTo() {} };
  t.after(() => { global.Page = originalPage; global.wx = originalWx; });
  delete require.cache[path];
  require(path);
  page.setData = (patch) => Object.assign(page.data, patch);
  t.mock.method(page, 'refresh', async () => {});
  const requests = t.mock.method(require('../dist/lib/api.js'), 'api', async () => ({ expiresAt: new Date().toISOString() }));
  const babyId = '1234567890abcdef';
  selectBaby(babyId);
  page.setData({ babyId });
  page.onLoad({});
  assert.equal(page.data.formOpen, false);
  page.add();
  assert.equal(page.data.formOpen, true);
  assert.match(page.data.date, /^\d{4}-\d{2}-\d{2}$/);
  assert.match(page.data.time, /^\d{2}:\d{2}$/);
  page.setData({ name: '米粉', life: '7' });
  await page.save();
  assert.deepEqual(requests.mock.calls[0].arguments.slice(0, 2), ['/opened-items', 'POST']);
  assert.equal(requests.mock.calls[0].arguments[2].shelfLife, 7);
  assert.equal(requests.mock.calls[0].arguments[3], babyId);
  assert.equal(page.data.name, '');
  assert.equal(page.data.formOpen, false);

  page.setData({ items: [{ id: 8, name: '奶粉', openedAt: '2026-01-10T04:00:00Z', shelfLife: 2, unit: 'month' }] });
  page.editor({ currentTarget: { dataset: { id: 8 } } });
  assert.equal(page.data.formOpen, true);
  assert.equal(page.data.editing, 8);
  assert.equal(page.data.unitIndex, 2);
  assert.equal(page.data.name, '奶粉');
  const field = (key, value) => page.field({ currentTarget: { dataset: { key } }, detail: { value } });
  field('date', '2024-01-31');
  field('time', '23:30');
  field('life', '1');
  assert.equal(page.data.preview, '2024-02-29 23:30');
  field('unitIndex', '0');
  assert.equal(page.data.preview, '2024-02-01 00:30');
  page.setData({ name: '临时改名' });
  page.cancelEditor();
  assert.equal(page.data.formOpen, false);
  assert.equal(requests.mock.callCount(), 1);
  page.editor({ currentTarget: { dataset: { id: 8 } } });
  assert.equal(page.data.name, '奶粉');
  await page.save();
  assert.deepEqual(requests.mock.calls[1].arguments.slice(0, 2), ['/opened-items/8', 'PATCH']);
  assert.equal(page.data.editing, 0);
  assert.equal(page.data.life, '');
  assert.equal(page.data.formOpen, false);
});

test('food, supplement and exercise management share an on-demand editor with type-specific defaults', async (t) => {
  const lib = require('../dist/lib/api.js');
  const babyId = 'config-baby';
  selectBaby(babyId);
  t.mock.method(lib, 'babyContext', async () => ({ baby: { id: babyId } }));
  const cases = [
    { kind: 'foods', item: { name: '南瓜', emoji: '🎃' } },
    { kind: 'supplement-configs', item: { name: '维生素D', emoji: '☀️', defaultAmount: '2', defaultUnit: '滴' } },
    { kind: 'exercise-configs', item: { name: '趴卧', emoji: '🧸', defaultAmount: '30', defaultUnit: '秒' } },
  ];
  const writes = [];
  t.mock.method(lib, 'api', async (url, method, data, scope) => {
    assert.equal(scope, babyId);
    if (method === 'GET') return [{ ...cases.find(({ kind }) => url === '/' + kind).item, id: 7, isActive: true }];
    writes.push({ url, method, data });
  });
  for (const { kind, item } of cases) {
    const page = loadPage('config');
    const edit = () => page.edit({ currentTarget: { dataset: { id: 7 } } });
    await page.onLoad({ kind });
    assert.equal(page.data.formOpen, false);
    page.add();
    assert.equal(page.data.formOpen, true);
    assert.equal(page.data.editing, 0);
    assert.equal(page.data.defaultUnit, kind === 'exercise-configs' ? '分钟' : '');
    page.cancelEditor();
    edit();
    assert.equal(page.data.name, item.name);
    assert.equal(page.data.emoji, item.emoji);
    assert.equal(page.data.defaultAmount, item.defaultAmount ?? '');
    assert.equal(page.data.defaultUnit, item.defaultUnit ?? '');
    if (kind === 'exercise-configs') assert.equal(page.data.unitOptions[page.data.unitIndex], '秒');
    page.setData({ name: '修改后' });
    await page.save();
    assert.equal(page.data.formOpen, false);
    assert.deepEqual(writes.at(-1), { url: '/' + kind + '/7', method: 'PATCH', data: { ...item, name: '修改后' } });
    page.add();
    assert.equal(page.data.name, '');
    page.setData({ name: '新配置' });
    await page.save();
    assert.equal(writes.at(-1).url, '/' + kind);
    assert.equal(writes.at(-1).method, 'POST');
  }
  assert.equal(writes.length, 6);
});

test('scheduled tasks are reachable from the bottom of record configuration', async () => {
  const manifest = require('../dist/app.json');
  assert.ok(manifest.pages.includes('pages/scheduled-tasks/index'));
  assert.ok(manifest.pages.includes('pages/scheduled-task/index'));
  const profile = readFileSync(join(root, 'pages/profile/index.wxml'), 'utf8');
  assert.match(profile, /bindtap="openScheduledTasks"[\s\S]*?定时任务/);
  assert.ok(profile.indexOf('bindtap="openConfig"') < profile.indexOf('bindtap="openScheduledTasks"'));
  const list = readFileSync(join(root, 'pages/scheduled-tasks/index.wxml'), 'utf8');
  assert.match(list, /class="row configSearch"[\s\S]*?class="panel configList"[\s\S]*?<scheduled-task-editor/);
  const editor = readFileSync(join(root, 'components/scheduled-task-editor/index.wxml'), 'utf8');
  assert.match(editor, /mode="time"[^\n]*>\{\{time\}\}<\/picker>/);
  assert.equal((editor.match(/bindtap="openChoices"/g) || []).length, 2);
  assert.match(editor, /<scroll-view[^>]*scroll-y[\s\S]*?\{\{item\.emoji\}\}/);
  assert.match(readFileSync(join(root, 'pages/scheduled-task/index.wxml'), 'utf8'), /执行记录/);
});

test('a scheduled supplement uses its defaults and saves once for the selected baby', async (t) => {
  const path = require.resolve('../dist/components/scheduled-task-editor/index.js');
  const originalComponent = global.Component;
  let component;
  global.Component = (definition) => { component = definition; };
  t.after(() => { global.Component = originalComponent; });
  delete require.cache[path];
  require(path);
  const babyId = '1234567890abcdef';
  const events = [];
  const page = { ...component.methods, data: { ...structuredClone(component.data), babyId, task: null },
    setData(patch) { Object.assign(this.data, patch); },
    triggerEvent(name, detail) { events.push({ name, detail }); },
  };
  selectBaby(babyId);
  const lib = require('../dist/lib/api.js');
  const calls = [];
  t.mock.method(lib, 'api', async (url, method, data, scope) => {
    assert.equal(scope, babyId);
    if (url === '/supplement-configs') return [{ id: 7, name: '维生素D', emoji: '☀️', defaultAmount: '1', defaultUnit: '滴', isActive: true }];
    if (url === '/foods') return [
      { id: 1, name: '南瓜', emoji: '🎃', isActive: true },
      { id: 2, name: '米粉', emoji: null, isActive: true },
      ...(data?.includeInactive ? [{ id: 3, name: '玉米', emoji: '🌽', isActive: false }] : []),
    ];
    calls.push({ url, method, data });
    return { id: 9, creatorName: '妈妈', canManage: true };
  });
  await page.loadOptions();
  const choice = (id) => ({ currentTarget: { dataset: { id } } });
  assert.equal(page.data.supplement, null);
  page.openChoices();
  assert.equal(page.data.choiceOptions[0].emoji, '☀️');
  page.selectChoice(choice(7));
  assert.equal(page.data.supplement, null);
  page.confirmChoices();
  assert.equal(page.data.supplement.id, 7);
  page.field({ currentTarget: { dataset: { key: 'time' } }, detail: { value: '09:00' } });
  await Promise.all([page.save(), page.save()]);
  assert.deepEqual(calls, [{ url: '/scheduled-tasks', method: 'POST', data: {
    kind: 'SUPPLEMENT', time: '09:00', remark: '', supplementConfigId: 7, amount: '1', unit: '滴',
  } }]);
  assert.equal(events[0].name, 'saved');
  assert.equal(events[0].detail.creatorName, '妈妈');

  page.chooseKind({ currentTarget: { dataset: { kind: 'COMPLEMENTARY_FOOD' } } });
  page.openChoices();
  assert.equal(page.data.choiceOptions[0].emoji, '🎃');
  page.selectChoice(choice(1));
  page.selectChoice(choice(2));
  page.confirmChoices();
  assert.deepEqual(page.data.selectedFoods.map((item) => item.id), [1, 2]);
  page.openChoices();
  page.selectChoice(choice(1));
  page.closeChoices();
  assert.deepEqual(page.data.selectedFoods.map((item) => item.id), [1, 2]);
  await page.save();
  assert.deepEqual(calls[1].data.foodIds, [1, 2]);

  page.setData({ task: {
    id: 9, canManage: true, kind: 'COMPLEMENTARY_FOOD', time: '10:30', remark: '原备注', foodIds: [1, 3],
  } });
  await page.loadOptions();
  assert.equal(page.data.time, '10:30');
  assert.equal(page.data.remark, '原备注');
  assert.deepEqual(page.data.selectedFoods.map((item) => item.name), ['南瓜', '玉米']);
  page.openChoices();
  page.selectChoice(choice(3));
  page.confirmChoices();
  await page.save();
  assert.deepEqual(calls[2], { url: '/scheduled-tasks/9', method: 'PATCH', data: {
    kind: 'COMPLEMENTARY_FOOD', time: '10:30', remark: '原备注', foodIds: [1],
  } });
  selectBaby('fedcba0987654321');
  await page.save();
  assert.equal(calls.length, 3);
});

test('scheduled task management filters rows and allows only manageable tasks into the editor', async (t) => {
  const path = require.resolve('../dist/pages/scheduled-tasks/index.js');
  const originalPage = global.Page;
  const originalWx = global.wx;
  let page;
  let opened;
  global.Page = (definition) => { page = definition; };
  global.wx = { ...originalWx, pageScrollTo() {}, navigateTo({ url }) { opened = url; } };
  t.after(() => { global.Page = originalPage; global.wx = originalWx; });
  delete require.cache[path];
  require(path);
  page.setData = (patch) => Object.assign(page.data, patch);
  const babyId = '1234567890abcdef';
  selectBaby(babyId);
  const lib = require('../dist/lib/api.js');
  const tap = (id) => ({ currentTarget: { dataset: { id } } });
  t.mock.method(lib, 'babyContext', async () => ({ baby: { id: babyId, name: '宝宝' } }));
  t.mock.method(lib, 'api', async (url, method, _data, scope) => {
    assert.deepEqual([url, method, scope], ['/scheduled-tasks', 'GET', babyId]);
    return [
      { id: 1, kind: 'SUPPLEMENT', label: '维生素D', time: '09:00', babyName: '宝宝', creatorName: '妈妈', active: true, canManage: true },
      { id: 2, kind: 'COMPLEMENTARY_FOOD', label: '南瓜泥', time: '12:00', babyName: '宝宝', creatorName: '爸爸', active: false, canManage: false },
    ];
  });
  await page.refresh();
  assert.equal(page.data.visibleTasks.length, 2);
  page.searchItems({ detail: { value: '12:00' } });
  assert.deepEqual(page.data.visibleTasks.map((item) => item.id), [2]);
  page.activeFilter({ detail: { value: true } });
  assert.deepEqual(page.data.visibleTasks, []);
  page.clearSearch();
  assert.deepEqual(page.data.visibleTasks.map((item) => item.id), [1]);
  assert.equal(page.data.formOpen, false);
  page.add();
  assert.equal(page.data.formOpen, true);
  assert.equal(page.data.editingTask, null);
  await page.saved({ detail: { id: 3 } });
  assert.equal(page.data.formOpen, false);
  page.edit(tap(2));
  assert.equal(page.data.editingTask, null);
  page.tapTask(tap(1));
  assert.equal(page.data.formOpen, true);
  assert.equal(page.data.editingTask.id, 1);
  assert.equal(page.data.editingTask.time, '09:00');
  page.open(tap(2));
  assert.equal(opened, '/pages/scheduled-task/index?babyId=' + babyId + '&id=2');
  page.cancelEdit();
  assert.equal(page.data.editingTask, null);
  assert.equal(page.data.formOpen, false);
});

test('statistics keep successful charts visible and retry only the failed chart in the current range', async (t) => {
  const path = require.resolve('../dist/pages/statistics/index.js');
  const originalPage = global.Page;
  const originalWx = global.wx;
  const drawn = [];
  let page;
  global.Page = (definition) => { page = definition; };
  global.wx = { ...originalWx, getWindowInfo: () => ({ windowWidth: 390 }), createCanvasContext: (id) => {
    drawn.push(id);
    return new Proxy({}, { get: () => () => {} });
  } };
  t.after(() => { global.Page = originalPage; global.wx = originalWx; });
  delete require.cache[path];
  require(path);
  page.setData = (patch, callback) => {
    for (const [key, value] of Object.entries(patch)) {
      const card = /^cards\[(\d+)\]$/.exec(key);
      if (card) page.data.cards[Number(card[1])] = value;
      else page.data[key] = value;
    }
    callback?.();
  };
  const babyId = '1234567890abcdef';
  selectBaby(babyId);
  const lib = require('../dist/lib/api.js');
  t.mock.method(lib, 'babyContext', async () => ({ baby: { id: babyId } }));
  const result = { xAxis: ['2026-12-08'], series: [{ name: '次数', data: [2] }] };
  let finishFeeding;
  let finishSleep;
  let sleepRequests = 0;
  const mock = t.mock.method(lib, 'api', async (route, _method, query) => {
    assert.equal(query.babyId, babyId);
    if (route === '/statistics/overview') return { supplement: { count: 0, typeStats: [] } };
    if (route === '/growths/trend') return { metric: query.metric, xAxis: [], actual: [], high: [], low: [] };
    if (route === '/charts/feeding' && query.range === '7d' && !finishFeeding) {
      return new Promise((resolve) => { finishFeeding = resolve; });
    }
    if (route === '/charts/sleep' && query.range === '7d') {
      if (++sleepRequests % 2) throw new Error('request:fail cronet_error_code:-101');
      return new Promise((resolve) => { finishSleep = resolve; });
    }
    return result;
  });
  const card = (key) => page.data.cards.find((item) => item.key === key);
  const refresh = page.refresh();
  await new Promise(setImmediate);
  assert.equal(card('feeding').loading, true);
  assert.match(card('sleep').error, /网络连接中断/);
  assert.equal(card('diaper').chart.series[0].data[0], 2);
  assert.ok(drawn.includes('chart-diaper'));
  finishFeeding(result);
  await refresh;
  assert.equal(card('feeding').chart.series[0].data[0], 2);
  assert.equal(mock.mock.callCount(), 7);

  const tap = { currentTarget: { dataset: { key: 'sleep' } } };
  const retry = page.retryChart(tap);
  await page.retryChart(tap);
  assert.equal(mock.mock.callCount(), 8);
  assert.equal(mock.mock.calls[7].arguments[0], '/charts/sleep');
  assert.equal(card('diaper').chart.series[0].data[0], 2);
  finishSleep(result);
  await retry;
  assert.equal(card('sleep').chart.series[0].data[0], 2);
  assert.equal(card('sleep').error, '');

  await page.refresh();
  const staleRetry = page.retryChart(tap);
  page.setData({ range: '30d' });
  await page.refresh();
  finishSleep({ ...result, series: [{ name: '次数', data: [99] }] });
  await staleRetry;
  assert.equal(card('sleep').chart.series[0].data[0], 2);
  assert.equal(card('sleep').error, '');
});

test('vaccination creation retains the chosen time and submits the selected plan’s first pending dose', async (t) => {
  let definition;
  const path = require.resolve('../dist/components/record-form/index.js');
  const originalComponent = global.Component;
  const originalWx = global.wx;
  global.Component = (value) => { definition = value; };
  global.wx = { ...originalWx, navigateTo() {}, showToast() {} };
  t.after(() => { global.Component = originalComponent; global.wx = originalWx; });
  delete require.cache[path];
  require(path);

  const babyId = 'vaccination-sample';
  selectBaby(babyId);
  const lib = require('../dist/lib/api.js');
  t.mock.method(lib, 'babyContext', async () => ({ baby: { id: babyId } }));
  let plans = [];
  const writes = [];
  t.mock.method(lib, 'api', async (url, method, data, scope) => {
    if (url === '/vaccinations') return plans;
    writes.push({ url, method, data, scope });
  });
  const form = {
    ...definition.methods,
    data: { ...structuredClone(definition.data), entry: 'vaccination', recordId: 0, planId: 0, embedded: true },
    setData(patch) { Object.assign(this.data, patch); },
    triggerEvent() {},
  };
  await form.initialize();
  form.setData({ date: '2025-01-31', time: '10:02' });
  form.goAddVaccine();
  plans = [{ id: 4, name: '四剂疫苗', next: { number: 4, doseId: 19 },
    doses: [{ id: 16 }, { id: 17 }, { id: 18 }, { id: 19, number: 4, oral: false }] }];
  await form.loadVaccinations(true);
  assert.equal(form.data.vaccineDoseLabel, '第 4 针');
  assert.equal(form.data.date, '2025-01-31');
  await form.submit();
  await form.submit();
  assert.deepEqual(writes, [{ url: '/vaccinations/doses/19', method: 'POST', scope: babyId,
    data: { administeredAt: new Date('2025-01-31T10:02:00').toISOString() } }]);
});

test('vaccination settings separate grants from switches and bind appointments to the tapped dose', async (t) => {
  const page = loadPage('vaccinations');
  const { vaccinationDetail } = require('../dist/lib/shared.js');
  const babyId = '1234567890abcdef';
  selectBaby(babyId);
  const appointment = '2030-03-15';
  const plan = {
    id: 55, name: '三针疫苗', completed: 1,
    settings: { enabled: false, week: true, prepare: true, today: true, time: '08:00' },
    doses: [{ id: 1, number: 1, administeredAt: '2026-01-01' }, { id: 2, number: 2 },
      { id: 3, number: 3, appointment, notifications: [7, 3, 0].map((daysBefore) => ({
        daysBefore, status: 'NONE', templateId: 'template-' + daysBefore, scheduled: '2030-03-15 08:00', canSubscribe: true,
      })) }],
    next: { doseId: 2, date: '2028-01-02' },
  };
  const selected = vaccinationDetail(plan);
  assert.equal(selected.remaining, 2);
  assert.equal(selected.doses[1].state, '未预约');
  assert.equal(selected.doses[2].state, '已预约');
  assert.equal(selected.upcoming, null);
  Object.assign(page.data, { selected, babyId });
  const original = global.wx;
  t.after(() => { global.wx = original; });
  let accepted = false;
  global.wx = { ...original, showToast() {}, requestSubscribeMessage({ tmplIds, success }) {
    assert.deepEqual(tmplIds, ['template-7', 'template-3', 'template-0']);
    success({ 'template-7': 'reject', 'template-3': 'ban', 'template-0': accepted ? 'accept' : 'reject' });
  } };
  const writes = [];
  t.mock.method(require('../dist/lib/api.js'), 'api', async (...args) => writes.push(args));
  t.mock.method(page, 'refresh', async () => {});
  const toggle = { currentTarget: { dataset: { key: 'enabled' } }, detail: { value: true } };
  await page.changeSetting(toggle);
  assert.equal(writes.length, 0);
  accepted = true;
  await page.changeSetting(toggle);
  assert.deepEqual(writes.shift(), ['/vaccinations/doses/3/subscribe', 'POST',
    { daysBefore: 0, templateId: 'template-0', targetDate: appointment }, babyId]);
  page.appointment({ currentTarget: { dataset: { id: 3 } } });
  assert.equal(page.data.date, appointment);
  page.setData({ date: '2030-04-01' });
  await page.save();
  assert.deepEqual(writes.shift(), ['/vaccinations/doses/3/appointment', 'PATCH', { date: '2030-04-01' }, babyId]);
  plan.settings.enabled = true;
  assert.equal(vaccinationDetail(plan).upcoming, undefined);
  plan.doses[2].notifications[2].active = true;
  assert.equal(vaccinationDetail(plan).upcoming.doseId, 3);
  plan.completed = 3;
  assert.equal(vaccinationDetail(plan).upcoming, null);
});

test('vaccination edits stay in the sheet and undo requires explicit confirmation', async (t) => {
  const page = loadPage('vaccinations');
  const babyId = '1234567890abcdef';
  selectBaby(babyId);
  const original = global.wx;
  t.after(() => { global.wx = original; });
  let allow = false;
  global.wx = { ...original, showToast() {}, showModal(options) {
    assert.match(options.content, /测试疫苗 第 1 针/);
    assert.equal(options.confirmText, '确认撤销');
    options.success({ confirm: allow });
  } };
  const dose = { id: 16, title: '第 1 针', administeredAt: new Date('2025-02-03T10:20:00').toISOString() };
  page.setData({ babyId, selected: { name: '测试疫苗', doses: [dose], lastRecorded: dose.id } });
  const writes = [];
  t.mock.method(require('../dist/lib/api.js'), 'api', async (...args) => writes.push(args));
  t.mock.method(page, 'refresh', async () => {});
  const tap = { currentTarget: { dataset: { id: dose.id } } };
  page.editRecord(tap);
  assert.equal(page.data.editor, 'edit');
  assert.equal(page.data.date, '2025-02-03');
  assert.equal(page.data.editTime, '10:20');
  await page.undo();
  assert.equal(writes.length, 0);
  assert.equal(page.data.editor, 'edit');
  page.setData({ editTime: '12:34' });
  await page.save();
  assert.deepEqual(writes.shift(), ['/vaccinations/doses/16', 'PATCH',
    { administeredAt: new Date('2025-02-03T12:34:00').toISOString() }, babyId]);
  page.editRecord(tap);
  allow = true;
  await page.undo();
  assert.deepEqual(writes.shift(), ['/vaccinations/doses/16', 'DELETE', undefined, babyId]);
  assert.equal(page.data.editor, '');
});

test('home vaccination cards place only appointments from three days ahead through today before feeding', () => {
  const { vaccinationReminders } = require('../dist/lib/shared.js');
  const reminder = (daysLeft, phase = 'upcoming') => ({
    id: 8, doseId: daysLeft + 10, number: daysLeft + 2, daysLeft, date: '2026-12-17', phase,
  });
  const cards = vaccinationReminders([...[0, 1, 2, 3, 4, 7, 8, -1].map(day => reminder(day)),
    reminder(1, 'unbooked'), reminder(0, 'unbooked')]);
  assert.deepEqual(cards.priority.map(item => item.headline), ['今日接种', '明天接种', '还有 2 天', '还有 3 天']);
  assert.deepEqual(cards.regular.map(item => item.headline), ['还有 4 天', '还有 7 天', '预约已过期', '待预约接种']);
  assert.equal(cards.priority[1].dateLabel, '12月17日 周四');
  assert.deepEqual(cards.priority.map(item => item.tone), ['soon', 'soon', 'upcoming', 'upcoming']);
  const home = loadPage('home');
  const original = global.wx;
  const urls = [];
  try {
    global.wx = { ...original, navigateTo: ({ url }) => urls.push(url) };
    home.recordVaccine({ currentTarget: { dataset: { id: 8, dose: 10 } } });
    home.openVaccineReminder({ currentTarget: { dataset: { id: 8, appointment: 9 } } });
    assert.deepEqual(urls, ['/pages/record/index?kind=vaccination&plan=8&pending=10', '/pages/vaccinations/index?id=8&appointment=9']);
  } finally { global.wx = original; }
});

test('legacy dashboard resolves the booked first dose tomorrow without treating estimates as appointments', async () => {
  const { resolveVaccinationReminders, vaccinationReminders, vaccinationDetail } = require('../dist/lib/shared.js');
  const now = new Date(2026, 11, 16, 17, 5);
  const entry = { id: 9, name: '麻腮风疫苗', number: 1, date: '2026-12-17', phase: 'prepare' };
  const plan = { id: 9, doses: [{ id: 21, number: 1, administeredAt: null }],
    next: { doseId: 21, appointment: true, date: entry.date } };
  const load = async () => [plan];
  const resolved = await resolveVaccinationReminders([entry], load, now);
  const { priority, regular } = vaccinationReminders(resolved);
  assert.equal(regular.length, 0);
  assert.equal(priority[0].headline, '明天接种');
  assert.equal(priority[0].status, '已预约');
  assert.equal(priority[0].tone, 'soon');
  assert.equal(priority[0].doseId, 21);
  assert.equal(vaccinationDetail(plan).doses[0].state, '已预约');
  assert.equal(await resolveVaccinationReminders(resolved, () => assert.fail('extra fetch'), now), resolved);
  plan.next.appointment = false;
  assert.deepEqual(await resolveVaccinationReminders([entry], load, now), []);
  plan.doses[0].administeredAt = now.toISOString();
  assert.deepEqual(await resolveVaccinationReminders([entry], load, now), []);
  const template = readFileSync(join(root, 'pages/home/index.wxml'), 'utf8').split('<template name="vaccinationCards">')[1];
  assert.match(template, /data-id="{{item.id}}" bindtap="openVaccineReminder">详情/);
  assert.doesNotMatch(template, /全部计划|查看详情/);
});

test('delete vaccination confirms all records, guards against switching plans and clears the deep link', async (t) => {
  const page = loadPage('vaccinations');
  const babyId = '1234567890abcdef';
  selectBaby(babyId);
  const original = global.wx;
  t.after(() => { global.wx = original; });
  const selected = { id: 9, name: '测试疫苗', completed: 2 };
  const other = { id: 10, name: '保留疫苗', completed: 0 };
  page.setData({ id: 9, babyId, target: babyId, selected, plans: [selected, other] });
  let modal;
  global.wx = { ...original, showToast() {}, showModal(options) { modal = options; } };
  const writes = [];
  t.mock.method(require('../dist/lib/api.js'), 'api', async (...args) => writes.push(args));
  t.mock.method(page, 'refresh', async () => {});
  let pending = page.deletePlan();
  assert.match(modal.content, /测试疫苗.*共 2 条.*无法恢复/);
  modal.success({ confirm: false });
  await pending;
  pending = page.deletePlan();
  page.setData({ selected: other });
  modal.success({ confirm: true });
  await pending;
  assert.equal(writes.length, 0);
  page.setData({ selected });
  pending = page.deletePlan();
  modal.success({ confirm: true });
  await pending;
  assert.deepEqual(writes, [['/vaccinations/9', 'DELETE', undefined, babyId]]);
  assert.equal(page.data.selected, null);
  assert.equal(page.data.target, '');
  assert.deepEqual(page.data.visiblePlans, [other]);
});

test('vaccination management edits a draft and only submits changed pending dates', async (t) => {
  const page = loadPage('vaccinations');
  const babyId = '1234567890abcdef';
  selectBaby(babyId);
  const selected = { id: 7, name: '乙肝疫苗', completed: 1, doses: [
    { id: 12, number: 1, administeredAt: '2025-02-01T02:15:00Z' },
    { id: 13, number: 2, appointment: '2027-01-12' }, { id: 14, number: 3 },
  ] };
  page.setData({ selected, babyId });
  page.managePlan();
  assert.equal(page.data.editor, 'actions');
  page.cancel();
  assert.equal(page.data.editor, '');
  page.managePlan();
  page.editPlan();
  const draft = page.data.planDraft;
  assert.deepEqual(draft.appointments.map(item => item.doseId), [13, 14]);
  draft.name = '宝宝乙肝计划';
  draft.appointments[0].date = '';
  assert.equal(selected.doses[1].appointment, '2027-01-12');
  const writes = [];
  t.mock.method(require('../dist/lib/api.js'), 'api', async (...args) => writes.push(args));
  t.mock.method(page, 'refresh', async () => {});
  const original = global.wx;
  global.wx = { ...original, showToast() {} };
  t.after(() => { global.wx = original; });
  await page.save();
  assert.deepEqual(writes, [['/vaccinations/7/plan', 'PATCH',
    { name: draft.name, appointments: [{ doseId: 13, date: null }] }, babyId]]);
});

test('vaccination dose count appends at the end and protects recorded or booked doses', () => {
  const page = loadPage('vaccinations');
  const { vaccinationPlanChanges } = require('../dist/lib/shared.js');
  const selected = { id: 8, name: '测试疫苗', doses: [
    { id: 10, number: 1, administeredAt: '2025-02-01T02:15:00Z' },
    { id: 11, number: 2, appointment: '2027-01-12' }, { id: 12, number: 3 },
  ] };
  const step = value => page.adjustCount({ currentTarget: { dataset: { step: value } } });
  page.setData({ selected });
  page.editPlan();
  step(-1);
  assert.equal(page.data.planDraft.count, 3);
  step(1);
  assert.equal(page.data.planDraft.count, 4);
  assert.equal(page.data.planDraft.appointments.at(-1).title, '第 4 针');
  assert.deepEqual(vaccinationPlanChanges(page.data.planDraft), {
    name: selected.name, originalDoseCount: 3, doseCount: 4, addedAppointments: [{ date: null }], appointments: [],
  });
  step(-1);
  assert.deepEqual(vaccinationPlanChanges(page.data.planDraft), { name: selected.name, appointments: [] });
  selected.doses[0].administeredAt = null;
  page.editPlan();
  step(-1);
  step(-1);
  assert.equal(page.data.planDraft.count, 2);
  assert.equal(page.data.planDraft.appointments[1].date, '2027-01-12');
  step(1);
  assert.equal(page.data.planDraft.appointments[2].doseId, 12);
  for (let i = 0; i < 20; i++) step(1);
  assert.equal(page.data.planDraft.count, 20);
});

test('reading either document never opts in and only explicit consent enables WeChat login', async (t) => {
  const page = loadPage('login');
  const documents = [];
  const lib = require('../dist/lib/api.js');
  const original = global.wx;
  global.wx = { ...original, showModal: ({ title }) => documents.push(title), showToast() {} };
  t.after(() => { global.wx = original; });
  const signIn = t.mock.method(lib, 'login', async () => {});
  t.mock.method(lib, 'babyContext', async () => null);
  const browse = t.mock.method(lib, 'enterGuest', () => {});
  assert.equal(page.data.agreed, false);
  page.showAgreement();
  page.showPrivacy();
  assert.deepEqual(documents, ['用户服务协议', '隐私政策']);
  await page.submit();
  assert.equal(signIn.mock.callCount(), 0);
  page.guest();
  assert.equal(browse.mock.callCount(), 1);
  page.changeConsent({ detail: { value: ['agree'] } });
  page.changeConsent({ detail: { value: [] } });
  await page.submit();
  assert.equal(signIn.mock.callCount(), 0);
  page.changeConsent({ detail: { value: ['agree'] } });
  assert.equal(signIn.mock.callCount(), 0);
  await page.submit();
  assert.equal(signIn.mock.callCount(), 1);
  assert.equal(loadPage('login').data.agreed, false);
});

test('the login page offers guest browsing and guards guest actions with a login prompt', async (t) => {
  const lib = require('../dist/lib/api.js');
  const originalWx = global.wx;
  const loginPage = loadPage('login');
  const template = readFileSync(join(root, 'pages/login/index.wxml'), 'utf8');
  assert.match(template, /微信一键登录/);
  assert.match(template, /bindtap="guest"/);
  assert.match(template, /游客浏览/);
  assert.equal(typeof loginPage.guest, 'function');

  lib.clearSession();
  let modal;
  let target;
  global.wx = {
    ...originalWx,
    navigateTo: ({ url }) => { target = url; },
    showModal: (options) => { modal = options; },
    showToast: () => {},
  };
  t.after(() => {
    global.wx = originalWx;
    lib.clearSession();
  });

  lib.enterGuest();
  assert.equal(lib.isGuest(), true);
  assert.equal(lib.hasSession(), false);
  assert.equal(navigation.at(-1), '/pages/home/index');

  const redirects = navigation.length;
  assert.equal(await lib.babyContext(), null);
  assert.equal(navigation.length, redirects, 'guest pages must not be redirected back to login');

  const pending = lib.api('/foods', 'POST', { name: 'guest' });
  await assert.rejects(pending, /请先登录/);
  assert.equal(modal.title, '需要登录');
  modal.success({ confirm: false });
  assert.equal(target, undefined, 'cancel keeps the guest on the current page');

  assert.equal(lib.requireLogin('/pages/history/index'), false);
  assert.equal(modal.title, '需要登录');
  modal.success({ confirm: true });
  assert.equal(target, '/pages/login/index?next=%2Fpages%2Fhistory%2Findex');
});
