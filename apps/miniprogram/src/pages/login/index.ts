import { applyAppearance } from '../../lib/appearance';
import { babyContext, login, report } from '../../lib/api';

Page({
  onShow() { applyAppearance(this); },
  data: { scene: '', expiryBaby: '', busy: false },
  onLoad(query: { scene?: string; expiryBaby?: string }) { this.setData({ scene: query.scene || '', expiryBaby: query.expiryBaby || '' }); },
  async submit() {
    if (this.data.busy) return;
    this.setData({ busy: true });
    try {
      await login();
      if (this.data.scene) {
        wx.reLaunch({ url: '/pages/web-login/index?scene=' + encodeURIComponent(this.data.scene) });
        return;
      }
      if (/^[a-f0-9]{16}$/.test(this.data.expiryBaby)) {
        wx.reLaunch({ url: '/pages/opened-items/index?babyId=' + this.data.expiryBaby });
        return;
      }
      const context = await babyContext(false);
      wx.reLaunch({ url: context?.baby ? '/pages/home/index' : '/pages/onboarding/index' });
    } catch (error) { report(error); }
    finally { this.setData({ busy: false }); }
  },
});
