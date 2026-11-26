// Agent 工具元数据（与 src/api.js 一一对应）。
// 运行时启动时读此文件注入到 function tool 的 description/inputSchema；
// Agent 可先调 get_mini_app_tools 看这些描述再决策。
//
// 节点参数的 required/default/options 等元信息**不在本文件维护**，
// 而是定义在各节点组件（src/components/nodes/*.jsx）的 PARAMS_SCHEMA 里，
// agent 调 get_node_params(type) 实时读取（单一数据源：节点即文档）。


const NODE_TYPE_ENUM = [
  'text',
  'storyboard',
  'textToImage',
  'imageToImage',
  'imageDisplay',
  'imageProcess',
  // 图像处理拆分节点（一个处理器 = 一个节点类型）
  // （ipGifSplit/ipGifMerge/ipChromaKey 已下线；ipSpriteSplit/Sheet 拆分已并入图片拆分器精灵图模式）
  'ipSpriteMerge',
  'gridStitchStudio',
  'ipPixelDownscale',
  'ipEnhance',
  'ipCompress',
  'depthExtract',
  'pixelEditor',
  'imageSplitter',
  'promptReverse',
  'textToVoice',
  'videoGenerator',
  'imageCompare',
  'pixelAtlasSearch',
  'pixelBuilding',
  'lpcCharacter',
  'pixellabAnim',
  'directorDesk',
  'photopea',
  'liteCanvas',
  'pixelLighter',
  'spriteStack',
  'uiPrototype',
  'workflowRunner',
  'spineEditor',
  'spineDisplay',
  'videoDisplay',
  'audioDisplay',
  'videoEditor',
  'frameEditor',
  'maskPaint',
  'costumeGallery',
  'costumeAnimeGallery',
  'portraitGallery',
  'poseGallery',
  'depthGallery',
  'animeGallery',
  'note',
];

