import { useEffect, useRef, useState } from 'react';
import { Loader, Search } from '@flow-spaces/ui';
import NodeShell from './NodeShell';
import LocalProgramSetup from '../LocalProgramSetup';
import { NODE_TYPES } from '../../utils/constants';

const fieldClass = 'w-full rounded border border-border bg-background px-2 py-1.5 text-xs';
const buttonClass = 'inline-flex items-center justify-center gap-1 rounded border border-border px-2 py-1.5 text-xs hover:bg-muted disabled:opacity-50';

async function invoke(name, payload = {}) {
  if (!window.AgentSpaces?.invokeService) throw new Error('服务调用能力不可用');
  return window.AgentSpaces.invokeService(name, payload);
}

export default function PixelAtlasSearchNode({ id, data, selected }) {
  const [setup, setSetup] = useState({ status: 'checking' });
  const [searching, setSearching] = useState(false);
  const [saving, setSaving] = useState(false);
  const [results, setResults] = useState([]);
  const [chosen, setChosen] = useState([]);
  const [searched, setSearched] = useState(false);
  const [error, setError] = useState('');
  const mounted = useRef(true);
  const params = { keyword: '', searchIn: 'both', maxResults: 50, ...data.params };
  const ready = setup.status === 'ready';
  const busy = setup.status === 'installing';
  const updateParams = (patch) => data.onUpdate?.({ params: { ...params, ...patch } });

  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);

  const search = async (event) => {
    event.preventDefault();
    if (!ready || busy || searching || saving || !params.keyword.trim()) return;
    setSearching(true);
    setError('');
    setChosen([]);
    setResults([]);
    setSearched(false);
    try {
      const response = await invoke('pixel_atlas_search', {
        keyword: params.keyword.trim(), searchIn: params.searchIn, maxResults: Number(params.maxResults),
      });
      if (mounted.current) { setResults(response.results || []); setSearched(true); }
    } catch (err) {
      if (mounted.current) setError(err?.message || '搜索失败');
    } finally {
      if (mounted.current) setSearching(false);
    }
  };

  const saveSelection = async (toCanvas) => {
    if (!chosen.length || saving) return;
    setSaving(true);
    setError('');
    try {
      const api = window.AgentSpaces;
      if (!api?.uploadFile) throw new Error('上传能力不可用');
      const urls = [];
      for (const result of results.filter((item) => chosen.includes(item.index))) {
        const blob = await (await fetch(result.url)).blob();
        const uploaded = await api.uploadFile(new File([blob], `pixel-atlas-${result.index}.png`, { type: 'image/png' }));
        const url = uploaded?.url || uploaded?.httpPath;
        if (!url) throw new Error('图片上传未返回地址，请重试');
        urls.push(url);
      }
      if (!mounted.current) return;
      data.onUpdate?.({ status: 'done', output: { images: urls }, error: undefined });
      if (toCanvas) await data.onExportImages?.(urls);
    } catch (err) {
      if (mounted.current) setError(err?.message || '保存图片失败');
    } finally {
      if (mounted.current) setSaving(false);
    }
  };

  return (
    <NodeShell id={id} nodeType={NODE_TYPES.pixelAtlasSearch} data={data} selected={selected} sourceHandle>
      <div className="nodrag nopan nowheel space-y-3 text-xs">
        <LocalProgramSetup
          statusService="pixel_atlas_status" installService="pixel_atlas_install"
          title="像素图标搜索" readyLabel="本地数据已就绪 · 16×16"
          installLabel="安装并下载数据" directoryPlaceholder="例如 D:/PixelAtlas"
          description="选择服务器本机的安装目录。首次将部署 Python 程序、独立环境，并下载约 259MB 数据，完成后可离线搜索；所有像素搜索节点共用此安装。"
          disabled={searching || saving} onStatusChange={setSetup}
        />
        <form onSubmit={search} className="space-y-2">
          <label className="block space-y-1">
            <span>搜索关键词</span>
            <input className={fieldClass} value={params.keyword} disabled={searching || saving} onChange={(event) => updateParams({ keyword: event.target.value })} placeholder="sword / slime / chest / potion" />
          </label>
          <div className="flex gap-2">
            <label className="flex-1 space-y-1">
              <span>搜索范围</span>
              <select className={fieldClass} value={params.searchIn} disabled={searching || saving} onChange={(event) => updateParams({ searchIn: event.target.value })}>
                <option value="both">描述与主题</option><option value="caption">描述 caption</option><option value="subject">主题 subject</option>
              </select>
            </label>
            <label className="w-24 space-y-1">
              <span>结果上限</span>
              <input className={fieldClass} type="number" min={1} max={100} required value={params.maxResults} disabled={searching || saving} onChange={(event) => updateParams({ maxResults: event.target.value })} />
            </label>
          </div>
          <p className="text-muted-foreground">英文关键词匹配，不区分大小写。</p>
          <button type="submit" className={`${buttonClass} w-full`} disabled={!ready || busy || searching || saving || !params.keyword.trim()}>
            {searching ? <Loader className="h-3 w-3 animate-spin" /> : <Search className="h-3 w-3" />}{searching ? '搜索中…' : '搜索像素图标'}
          </button>
        </form>
        {error && <p role="alert" className="break-words text-destructive">{error}</p>}
        {searched && <p className="text-muted-foreground">{results.length ? `显示前 ${results.length} 个匹配，已选 ${chosen.length} 个` : '没有找到匹配结果，请尝试其他英文关键词。'}</p>}
        {results.length > 0 && (
          <>
            <div className="flex gap-2">
              <button type="button" className={buttonClass} disabled={saving} onClick={() => setChosen(results.map((item) => item.index))}>全选</button>
              <button type="button" className={buttonClass} disabled={saving} onClick={() => setChosen([])}>清空选择</button>
            </div>
            <div className="flex flex-nowrap gap-1 overflow-x-auto pb-1">
              {results.map((item) => (
                <button type="button" key={item.index} aria-label={`${item.caption} (${item.subject})`} aria-pressed={chosen.includes(item.index)} title={`#${item.index} ${item.caption}\n${item.subject}`} disabled={saving}
                  className={`w-20 shrink-0 rounded border p-1 ${chosen.includes(item.index) ? 'border-primary bg-primary/15' : 'border-border hover:bg-muted'}`}
                  onClick={() => setChosen((value) => value.includes(item.index) ? value.filter((index) => index !== item.index) : [...value, item.index])}>
                  <img src={item.url} alt={item.caption} className="mx-auto h-12 w-12 object-contain" style={{ imageRendering: 'pixelated' }} />
                  <span className="block truncate text-[10px]">{item.subject || item.caption}</span>
                </button>
              ))}
            </div>
            <div className="flex gap-2">
              <button type="button" className={`${buttonClass} flex-1`} disabled={!chosen.length || saving} onClick={() => saveSelection(false)}>{saving ? '保存中…' : '设为节点输出'}</button>
              {data.onExportImages && <button type="button" className={`${buttonClass} flex-1`} disabled={!chosen.length || saving} onClick={() => saveSelection(true)}>输出并导入画布</button>}
            </div>
          </>
        )}
      </div>
    </NodeShell>
  );
}
