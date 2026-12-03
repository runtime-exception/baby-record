const attemptedNames = new Set();
const fetchOriginal = globalThis.fetch;
globalThis.fetch = (value, options) => {
  const url = new URL(value);
  if (url.hostname !== 'api.weixin.qq.com') return fetchOriginal(value, options);
  if (url.pathname === '/sns/jscode2session') {
    const code = url.searchParams.get('js_code');
    return Promise.resolve(Response.json(code?.startsWith('fixture-') ? { openid: code } : { errcode: 40029 }));
  }
  if (url.pathname === '/cgi-bin/token') {
    return Promise.resolve(Response.json({ access_token: 'fixture-token', expires_in: 7200 }));
  }
  if (url.pathname === '/wxa/getwxacodeunlimit') {
    return Promise.resolve(new Response(Buffer.from('fake-code'), { headers: { 'Content-Type': 'image/png' } }));
  }
  if (url.pathname === '/cgi-bin/message/subscribe/send') {
    const message = JSON.parse(options.body);
    const name = message.data.thing3.value;
    const expected = { '奶粉': '2024-02-29 08:30', '核桃油': '2024-01-31 09:30',
      '限流测试': '2024-02-29 08:30', '授权失效测试': '2024-02-29 08:30', '响应丢失测试': '2024-02-29 08:30' };
    const valid = url.searchParams.get('access_token') === 'fixture-token' && message.touser === 'fixture-dad'
      && message.template_id === 'fixture-expiry' && message.miniprogram_state === 'trial'
      && /^pages\/opened-items\/index\?babyId=[a-f0-9]{16}$/.test(message.page)
      && expected[message.data.thing3.value] === message.data.time7.value;
    if (!valid) return Promise.resolve(Response.json({ errcode: 47003 }));
    if (!attemptedNames.has(name)) {
      attemptedNames.add(name);
      if (name === '响应丢失测试') return Promise.reject(new Error('fixture dropped response'));
      if (name === '限流测试') return Promise.resolve(Response.json({ errcode: 45009 }));
      if (name === '授权失效测试') return Promise.resolve(Response.json({ errcode: 43101 }));
    }
    return Promise.resolve(Response.json({ errcode: 0 }));
  }
  throw new Error('Unexpected WeChat fixture endpoint');
};
