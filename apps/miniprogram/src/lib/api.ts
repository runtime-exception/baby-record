import type { ApiResponse, MemberBaby } from '@baby-record/shared';
import { apiBase } from './config';

type VaccinationLoginTarget = { babyId: string; planId: number };

type Method = 'GET' | 'POST' | 'PATCH' | 'DELETE';
const tokenKey = 'baby-record:wechat-session';
const babyKey = 'baby-record:baby-id';
const guestKey = 'baby-record:guest-mode';
let token = String(wx.getStorageSync(tokenKey) ?? '');
let babyId = String(wx.getStorageSync(babyKey) ?? '');
let sessionRevision = 0;
let scopeRevision = 0;
let loginPrompting = false;

export function currentBabyId() { return babyId; }
export function hasSession() { return Boolean(token); }
export function isGuest() { return !token && Boolean(wx.getStorageSync(guestKey)); }
export function openLogin(next = '') {
  const query = next ? '?next=' + encodeURIComponent(next) : '';
  wx.navigateTo({ url: '/pages/login/index' + query });
}
export function requireLogin(next = '') {
  if (hasSession()) return true;
  if (loginPrompting) return false;
  loginPrompting = true;
  wx.showModal({
    title: '需要登录',
    content: '登录后才能添加、保存或修改宝宝数据',
    confirmText: '去登录',
    cancelText: '取消',
    success(result) {
      loginPrompting = false;
      if (result.confirm) openLogin(next);
    },
    fail() { loginPrompting = false; },
  });
  return false;
}
export function enterGuest() {
  token = '';
  sessionRevision++;
  scopeRevision++;
  wx.removeStorageSync(tokenKey);
  selectBaby('');
  wx.setStorageSync(guestKey, true);
  wx.reLaunch({ url: '/pages/home/index' });
}
export function revision() { return scopeRevision; }
export function isCurrentBaby(id: string | number | null | undefined) {
  return String(id ?? '') === babyId;
}

export function selectBaby(id: string | number | null | undefined) {
  const next = String(id ?? '');
  if (babyId === next) return;
  babyId = next;
  scopeRevision++;
  if (next) wx.setStorageSync(babyKey, next);
  else wx.removeStorageSync(babyKey);
}

export function clearSession() {
  token = '';
  sessionRevision++;
  scopeRevision++;
  wx.removeStorageSync(tokenKey);
  wx.removeStorageSync(guestKey);
  selectBaby('');
}

class ApiError extends Error {
  constructor(readonly code: number, message: string) { super(message); }
}