const NODE_TYPE_DESC = [
  'text=文字（Markdown 编辑/展示，产出可连接到其它节点的文本输入）',
  'storyboard=分镜创作（文案拆镜、角色引用、图片/视频/语音生成）',
  'textToImage=文字生成图片',
  'imageToImage=图生图（参考图+提示词生成图片；旧名 editImage 仍可用）',
  'imageDisplay=图片展示（接收上游图片）',
  'imageProcess=图像处理（旧单节点，兼容；新画布用下方拆分节点）',
  'ipSpriteMerge=网格拼接（旧版，多图→可排序网格图）',
  'gridStitchStudio=网格拼接工作台（多图→拖拽排序/裁剪/抠图/合并单元格/网格布局，导出图集；用户可视化编辑用这个）',
  'ipPixelDownscale=像素画降采样（OkLab聚类取色，大图/AI图转手作像素画，可选全局量化+放大输出）',
  'ipEnhance=图片放大（swin2SR 本地引擎离线放大，可选云端 image_enchanter 工作流引擎；支持批量）',
  'ipCompress=图片压缩（jsquash 本地引擎：JPEG/WebP/PNG 压缩+缩放，支持批量）',
  'depthExtract=提取深度图（Depth Anything V2 本地引擎，浏览器离线推理；支持批量）',
  'pixelEditor=像素编辑器',
  'imageSplitter=图片拆分器（框选/自动检测/网格/裁切切片 + AI 识别元素，导出 PNG/ZIP/回画布）',
  'promptReverse=反推提示词（多图→AI生成文生图提示词）',
  'textToVoice=生成配音（文字→语音）',
  'videoGenerator=生成视频（图/文→视频）',
  'imageCompare=图片对比（双图滑块对比）',
  'pixelAtlasSearch=像素图标搜索（首次在节点内指定安装目录并下载数据，按英文关键词搜索本地16×16精灵，多选输出图片）',
  'pixelBuilding=建筑素材生成（本地参数化像素建筑俯视图：10风格×46类型×多方向，浏览器端渲染）',
  'lpcCharacter=角色素材生成（LPC 通用角色精灵表工坊：挑选身体/发型/服装/武器等部件，浏览器本地合成含行走/挥剑/施法等动画的完整 spritesheet，需打开节点对话框操作）',
  'pixellabAnim=动作模板预览（49 个 mannequin 骨骼动作 × 8 朝向，分类筛选 + 8fps 循环播放 + 帧滑块，对话框内本地渲染，纯展示无产出）',
  'directorDesk=3D导演台（3D摆位+多视角截图）',
  'uiPrototype=UI原型绘制（多页面线框原型，合并组，导出每页PNG）',
  'photopea=在线PS（Photopea云端，完整图层/蒙版/滤镜编辑）',
  'liteCanvas=图片编辑器（LiteCanvas 多图标签页编辑，导出多图）',
  'pixelLighter=像素打光（Pixel Art Lighter 法线贴图/Light Mask 生成+光照预览，导出 normal/mask 贴图）',
  'spriteStack=精灵堆叠（四视图→本地Python切片→转台预览→导出带Alpha透明旋转WebM视频到节点输出，可连线视频展示节点；首次需在节点内安装本地环境）',
  'workflowRunner=执行工作流（选工作流+JSON参数→执行→提取URL展示，通用节点）',
  'spineEditor=骨骼编辑器（Spine骨骼姿势编辑+动画预览，上传.skel/.atlas/.png）',
  'spineDisplay=Spine展示（只读预览Spine动画/皮肤切换，上传三件套，可连线输出给spineEditor）',
  'videoDisplay=视频展示（接收上游视频，上传/播放/导出）',
  'audioDisplay=音频展示（上传/播放音频，可继续连线）',
  'videoEditor=视频编辑器（接收/上传多视频，ffmpeg按帧截取，帧拖拽分组循环播放，调整尺寸）',
  'frameEditor=帧编辑器（FrameStudio：浏览器本地视频转序列帧，提取/去重/整理，导出文件下载本机或「导出到节点」作为画布产出供下游连线，需打开节点对话框操作）',
  'maskPaint=蒙版绘制（fabric画笔/自由套索/矩形选区，产出黑白蒙版图供edit_image等消费）',
  'costumeGallery=服装库（按分类浏览1407套AI服装参考图，多选设为图片输出或导入画布）',
  'costumeAnimeGallery=动画服装库（按分类浏览1320套动画风AI服装参考图，多选设为图片输出或导入画布）',
  'portraitGallery=脸型库（按发长/发型浏览1499张脸型与造型参考图，多选设为图片输出或导入画布）',
  'poseGallery=姿势库（按体系浏览1439张姿势参考图，多选设为图片输出或导入画布）',
  'depthGallery=深度库（按体系浏览1439张深度图参考，多选设为图片输出或导入画布）',
  'animeGallery=二次元库（按类型浏览1027张二次元角色参考图，多选设为图片输出或导入画布）',
  'note=便签（纯文本备注）',
].join(' / ');

const GROUP_LAYOUT_SCHEMA = {
  type: 'object',
  description: '可选。与 groupName 一起使用；节点加入分组后立即自动编排整个分组。未传则保持现有位置。',
  properties: {
    direction: {
      type: 'string',
      enum: ['LR', 'TB'],
      description: '布局方向：LR=从左到右，TB=从上到下；默认 LR。传 grid 时按网格布局。',
    },
    grid: {
      type: 'object',
      description: '可选网格布局参数。',
      properties: {
        rows: { type: 'integer', minimum: 1, description: '行数，至少 1。' },
        columns: { type: 'integer', minimum: 1, description: '列数，至少 1。' },
        horizontalGap: { type: 'number', minimum: 0, description: '水平间距，必须为非负数字。' },
        verticalGap: { type: 'number', minimum: 0, description: '垂直间距，必须为非负数字。' },
      },
      required: ['rows', 'columns', 'horizontalGap', 'verticalGap'],
    },
  },
};

const EDGE_SCHEMA = {
  type: 'object',
  properties: {
    sourceId: { type: 'string', description: '源节点 id' },
    targetId: { type: 'string', description: '目标节点 id' },
    inputTarget: { type: 'string', description: '可选目标输入字段 key' },
  },
  required: ['sourceId', 'targetId'],
};

