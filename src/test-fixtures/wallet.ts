// Synthetic wallet markup only; no captured account, balance, identity, or topic data.
export function walletFixture(options: { balance?: string; empty?: boolean; topicHref?: string; earnCount?: number } = {}): string {
  const rule = (prefix: string, index: number) => `<tr><th>${prefix}规则 ${index}<small>${prefix}说明 ${index}</small></th><td class="o-xp-amount">${prefix}数值 ${index}<small>${prefix}附注 ${index}</small></td><td class="o-xp-progress"><span>合成进度 ${index}</span> <small>合成补充 ${index}</small></td></tr>`;
  return `<html><body data-page="account"><section class="o-wallet-stats">
    <div class="o-growth-stat"><span>可用测试币</span><strong data-ob-balance>${options.balance || '123.45'}</strong></div>
    <div class="o-growth-stat"><span>合成累计获取</span><strong>234.56</strong></div>
    <div class="o-growth-stat"><span>合成累计使用</span><strong>78.90</strong></div>
    <div class="o-growth-stat"><span>合成累计奖励</span><strong>12.34</strong></div>
  </section><section aria-labelledby="ob-earn-heading"><h3 id="ob-earn-heading">合成获取说明</h3><p>来自测试服务器的获取规则。</p><table><tbody>${Array.from({ length: options.earnCount ?? 6 }, (_, index) => rule('获取', index + 1)).join('')}</tbody></table></section>
  <section aria-labelledby="ob-spend-heading"><h3 id="ob-spend-heading">合成使用说明</h3><p>来自测试服务器的使用规则。</p><table><tbody>${rule('使用', 1)}${rule('使用', 2)}</tbody></table></section>
  <section id="ob-ledger-history">${options.empty ? '<p>暂无记录</p>' : `<article class="o-growth-entry"><span class="o-growth-delta">+2.50</span><div><p>合成测试变动：<a href="${options.topicHref || '/msg?id=700001'}">合成测试主题</a></p><time>2000-01-01 · 余额 123.45</time></div></article><article class="o-growth-entry"><span class="o-growth-delta">−1.25</span><div><p>合成测试扣除</p><time>2000-01-02 · 余额 122.20</time></div></article>`}</section></body></html>`;
}
