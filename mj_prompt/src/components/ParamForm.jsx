// 左侧参数表单：提示词主体 + 画质与速度 / 核心参数 / 版本与模型 / 其他参数分区（默认全展开）
import {
  AR_PRESETS, VERSION_OPTIONS, QUALITY_OPTIONS, SPEED_OPTIONS, randomSeed, extractTemplateVars,
  qualityCompatible, turboCompatible, expCompatible, svAllowedIn, QUALITY_INCOMPATIBLE_VERSIONS, normalizeVersion,
} from '../utils/params';
import { GALLERY_BASE } from '../presets/stylePresets.js';
import ReferenceStrip from './ReferenceImages';

const {
  Input, Textarea,
  Slider, NumberInput,
  Dice5, Sparkles, Boxes, SlidersHorizontal, ChevronDown, Palette, X, Languages, Loader2, Wand2, Zap, Target,
} = window.AgentSpacesUI;

// 润色意见弹层：打开即聚焦，Ctrl/⌘+Enter 提交
function PolishPopover({ busy, onCancel, onSubmit }) {
  const [opinion, setOpinion] = React.useState('');
  const ref = React.useRef(null);
  React.useEffect(() => { ref.current?.focus(); }, []);
  const submit = () => { const t = opinion.trim(); if (!t || busy) return; onSubmit(t); };
  return (
    <div className="mjp-polish-pop">
      <div className="mjp-polish-title">修改意见（AI 润色当前提示词）</div>
      <textarea
        ref={ref}
        className="mjp-polish-input"
        rows={3}
        placeholder="例如：更赛博朋克一点，加霓虹灯反射"
        value={opinion}
        disabled={busy}
        onChange={(e) => setOpinion(e.target.value)}
        onKeyDown={(e) => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); submit(); } }}
      />
      <div className="mjp-polish-acts">
        <button type="button" className="mjp-polish-btn" disabled={busy || !opinion.trim()} onClick={submit}>
          {busy ? <Loader2 size={13} className="mjp-spin" /> : <Wand2 size={13} />} 润色
        </button>
        <button type="button" className="mjp-polish-btn is-ghost" disabled={busy} onClick={onCancel}>取消</button>
      </div>
    </div>
  );
}

// 可折叠分区
function Section({ title, icon: Icon, children }) {
  const [open, setOpen] = React.useState(true);
  return (
    <div className="mjp-section">
      <button type="button" className="mjp-section-head" onClick={() => setOpen((v) => !v)}>
        <span className="mjp-section-title">
          {Icon ? <Icon size={14} /> : null}
          {title}
        </span>
        <ChevronDown size={14} className={`mjp-chevron${open ? ' is-open' : ''}`} />
      </button>
      {open ? <div className="mjp-section-body">{children}</div> : null}
    </div>
  );
}

function Field({ label, children, wide }) {
  return (
    <div className={`mjp-field${wide ? ' is-wide' : ''}`}>
      <div className="mjp-field-label">{label}</div>
      {children}
    </div>
  );
}

// 数值字段 = 宿主 Slider 滑条 + 右侧数值徽标。
// 空值时滑条停在官方默认值（defaultMark）位置，徽标半透明显示默认值；点击徽标 = 清空回到"不输出该参数"。
function NumberField({ label, value, onChange, min, max, step, placeholder, disabled, defaultMark }) {
  const num = value === '' || value == null ? null : Number(value);
  const isDefault = num == null || Number.isNaN(num);
  const shown = isDefault ? (defaultMark ?? min) : num;
  return (
    <Field label={label}>
      <div className="mjp-num-row">
        <Slider
          className="mjp-num-range"
          min={min}
          max={max}
          step={step || 1}
          value={shown}
          disabled={disabled}
          onValueChange={(v) => onChange(String(Array.isArray(v) ? v[0] : v))}
        />
        <button
          type="button"
          className={`mjp-num-value${isDefault ? ' is-default' : ''}`}
          disabled={disabled || isDefault}
          title={isDefault ? `官方默认 ${defaultMark ?? min}（拖动滑条设置）` : '点击恢复默认（不输出该参数）'}
          onClick={() => onChange('')}
        >{shown}</button>
      </div>
    </Field>
  );
}

