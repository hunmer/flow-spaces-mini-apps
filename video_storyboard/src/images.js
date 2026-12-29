// 与 ai_image_video 的工作流输入保持一致。可用模型由当前宿主的工作流决定。
export const workflows = {
  text_to_image: 'd88dcb7c-7f5f-47c8-962c-89217a2c0ad6',
  image_to_image: '19f5f8a9-305d-43a6-9b05-584597213a8f',
};

export function imageSizes(model) {
  if (model === 'imgapi+gpt-image-2.6') return ['1k'];
  if (model === 'imgapi+seedream-5.5') return ['1k', '1.5k', '2k'];
  return model === 'imgapi+seedream-5.0-pro' ? ['1k', '2k'] : ['1k', '2k', '4k'];
}

export function presetFields(preset) {
  return { promptId: preset?.id, title: preset?.name || '', prompt: preset?.prompt || '',
    resolution: '1k', ratio: preset?.type === 'character' ? '9:16' : '4:3' };
}

export function imageTitle(form, preset) {
  return form.title?.trim() || preset?.name || 'AI · ' + form.prompt.trim().slice(0, 18);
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
  const defaults = ['imgapi+gpt-image-2.6', 'imgapi+nano-banana-3', 'imgapi+seedream-5.5'];
  return [...new Set([...defaults.filter(v => models.includes(v)), ...models])];
}

export function imageInput({ prompt, negativePrompt, model, ratio, resolution }) {
  if (!prompt.trim() || !model) throw Error('请填写图片提示词并选择模型');
  return { model, prompt: prompt.trim() + (negativePrompt?.trim() ? '\n\n请避免：' + negativePrompt.trim() : ''),
    aspect: ratio, size: imageSizes(model).includes(resolution) ? resolution : '1k' };
}
