import { applyAppearance, isDarkAppearance } from '../../lib/appearance';
import { babyContext, logout, report } from '../../lib/api';

Page({
  data: {},
  async onShow() {
    applyAppearance(this, 'detail');
    this.setData({ night: isDarkAppearance() });
    try {
      const context = await babyContext(false);
      if (context?.baby) wx.switchTab({ url: '/pages/home/index' });
    } catch (error) { report(error); }
  },
  add() { wx.navigateTo({ url: '/pages/baby/index' }); },
  bindBaby() { wx.navigateTo({ url: '/pages/family/index' }); },
  logout,
});