// 宽高比方块网格：SVG 比例预览 + 标签，选中紫色
function ArPreview({ ratio, selected }) {
  const [rw, rh] = ratio.split(':').map(Number);
  const scale = Math.min(40 / rw, 24 / rh);
  const w = Math.max(4, Math.round(rw * scale));
  const h = Math.max(4, Math.round(rh * scale));
  return (
    <svg className="mjp-ar-svg" width="44" height="28" viewBox="0 0 44 28" aria-hidden>
      <rect
        x={(44 - w) / 2} y={(28 - h) / 2} width={w} height={h} rx="1.5"
        fill={selected ? 'currentColor' : 'none'} stroke="currentColor" strokeWidth="1.2"
      />
    </svg>
  );
}

function ArGrid({ value, onChange, disabled, disabledPreset }) {
  const off = disabledPreset && disabledPreset.length ? new Set(disabledPreset) : null;
  return (
    <div className="mjp-ar-grid">
      {AR_PRESETS.map((r) => (
        <button
          key={r}
          type="button"
          className={`mjp-ar-item${value === r ? ' is-on' : ''}`}
          disabled={disabled || (off ? off.has(r) : false)}
          onClick={() => onChange(value === r ? '' : r)}
        >
          <ArPreview ratio={r} selected={value === r} />
          <span className="mjp-ar-label">{r}</span>
        </button>
      ))}
    </div>
  );
}

// 方块单选列表：再点一次选中项 = 取消回到默认（空值）
function RadioChips({ options, value, onChange, disabled, disabledOptions }) {
  const off = disabledOptions && disabledOptions.length ? new Set(disabledOptions) : null;
  return (
    <div className="mjp-radio">
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          className={`mjp-radio-item${value === o.value ? ' is-on' : ''}`}
          disabled={disabled || (off ? off.has(o.value) : false)}
          onClick={() => onChange(value === o.value ? '' : o.value)}
        >{o.label}</button>
      ))}
    </div>
  );
}

// 自制开关行（不依赖宿主 Switch）：整行可点、尺寸固定，杜绝高度抖动
function SwitchRow({ label, checked, onChange, disabled }) {
  const on = !!checked;
  return (
    <button
      type="button"
      role="switch"
      aria-checked={on}
      className={`mjp-tg-row${on ? ' is-on' : ''}`}
      disabled={disabled}
      onClick={() => onChange(!on)}
    >
      <span className="mjp-tg-label">{label}</span>
      <span className="mjp-tg-track"><span className="mjp-tg-thumb" /></span>
    </button>
  );
}

