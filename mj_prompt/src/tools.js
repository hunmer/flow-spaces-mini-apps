/**
 * Agent 项目 API 的工具描述（src/api.js handler 的 schema）。
 * mini-app-agent.ts 会把这里的 description/inputSchema 注入 function tools。
 */
export default [
  {
    name: 'apply_form',
    description:
      '把 Midjourney 提示词参数 JSON 应用到左侧表单。只传需要变更的字段（未提及的字段保持用户当前设置不变）；要清除某字段时显式传空字符串。prompt 必须是地道英文 MJ 提示词（逗号分隔关键词，不含 -- 参数）；styles 只能填 get_form_state 搜到的风格名。',
    inputSchema: {
      type: 'object',
      properties: {
        prompt: { type: 'string', description: '英文提示词主体，不含 -- 参数。例如 "cinematic portrait, muted tones, neon city at night"' },
        ar: { type: 'string', description: '宽高比，如 "16:9"、"1:1"、"9:16"、"4:5"，最高约 14:1' },
        stylize: { type: 'number', description: '--s 风格化强度 0–1000（默认 100）' },
        raw: { type: 'boolean', description: '--raw 原生模式（关闭默认美化）' },
        chaos: { type: 'number', description: '--c 多样性 0–100' },
        weird: { type: 'number', description: '--w 怪异度 0–3000' },
        no: { type: 'string', description: '--no 排除元素，英文逗号分隔，如 "text, watermark"' },
        seed: { type: 'number', description: '--seed 种子 0–4294967295（可复现）' },
        tile: { type: 'boolean', description: '--tile 无缝平铺' },
        quality: { type: 'string', enum: ['hd', 'sd'], description: '--hd 2048px / --sd 1024px' },
        exp: { type: 'number', description: '--exp 实验性美学 0–100' },
        version: { type: 'string', enum: ['8.1', '7', '6.1', '6', 'niji 8', 'niji 7', 'niji 6'], description: '模型版本（不传 = 默认 V8.2；动漫/插画用 niji）' },
        srefManual: { type: 'string', description: '--sref 手动风格参考：图片 URL / 数字代码 / random，多个用空格分隔' },
        sw: { type: 'number', description: '--sw 风格权重 0–1000（默认 100）' },
        sv: { type: 'number', description: '--sv 风格参考算法版本 1–6' },
        iw: { type: 'number', description: '--iw 图片提示权重 0–3（默认 1）' },
        profile: { type: 'string', description: '--p 个性化配置名' },
        repeat: { type: 'number', description: '--r 重复生成次数 1–40' },
        draft: { type: 'boolean', description: '--draft 草稿模式（更快更便宜）' },
        speed: { type: 'string', enum: ['fast', 'relax', 'turbo'], description: '速度模式' },
        stealth: { type: 'boolean', description: '--stealth 隐身模式' },
        styles: {
          type: 'array',
          items: { type: 'string' },
          description: '风格预设库名称数组（拼装时以逗号接在主体尾部）。只能用 get_form_state({styleQuery}) 搜到的名字，禁止编造',
        },
        vars: {
          type: 'object',
          additionalProperties: { type: 'string' },
          description: '模板变量表：所选风格模板中的 {object}/{scene} 等占位符 → 用户主体/场景描述（如 {"object":"a red fox","scene":"tokyo street at night"}）。应用风格后按 get_form_state 返回的 vars 列表填写',
        },
        references: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              url: { type: 'string', description: '参考图公网 URL（http/https）' },
              use: { type: 'string', enum: ['image', 'sref', 'edit'], description: '用途：image=图片提示（前置 URL）；sref=风格参考；edit=Edit Model' },
            },
            required: ['url'],
          },
          description: '参考图 URL 列表（最多 8 个）。本地图片无法通过此参数提供',
        },
      },
    },
  },
  {
    name: 'get_form_state',
    description:
      '读取左侧表单当前状态（所有字段值）。传 styleQuery 时附带模糊搜索风格预设库（匹配风格名或分类名，返回最多 30 个可用风格名）——给 apply_form 的 styles 字段填值前必须先在这里搜索。',
    inputSchema: {
      type: 'object',
      properties: {
        styleQuery: { type: 'string', description: '风格搜索词，如 "watercolor"、"anime"、"pixel"。空 = 不搜索，只返回表单与分类' },
      },
    },
  },
  {
    name: 'add_favorite',
    description:
      '把一条提示词加入收藏列表（用户说「收藏这个提示词 / 存为收藏」时调用）。prompt 为完整提示词文本（含 -- 参数）；可同时附带 apply_form 的任意字段（ar/version/styles/vars 等）作为参数快照保存，之后可从历史详情逐字段复用。已存在相同 prompt 的条目会直接标记为收藏而不重复新增。',
    inputSchema: {
      type: 'object',
      properties: {
        prompt: { type: 'string', description: '完整提示词文本（含 -- 参数）。要收藏当前表单结果时可先 get_form_state 读取表单参考字段值' },
      },
      required: ['prompt'],
    },
  },
];