function requestMessage(message?: string) {
  const text = String(message ?? '').trim();
  if (!text) return '请求失败，请稍后重试';
  if (/^Cannot\s+DELETE\s+\//i.test(text)) return '删除功能暂不可用，请稍后再试';
  if (/^Cannot\s+(GET|POST|PATCH|PUT)\s+\//i.test(text) || /^Not Found$/i.test(text)) {
    return '该功能暂不可用，请稍后重试';
  }
  if (/^Internal server error$/i.test(text)) return '服务暂时不可用，请稍后重试';
  return text;
}

export function explain(error: unknown) {
  return error instanceof Error ? error.message : '网络异常，请稍后重试';
}

export function report(error: unknown) {
  wx.showToast({ title: explain(error), icon: 'none' });
}

export function api<T>(path: string, method: Method = 'GET', data?: object, scope = babyId, expiryBaby?: string, vaccination?: VaccinationLoginTarget): Promise<T> {
  if (!token && method !== 'GET' && !path.startsWith('/auth/')) {
    requireLogin();
    return Promise.reject(new Error('请先登录'));
  }
  const session = sessionRevision;
  const selected = scopeRevision;
  return new Promise((resolve, reject) => wx.request<ApiResponse<T>>({
    url: apiBase + path, method, data, timeout: 15000,
    header: { ...(token && { Authorization: 'Bearer ' + token }), ...(scope && { 'X-Baby-Id': String(scope) }) },
    success(res) {
      if (session !== sessionRevision || selected !== scopeRevision) return reject(new Error('页面已切换'));
      if (res.statusCode === 401 && path !== '/auth/wechat' && path !== '/auth/status') {
        clearSession();
        const redirect = path.startsWith('/auth/web/') && 'scene' in (data ?? {})
          ? '?scene=' + encodeURIComponent((data as { scene: string }).scene) : vaccinationLoginQuery(vaccination) || expiryLoginQuery(expiryBaby);
        wx.reLaunch({ url: '/pages/login/index' + redirect });
      }
      if (res.data?.code === 0) resolve(res.data.data);
      else reject(new ApiError(res.data?.code ?? 0, requestMessage(res.data?.message)));
    },
    fail: (error) => reject(new Error(error.errMsg)),
  }));
}

export async function login() {
  const code = await new Promise<string>((resolve, reject) => wx.login({
    success: (result) => result.code ? resolve(result.code) : reject(new Error('微信未返回登录凭证')),
    fail: (error) => reject(new Error(error.errMsg)),
  }));
  const result = await api<{ token: string }>('/auth/wechat', 'POST', { code });
  clearSession();
  token = result.token;
  wx.setStorageSync(tokenKey, token);
  wx.removeStorageSync(guestKey);
}

function expiryLoginQuery(id?: string) {
  return id && /^[a-f0-9]{16}$/.test(id) ? '?expiryBaby=' + id : '';
}

function vaccinationLoginQuery(target?: VaccinationLoginTarget) {
  return target && /^[a-f0-9]{16}$/.test(target.babyId) && Number.isSafeInteger(target.planId) && target.planId >= 0
    ? '?vaccinationBaby=' + target.babyId + '&vaccinationPlan=' + target.planId : '';
}

export async function babyContext(requireBaby = true, loginScene?: string, expiryBaby?: string, vaccination?: VaccinationLoginTarget) {
  if (!token) {
    if (!isGuest()) {
      wx.reLaunch({ url: '/pages/login/index' + (loginScene ? '?scene=' + encodeURIComponent(loginScene) : vaccinationLoginQuery(vaccination) || expiryLoginQuery(expiryBaby)) });
    }
    return null;
  }
  const list = await api<MemberBaby[]>('/babies', 'GET', undefined, babyId, expiryBaby, vaccination);
  const baby = list.find((item) => String(item.id) === babyId) ?? list[0] ?? null;
  selectBaby(baby?.id);
  if (!baby && requireBaby) wx.reLaunch({ url: '/pages/onboarding/index' });
  return { baby, list };
}

export async function logout() {
  try { if (token) await api('/auth/logout', 'POST'); }
  finally {
    clearSession();
    wx.reLaunch({ url: '/pages/login/index' });
  }
}

export function uploadAvatar(id: string, file: string) {
  return new Promise<void>((resolve, reject) => wx.uploadFile({
    url: apiBase + '/babies/' + id + '/avatar', filePath: file, name: 'file',
    header: { Authorization: 'Bearer ' + token },
    success: (res) => {
      try {
        const result = JSON.parse(res.data) as ApiResponse<unknown>;
        if (result.code !== 0) throw new Error(result.message || '头像上传失败');
        resolve();
      } catch (error) { reject(error); }
    },
    fail: (error) => reject(new Error(error.errMsg)),
  }));
}

const DATA_AVATAR = /^data:image\/(jpeg|png|gif|webp);base64,([A-Za-z0-9+/=]+)$/;

/** 微信 <image> 对长 Base64 兼容性不稳定，统一落成本地文件再渲染。 */
function cacheDataAvatar(path: string) {
  const matched = DATA_AVATAR.exec(path);
  if (!matched) return Promise.resolve('');
  const payload = matched[2];
  let hash = 2166136261;
  for (let index = 0; index < payload.length; index++) {
    hash = Math.imul(hash ^ payload.charCodeAt(index), 16777619) >>> 0;
  }
  const extension = matched[1] === 'jpeg' ? 'jpg' : matched[1];
  const filePath = `${wx.env.USER_DATA_PATH}/baby-avatar-${hash.toString(36)}-${payload.length}.${extension}`;
  return new Promise<string>((resolve) => {
    const manager = wx.getFileSystemManager();
    manager.access({
      path: filePath,
      success: () => resolve(filePath),
      fail: () => manager.writeFile({
        filePath,
        data: payload,
        encoding: 'base64',
        success: () => resolve(filePath),
        fail: () => resolve(path),
      }),
    });
  });
}

export function avatarSource(path: string | null) {
  if (!path) return Promise.resolve('');
  if (path.startsWith('data:')) return cacheDataAvatar(path);
  return new Promise<string>((resolve) => wx.downloadFile({
    url: apiBase + '/' + path, header: { Authorization: 'Bearer ' + token },
    success: (res) => resolve(res.statusCode === 200 ? res.tempFilePath : ''),
    fail: () => resolve(''),
  }));
}
