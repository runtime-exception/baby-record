import { expect, test, type Page } from '@playwright/test';

const response = (data: unknown) => ({ json: { code: 0, data } });
const baby = {
  id: '0000000000000001', name: '测试宝宝', age: { monthAgeText: '9个月2天' },
  membership: { creatorId: 1, role: 'DAD', name: '爸爸', isAdmin: true },
};

async function mockSession(page: Page) {
  await page.route('**/api/v1/auth/status', route => route.fulfill(response({ authenticated: true })));
  await page.route('**/api/v1/babies', route => route.fulfill(response([baby])));
}

test('record filtering confirms multiple categories and can return to all records', async ({ page }) => {
  await mockSession(page);
  const time = new Date().toISOString();
  await page.route('**/api/v1/records/range?*', route => route.fulfill(response({
    feeding: [{ id: 1, feedingTime: time, foods: [], feedingType: 'FORMULA' }],
    diaper: [{ id: 2, changeTime: time, type: 'PEE' }],
    temperature: [{ id: 3, measureTime: time, temperature: 36.8 }],
    sleep: [], supplement: [], activity: [], foodAllergy: [], growth: [],
  })));
  await page.goto('/record');
  const sheet = page.getByRole('dialog');
  await expect(page.getByText('换纸尿裤', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: '筛选' }).click();
  await sheet.getByRole('button', { name: '喂养', exact: true }).click();
  await sheet.getByRole('button', { name: '体温', exact: true }).click();
  await sheet.getByRole('button', { name: '取消' }).click();
  await expect(page.getByText('换纸尿裤', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: '筛选' }).click();
  await sheet.getByRole('button', { name: '喂养', exact: true }).click();
  await sheet.getByRole('button', { name: '体温', exact: true }).click();
  await sheet.getByRole('button', { name: '确定' }).click();
  await expect(page.getByText('换纸尿裤', { exact: true })).toHaveCount(0);
  await expect(page.getByText('喂养', { exact: true })).toBeVisible();
  await expect(page.getByText('体温', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: '全部', exact: true }).click();
  await expect(page.getByText('换纸尿裤', { exact: true })).toBeVisible();

  await page.getByRole('button', { name: '添加记录' }).click();
  const add = sheet.getByRole('button', { name: '洗澡', exact: true });
  await expect(add).toBeVisible();
  await add.click();
  await expect(page).toHaveURL(/\/record\/activity\?category=bath$/);
  await expect(page.getByRole('button', { name: '保存记录' })).toBeVisible();
});

test('opened item editing prefills fields and cancelling preserves the saved values', async ({ page }) => {
  await mockSession(page);
  let item = { id: 9, name: '米粉', openedAt: '2025-12-01T00:00:00.000Z', expiresAt: '2025-12-08T00:00:00.000Z', shelfLife: 7, unit: 'day' };
  const writes: unknown[] = [];
  await page.route('**/api/v1/opened-items', route => {
    expect(route.request().headers()['x-baby-id']).toBe(baby.id);
    return route.fulfill(response({ items: [item] }));
  });
  await page.route('**/api/v1/opened-items/9', route => {
    expect(route.request().headers()['x-baby-id']).toBe(baby.id);
    expect(route.request().method()).toBe('PATCH');
    const values = route.request().postDataJSON();
    writes.push(values);
    item = { ...item, ...values };
    return route.fulfill(response(item));
  });
  await page.goto('/profile/opened-items');
  await expect(page.getByRole('heading', { name: '开封物品' })).toBeVisible();
  const sheet = page.getByRole('dialog');
  await expect(sheet).toHaveCount(0);
  await page.getByRole('button', { name: /米粉/ }).click();
  const name = sheet.getByPlaceholder('输入物品名称');
  await expect(name).toHaveValue('米粉');
  await expect(sheet.getByPlaceholder('按包装标注填写')).toHaveValue('7');
  await name.fill('临时名称');
  await sheet.getByRole('button', { name: '取消' }).click();
  expect(writes).toHaveLength(0);
  await page.getByRole('button', { name: '编辑', exact: true }).click();
  await expect(name).toHaveValue('米粉');
  await name.fill('辅食米粉');
  await sheet.getByRole('button', { name: '保存' }).click();
  await expect(sheet).toHaveCount(0);
  await expect(page.getByRole('button', { name: /辅食米粉/ })).toBeVisible();
  expect(writes).toEqual([{ name: '辅食米粉', openedAt: '2025-12-01T00:00:00.000Z', shelfLife: 7, unit: 'day' }]);

  await page.getByRole('button', { name: '添加物品' }).click();
  await expect(name).toHaveValue('');
});