export default function ParamForm({
  form, update, disabled, onOpenStyles, onRemoveStyle, translating, onTranslate, polishing, onPolish,
  references, onRefsChange, workflowId, onNeedWorkflow,
}) {
  const up = (patch) => update(patch);
  const styles = Array.isArray(form?.styles) ? form.styles : [];
  const formVars = form?.vars && typeof form.vars === 'object' ? form.vars : {};

  // 变量并集：主体输入框手写的 {} + 已选风格模板里的 {}（标注来源），按出现顺序去重
  const varSource = new Map();
  for (const v of extractTemplateVars(form?.prompt)) if (!varSource.has(v)) varSource.set(v, '');
  for (const s of styles) {
    for (const v of extractTemplateVars(s?.template ?? s?.prompt)) {
      if (!varSource.has(v)) varSource.set(v, s.name);
    }
  }
  const varNames = [...varSource.keys()];
  const setVar = (name, val) => up({ vars: { ...formVars, [name]: val } });
  // 互斥：--hd/--sd 与旧版本（V7/V6 系/niji）互斥；--turbo 与 V8.1/V8.2（含默认）互斥
  const qualityOk = qualityCompatible(form.version);
  const turboOk = turboCompatible(form.version);
  const expOk = expCompatible(form.version);
  const blockedVersions = !qualityOk || !form.quality ? [] : QUALITY_INCOMPATIBLE_VERSIONS;
  const editRefCount = (references || []).filter((r) => r?.use === 'edit' && (r?.publicUrl || r?.httpPath)).length;
  const arHdLocked = form.quality === 'hd'; // --hd 最大宽高比 4:1（14:1 超限）
  const [polishOpen, setPolishOpen] = React.useState(false);

  return (
    <div className="mjp-form">
      <Section title="提示词主体" icon={Sparkles}>
        <div className="mjp-prompt-wrap">
          <Textarea
            className="mjp-prompt-input"
            placeholder="描述画面内容，例如：cinematic portrait, muted tones …（支持 {object} 等变量占位）"
            value={form.prompt ?? ''}
            disabled={disabled}
            onChange={(e) => up({ prompt: e.target.value })}
          />
          <div className="mjp-prompt-acts">
            <button
              type="button"
              className="mjp-translate-btn"
              title="AI 翻译为英文提示词（通过翻译 Agent）"
              disabled={disabled || translating || !(form.prompt || '').trim()}
              onClick={onTranslate}
            >
              {translating ? <Loader2 size={14} className="mjp-spin" /> : <Languages size={14} />}
              <span>{translating ? '翻译中…' : '翻译'}</span>
            </button>
            <button
              type="button"
              className="mjp-translate-btn"
              title="按修改意见 AI 润色当前提示词"
              disabled={disabled || polishing || !(form.prompt || '').trim()}
              onClick={() => setPolishOpen((v) => !v)}
            >
              {polishing ? <Loader2 size={14} className="mjp-spin" /> : <Wand2 size={14} />}
              <span>{polishing ? '润色中…' : '润色'}</span>
            </button>
          </div>
          {polishOpen ? (
            <PolishPopover
              busy={polishing}
              onCancel={() => setPolishOpen(false)}
              onSubmit={(opinion) => { setPolishOpen(false); onPolish(opinion); }}
            />
          ) : null}
        </div>
        <ReferenceStrip
          references={references}
          onChange={onRefsChange}
          disabled={disabled}
          workflowId={workflowId}
          onNeedWorkflow={onNeedWorkflow}
          form={form}
          update={up}
        />
        {varNames.length > 0 && (
          <div className="mjp-vars">
            <div className="mjp-vars-title">模板变量（填写后实时替换到提示词）</div>
            <div className="mjp-vars-grid">
              {varNames.map((v) => (
                <label key={v} className="mjp-var-field">
                  <span className="mjp-var-name" title={varSource.get(v) ? `来自风格：${varSource.get(v)}` : '主体输入框中的变量'}>
                    {`{${v}}`}{varSource.get(v) ? ` · ${varSource.get(v)}` : ''}
                  </span>
                  <Textarea
                    className="mjp-var-input"
                    rows={2}
                    value={formVars[v] ?? ''}
                    disabled={disabled}
                    placeholder="填入替换内容"
                    onChange={(e) => setVar(v, e.target.value)}
                  />
                </label>
              ))}
            </div>
          </div>
        )}
        <div className="mjp-sel-thumbs">
          {styles.map((s) => {
            const tu = s.thumb ? GALLERY_BASE + String(s.thumb).split('/').map(encodeURIComponent).join('/') : '';
            return (
              <div key={s.name} className="mjp-sel-th" title={s.name}>
                <button
                  type="button"
                  className="mjp-sel-x"
                  disabled={disabled}
                  title="移除该风格"
                  onClick={() => onRemoveStyle(s.name)}
                >
                  <X size={11} />
                </button>
                <div className="mjp-sel-th-img">
                  {tu ? <img src={tu} alt="" loading="lazy" onError={(e) => { e.currentTarget.style.display = 'none'; }} /> : '🎨'}
                </div>
                <div className="mjp-sel-th-name">{s.name}</div>
              </div>
            );
          })}
          <button type="button" className="mjp-sel-add" disabled={disabled} title="打开风格预设库" onClick={onOpenStyles}>
            {styles.length > 0 && <span className="mjp-sel-add-n">{styles.length}</span>}
            <span className="mjp-sel-add-img"><Palette size={17} /></span>
            <span className="mjp-sel-add-name">风格库</span>
          </button>
        </div>
      </Section>

      <Section title="画质与速度" icon={Zap}>
        <Field label="画质">
          <RadioChips options={QUALITY_OPTIONS} value={form.quality ?? ''} disabled={disabled}
            disabledOptions={qualityOk ? [] : ['hd', 'sd']}
            onChange={(v) => up({ quality: v })} />
          {!qualityOk ? <div className="mjp-mutex-hint">--hd/--sd 仅 V8.2（默认）与 --v 8.1 可用</div> : null}
        </Field>
        <Field label="速度模式">
          <RadioChips options={SPEED_OPTIONS} value={form.speed ?? ''} disabled={disabled}
            disabledOptions={turboOk ? [] : ['turbo']}
            onChange={(v) => up({ speed: v })} />
          {!turboOk ? <div className="mjp-mutex-hint">--turbo 已在 V8.1/V8.2 移除，不可选</div> : null}
        </Field>
      </Section>

      <Section title="核心参数" icon={SlidersHorizontal}>
        <Field label="宽高比 --ar">
          <ArGrid value={form.ar ?? ''} disabled={disabled} disabledPreset={arHdLocked ? ['14:1'] : []}
            onChange={(v) => up({ ar: v })} />
          {arHdLocked ? <div className="mjp-mutex-hint">--hd 最大宽高比 4:1，14:1 不可选</div> : null}
        </Field>
        <div className="mjp-grid-2">
          <NumberField label="风格化 --s" value={form.stylize} min={0} max={1000}
            defaultMark={100} placeholder="100" disabled={disabled} onChange={(v) => up({ stylize: v })} />
          <NumberField label="多样性 --c" value={form.chaos} min={0} max={100}
            defaultMark={0} placeholder="0" disabled={disabled} onChange={(v) => up({ chaos: v })} />
        </div>
        <NumberField label="怪异度 --w" value={form.weird} min={0} max={3000}
          defaultMark={0} placeholder="0" disabled={disabled} onChange={(v) => up({ weird: v })} />
      </Section>

      <Section title="细节控制" icon={Target}>
        <Field label="排除元素 --no">
          <Input placeholder="text, watermark" value={form.no ?? ''} disabled={disabled}
            onChange={(e) => up({ no: e.target.value })} />
        </Field>
        <Field label="种子 --seed">
          <div className="mjp-seed-row">
            <NumberInput min={0} max={4294967295} placeholder="随机"
              value={form.seed === '' || form.seed == null ? '' : Number(form.seed)} disabled={disabled}
              onChange={(v) => up({ seed: v == null ? '' : String(v) })} />
            <button type="button" className="mjp-icon-btn" title="生成随机种子" disabled={disabled}
              onClick={() => up({ seed: randomSeed() })}>
              <Dice5 size={14} />
            </button>
          </div>
        </Field>
        <NumberField label="实验美学 --exp" value={form.exp} min={0} max={100}
          defaultMark={0} placeholder="0" disabled={disabled || !expOk} onChange={(v) => up({ exp: v })} />
        {!expOk && <div className="mjp-mutex-hint">--exp 与 --niji 系模型互斥，将忽略 --exp</div>}
        <div className="mjp-grid-2">
          <SwitchRow label="原生模式 --raw" checked={form.raw} disabled={disabled}
            onChange={(v) => up({ raw: v })} />
          <SwitchRow label="无缝平铺 --tile" checked={form.tile} disabled={disabled || editRefCount > 0}
            onChange={(v) => up({ tile: v })} />
        </div>
        {editRefCount > 0 && form.tile ? <div className="mjp-mutex-hint">--tile 与 --edit 参考图互斥，将不输出 --tile</div> : null}
      </Section>

      <Section title="版本与模型" icon={Boxes}>
        <Field label="模型版本">
          <RadioChips options={VERSION_OPTIONS} value={form.version ?? ''} disabled={disabled}
            disabledOptions={blockedVersions}
            onChange={(v) => {
              // 切到互斥版本时自动清空冲突参数，避免复制出非法提示词
              const patch = { version: v };
              if (form.quality && QUALITY_INCOMPATIBLE_VERSIONS.includes(normalizeVersion(v))) patch.quality = '';
              if (form.speed === 'turbo' && !turboCompatible(v)) patch.speed = '';
              if (form.exp && !expCompatible(v)) patch.exp = '';
              if (form.sv && !svAllowedIn(v).includes(Number(form.sv))) patch.sv = '';
              up(patch);
            }} />
          {blockedVersions.length ? <div className="mjp-mutex-hint">已选画质，旧版本（V7/V6 系/niji）互斥不可选</div> : null}
        </Field>
      </Section>

      <Section title="其他参数" icon={ChevronDown}>
        <div className="mjp-grid-2">
          <Field label="个性化 --p">
            <Input placeholder="profile 名" value={form.profile ?? ''} disabled={disabled}
              onChange={(e) => up({ profile: e.target.value })} />
          </Field>
          <NumberField label="重复次数 --r" value={form.repeat} min={1} max={40}
            defaultMark={1} placeholder="1" disabled={disabled} onChange={(v) => up({ repeat: v })} />
        </div>
        <div className="mjp-grid-2">
          <SwitchRow label="草稿模式 --draft" checked={form.draft} disabled={disabled}
            onChange={(v) => up({ draft: v })} />
          <SwitchRow label="隐身模式 --stealth" checked={form.stealth} disabled={disabled}
            onChange={(v) => up({ stealth: v })} />
        </div>
      </Section>
    </div>
  );
}
