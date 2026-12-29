import { generationDuration, round, videoForm } from './model.js';

export function editRequest(clip, edit) {
  const { start, stop, note, model } = edit;
  if (!(start >= 0 && stop <= clip.duration && stop > start && note.trim())) throw Error('请选择有效区间并填写修改意见');
  const duration = round(stop - start);
  if (duration < 1 / 30) throw Error('请至少选择一帧（1/30 秒）');
  const videoPrompt = videoForm({ model, assetIds: [clip.sourceId], enableSound: clip.videoPrompt.enableSound,
    prompt: '参考 @[' + clip.sourceId + '] 的完整画面，从第 0 秒开始生成替换镜头。保持前后衔接，在前 ' +
      duration + ' 秒内完成以下修改：' + note.trim() });
  const request = { ...clip, duration, videoPrompt };
  if (+generationDuration(request) < duration) throw Error('区间超过模型时长上限，请缩短区间或切换模型');
  return request;
}

// 以提交时的原片为基准，模型多生成的尾部不参与拼接。
export function editSegments(clip, original, job) {
  const { start, stop } = job.edit;
  if (original?.type !== 'video' || original.id !== job.sourceId) throw Error('找不到提交时的原视频');
  if (clip.id !== job.clip || clip.duration !== job.edit.duration || !(start >= 0 && start < stop && stop <= clip.duration)) {
    throw Error('片段时长已改变，请恢复原时长或重新提交');
  }
  return [
    { start: 0, duration: start, asset: original },
    { start, duration: round(stop - start), asset: job.video },
    { start: stop, duration: round(clip.duration - stop), offset: stop, asset: original },
  ].filter(c => c.duration > 0);
}