test('scheduled task selection keeps draft choices and aligns confirmation to the right', async ({ page }) => {
  await mockSession(page);
  await page.route('**/api/v1/scheduled-tasks', route => {
    expect(route.request().headers()['x-baby-id']).toBe(baby.id);
    if (route.request().method() === 'GET') return route.fulfill(response([]));
    expect(route.request().postDataJSON()).toEqual({ kind: 'COMPLEMENTARY_FOOD', time: '12:00', remark: '', foodIds: [1, 2] });
    return route.fulfill(response({ id: 10 }));
  });
  await page.route('**/api/v1/foods?*', route => route.fulfill(response([
    { id: 1, name: '米粉', isActive: true }, { id: 2, name: '南瓜', isActive: true },
  ])));
  await page.route('**/api/v1/supplement-configs?*', route => route.fulfill(response([
    { id: 7, name: '铁剂', isActive: true, defaultAmount: '1', defaultUnit: '滴' },
  ])));
  await page.goto('/profile/scheduled-tasks');
  await page.getByRole('button', { name: '添加任务' }).click();
  const sheet = page.getByRole('dialog');
  await sheet.getByRole('button', { name: '请选择补剂' }).click();
  const title = sheet.getByRole('heading', { name: '选择补剂' });
  const confirm = sheet.getByRole('button', { name: '确定' });
  await expect(title).toBeVisible();
  const confirmBounds = await confirm.boundingBox();
  const titleBounds = await title.boundingBox();
  expect(confirmBounds!.x).toBeGreaterThan(titleBounds!.x + titleBounds!.width);
  await sheet.getByRole('button', { name: '铁剂' }).click();
  await confirm.click();
  await expect(sheet.getByPlaceholder('剂量')).toHaveValue('1');
  await sheet.getByRole('button', { name: '辅食', exact: true }).click();
  await sheet.getByRole('button', { name: '请选择辅食' }).click();
  await sheet.getByRole('button', { name: '米粉' }).click();
  await sheet.getByRole('button', { name: '南瓜' }).click();
  await confirm.click();
  await expect(sheet.getByRole('button', { name: '米粉、南瓜' })).toBeVisible();
  await sheet.getByRole('button', { name: '保存' }).click();
  await expect(sheet).toHaveCount(0);
});

