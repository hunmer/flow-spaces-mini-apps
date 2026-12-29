// text_to_voice 按 plugin 分流。千音只使用 speakerId。
const speech = ['speech-2.8-hd', 'speech-2.8-turbo', 'speech-2.6-hd', 'speech-2.6-turbo', 'speech-02-hd', 'speech-02-turbo'];
export const audioModels = {
  libtv: ['seed-audio-1.0', 'seed-audio-1.5', ...speech],
  minimax: speech,
  'fish-audio': ['s2-pro', 's1'],
  qianyin: [''],
};

export const supportsVoicePrompt = (plugin, model) => plugin === 'libtv' && model.startsWith('seed-audio-');
export const sampleModel = 'seed-audio-1.5';

// 兼容旧版分镜把镜头和口型判断写进音色备注的情况。只清理预填值。
export function voiceDescription(text = '') {
  return text.split(/(?<=[。！？；\n])/).filter(s => !/第[一二三四五六七八九十\d]+镜|口型吻合|辨识依据|与前句音色一致/.test(s)).join('').trim();
}

export function audioInput({ prompt, plugin = 'libtv', model, voiceId = '', voicePrompt = '', speakerId }) {
  if (typeof prompt !== 'string' || !prompt.trim()) throw Error('请输入语音文本');
  if (!Object.hasOwn(audioModels, plugin)) throw Error('请选择语音服务');
  model ??= speakerId && plugin === 'libtv' ? sampleModel : audioModels[plugin][0];
  if (!audioModels[plugin].includes(model)) throw Error('语音服务与模型不匹配');
  const style = supportsVoicePrompt(plugin, model) && voicePrompt.trim();
  return { plugin, model, prompt: prompt.trim(), voiceId: voiceId.trim(), ...(style && { voicePrompt: style }) };
}

export function clipAudioPrompts(project, clip) {
  const lines = (clip?.lines || []).map(line => ({
    prompt: line.text, voice: voicePreset(project, line.speakerId), label: line.start + 's · ' + line.type,
  }));
  if (clip?.subtitle?.trim()) lines.push({ label: '字幕', prompt: clip.subtitle });
  return lines;
}

export function voicePreset(project, speakerId) {
  if (!speakerId) return;
  const voice = project.assetPrompts?.find(p => p.type === 'voice' && p.id === speakerId);
  if (!voice) throw Error('未找到发音人设定，请检查 speakerId');
  return voice;
}
