import { generationOptions } from './model.js';

// 与 ai_image_video 的工作流输入保持一致。可用模型由当前宿主的工作流决定。
export const workflows = {
  text_to_image: 'd88dcb7c-7f5f-47c8-962c-89217a2c0ad6',
  image_to_image: '19f5f8a9-305d-43a6-9b05-584597213a8f',
};

// 预设直接提供 ImageDialog 的初始字段，套用后继续在生图表单编辑。
export const coverPresets = [{
  title: '亲情微电影海报',
  mode: 'image_to_image',
  ratio: '3:4',
  prompt: `竖版 3:4 情感向写实亲情微电影封面海报，电影海报级质感，三层纵向版式：上半部人物合影、中部两行金色书法艺术字标题、下半部纵深场景。

上半部（约占画面高度四成）：三位人物的上半身特写紧凑并排、肩部相接，居中人物明显更大更靠前，占据视觉中心；左右两人略小略靠后，形成主次分明的三角构图。三人皮肤质感真实、有毛孔与细纹，不做磨皮美颜、不加美颜滤镜，人物边缘向下自然过渡融入背景。
人物A（正中）：<主角外貌、服装、配饰、含泪却骄傲的神情关键词>
人物B（一侧）：<第二人物外貌与服装关键词>
人物C（另一侧）：<第三人物的年龄、服装与情绪动作关键词，如鼓掌欢呼>

中部（画面垂直正中）：两行横排中文大标题艺术字，字体为厚重有力的立体毛笔书法艺术字，鎏金与橙红渐变填充、深色金属描边、锐利高光与柔和投影，笔势张扬、情绪冲击力强，两行上下紧凑排列、整体水平居中。
第一行文字：<十字以内的悬念句>
第二行文字：<十字以内的情绪落点句，与第一行对仗>
标题排版硬约束：整组标题宽度控制在画面总宽度的八成以内，左右两端各留出宽阔的空白安全边距，最左一笔与最右一笔距离画面左右边缘都有明显净空，任何笔画、描边、光晕与投影绝不触碰、绝不超出、绝不贴近画面左右边缘；标题不与任何人物脸部重叠，四周留有呼吸空间，呈现高级海报的克制留白感。

下半部（约占画面高度四成）：<核心场景>——用一条强透视引导线（如笔直延伸的地毯/道路/台阶）贯穿画面纵深，中段设置标志性主体物（如花拱门/门廊/车辆），两侧整齐排列人群或景物形成对称框架，背景建筑与绿植做暖调景深虚化。

光影与色调：明朗温暖自然日光，带金黄色逆光光晕与柔和轮廓光，暖调为主、局部冷色空气感拉开层次；色彩饱满热烈，构图对称庄重、有仪式感。
质感要求：写实实拍质感，浅景深，人物面部细节清晰，画面干净通透。

除中部两行标题艺术字外，画面内不得出现任何其他文字、字幕、水印、台标或logo。`,
}];

// 同一任务可能返回多张封面。旧版只有任务 ID，默认采用该任务的第一张。
export function coverHistory(version, records, project) {
  const jobs = records.filter(j => j.boardId === project.boardId && j.cover && j.status === 'completed' && j.images?.length)
    .sort((a, b) => (b.images[0].generatedAt || 0) - (a.images[0].generatedAt || 0));
  const deleted = new Set(project.deletedAssetIds);
  const versions = jobs.flatMap(j => j.images).filter(a => !deleted.has(a.id));
  let job, currentId;
  if (version?.startsWith('image:')) {
    currentId = version.slice(6);
    job = jobs.find(j => j.images.some(a => a.id === currentId));
  } else if (version && !version.startsWith('upload:')) {
    job = version.startsWith('job:') ? jobs.find(j => j.id === version.slice(4)) : jobs[0];
    currentId = job?.images[0].id;
  }
  return { versions, currentId, form: coverForm(job, project) };
}

function coverForm(job, project) {
  if (!job) return null;
  const saved = job.coverForm;
  return {
    title: saved?.title ?? job.name,
    mode: job.mode,
    prompt: saved?.prompt ?? job.images[0].imagePrompt ?? '',
    negativePrompt: saved?.negativePrompt ?? '',
    ratio: saved?.ratio || '3:4',
    model: job.usage?.model || '',
    resolution: job.usage?.quality || '2k',
    assetIds: (job.refs || []).filter(id => project.assets.some(a => a.id === id && a.type === 'image')),
  };
}

export function imageSizes(model) {
  return supportedSizes(model).filter(size => !generationOptions || generationOptions.imageSizes.includes(size));
}

function supportedSizes(model) {
  if (model === 'imgapi+gpt-image-2.6') return ['1k'];
  if (model === 'imgapi+seedream-5.5') return ['1k', '1.5k', '2k'];
  return model === 'imgapi+seedream-5.0-pro' ? ['1k', '2k'] : ['1k', '2k', '4k'];
}

export function presetFields(preset) {
  return { promptId: preset?.id, title: preset?.name || '', prompt: preset?.prompt || '',
    resolution: '1k', ratio: preset?.type === 'character' ? '9:16' : '4:3' };
}

export function imagePromptText(form, assets) {
  return form.prompt.replace(/@\[([^\]]+)\]/g, (_, id) => {
    const asset = assets.find(a => a.type === 'image' && a.id === id);
    if (!asset) throw Error('引用图片已失效，请删除后重新选择');
    const index = form.mode === 'image_to_image' ? form.assetIds.indexOf(id) : -1;
    return index < 0 ? asset.name : asset.name + '（参考图' + (index + 1) + '）';
  });
}

export function imageTitle(form, preset, assets = []) {
  return form.title?.trim() || preset?.name || 'AI · ' + imagePromptText(form, assets).trim().slice(0, 18);
}

export function imageRatios(mode, model) {
  const ratios = ['16:9', '9:16', '1:1', '4:3', '3:4'];
  if (mode === 'text_to_image') {
    ratios.push('3:2', '2:3');
    if (model.startsWith('jimeng+')) ratios.push('21:9');
  }
  return ratios;
}

export async function imageModels(mode) {
  const options = await window.AgentSpaces.getWorkflowParameterOptions(workflows[mode], 'model');
  const models = options.filter(v => /^[^+]+\+.+$/.test(v));
  if (!models.length) throw Error('请检查图片工作流的 model 选项');
  if (generationOptions) {
    const enabled = generationOptions.imageModels.filter(m => models.includes(m) && imageSizes(m).length);
    if (!enabled.length) throw Error('当前工作流没有管理员开放的图片模型');
    return enabled;
  }
  const defaults = ['imgapi+gpt-image-2.6', 'imgapi+nano-banana-3', 'imgapi+seedream-5.5'];
  return [...new Set([...defaults.filter(v => models.includes(v)), ...models])];
}

export function imageInput({ prompt, negativePrompt, model, ratio, resolution }) {
  if (!prompt.trim() || !model) throw Error('请填写图片提示词并选择模型');
  const sizes = imageSizes(model);
  if (!sizes.length || (generationOptions && !generationOptions.imageModels.includes(model))) throw Error('该图片模型或分辨率未开放');
  return { model, prompt: prompt.trim() + (negativePrompt?.trim() ? '\n\n请避免：' + negativePrompt.trim() : ''),
    aspect: ratio, size: sizes.includes(resolution) ? resolution : sizes[0] };
}