const NODE_DATA_SCHEMA = {
  type: 'object',
  description: '节点 data。生成节点优先传 {params:{prompt,model,aspect,fileName}}；note 传 {text}；text 传 {output:{text}}。引用素材库时先 list_assets/find_asset_by_name，再 get_asset 获取正文和 nodeTemplate；模板可直接用于 add_node/add_nodes。图生图引用图片可传 uploadedImages:[asset.url]，assetReferences 保留来源。必须传 JSON 对象，不要把 JSON 序列化成字符串。',
  properties: {
    text: { type: 'string' },
    title: { type: 'string' },
    params: { type: 'object', additionalProperties: true },
    output: { type: 'object', additionalProperties: true },
    images: { type: 'array', items: { type: 'string' }, description: '图片展示节点的图片 URL，可从素材库查询取得' },
    uploadedImages: { type: 'array', items: { type: 'string' }, description: '图生图等节点持久化的参考图片 URL，不会被连线派生输入覆盖' },
    assetReferences: { type: 'array', items: { type: 'object', properties: { workspaceId: { type: 'string' }, categoryId: { type: 'string' }, assetId: { type: 'string' }, url: { type: 'string' } } }, description: '素材来源引用，使用 get_asset 返回的 reference/nodeTemplate.data.assetReferences' },
  },
  additionalProperties: true,
};

