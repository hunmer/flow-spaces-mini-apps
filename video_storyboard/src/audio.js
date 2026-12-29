// text_to_voice 按 plugin 分流。千音只使用 speakerId。
const speech = ['speech-2.8-hd', 'speech-2.8-turbo', 'speech-2.6-hd', 'speech-2.6-turbo', 'speech-02-hd', 'speech-02-turbo'];
export const audioModels = {
  libtv: ['seed-audio-1.0', 'seed-audio-1.5', ...speech],
  minimax: speech,
  'fish-audio': ['s2-pro', 's1'],
  qianyin: [''],
};

export function audioInput({ prompt, plugin = 'libtv', model, voiceId = '' }) {
  if (typeof prompt !== 'string' || !prompt.trim()) throw Error('请输入语音文本');
  if (!Object.hasOwn(audioModels, plugin)) throw Error('请选择语音服务');
  model ??= audioModels[plugin][0];
  if (!audioModels[plugin].includes(model)) throw Error('语音服务与模型不匹配');
  return { plugin, model, prompt: prompt.trim(), voiceId: voiceId.trim() };
}

export function audioPresets(project, clip) {
  const voices = (project.assetPrompts || []).filter(p => p.type === 'voice');
  const lines = (clip?.lines || []).map(line => {
    const voice = voices.find(p => p.id === line.speakerId);
    return { speakerId: voice.id, description: voice.description, prompt: line.text,
      label: line.start + 's · ' + voice.name + ' · ' + line.type + ' · ' + line.text.slice(0, 24) };
  });
  if (clip?.subtitle) lines.push({ name: '片段字幕', label: '选中片段的字幕', prompt: clip.subtitle });
  return [...lines, ...voices.map(p => ({ ...p, speakerId: p.id, label: '音色基准 · ' + p.name }))];
}

export function voicePreset(project, speakerId) {
  if (!speakerId) return;
  const voice = project.assetPrompts?.find(p => p.type === 'voice' && p.id === speakerId);
  if (!voice) throw Error('未找到发音人设定，请检查 speakerId');
  return voice;
}
