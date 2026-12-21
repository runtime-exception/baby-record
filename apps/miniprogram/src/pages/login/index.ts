import { applyAppearance } from '../../lib/appearance';
import { babyContext, enterGuest, login, report } from '../../lib/api';

Page({
  onShow() { applyAppearance(this); },
  data: { scene: '', expiryBaby: '', vaccinationBaby: '', vaccinationPlan: 0, next: '', busy: false, agreed: false },
  onLoad(query: { scene?: string; expiryBaby?: string; vaccinationBaby?: string; vaccinationPlan?: string; next?: string }) {
    const vaccinationPlan = Number(query.vaccinationPlan);
    this.setData({ scene: query.scene || '', expiryBaby: query.expiryBaby || '', vaccinationBaby: query.vaccinationBaby || '',
      vaccinationPlan: Number.isSafeInteger(vaccinationPlan) && vaccinationPlan >= 0 ? vaccinationPlan : 0,
      next: query.next?.startsWith('/') ? decodeURIComponent(query.next) : '' });
  },
  guest() { if (!this.data.busy) enterGuest(); },
  changeConsent(event: WxSelection) {
    this.setData({ agreed: event.detail.value.includes('agree') });
  },
  showAgreement() {
    wx.showModal({ title: '用户服务协议', content: '你可以选择游客浏览。使用微信登录后，可创建宝宝档案或申请访问已有档案。请仅在获得监护人授权的范围内填写和管理宝宝信息，妥善保管档案 ID。管理员可审核申请和移除成员。', showCancel: false, confirmText: '关闭' });
  },
  showPrivacy() {
    wx.showModal({ title: '隐私政策', content: '选择微信登录后，我们使用微信账号标识（OpenID）识别账号，并在本机保存登录凭证。你填写的宝宝档案、喂养、睡眠和接种等记录会保存在服务器上，获准访问该档案的家庭成员可以查看。请在获得监护人同意后填写。你可以在「我的」管理档案或退出登录，也可以不勾选协议，使用游客模式浏览。', showCancel: false, confirmText: '关闭' });
  },
  async submit() {
    if (this.data.busy) return;
    if (!this.data.agreed) {
      wx.showToast({ title: '请先阅读并勾选同意协议', icon: 'none' });
      return;
    }
    this.setData({ busy: true });
    try {
      await login();
      if (this.data.scene) {
        wx.reLaunch({ url: '/pages/web-login/index?scene=' + encodeURIComponent(this.data.scene) });
        return;
      }
      if (/^[a-f0-9]{16}$/.test(this.data.vaccinationBaby)) {
        wx.reLaunch({ url: '/pages/vaccinations/index?babyId=' + this.data.vaccinationBaby + '&id=' + this.data.vaccinationPlan });
        return;
      }
      if (/^[a-f0-9]{16}$/.test(this.data.expiryBaby)) {
        wx.reLaunch({ url: '/pages/opened-items/index?babyId=' + this.data.expiryBaby + '&filter=all' });
        return;
      }
      const context = await babyContext(false);
      if (context?.baby && this.data.next) {
        wx.reLaunch({ url: this.data.next });
        return;
      }
      wx.reLaunch({ url: context?.baby ? '/pages/home/index' : '/pages/onboarding/index' });
    } catch (error) { report(error); }
    finally { this.setData({ busy: false }); }
  },
});