export default [
  {
    name: 'add_node',
    description: '在画布上新增一个节点。用户说「加一个文生图节点」「建个便签」「加图片展示节点」时调用。新增后返回节点 id，可用于后续 connect_nodes / update_node。',
    inputSchema: {
      type: 'object',
      properties: {
        type: {
          type: 'string',
          description: NODE_TYPE_DESC,
          enum: NODE_TYPE_ENUM,
        },
        title: { type: 'string', description: '节点显示标题（可选，不传用类型默认中文名）' },
        label: { type: 'string', description: '兼容旧版的节点标题参数；新调用请使用 title' },
        position: {
          type: 'object',
          description: '画布坐标（可选，不传则自动错落排布）',
          properties: {
            x: { type: 'number' },
            y: { type: 'number' },
          },
        },
        data: NODE_DATA_SCHEMA,
        groupName: { type: 'string', description: '可选。把新建的节点归入此名称的分组（画布上的可视化 group）：同名分组不存在则自动创建，已存在则直接加入。用于把同一项目/同一角色的多个节点归类管理。' },
        groupLayout: GROUP_LAYOUT_SCHEMA,
        autoLayout: {
          ...GROUP_LAYOUT_SCHEMA,
          description: '可选。新增后自动编排本批节点；支持 direction（LR/TB）或 grid 网格参数，不要求 groupName。',
        },
        focus: { type: 'boolean', description: '创建后是否聚焦/居中到该节点（默认 true）' },
      },
      required: ['type'],
    },
  },
  {
    name: 'add_nodes',
    description: '批量新增多个节点（一次调用建多个，比循环调 add_node 快）。用户说「加两个便签」「建一组：文生图、图生图、图片展示」时调用。返回所有新节点 id。',
    inputSchema: {
      type: 'object',
      properties: {
        nodes: {
          type: 'array',
          description: '节点规格数组，每项与 add_node 同结构：{type, title?, position?, data?}',
          items: {
            type: 'object',
            properties: {
              type: { type: 'string', enum: NODE_TYPE_ENUM },
              title: { type: 'string', description: '节点显示标题（可选）' },
              label: { type: 'string' },
              position: {
                type: 'object',
                properties: { x: { type: 'number' }, y: { type: 'number' } },
              },
              data: NODE_DATA_SCHEMA,
            },
            required: ['type'],
          },
        },
        focusFirst: { type: 'boolean', description: '是否聚焦到首个新增节点（默认 true）' },
        groupName: { type: 'string', description: '可选。把这批节点一起归入此名称的分组（同名分组不存在则自动创建）。用于一次性建一组相关节点并归类。' },
        groupLayout: GROUP_LAYOUT_SCHEMA,
        autoLayout: {
          ...GROUP_LAYOUT_SCHEMA,
          description: '可选。新增后自动编排本批节点；支持 direction（LR/TB）或 grid 网格参数，不要求 groupName。',
        },
        edges: {
          type: 'array',
          description: '可选。创建节点时同时连线。用 sourceIndex/targetIndex 引用本次 nodes 数组下标，用 sourceId/targetId 引用画布已有节点；端点可混用。',
          items: {
            type: 'object',
            properties: {
              sourceIndex: { type: 'integer', minimum: 0, description: '源节点在本次 nodes 数组中的下标' },
              targetIndex: { type: 'integer', minimum: 0, description: '目标节点在本次 nodes 数组中的下标' },
              sourceId: { type: 'string', description: '画布已有源节点 id；与 sourceIndex 二选一' },
              targetId: { type: 'string', description: '画布已有目标节点 id；与 targetIndex 二选一' },
              inputTarget: { type: 'string', description: '可选目标输入字段 key' },
            },
          },
        },
      },
      required: ['nodes'],
    },
  },
  {
    name: 'list_nodes',
    description: '查询画布上的节点列表。用户问「有哪些节点」「找一下文生图节点」时调用；返回的 items[].id 可作为 connect_nodes / update_node / delete_node 的参数。',
    inputSchema: {
      type: 'object',
      properties: {
        type: {
          type: 'string',
          description: '按节点类型过滤（可选，不传则返回全部）',
          enum: NODE_TYPE_ENUM,
        },
      },
    },
  },
  {
    name: 'get_canvas',
    description: '查询画布全貌（节点 + 边 + 分组 + 计数）。用户问「画布上现在有什么」「有哪些分组」「节点之间怎么连的」时调用。返回节点 id/type/position、边 source/target，以及分组 id/name/nodeIds。',
    inputSchema: {
      type: 'object',
      properties: {},
    },
  },
  {
    name: 'arrange_group',
    description: '自动编排一个画布分组内的节点。支持横向（LR）、纵向（TB）和自定义网格布局；用户说「整理这个分组」「把角色组横向排列」「将 UI 组排成 2 列」时调用。可先用 get_canvas 查询分组 id/name。',
    inputSchema: {
      type: 'object',
      properties: {
        groupId: { type: 'string', description: '分组 id（推荐，来自 get_canvas）；groupId/groupName 至少传一个。' },
        groupName: { type: 'string', description: '分组名称；未传 groupId 时按名称精确匹配。' },
        direction: {
          type: 'string',
          enum: ['LR', 'TB'],
          description: '布局方向：LR=从左到右，TB=从上到下。默认 LR；传 grid 时按网格布局。',
        },
        grid: {
          type: 'object',
          description: '可选网格布局。传入后按指定行列排列，而非自动拓扑布局。',
          properties: {
            rows: { type: 'integer', minimum: 1, description: '行数，至少 1。' },
            columns: { type: 'integer', minimum: 1, description: '列数，至少 1。' },
            horizontalGap: { type: 'number', minimum: 0, description: '水平间距，必须为非负数字。' },
            verticalGap: { type: 'number', minimum: 0, description: '垂直间距，必须为非负数字。' },
          },
          required: ['rows', 'columns', 'horizontalGap', 'verticalGap'],
        },
      },
    },
  },
  {
    name: 'create_canvas_version',
    description: '备份当前画布的完整节点、连线和分组状态，返回版本 id。',
    inputSchema: {
      type: 'object',
      properties: {
        name: { type: 'string', description: '版本名称（可选）' },
        workspaceId: { type: 'string', description: '工作区 id（可选）' },
      },
    },
  },
  {
    name: 'list_canvas_versions',
    description: '列出当前工作区保存的画布历史版本及节点/连线数量。',
    inputSchema: {
      type: 'object',
      properties: { workspaceId: { type: 'string', description: '工作区 id（可选）' } },
    },
  },
  {
    name: 'restore_canvas_version',
    description: '将画布恢复到指定历史版本；会替换当前全部节点、连线和分组。',
    inputSchema: {
      type: 'object',
      properties: {
        versionId: { type: 'string', description: '版本 id（来自 list_canvas_versions）' },
        workspaceId: { type: 'string', description: '工作区 id（可选）' },
      },
      required: ['versionId'],
    },
  },
  {
    name: 'connect_nodes',
    description: '把两个节点连起来（source 的图片或文本产物作为 target 输入）。文本目标有多个字段时必须传 inputTarget，可先用 get_node_params(targetType) 查询字段 key。',
    inputSchema: {
      type: 'object',
      properties: {
        sourceId: { type: 'string', description: '源节点 id（来自 list_nodes / get_canvas）' },
        targetId: { type: 'string', description: '目标节点 id（来自 list_nodes / get_canvas）' },
        inputTarget: { type: 'string', description: '可选。目标输入字段 key；文本产物连接到有多个文本字段的节点时必填，可先用 get_node_params(targetType) 查询。' },
      },
      required: ['sourceId', 'targetId'],
    },
  },
  {
    name: 'connect_batch',
    description: '批量建多条连线（一次调用，比循环调 connect_nodes 快）。用户说「把这几个文生图都连到这个图片展示」「把这组源节点都连到目标」时调用。所有连线一起校验 + 一起创建，返回新增/已存在/无效计数。',
    inputSchema: {
      type: 'object',
      properties: {
        edges: {
          type: 'array',
          description: '连线规格数组，每项 {sourceId, targetId, inputTarget?}',
          items: {
            type: 'object',
            properties: {
              sourceId: { type: 'string' },
              targetId: { type: 'string' },
              inputTarget: { type: 'string', description: '可选目标输入字段 key' },
            },
            required: ['sourceId', 'targetId'],
          },
        },
      },
      required: ['edges'],
    },
  },
  {
    name: 'delete_node',
    description: '删除一个节点（同时自动清理连到它的所有连线）。用户说「删掉这个节点」「去掉那个便签」时调用。',
    inputSchema: {
      type: 'object',
      properties: {
        nodeId: { type: 'string', description: '要删除的节点 id' },
      },
      required: ['nodeId'],
    },
  },
  {
    name: 'delete_edge',
    description: '删除两个节点之间的连线。用户说「断开 A 和 B」「取消这条连线」时调用。',
    inputSchema: {
      type: 'object',
      properties: {
        sourceId: { type: 'string' },
        targetId: { type: 'string' },
      },
      required: ['sourceId', 'targetId'],
    },
  },
  {
    name: 'update_node',
    description: '更新节点标题或 data 的部分字段（patch 合并，不会清空其他字段）。用户说「把节点标题改成 xxx」「把便签内容改成 xxx」「修改文生图的提示词」时调用。**改枚举型参数（model/aspect/size 等）先调 get_node_params(type) 查合法值**，不要盲填。',
    inputSchema: {
      type: 'object',
      properties: {
        nodeId: { type: 'string', description: '目标节点 id' },
        title: { type: 'string', description: '新的节点显示标题（可选；传空字符串恢复类型默认中文名）' },
        data: NODE_DATA_SCHEMA,
      },
      required: ['nodeId'],
    },
  },
  {
    name: 'update_nodes',
    description: '批量更新多个节点，并可在同一次调用中新增节点连线。节点 data 使用 patch 合并，不会清空其他字段。',
    inputSchema: {
      type: 'object',
      properties: {
        nodes: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              nodeId: { type: 'string', description: '目标节点 id' },
              title: { type: 'string', description: '新的节点显示标题' },
              data: NODE_DATA_SCHEMA,
            },
            required: ['nodeId'],
          },
        },
        edges: {
          type: 'array',
          description: '可选。更新节点时同时新增这些连线。',
          items: EDGE_SCHEMA,
        },
      },
      required: ['nodes'],
    },
  },
  {
    name: 'get_selection',
    description: '查询当前画布上用户选中的节点（支持单选/多选）。用户说「这个」「它」「选中的节点」「刚才那个」等指代词时调用，拿到 id 后再 delete_node / connect_nodes / update_node。未选中时返回 count=0。',
    inputSchema: {
      type: 'object',
      properties: {},
    },
  },
  {
    name: 'get_node_params',
    description: '查询某类节点支持的参数清单（含 required/default/options/description 等元信息）。**改枚举型参数前必查**——例如要把 textToImage 的 model 改为「即梦」，先调此工具拿到 model 的合法 value 列表，再 update_node 写入选中的 value。用户说「支持哪些模型」「有哪些比例可选」时调用。',
    inputSchema: {
      type: 'object',
      properties: {
        type: {
          type: 'string',
          description: '节点类型（与 add_node 的 type 同枚举）',
          enum: NODE_TYPE_ENUM,
        },
      },
      required: ['type'],
    },
  },
  {
    name: 'execute_node',
    description: '执行（生成）一个已存在于画布上的节点，等价于用户点节点上的「生成图片/图生图/生成配音/生成视频」按钮。用户说「帮我生成」「执行这个节点」「跑一下」时调用。支持两类：生成类 textToImage（文字生成图片）/ imageToImage（图生图，旧名 editImage 仍可用）/ textToVoice（生成配音）/ videoGenerator（生成视频）；手工导入类 lpcCharacter（角色素材生成）/ pixellabAnim（动作模板预览）——无生成动作，执行=同步返回对话框已导入的产出（images/videos），无需等待。其他类型（imageDisplay/note/图像处理/抠图等）调用会返回 ok:false 提示。默认是「触发即返回」（status:running），如需拿到产出结果用于后续操作（如把产出连到展示节点），传 waitForResult=true 阻塞等待完成，返回时带 outputs 产出 URL 列表。',
    inputSchema: {
      type: 'object',
      properties: {
        nodeId: { type: 'string', description: '要执行的节点 id（来自 list_nodes / get_canvas / add_node 返回值）' },
        waitForResult: { type: 'boolean', description: '是否等到生成完成再返回。默认 false（触发即返回）。true 时阻塞等待，返回带 outputs 产出 URL 列表与 status(done/error/timeout)。视频生成较慢，建议 timeout 设大些。' },
        waitForResultTimeoutMs: { type: 'number', description: 'waitForResult=true 时的最长等待毫秒数，默认 180000（3 分钟），上限 600000（10 分钟）。图片生成通常 30-60s 够，视频建议 300000+。' },
      },
      required: ['nodeId'],
    },
  },
  {
    name: 'execute_nodes',
    description: '批量执行多个节点（一次调用触发多个）。用户说「把这些都生成」「一起执行这几个」时调用，避免循环调 execute_node。可执行：textToImage/imageToImage/textToVoice/videoGenerator（生成类）+ lpcCharacter/pixellabAnim（手工导入类，同步返回已有产出）。默认触发即返回，传 waitForResult=true 等全部完成并返回每个节点的产出。',
    inputSchema: {
      type: 'object',
      properties: {
        nodeIds: {
          type: 'array',
          description: '要执行的节点 id 数组',
          items: { type: 'string' },
        },
        waitForResult: { type: 'boolean', description: '是否等待全部完成。默认 false（触发即返回）。true 时返回 results 数组，每项含 {nodeId, nodeType, status, outputs, error}。' },
        waitForResultTimeoutMs: { type: 'number', description: 'waitForResult=true 时的最长等待毫秒数（所有节点共享同一时间窗口），默认 180000，上限 600000。' },
      },
      required: ['nodeIds'],
    },
  },

  // —— 素材库：查询 ——
  // 素材库按工作区隔离（configs/workspaces/<id>/asset-library.json），
  // 结构 { categories: [{ id, name, assets: [{ id, url, name, size, uploadedAt }] }] }。
  // 每个分类 = 一个分组；agent 改动后会广播，前端 useAssetLibrary 自动刷新。

  {
    name: 'list_asset_categories',
    description: '查询素材库的所有分组（分类）。用户问「素材库有哪些分组/分类」「素材库分了哪几类」「角色/UI/场景分组都有没有」时调用。默认查询当前激活画布工作区，仅返回分组摘要（id/name/资产数），图片与 MD/TXT 文本详情用 list_assets / get_asset。',
    inputSchema: {
      type: 'object',
      properties: {
        workspaceId: { type: 'string', description: '工作区 id（可选，不传则用当前激活工作区）' },
      },
    },
  },
  {
    name: 'list_assets',
    description: '查看当前画布工作区 AssetLibrary（图片及 MD/TXT 文本素材）。不传 workspaceId 使用当前激活工作区；可按分类和 type 过滤。返回类型、标题、URL 和 reference，不返回文本正文。创建节点引用前调用 get_asset 获取正文和可直接用于 add_node/add_nodes 的 nodeTemplate。',
    inputSchema: {
      type: 'object',
      properties: {
        type: { type: 'string', enum: ['image', 'text'], description: '按素材类型过滤（可选，不传返回全部）' },
        categoryId: { type: 'string', description: '按分组 id 精确过滤（可选，来自 list_asset_categories）' },
        categoryName: { type: 'string', description: '按分组名过滤（可选，模糊匹配；与 categoryId 二选一）' },
        workspaceId: { type: 'string', description: '工作区 id（可选）' },
      },
    },
  },
  {
    name: 'find_asset_by_name',
    description: '按文件名或标题查询当前工作区素材（图片、MD/TXT，跨分类搜索）。默认不区分大小写包含匹配，exact=true 精确匹配。返回类型、URL、reference；再调用 get_asset 读取正文和节点模板以创建引用。',
    inputSchema: {
      type: 'object',
      properties: {
        fileName: { type: 'string', description: '要查的素材文件名或标题（关键字）' },
        exact: { type: 'boolean', description: '是否精确匹配文件名（默认 false 模糊包含）' },
        workspaceId: { type: 'string', description: '工作区 id（可选）' },
      },
      required: ['fileName'],
    },
  },

  {
    name: 'get_asset',
    description: '读取当前画布工作区素材详情：MD/TXT 返回完整 text 正文，图片返回 URL/缩略图；同时返回来源 reference 和 nodeTemplate。把 nodeTemplate 直接交给 add_node 或放入 add_nodes.nodes，创建带来源引用的文字/图片展示节点，再通过 connect_nodes/connect_batch 接入下游；图生图也可用 asset.url 填入 data.uploadedImages。引用是创建时的内容快照，后续修改素材不会自动更新节点。先用 list_assets / find_asset_by_name 获取真实 assetId。',
    inputSchema: {
      type: 'object',
      properties: {
        assetId: { type: 'string', description: '素材 id，来自 list_assets / find_asset_by_name' },
        categoryId: { type: 'string', description: '可选，限定素材分类' },
        workspaceId: { type: 'string', description: '可选，默认当前激活画布工作区' },
      },
      required: ['assetId'],
    },
  },

  // —— 素材库：编辑 ——

  {
    name: 'add_asset',
    description: '往素材库指定分类插入图片或 MD/TXT 文本。url 为已上传文件路径；文本同时传 text 原文，供 get_asset 读取和创建文字节点。目标用 categoryId 或 categoryName。返回新 assetId。',
    inputSchema: {
      type: 'object',
      properties: {
        url: { type: 'string', description: '已上传素材的 http 路径（必填）' },
        type: { type: 'string', enum: ['image', 'text'], description: '素材类型；不传时根据文件名/URL/MIME 判断' },
        mimeType: { type: 'string', description: '文件 MIME，如 text/markdown、text/plain' },
        text: { type: 'string', description: '文本素材原文（MD/TXT）' },
        categoryId: { type: 'string', description: '目标分组 id（来自 list_asset_categories）' },
        categoryName: { type: 'string', description: '目标分组名（categoryId 缺省时模糊匹配此名）' },
        fileName: { type: 'string', description: '素材文件名（可选，默认 untitled）' },
        assetId: { type: 'string', description: '自定义资产 id（可选，默认自动生成）' },
        size: { type: 'number', description: '文件字节数（可选）' },
        workspaceId: { type: 'string', description: '工作区 id（可选）' },
      },
      required: ['url'],
    },
  },
  {
    name: 'update_asset',
    description: '更新素材库里的图片（换 url 换图、改文件名、改 size 等）。用户说「把这张图换掉」「改一下 xxx.png 的名字」时调用。assetId 必填；data 里至少传一个要改的字段。可选 categoryId 限定分组（不传则全库按 assetId 定位）。',
    inputSchema: {
      type: 'object',
      properties: {
        assetId: { type: 'string', description: '要改的图片 id（来自 find_asset_by_name / list_assets）' },
        data: {
          type: 'object',
          description: '要改的字段，支持 { url }（换图）、{ name }（改文件名）、{ size }。可组合。',
          properties: {
            url: { type: 'string', description: '新的图片 http 路径' },
            name: { type: 'string', description: '新的文件名' },
            size: { type: 'number', description: '新的文件字节数' },
          },
        },
        categoryId: { type: 'string', description: '限定在哪个分组内查找（可选，不传则全库搜）' },
        workspaceId: { type: 'string', description: '工作区 id（可选）' },
      },
      required: ['assetId', 'data'],
    },
  },
  {
    name: 'remove_asset',
    description: '删除素材库里的图片。用户说「删掉这张图」「移除 xxx.png」「这张不要了」时调用。assetId 必填；categoryId 可选（不传则全库按 assetId 删除）。',
    inputSchema: {
      type: 'object',
      properties: {
        assetId: { type: 'string', description: '要删除的图片 id（来自 find_asset_by_name / list_assets）' },
        categoryId: { type: 'string', description: '限定在哪个分组内删除（可选）' },
        workspaceId: { type: 'string', description: '工作区 id（可选）' },
      },
      required: ['assetId'],
    },
  },

  // —— 素材库：分组管理 ——
  // 让 agent 能完整管理分组生命周期（建/改名/删），对应前端 useAssetLibrary 的同名能力。

  {
    name: 'create_asset_category',
    description: '在素材库新建一个分组（分类）。用户说「建个 UI 分组」「加一个新分类叫场景」「素材库分组里加一项」时调用。name 可选（不传则自动命名「新建分类 N」）。返回新分组 categoryId。',
    inputSchema: {
      type: 'object',
      properties: {
        name: { type: 'string', description: '新分组名（可选，不传则自动命名「新建分类 N」）' },
        workspaceId: { type: 'string', description: '工作区 id（可选）' },
      },
    },
  },
  {
    name: 'rename_asset_category',
    description: '重命名素材库的分组。用户说「把角色分组改名成主角」「这个分类名不对」时调用。目标分组用 categoryId（精确）或 categoryName（模糊）定位，newName 指定新名字。',
    inputSchema: {
      type: 'object',
      properties: {
        categoryId: { type: 'string', description: '目标分组 id（来自 list_asset_categories）' },
        categoryName: { type: 'string', description: '目标分组名（categoryId 缺省时模糊匹配此名）' },
        newName: { type: 'string', description: '新分组名（必填）' },
        workspaceId: { type: 'string', description: '工作区 id（可选）' },
      },
      required: ['newName'],
    },
  },
  {
    name: 'delete_asset_category',
    description: '删除素材库的分组（连同分组内所有图片）。用户说「删掉这个分组」「不要 UI 分类了」时调用。目标分组用 categoryId（精确）或 categoryName（模糊）定位。',
    inputSchema: {
      type: 'object',
      properties: {
        categoryId: { type: 'string', description: '目标分组 id（来自 list_asset_categories）' },
        categoryName: { type: 'string', description: '目标分组名（categoryId 缺省时模糊匹配此名）' },
        workspaceId: { type: 'string', description: '工作区 id（可选）' },
      },
    },
  },
];
