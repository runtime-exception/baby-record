import { applyAppearance, isDarkAppearance } from '../../lib/appearance';
import { USER_ROLE_LABELS, type FamilyMember } from '@baby-record/shared';
import { api, babyContext, explain, isCurrentBaby, report } from '../../lib/api';
import { confirm } from '../../lib/format';

function memberRow(item: FamilyMember) {
  const role = USER_ROLE_LABELS[item.role];
  const name = item.name.trim();
  const description = item.isAdmin ? '主管理员' : item.role.startsWith('GRAND') ? '长辈成员' : '共同记录者';
  return {
    ...item, title: name && name !== role ? name + ' · ' + role : role,
    avatar: '/assets/members/' + item.role + '.png',
    subtitle: item.status === 'PENDING' ? '申请访问宝宝档案' : description + ' · 微信已绑定',
  };
}

Page({
  data: { babyId: '', babyName: '', age: '', count: 0, admin: false, members: [] as ReturnType<typeof memberRow>[],
    busy: false, dark: false, loading: true, error: '' },
  revision: 0,
  onShow() { applyAppearance(this, 'detail'); this.setData({ dark: isDarkAppearance() }); void this.refresh(); },
  back() { wx.navigateBack(); },
  async onPullDownRefresh() { try { await this.refresh(); } finally { wx.stopPullDownRefresh(); } },
  async refresh() {
    const revision = ++this.revision;
    this.setData({ loading: !this.data.babyId, error: '' });
    try {
      const result = await babyContext();
      const baby = result?.baby;
      if (!baby || revision !== this.revision) return;
      const members = await api<FamilyMember[]>('/family/' + baby.id + '/members');
      if (revision !== this.revision || !isCurrentBaby(baby.id)) return;
      const { years, months, days } = baby.age;
      this.setData({
        babyId: baby.id,
        babyName: baby.nickname || baby.name,
        age: (years ? years + '岁' : '') + (months ? months + '个月' : '') || (days ? days + '天' : '出生当天'),
        count: members.filter(item => item.status === 'APPROVED').length,
        admin: baby.membership.isAdmin,
        members: members.map(memberRow),
      });
    } catch (error) {
      if (revision === this.revision) this.setData({ babyId: '', members: [], error: explain(error) });
    } finally {
      if (revision === this.revision) this.setData({ loading: false });
    }
  },
  async change(event: WxEvent) {
    const { account, status } = event.currentTarget.dataset;
    const { babyId, admin, busy, members } = this.data;
    const member = members.find(item => item.accountId === Number(account));
    if (busy || !admin || !member || member.isAdmin || !isCurrentBaby(babyId)) return;
    if (status === 'REMOVED' ? member.status !== 'APPROVED'
      : member.status !== 'PENDING' || (status !== 'APPROVED' && status !== 'REJECTED')) return;
    this.setData({ busy: true });
    try {
      if (status === 'REMOVED' && !await confirm('移除成员', '确认移除「' + member.title + '」？移除后，该成员将无法访问「' + this.data.babyName + '」的档案和记录。')) return;
      if (!isCurrentBaby(babyId) || this.data.babyId !== babyId) return;
      const path = '/family/' + babyId + '/members/' + member.accountId;
      if (status === 'REMOVED') await api(path, 'DELETE');
      else await api(path, 'PATCH', { status });
      await this.refresh();
    } catch (error) { report(error); }
    finally { this.setData({ busy: false }); }
  },
});
