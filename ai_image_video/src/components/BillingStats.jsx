import { useEffect, useState } from 'react';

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
  panel: { flexShrink: 0, padding: '8px 12px', marginBottom: 10, borderRadius: 8, background: 'rgba(128,128,128,0.08)' },
  grid: { display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 72px), 1fr))', gap: 6, marginBottom: 4 },
  note: { fontSize: 12, opacity: 0.7, overflowWrap: 'anywhere' },
};
