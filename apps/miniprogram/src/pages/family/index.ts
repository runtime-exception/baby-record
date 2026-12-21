import { USER_ROLE_LABELS, type FamilyApplication, type UserRole } from '@baby-record/shared';
import { api, babyContext, explain, report } from '../../lib/api';
import { applyAppearance, isDarkAppearance } from '../../lib/appearance';

const roles = Object.keys(USER_ROLE_LABELS) as UserRole[];
const statusLabels: Record<FamilyApplication['status'], string> = {
  PENDING: '等待审批',
  REJECTED: '已拒绝',
  REMOVED: '已移除',
};

Page({
  data: {
    babyId: '', roleIndex: 0, labels: ['请选择', ...roles.map((role) => USER_ROLE_LABELS[role])], busy: false,
    loading: true, error: '', hasBaby: false,
    applications: [] as (FamilyApplication & { label: string })[],
  },
  refreshRevision: 0,
  onShow() { applyAppearance(this, 'detail'); this.setData({ night: isDarkAppearance() }); void this.refresh(); },
  onUnload() { this.refreshRevision++; },
  async onPullDownRefresh() { try { await this.refresh(); } finally { wx.stopPullDownRefresh(); } },
  back() {
    wx.navigateBack({ fail: () => wx.reLaunch({ url: '/pages/onboarding/index' }) });
  },
  goHome() { wx.switchTab({ url: '/pages/home/index' }); },
  field(event: WxInput) { this.setData({ babyId: event.detail.value }); },
  explainId() {
    wx.showModal({
      title: '如何获取宝宝 ID？',
      content: '请让宝宝管理员打开「我的」，点击宝宝头像旁的编辑按钮，在「编辑宝宝」顶部复制 16 位宝宝 ID，发给你后点击「粘贴」。',
      showCancel: false, confirmText: '知道了',
    });
  },
  pasteId() {
    if (this.data.busy) return;
    const previous = this.data.babyId;
    wx.getClipboardData({
      success: ({ data }) => {
        if (this.data.busy || this.data.babyId !== previous) return;
        const babyId = data.trim().toLowerCase();
        if (!/^[a-f0-9]{16}$/.test(babyId)) return report(new Error('请先复制 16 位宝宝 ID'));
        this.setData({ babyId });
      },
      fail: () => report(new Error('无法读取剪贴板，请手动输入宝宝 ID')),
    });
  },
  setRole(event: WxInput) { this.setData({ roleIndex: Number(event.detail.value) }); },
  async refresh() {
    const request = ++this.refreshRevision;
    this.setData({ loading: true, error: '' });
    try {
      const context = await babyContext(false);
      if (!context || request !== this.refreshRevision) return;
      const applications = await api<FamilyApplication[]>('/family/applications');
      if (request !== this.refreshRevision) return;
      this.setData({
        hasBaby: !!context.baby,
        applications: applications.map((item) => ({ ...item, label: statusLabels[item.status] })),
      });
    } catch (error) {
      if (request === this.refreshRevision) this.setData({ error: explain(error) });
    } finally {
      if (request === this.refreshRevision) this.setData({ loading: false });
    }
  },
  async submit() {
    if (this.data.busy) return;
    const babyId = this.data.babyId.trim().toLowerCase();
    const role = roles[this.data.roleIndex - 1];
    if (!/^[a-f0-9]{16}$/.test(babyId) || !role) {
      return report(new Error('请填写 16 位宝宝 ID 并选择与宝宝的关系'));
    }
    this.setData({ busy: true });
    try {
      await api('/family/applications', 'POST', { babyId, role });
      this.setData({ babyId: '', roleIndex: 0 });
      wx.showToast({ title: '访问申请已提交', icon: 'success' });
      await this.refresh();
    } catch (error) { report(error); }
    finally { this.setData({ busy: false }); }
  },
});
