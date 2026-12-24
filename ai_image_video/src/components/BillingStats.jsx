import { useEffect, useState } from 'react';
import useUI from '../hooks/useUI';

const sizes = ['1k', '1.5k', '2k', '4k'];

function PriceGuide({ prices }) {
  const [open, setOpen] = useState(false);
  const UI = useUI();
  if (!UI || !prices) return null;
  const { Dialog, DialogContent, DialogHeader, DialogTitle } = UI;
  return (
    <>
      <button type="button" style={styles.help} aria-label="查看模型参考价格" title="查看模型参考价格"
        aria-haspopup="dialog" onClick={() => setOpen(true)}>
        <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden="true">
          <circle cx="12" cy="12" r="9.5" />
          <path d="M9 9a3 3 0 1 1 5 2.25c-1.3 1-2 1.3-2 2.75M12 17h.01" />
        </svg>
      </button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent style={{ maxWidth: 540, maxHeight: '90dvh', overflow: 'hidden', gridTemplateRows: 'auto minmax(0, 1fr)' }}>
          <DialogHeader>
            <DialogTitle>模型参考价格</DialogTitle>
            <p style={styles.note}>ImgAPI · 人民币元/张 · — 表示该档位暂无参考价</p>
          </DialogHeader>
          <div style={{ overflow: 'auto', overscrollBehavior: 'contain' }}>
            <table style={{ width: '100%', fontSize: 13, fontVariantNumeric: 'tabular-nums', whiteSpace: 'nowrap' }}>
              <thead>
                <tr>
                  <th style={styles.model}>模型</th>
                  {sizes.map(size => <th key={size} style={styles.cell}>{size.toUpperCase()}</th>)}
                </tr>
              </thead>
              <tbody>
                {prices.map(({ model, rates }) => (
                  <tr key={model} style={{ borderTop: '1px solid rgba(128,128,128,0.18)' }}>
                    <th scope="row" style={{ ...styles.model, fontWeight: 400 }}>{model}</th>
                    {sizes.map(size => <td key={size} style={styles.cell}>{rates[size] ?? '—'}</td>)}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </DialogContent>
      </Dialog>
    </>
  );
}

export default function BillingStats({ creatorName }) {
  const [stats, setStats] = useState(null);
  const [retry, setRetry] = useState(0);

  useEffect(() => {
    let timer;
    let request = 0;
    async function load() {
      clearTimeout(timer);
      const id = ++request;
      try {
        const data = await window.AgentSpaces.invokeService('get_billing_stats', { creatorName });
        if (request !== id) return;
        setStats(data);
        timer = setTimeout(load, data.refreshAfterMs + 1000);
      } catch {
        if (request === id) setStats(false);
      }
    }
    load();
    const unsubscribe = window.AgentSpaces.onConfigChanged(path => {
      if (path === 'generation-history.json') load();
    });
    window.addEventListener('focus', load);
    return () => {
      request++;
      clearTimeout(timer);
      unsubscribe();
      window.removeEventListener('focus', load);
    };
  }, [creatorName, retry]);

  if (stats === false) return (
    <button style={styles.note} onClick={() => setRetry(n => n + 1)}>计费统计加载失败，点击重试</button>
  );
  const { today, total } = stats || {};
  return (
    <section aria-label="计费统计" style={styles.panel}>
      <PriceGuide prices={stats?.referencePrices} />
      <div style={styles.grid}>
        {[
          ['今日图片', today?.images], ['今日消费', today?.amount],
          ['总图片', total?.images], ['总消费', total?.amount],
        ].map(([label, value]) => (
          <div key={label}>
            <div style={styles.note}>{label}</div>
            <strong style={{ fontSize: 15, fontVariantNumeric: 'tabular-nums' }}>{value ?? '—'}</strong>
          </div>
        ))}
      </div>
      <div style={styles.note}>
        {creatorName} · 按 ImgAPI 参考价估算
        {!!total?.defaultSize && ' · ' + total.defaultSize + ' 张按默认分辨率估算'}
        {!!total?.unpriced && ' · ' + total.unpriced + ' 张未计价'}
      </div>
    </section>
  );
}

const styles = {
  help: {
    position: 'absolute', top: 4, right: 4, width: 26, height: 26, cursor: 'pointer',
    display: 'grid', placeItems: 'center', color: 'inherit', opacity: 0.75,
  },
  model: { textAlign: 'left', padding: '6px 6px 6px 0' },
  cell: { textAlign: 'right', padding: '6px' },
  panel: { position: 'relative', flexShrink: 0, padding: '8px 32px 8px 12px', marginBottom: 10, borderRadius: 8, background: 'rgba(128,128,128,0.08)' },
  grid: { display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 72px), 1fr))', gap: 6, marginBottom: 4 },
  note: { fontSize: 12, opacity: 0.7, overflowWrap: 'anywhere' },
};
