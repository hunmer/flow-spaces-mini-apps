/* ProtoCraft UI 原型绘制工坊 — 由 protocraft_ui.html 拆分。经典 script 共享全局作用域，按编号顺序加载。 */
    /* ======================================================================
       1. 常量定义与预设 UI 组件配置
       ====================================================================== */
    const SVG_NS = 'http://www.w3.org/2000/svg';

    const RATIO_PRESETS = {
      '16:9': { w: 1280, h: 720, label: '16:9 桌面端' },
      '9:16': { w: 450, h: 800, label: '9:16 移动端' },
      '3:4': { w: 600, h: 800, label: '3:4 平板/卡片' },
      '4:3': { w: 800, h: 600, label: '4:3 横版卡片' },
      '1:1': { w: 800, h: 800, label: '1:1 方形' },
      '21:9': { w: 1680, h: 720, label: '21:9 超宽屏' },
      '4:7': { w: 400, h: 700, label: '4:7 竖屏海报' }
    };

    const ANNOTATION_COLORS = [
      { name: '珊瑚红', value: '#EF4444' },
      { name: '靛蓝', value: '#4F46E5' },
      { name: '翡翠绿', value: '#10B981' },
      { name: '琥珀橙', value: '#F59E0B' },
      { name: '紫罗兰', value: '#8B5CF6' },
      { name: '石墨灰', value: '#334155' }
    ];

    const UI_COMPONENTS = [
      {
        type: 'button', name: '按钮', defaultW: 128, defaultH: 40,
        defaults: { fill: '#2563EB', stroke: '#1D4ED8', strokeWidth: 0, radius: 8, text: '主要按钮', textColor: '#FFFFFF', fontSize: 14, variant: 'primary' },
        icon: `<svg viewBox="0 0 64 36" class="w-full h-9"><rect x="6" y="7" width="52" height="22" rx="6" fill="#2563EB"/><rect x="20" y="16" width="24" height="4" rx="2" fill="#fff"/></svg>`
      },
      {
        type: 'card', name: '卡片', defaultW: 260, defaultH: 170,
        defaults: { fill: '#FFFFFF', stroke: '#CBD5E1', strokeWidth: 1.5, radius: 12, text: '卡片标题', subtext: '这里是一段简洁的卡片描述内容，用于展示核心信息。', textColor: '#1E293B', fontSize: 15 },
        icon: `<svg viewBox="0 0 64 36" class="w-full h-9"><rect x="8" y="3" width="48" height="30" rx="5" fill="#fff" stroke="#94A3B8" stroke-width="1.5"/><rect x="14" y="9" width="20" height="4" rx="2" fill="#475569"/><rect x="14" y="17" width="36" height="3" rx="1.5" fill="#CBD5E1"/><rect x="14" y="23" width="28" height="3" rx="1.5" fill="#CBD5E1"/></svg>`
      },
      {
        type: 'checkbox', name: '复选框', defaultW: 140, defaultH: 32,
        defaults: { fill: '#2563EB', stroke: '#94A3B8', strokeWidth: 1.5, radius: 5, text: '同意用户协议', textColor: '#334155', fontSize: 14, checked: true },
        icon: `<svg viewBox="0 0 64 36" class="w-full h-9"><rect x="10" y="10" width="16" height="16" rx="4" fill="#2563EB"/><path d="M14 18l3 3 5-6" fill="none" stroke="#fff" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/><rect x="31" y="16" width="22" height="4" rx="2" fill="#64748B"/></svg>`
      },
      {
        type: 'avatar', name: '头像', defaultW: 56, defaultH: 56,
        defaults: { fill: '#DBEAFE', stroke: '#93C5FD', strokeWidth: 1.5, radius: 999, text: '', subtext: '', textColor: '#1D4ED8', fontSize: 18, variant: 'circle' },
        icon: `<svg viewBox="0 0 64 36" class="w-full h-9"><circle cx="32" cy="18" r="13" fill="#DBEAFE" stroke="#60A5FA" stroke-width="1.5"/><circle cx="32" cy="14" r="4.2" fill="#3B82F6"/><path d="M23 26.5c2-4 6-5.5 9-5.5s7 1.5 9 5.5" fill="#3B82F6"/></svg>`
      },
      {
        type: 'input', name: '输入框', defaultW: 220, defaultH: 40,
        defaults: { fill: '#FFFFFF', stroke: '#CBD5E1', strokeWidth: 1.5, radius: 8, text: '请输入内容...', textColor: '#94A3B8', fontSize: 13 },
        icon: `<svg viewBox="0 0 64 36" class="w-full h-9"><rect x="6" y="8" width="52" height="20" rx="5" fill="#fff" stroke="#94A3B8" stroke-width="1.5"/><rect x="12" y="16" width="22" height="4" rx="2" fill="#CBD5E1"/></svg>`
      },
      {
        type: 'switch', name: '开关', defaultW: 110, defaultH: 32,
        defaults: { fill: '#10B981', stroke: '#CBD5E1', strokeWidth: 1, radius: 999, text: '开启通知', textColor: '#334155', fontSize: 13, checked: true },
        icon: `<svg viewBox="0 0 64 36" class="w-full h-9"><rect x="14" y="10" width="36" height="16" rx="8" fill="#10B981"/><circle cx="42" cy="18" r="6" fill="#fff"/></svg>`
      },
      {
        type: 'image', name: '图片占位', defaultW: 220, defaultH: 140,
        defaults: { fill: '#F1F5F9', stroke: '#CBD5E1', strokeWidth: 1.5, radius: 10, text: '图片占位区域', textColor: '#94A3B8', fontSize: 12 },
        icon: `<svg viewBox="0 0 64 36" class="w-full h-9"><rect x="8" y="4" width="48" height="28" rx="4" fill="#F1F5F9" stroke="#94A3B8" stroke-width="1.5"/><circle cx="20" cy="13" r="3" fill="#94A3B8"/><path d="M12 28l11-10 8 7 6-5 11 8z" fill="#CBD5E1"/></svg>`
      },
      {
        type: 'navbar', name: '顶部导航栏', defaultW: 640, defaultH: 56,
        defaults: { fill: '#FFFFFF', stroke: '#E2E8F0', strokeWidth: 1.5, radius: 0, text: '产品名称', subtext: '首页, 功能, 定价, 文档', textColor: '#0F172A', fontSize: 15 },
        icon: `<svg viewBox="0 0 64 36" class="w-full h-9"><rect x="4" y="9" width="56" height="18" rx="3" fill="#fff" stroke="#94A3B8" stroke-width="1.5"/><circle cx="11" cy="18" r="3" fill="#2563EB"/><rect x="18" y="16.5" width="10" height="3" rx="1.5" fill="#475569"/><rect x="33" y="16.5" width="7" height="3" rx="1.5" fill="#CBD5E1"/><rect x="43" y="16.5" width="7" height="3" rx="1.5" fill="#CBD5E1"/><circle cx="55" cy="18" r="2.5" fill="#94A3B8"/></svg>`
      },
      {
        type: 'badge', name: '标签徽章', defaultW: 84, defaultH: 26,
        defaults: { fill: '#EFF6FF', stroke: '#BFDBFE', strokeWidth: 1, radius: 999, text: '进行中', textColor: '#1D4ED8', fontSize: 12 },
        icon: `<svg viewBox="0 0 64 36" class="w-full h-9"><rect x="14" y="10" width="36" height="16" rx="8" fill="#EFF6FF" stroke="#60A5FA" stroke-width="1.2"/><rect x="22" y="16.5" width="20" height="3" rx="1.5" fill="#2563EB"/></svg>`
      },
      {
        type: 'listitem', name: '列表项', defaultW: 280, defaultH: 60,
        defaults: { fill: '#FFFFFF', stroke: '#E2E8F0', strokeWidth: 1.5, radius: 10, text: '列表主标题', subtext: '辅助说明文字 · 刚刚', textColor: '#1E293B', fontSize: 14 },
        icon: `<svg viewBox="0 0 64 36" class="w-full h-9"><rect x="6" y="6" width="52" height="24" rx="5" fill="#fff" stroke="#94A3B8" stroke-width="1.5"/><circle cx="16" cy="18" r="5" fill="#DBEAFE"/><rect x="25" y="13" width="18" height="3.5" rx="1.5" fill="#475569"/><rect x="25" y="19.5" width="24" height="3" rx="1.5" fill="#CBD5E1"/></svg>`
      },
      {
        type: 'searchbar', name: '搜索框', defaultW: 240, defaultH: 38,
        defaults: { fill: '#F8FAFC', stroke: '#CBD5E1', strokeWidth: 1.5, radius: 999, text: '搜索组件或内容...', textColor: '#94A3B8', fontSize: 13 },
        icon: `<svg viewBox="0 0 64 36" class="w-full h-9"><rect x="6" y="8" width="52" height="20" rx="10" fill="#F8FAFC" stroke="#94A3B8" stroke-width="1.5"/><circle cx="16" cy="17.5" r="3.5" fill="none" stroke="#64748B" stroke-width="1.5"/><line x1="18.8" y1="20.3" x2="21.5" y2="23" stroke="#64748B" stroke-width="1.5" stroke-linecap="round"/><rect x="25" y="16" width="20" height="3.5" rx="1.5" fill="#CBD5E1"/></svg>`
      },
      {
        type: 'tabs', name: '选项卡', defaultW: 280, defaultH: 40,
        defaults: { fill: '#FFFFFF', stroke: '#E2E8F0', strokeWidth: 1.5, radius: 0, text: '概览, 详情, 评论', textColor: '#2563EB', fontSize: 13 },
        icon: `<svg viewBox="0 0 64 36" class="w-full h-9"><line x1="6" y1="26" x2="58" y2="26" stroke="#CBD5E1" stroke-width="1.5"/><rect x="10" y="15" width="12" height="4" rx="1.5" fill="#2563EB"/><line x1="8" y1="26" x2="24" y2="26" stroke="#2563EB" stroke-width="2.5"/><rect x="27" y="15" width="12" height="4" rx="1.5" fill="#94A3B8"/><rect x="44" y="15" width="10" height="4" rx="1.5" fill="#94A3B8"/></svg>`
      },
      {
        type: 'hpbar', name: '血条/能量条', defaultW: 260, defaultH: 26,
        defaults: { fill: '#EF4444', stroke: '#1E293B', strokeWidth: 2, radius: 6, text: 'HP 75/100', textColor: '#FFFFFF', fontSize: 12, percent: 0.75 },
        icon: `<svg viewBox="0 0 64 36" class="w-full h-9"><rect x="4" y="12" width="56" height="12" rx="4" fill="#1E293B"/><rect x="6" y="14" width="40" height="8" rx="2.5" fill="#EF4444"/><line x1="26" y1="14" x2="26" y2="22" stroke="#1E293B" stroke-width="1.2"/><line x1="46" y1="14" x2="46" y2="22" stroke="#1E293B" stroke-width="1.2"/></svg>`
      },
      {
        type: 'progressbar', name: '进度条', defaultW: 240, defaultH: 14,
        defaults: { fill: '#2563EB', stroke: '#E2E8F0', strokeWidth: 1.5, radius: 999, text: '65%', textColor: '#334155', fontSize: 12, percent: 0.65 },
        icon: `<svg viewBox="0 0 64 36" class="w-full h-9"><rect x="4" y="15" width="56" height="7" rx="3.5" fill="#E2E8F0"/><rect x="5.5" y="16.5" width="34" height="4" rx="2" fill="#2563EB"/></svg>`
      },
      {
        type: 'slider', name: '滑块', defaultW: 240, defaultH: 32,
        defaults: { fill: '#2563EB', stroke: '#CBD5E1', strokeWidth: 1.5, radius: 999, text: '50', textColor: '#334155', fontSize: 12, percent: 0.5 },
        icon: `<svg viewBox="0 0 64 36" class="w-full h-9"><line x1="6" y1="18" x2="58" y2="18" stroke="#CBD5E1" stroke-width="5" stroke-linecap="round"/><line x1="6" y1="18" x2="34" y2="18" stroke="#2563EB" stroke-width="5" stroke-linecap="round"/><circle cx="34" cy="18" r="5.5" fill="#fff" stroke="#2563EB" stroke-width="2"/></svg>`
      },
      {
        type: 'radio', name: '单选组', defaultW: 280, defaultH: 32,
        defaults: { fill: '#2563EB', stroke: '#94A3B8', strokeWidth: 1.5, radius: 999, text: '流畅, 均衡, 高清', textColor: '#334155', fontSize: 13, checkedIndex: 1 },
        icon: `<svg viewBox="0 0 64 36" class="w-full h-9"><circle cx="12" cy="18" r="6" fill="none" stroke="#94A3B8" stroke-width="1.6"/><rect x="22" y="16" width="10" height="3.5" rx="1.5" fill="#94A3B8"/><circle cx="40" cy="18" r="6" fill="none" stroke="#2563EB" stroke-width="1.6"/><circle cx="40" cy="18" r="2.8" fill="#2563EB"/><rect x="50" y="16" width="10" height="3.5" rx="1.5" fill="#475569"/></svg>`
      },
      {
        type: 'select', name: '下拉选择框', defaultW: 200, defaultH: 38,
        defaults: { fill: '#1E293B', stroke: '#334155', strokeWidth: 1.5, radius: 8, text: '困难模式', textColor: '#F8FAFC', fontSize: 13 },
        icon: `<svg viewBox="0 0 64 36" class="w-full h-9"><rect x="8" y="9" width="48" height="18" rx="5" fill="#1E293B"/><rect x="15" y="16" width="18" height="4" rx="2" fill="#E2E8F0"/><polyline points="44,15 48,20 52,15" fill="none" stroke="#94A3B8" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>`
      },
      {
        type: 'dialog', name: '对话框/弹窗', defaultW: 360, defaultH: 220,
        defaults: { fill: '#1E293B', stroke: '#475569', strokeWidth: 2, radius: 14, text: '任务完成！', subtext: '你击败了史莱姆之王，获得经验值 320 与金币 150。', textColor: '#F8FAFC', fontSize: 16 },
        icon: `<svg viewBox="0 0 64 36" class="w-full h-9"><rect x="8" y="4" width="48" height="28" rx="6" fill="#1E293B" stroke="#475569" stroke-width="1.5"/><rect x="14" y="10" width="20" height="4" rx="2" fill="#F8FAFC"/><rect x="14" y="17" width="34" height="2.5" rx="1.2" fill="#64748B"/><rect x="14" y="21.5" width="26" height="2.5" rx="1.2" fill="#64748B"/><rect x="14" y="26" width="14" height="4" rx="2" fill="#334155"/><rect x="36" y="26" width="14" height="4" rx="2" fill="#2563EB"/></svg>`
      },
      {
        type: 'itemslot', name: '道具格子', defaultW: 72, defaultH: 72,
        defaults: { fill: '#1E293B', stroke: '#475569', strokeWidth: 2, radius: 10, icon: '', text: '', textColor: '#F8FAFC', fontSize: 12 },
        icon: `<svg viewBox="0 0 64 36" class="w-full h-9"><rect x="18" y="7" width="26" height="26" rx="4" fill="#1E293B" stroke="#64748B" stroke-width="1.5"/><rect x="21" y="10" width="20" height="20" rx="3" fill="none" stroke="rgba(148,163,184,0.25)" stroke-width="1"/><rect x="38" y="2" width="18" height="12" rx="6" fill="#DC2626"/><text x="47" y="9" text-anchor="middle" dominant-baseline="central" font-size="7.5" fill="#FFFFFF" font-weight="700">99</text></svg>`
      },
      {
        type: 'container', name: '容器', defaultW: 320, defaultH: 200,
        defaults: { fill: 'rgba(148,163,184,0.08)', stroke: '#94A3B8', strokeWidth: 1.5, radius: 12, text: '', textColor: '#94A3B8', fontSize: 12 },
        icon: `<svg viewBox="0 0 64 36" class="w-full h-9"><rect x="8" y="6" width="48" height="24" rx="5" fill="rgba(148,163,184,0.10)" stroke="#94A3B8" stroke-width="1.5" stroke-dasharray="5 3"/><rect x="11" y="9" width="12" height="4" rx="2" fill="#94A3B8"/><rect x="25" y="9" width="18" height="2.6" rx="1.3" fill="#CBD5E1"/></svg>`
      },
      {
        type: 'tabbar', name: '底部标签栏', defaultW: 420, defaultH: 64,
        defaults: { fill: '#0F172A', stroke: '#1E293B', strokeWidth: 1.5, radius: 18, text: '主城, 远征, 背包, 商店, 我的', textColor: '#F59E0B', fontSize: 11 },
        icon: `<svg viewBox="0 0 64 36" class="w-full h-9"><rect x="4" y="8" width="56" height="20" rx="6" fill="#0F172A"/><circle cx="14" cy="15" r="3" fill="#F59E0B"/><rect x="10.5" y="21" width="7" height="2.5" rx="1.2" fill="#F59E0B"/><circle cx="27" cy="15" r="3" fill="#64748B"/><rect x="23.5" y="21" width="7" height="2.5" rx="1.2" fill="#64748B"/><circle cx="40" cy="15" r="3" fill="#64748B"/><rect x="36.5" y="21" width="7" height="2.5" rx="1.2" fill="#64748B"/><circle cx="53" cy="15" r="3" fill="#64748B"/><rect x="49.5" y="21" width="7" height="2.5" rx="1.2" fill="#64748B"/></svg>`
      },
      {
        type: 'chatbubble', name: '聊天气泡', defaultW: 280, defaultH: 76,
        defaults: { fill: '#334155', stroke: '#475569', strokeWidth: 1.5, radius: 14, text: '勇者，前方的地下城深处似乎有异动……要一起去看看吗？', textColor: '#F1F5F9', fontSize: 13, variant: 'left' },
        icon: `<svg viewBox="0 0 64 36" class="w-full h-9"><path d="M8 8 h40 a5 5 0 0 1 5 5 v12 a5 5 0 0 1 -5 5 h-6 l-4 5 -1 -5 h-29 a5 5 0 0 1 -5 -5 v-12 a5 5 0 0 1 5 -5z" fill="#334155"/><rect x="14" y="14" width="26" height="3" rx="1.5" fill="#CBD5E1"/><rect x="14" y="20" width="18" height="3" rx="1.5" fill="#94A3B8"/></svg>`
      },
      {
        type: 'countbadge', name: '数量角标', defaultW: 44, defaultH: 24,
        defaults: { fill: '#DC2626', stroke: 'none', strokeWidth: 0, radius: 999, text: '99', textColor: '#FFFFFF', fontSize: 12 },
        icon: `<svg viewBox="0 0 64 36" class="w-full h-9"><rect x="10" y="8" width="30" height="24" rx="4" fill="#1E293B" stroke="#64748B" stroke-width="1.5"/><rect x="34" y="4" width="22" height="14" rx="7" fill="#DC2626"/><text x="45" y="11.5" text-anchor="middle" dominant-baseline="central" font-size="8.5" fill="#FFFFFF" font-weight="700">99</text></svg>`
      }
    ];

    /* 道具格子预设图标（emoji）：面板网格按钮使用，空字符串 = 无图标 */
    const ITEM_SLOT_EMOJIS = ['⚔️', '🗡️', '🛡️', '🏹', '🪄', '⚡', '💎', '🪙', '💰', '🧪', '📦', '🎁', '🍄', '🍖', '🍎', '🥤', '🔑', '🗝️', '📜', '👑', '🧥', '👢', '💍', '🕯️'];
    /* 图标语义关键词表：AI 识别 itemslot 时按 label/OCR 匹配 emoji（英文用词边界，中文直接包含） */
    const ITEM_SLOT_EMOJI_KEYS = [
      ['sword', '⚔️'], ['剑', '⚔️'], ['刃', '⚔️'],
      ['dagger', '🗡️'], ['knife', '🗡️'], ['刀', '🗡️'],
      ['shield', '🛡️'], ['盾', '🛡️'],
      ['bow', '🏹'], ['arrow', '🏹'], ['弓', '🏹'],
      ['wand', '🪄'], ['staff', '🪄'], ['magic', '🪄'], ['魔杖', '🪄'],
      ['lightning', '⚡'], ['thunder', '⚡'], ['energy', '⚡'], ['电', '⚡'],
      ['gem', '💎'], ['diamond', '💎'], ['crystal', '💎'], ['宝石', '💎'], ['晶', '💎'],
      ['coin', '🪙'], ['金币', '🪙'],
      ['gold', '💰'], ['money', '💰'], ['treasure', '💰'], ['财', '💰'],
      ['potion', '🧪'], ['elixir', '🧪'], ['flask', '🧪'], ['药', '🧪'],
      ['box', '📦'], ['chest', '📦'], ['crate', '📦'], ['箱', '📦'],
      ['gift', '🎁'], ['present', '🎁'], ['礼', '🎁'],
      ['mushroom', '🍄'], ['蘑菇', '🍄'],
      ['meat', '🍖'], ['food', '🍖'], ['肉', '🍖'], ['食', '🍖'],
      ['apple', '🍎'], ['fruit', '🍎'], ['果', '🍎'],
      ['drink', '🥤'], ['juice', '🥤'], ['bottle', '🥤'], ['饮', '🥤'],
      ['key', '🔑'], ['钥', '🔑'],
      ['scroll', '📜'], ['book', '📜'], ['卷', '📜'], ['书', '📜'],
      ['crown', '👑'], ['king', '👑'], ['冠', '👑'],
      ['robe', '🧥'], ['cloak', '🧥'], ['衣', '🧥'],
      ['boot', '👢'], ['shoe', '👢'], ['鞋', '👢'],
      ['ring', '💍'], ['戒', '💍'],
      ['candle', '🕯️'], ['torch', '🕯️'], ['灯', '🕯️']
    ];

    const TOOL_LABELS = {
      select: { name: '选择工具', hint: '拖拽框选 · Shift+单击多选 · 按住 Alt 拖拽复制 · 双击编辑文字' },
      hand: { name: '抓手平移', hint: '按住左键拖动画布视口 · 滚轮+Ctrl 缩放' },
      rect: { name: '矩形工具', hint: '在画布上按下拖拽绘制矩形 · 按住 Shift 绘制正方形' },
      ellipse: { name: '圆形工具', hint: '在画布上按下拖拽绘制椭圆 · 按住 Shift 绘制正圆' },
      line: { name: '直线工具', hint: '在画布上按下拖拽绘制直线 · 按住 Shift 锁定 45°' },
      arrow: { name: '箭头工具', hint: '在画布上按下拖拽绘制带箭头连线' },
      triangle: { name: '三角形工具', hint: '在画布上按下拖拽绘制三角形' },
      star: { name: '星形工具', hint: '在画布上按下拖拽绘制五角星' },
      text: { name: '文本工具', hint: '单击或拖拽区域添加文本，双击可随时编辑' },
      brush: { name: '自由画笔', hint: '在画布上自由手绘流畅线条，可在右侧调整颜色与线宽' },
      pen: { name: '钢笔工具', hint: '单击添加折点 · 拖拽拉出贝塞尔曲线控制柄 · 点击起点闭合 · Enter/双击完成 · Esc 取消' },
      eraser: { name: '橡皮擦', hint: '单击或按住划过画布上的图形、笔迹或组件即可擦除' },
      placeComponent: { name: '组件绘制填充', hint: '在画布上拖拽拉出矩形区域以精确填充组件，或单击放置默认尺寸 (Esc 退出)' }
    };
