// 首次读取只记录历史。禁用期间也更新记录，重新开启时不补发。
export function completedSince(previous, jobs) {
  if (!previous) return [];
  const done = new Set(previous.filter(j => j.status === 'completed').map(j => j.id));
  return jobs.filter(j => j.status === 'completed' && j.kind !== 'image' && j.kind !== 'audio' && !done.has(j.id));
}

export async function notifyCompletion(kind, description, host = window.AgentSpaces, options) {
  const title = kind === 'grid' ? '故事板图片生成完毕' : kind === 'video' ? '视频生成完毕' : '导出完成';
  try {
    // 宿主原生通知 API 的实际拼写为 sendNotifiction。
    if (host.sendNotifiction && host.getUserSetting?.('notification', 'enabled', true) !== false) {
      const result = await host.sendNotifiction(title, description, { autoCloseMs: 5000, ...options });
      if (result?.ok !== false) return;
    }
    await host.sendNotification('issue_completed', title, description);
  } catch (error) {
    console.warn('视频分镜通知发送失败', error);
  }
}