test('vaccination management records the next dose and shows completion', async ({ page }) => {
  await mockSession(page);
  const name = '测试四剂疫苗';
  const doses = [1, 2, 3, 4].map((number) => ({
    number, id: 20 + number, label: '', interval: '', oral: false,
    administeredAt: number === 4 ? null : '2026-01-01T00:00:00Z',
  }));
  let plan = {
    id: 1, name, completed: 3, paused: false, overlap: false, doses,
    next: { doseId: 24, number: 4, date: '2026-02-01', appointment: false, notifications: [] } as object | null,
  };
  await page.route('**/api/v1/vaccinations', (route) => {
    expect(route.request().headers()['x-baby-id']).toBe(baby.id);
    return route.fulfill(response([plan]));
  });
  await page.route('**/api/v1/vaccinations/doses/24', (route) => {
    expect(route.request().method()).toBe('POST');
    const { administeredAt } = route.request().postDataJSON();
    expect(Number.isFinite(Date.parse(administeredAt))).toBe(true);
    doses[3].administeredAt = administeredAt;
    plan = { ...plan, completed: 4, next: null };
    return route.fulfill(response({ id: 24 }));
  });
  await page.route('**/api/v1/records/range?*', (route) => route.fulfill(response({
    feeding: [], diaper: [], sleep: [], supplement: [], activity: [], temperature: [], foodAllergy: [], growth: [],
    vaccination: plan.completed === 4 ? [{ id: 24, name, number: 4, oral: false, administeredAt: doses[3].administeredAt }] : [],
  })));

  await page.goto('/profile/vaccinations');
  await expect(page.getByText('3/4', { exact: false })).toHaveClass(/text-\[#8a5d00\]/);
  await page.getByRole('link', { name: new RegExp(name) }).click();
  await expect(page.getByRole('progressbar')).toHaveAttribute('aria-valuenow', '3');
  await expect(page.getByRole('switch')).toHaveCount(4);
  const fourth = page.getByRole('article').filter({ hasText: '第 4 针' });
  await expect(fourth.getByText('未预约')).toBeVisible();
  await fourth.getByRole('button', { name: '设置预约' }).click();
  await expect(page.getByRole('dialog')).toContainText('第 4 针预约');
  await page.getByRole('dialog').getByRole('button', { name: '取消' }).click();
  await page.goto('/record');
  await page.getByRole('button', { name: '添加记录' }).click();
  await page.getByRole('dialog').getByRole('button', { name: '疫苗接种' }).click();
  await page.getByLabel('选择疫苗').selectOption('1');
  await expect(page.getByText('本次记录 第 4 针，共 4 剂')).toBeVisible();
  await page.getByRole('button', { name: '保存记录' }).click();
  await expect(page.getByText(name + ' · 第 4 针')).toBeVisible();
  await page.goto('/profile/vaccinations');
  await expect(page.getByText('4/4', { exact: false })).toHaveClass(/text-ios-green/);
});

test('vaccination appointments and pending records stay on the chosen dose', async ({ page }) => {
  await mockSession(page);
  const settings = { enabled: true, week: false, prepare: true, today: true, time: '08:00' };
  const doses = [1, 2].map((number) => ({
    id: number + 90, number, administeredAt: null, label: '', interval: '', appointment: '', notifications: [],
  }));
  await page.route('**/api/v1/vaccinations', route => route.fulfill(response([{
    id: 8, name: '双剂疫苗', completed: 0, settings, doses, next: { doseId: 91, number: 1 },
  }])));
  await page.route('**/api/v1/vaccinations/8/reminders', route => {
    Object.assign(settings, route.request().postDataJSON());
    return route.fulfill(response({ id: 8 }));
  });
  await page.route('**/api/v1/vaccinations/doses/92/appointment', route => {
    doses[1].appointment = route.request().postDataJSON().date;
    return route.fulfill(response({ id: 92 }));
  });
  await page.goto('/profile/vaccinations?id=8');
  const master = page.getByRole('switch', { name: '微信接种提醒' });
  const week = page.getByRole('switch', { name: '预约前 7 天提醒' });
  await master.click();
  await expect(week).toBeDisabled();
  await master.click();
  await expect(week).toBeEnabled();
  await expect(week).not.toBeChecked();
  const second = page.getByRole('article').nth(1);
  await second.getByText('设置预约').click();
  const sheet = page.getByRole('dialog');
  await sheet.locator('input[type=date]').fill('2030-06-01');
  await sheet.getByText('保存').click();
  await expect(second).toContainText('2030-06-01');
  await expect(page.getByRole('article').first()).toContainText('未预约');
  await second.getByText('记录接种').click();
  await expect(page.getByText('本次记录 第 2 针，共 2 剂')).toBeVisible();
});
