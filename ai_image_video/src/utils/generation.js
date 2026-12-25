// 每个工作流执行一次只生成一张。重试同样在队尾等待。
export function createGenerationQueue(limit = 5) {
  const active = new Set();
  let remote = new Set();
  const waiting = [];
  function drain() {
    while (waiting.length && active.size + remote.size < limit) {
      const next = waiting.shift();
      active.add(next.id);
      next.start(true);
    }
  }
  return {
    acquire(id) {
      return new Promise(start => {
        waiting.push({ id, start });
        drain();
      });
    },
    cancelPending() {
      for (const next of waiting.splice(0)) next.start(false);
    },
    snapshot(ids) {
      remote = new Set(ids.filter(id => !active.has(id)));
      drain();
    },
    track(id) { if (!active.has(id)) remote.add(id); },
    finishRemote(id) {
      remote.delete(id);
      drain();
    },
    release(id) {
      active.delete(id);
      drain();
    },
  };
}

// 宿主 taskId 和 workflow executionId 都不能用于 ImgAPI 续查。
export function imgApiTaskId(result) {
  const fromMessage = text => typeof text === 'string'
    ? text.match(/ImgAPI\s+taskId\s*=\s*([\w.:-]+)/i)?.[1] : undefined;
  let payload = result;
  for (let depth = 0; payload && depth < 5; depth++) {
    const id = fromMessage(payload) || fromMessage(payload.error?.message || payload.error) || fromMessage(payload.message);
    if (id) return id;
    for (const step of Array.isArray(payload.steps) ? payload.steps : []) {
      if (step.status === 'skipped') continue;
      const logged = fromMessage(step.error?.message || step.error)
        || step.logs?.map?.(log => fromMessage(log?.message || log)).find(Boolean);
      if (logged) return logged;
      if (/imgapi/i.test([step.nodeLabel, step.nodeType].join(' ')) && step.output?.taskId) {
        return String(step.output.taskId);
      }
    }
    payload = payload.data || payload.result;
  }
}

export async function queryImgApi(id) {
  if (!id?.trim()) throw new Error('缺少 ImgAPI 任务 ID');
  const response = await window.AgentSpaces.callPluginTool(
    'workflow.imgapi', 'imgapi_query', { taskId: id.trim() }, { meta: { kind: 'imgapiQuery' } },
  );
  if (response?.error || response?.success === false) {
    throw new Error(response.error?.message || response.error || response.message || '查询失败');
  }
  if (response?.status === 'processing' || response?.status === 'submitted') {
    throw new Error('原任务仍在生成，请稍后重新查询');
  }
  if (!response?.image) throw new Error('查询未返回图片，请稍后再查');
  return [{ type: 'image', url: response.image }];
}

export function isMissingTask(message) {
  return /(?:任务|记录)\s*(?:ID)?\s*(?:不存在|未找到|已删除)|未找到(?:该|对应)?任务|(?:task|job|record)(?: id)? (?:not found|does not exist)/i.test(message);
}

// 入队时登记，避免首批完成时遗漏仍在排队的图片。按任务 ID 去重 HTTP 与事件回执。
export function createTaskNotifications() {
  const pending = new Map();
  const groups = new Map();

  function send(title, message) {
    const host = window.AgentSpaces;
    if (host?.getUserSetting?.('notification', 'enabled', false)) {
      host.sendNotifiction?.(title, message)?.catch(() => {});
    }
  }

  return {
    track(id, { group, modeLabel, mode } = {}) {
      if (!id || pending.has(id)) return;
      pending.set(id, { group, label: modeLabel || mode || '任务' });
      if (!group) return;
      const stats = groups.get(group) || { remaining: 0, success: 0, failed: 0 };
      stats.remaining++;
      groups.set(group, stats);
    },
    finish(id, error) {
      const task = pending.get(id);
      if (!task) return;
      pending.delete(id);
      if (!task.group) {
        send(error ? '生成失败 ❌' : '生成完成 ✅', error ? String(error) : task.label + ' 已完成');
        return;
      }
      const stats = groups.get(task.group);
      if (error) stats.failed++;
      else stats.success++;
      if (--stats.remaining) return;
      groups.delete(task.group);
      send('分组任务已结束 · ' + task.group, '成功 ' + stats.success + ' 张，失败 ' + stats.failed + ' 张');
    },
  };
}
