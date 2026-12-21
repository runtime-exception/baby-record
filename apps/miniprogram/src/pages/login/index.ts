import { applyAppearance } from '../../lib/appearance';
import { login, report } from '../../lib/api';

Page({
  onShow() { applyAppearance(this); },
  data: { scene: '', expiryBaby: '', vaccinationBaby: '', vaccinationPlan: 0, next: '', intent: '', busy: false },
  cancelled: false,
  onLoad(query: { scene?: string; expiryBaby?: string; vaccinationBaby?: string; vaccinationPlan?: string; next?: string; intent?: string }) {
    const vaccinationPlan = Number(query.vaccinationPlan);
    this.setData({ scene: query.scene || '', next: query.next || '', intent: query.intent || '', expiryBaby: query.expiryBaby || '', vaccinationBaby: query.vaccinationBaby || '',
      vaccinationPlan: Number.isSafeInteger(vaccinationPlan) && vaccinationPlan >= 0 ? vaccinationPlan : 0 });
  },
  onUnload() { this.cancelled = true; },
  cancel() {
    if (this.cancelled) return;
    this.cancelled = true;
    wx.navigateBack({ fail: () => wx.switchTab({ url: '/pages/home/index' }) });
  },
  async submit() {
    if (this.data.busy || this.cancelled) return;
    this.setData({ busy: true });
    try {
      if (!await login(() => !this.cancelled) || this.cancelled) return;
      if (this.data.scene) {
        wx.reLaunch({ url: '/pages/web-login/index?scene=' + encodeURIComponent(this.data.scene) });
        return;
      }
      if (/^[a-f0-9]{16}$/.test(this.data.vaccinationBaby)) {
        wx.reLaunch({ url: '/pages/vaccinations/index?babyId=' + this.data.vaccinationBaby + '&id=' + this.data.vaccinationPlan });
        return;
      }
      if (/^[a-f0-9]{16}$/.test(this.data.expiryBaby)) {
        wx.reLaunch({ url: '/pages/opened-items/index?babyId=' + this.data.expiryBaby });
        return;
      }
      if (this.data.next === 'onboarding') {
        wx.reLaunch({ url: '/pages/' + (this.data.intent === 'bind' ? 'family' : 'baby') + '/index' });
        return;
      }
      wx.reLaunch({ url: '/pages/home/index' });
    } catch (error) { if (!this.cancelled) report(error); }
    finally { if (!this.cancelled) this.setData({ busy: false }); }
  },
});
