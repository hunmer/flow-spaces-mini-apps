import { useState, useCallback, useRef, useEffect } from 'react';
import { refreshSharedHistory } from '../utils/historyEvents';
import { buildWorkflowArgs, parseWorkflowResult } from '../utils/providers';
import { createGenerationQueue, createTaskNotifications, imgApiTaskId, queryImgApi, isMissingTask } from '../utils/generation';

const isAuxiliary = task => ['publicUpload', 'imgapiQuery'].includes(task?.meta?.kind);
const newId = () => crypto.randomUUID?.() || Date.now() + '-' + Math.random().toString(36).slice(2);

const MODE_LABELS = {
  text_to_image: '文生图',
  image_to_image: '图生图',
};

/**
 * AI 生成核心逻辑 Hook（WS 事件驱动 + 服务端单一写入方）。
 *
 * - 任务队列：miniApp.task* 事件驱动（多端同步）
 * - 历史写入由服务端负责，右侧列表独立分页查询。
 */
export default function useGeneration(creatorName, modelsByMode) {
  const [taskQueue, setTaskQueue] = useState([]); // [{id, status, progress, provider, mode, modeLabel, prompt, executorId, error}]
  const [error, setError] = useState(null);
  const [queue] = useState(() => createGenerationQueue());
  const [notifications] = useState(createTaskNotifications);
  const initialQueue = useRef(null);
  const lastSubmittedAt = useRef(0);
  const retrying = useRef(new Set());
  const myIdRef = useRef('');

  // ====== 初始化：主动拉取队列 + 订阅事件 ======
  useEffect(() => {
    let active = true;

    const AS = window.AgentSpaces;
    if (!AS) return;
    myIdRef.current = AS.getExecutorId?.() || '';

    // 主动请求当前 running 任务，按 executorId 过滤出自己发起的
    initialQueue.current = (AS.shared ? Promise.resolve([]) : AS.invokeService('get_queue'))
      .then((tasks) => {
        if (!active) return;
        const mine = (Array.isArray(tasks) ? tasks : [])
          .filter((t) => !isAuxiliary(t) && t.executorId === myIdRef.current)
          .map(mapBackendTask);
        for (const task of mine) {
          if (task.status !== 'running') continue;
          queue.track(task.id);
          notifications.track(task.id, task);
        }
        setTaskQueue(prev => [...prev, ...mine.filter(task => !prev.some(local => local.id === task.id))]);
      })
      .catch((e) => console.warn('get_queue failed:', e));

    const unsubscribe = AS.onTaskEvent((event, data) => {
      if (isAuxiliary(data)) return;
      if (data?.executorId === myIdRef.current && data.taskId) {
        if (event === 'miniApp.taskStarted') {
          queue.track(data.taskId);
          notifications.track(data.taskId, data.meta);
        }
        if (event === 'miniApp.taskFinished' || event === 'miniApp.taskFailed') queue.finishRemote(data.taskId);
      }
      if (event === 'miniApp.taskSnapshot') {
        applySnapshot(data?.tasks);
      } else if (event === 'miniApp.taskStarted') {
        onTaskStarted(data);
      } else if (event === 'miniApp.taskFinished') {
        onTaskFinished(data);
      } else if (event === 'miniApp.taskFailed') {
        onTaskFailed(data);
      }
    });

    return () => {
      active = false;
      initialQueue.current = null;
      queue.cancelPending();
      unsubscribe();
    };
  }, []);

  /** 更新队列中指定任务（不存在则忽略） */
  const updateTask = useCallback((taskId, updates) => {
    setTaskQueue(prev => {
      const idx = prev.findIndex(t => t.id === taskId);
      if (idx === -1) return prev;
      const next = prev.slice();
      next[idx] = { ...next[idx], ...updates };
      return next;
    });
  }, []);

  /** 延迟移除已完成的任务 */
  const scheduleRemoval = useCallback((taskId, delay = 3000) => {
    setTimeout(() => {
      setTaskQueue(prev => prev.filter(t => t.id !== taskId));
    }, delay);
  }, []);

  /** 后端 Task → 前端 taskQueue 项 */
  function mapBackendTask(t) {
    const meta = t.meta || {};
    const saved = window.AgentSpaces?.getUserSetting?.('submissions', meta.mode, null)
      || window.AgentSpaces?.getUserSetting?.('lastSubmission');

    return {
      id: t.taskId,
      batchId: meta.batchId || t.taskId,
      submittedAt: meta.submittedAt || t.startedAt,
      title: meta.title, group: meta.group,
      imageIndex: meta.imageIndex, imageCount: meta.imageCount,
      submissionId: meta.submissionId,
      formData: saved?.taskId === (meta.submissionId || t.taskId) ? saved.formData : undefined,
      status: t.status,
      progress: t.status === 'running'
        ? '正在生成...'
        : t.status === 'completed' ? '已完成' : (t.error || '失败'),
      creatorName: meta.creatorName,
      model: meta.model, resolution: meta.resolution,
      count: meta.count || 1,
      ratio: meta.ratio || '1:1',
      provider: meta.provider || '',
      mode: meta.mode || '',
      modeLabel: meta.modeLabel || meta.mode || '',
      prompt: meta.prompt || '',
      executorId: t.executorId,
    };
  }

  /** snapshot 合并：仅保留自己发起的任务，保留本地失败项和原始参数 */
  const applySnapshot = useCallback((tasks) => {
    const myId = myIdRef.current;
    const running = (tasks || []).filter(bt => !isAuxiliary(bt) && bt.executorId === myId && bt.status === 'running');
    queue.snapshot(running.map(bt => bt.taskId));
    for (const task of running) notifications.track(task.taskId, task.meta);
    setTaskQueue(prev => {
      const byId = new Map(running.map(bt => [bt.taskId, mapBackendTask(bt)]));
      for (const local of prev) {
        const remote = byId.get(local.id);
        byId.set(local.id, remote ? { ...remote, ...local } : local);
      }
      return [...byId.values()];
    });
  }, []);

  const onTaskStarted = useCallback((data) => {
    if (!data || data.executorId !== myIdRef.current) return;
    setTaskQueue(prev => {
      const idx = prev.findIndex(t => t.id === data.taskId);
      const item = mapBackendTask({ ...data, status: 'running' });
      if (idx === -1) return [...prev, item];
      const next = prev.slice();
      next[idx] = { ...item, ...next[idx], progress: item.progress };
      return next;
    });
  }, []);

  const failTask = useCallback((id, error, unsaved, result) => {
    notifications.finish(id, error);
    const remoteId = imgApiTaskId(result) || imgApiTaskId(error);
    updateTask(id, { status: 'failed', error, unsaved, ...(remoteId && { remoteId }) });
    setError(error);
  }, [updateTask]);

  const saveResults = useCallback(async (id, payload) => {
    try {
      await window.AgentSpaces.invokeService('add_results', payload);
      updateTask(id, { status: 'completed', progress: '已完成', outputUrls: payload.items.map(item => item.url) });
      scheduleRemoval(id);
    } catch (e) {
      failTask(id, e?.message || '保存生成结果失败', payload);
    }
  }, [updateTask, scheduleRemoval, failTask]);

  const onTaskFinished = useCallback(async (data) => {
    // 仅处理自己发起的任务：自己落库 → configChanged 广播 → 所有客户端 results 同步。
    // 他人发起的 taskFinished 不处理（结果由对方的 add_results → configChanged 推来）。
    if (!data || data.executorId !== myIdRef.current) return;
    const meta = data.meta || {};
    const mode = meta.mode;

    const { error, items } = parseWorkflowResult(data.result);
    if (error) return failTask(data.taskId, error, undefined, data.result);
    notifications.finish(data.taskId);
    await saveResults(data.taskId, {
      batchId: meta.batchId || data.taskId, submittedAt: meta.submittedAt,
      imageIndex: meta.imageIndex, imageCount: meta.imageCount,
      items, mode, provider: meta.provider, prompt: meta.prompt, title: meta.title, group: meta.group,
      creatorName: meta.creatorName, model: meta.model, ratio: meta.ratio, resolution: meta.resolution,
    });
  }, [failTask, saveResults]);

  const onTaskFailed = useCallback((data) => {
    if (!data || data.executorId !== myIdRef.current) return;
    failTask(data.taskId, data.error || '生成失败');
  }, [failTask]);

  const submitOne = useCallback(async (providerId, modeId, formData, submissionId, imageIndex, imageCount, previous, upload) => {
    const taskId = 'task-' + newId();
    const modeLabel = MODE_LABELS[modeId] || modeId;
    // 同一毫秒内批量提交也保持稳定顺序，重试沿用原位置。
    const submittedAt = previous?.submittedAt || Math.max(Date.now(), lastSubmittedAt.current + 1);
    lastSubmittedAt.current = Math.max(lastSubmittedAt.current, submittedAt);
    const meta = {
      batchId: previous?.batchId || taskId, submittedAt,
      mode: modeId, provider: providerId, modeLabel, prompt: formData.prompt || '', title: formData.title || '',
      group: formData.group || '', creatorName, model: formData.model,
      count: 1, submissionId, imageIndex, imageCount,
      ratio: formData.ratio || '1:1',
    };

    notifications.track(taskId, meta);
    // 乐观插入（taskStarted 事件回来前先占位）
    const task = { id: taskId, status: 'queued', progress: '排队中', ...meta, formData, resolution: formData.resolution };
    setTaskQueue(prev => previous
      ? prev.map(item => item.id === previous.id ? task : item)
      : [...prev, task]);
    setError(null);

    await initialQueue.current;
    if (!initialQueue.current || !(await queue.acquire(taskId))) return;
    updateTask(taskId, { status: 'running', progress: '正在提交...' });
    try {
      const args = buildWorkflowArgs(modeId, formData, modelsByMode);
      if (window.AgentSpaces.shared) {
        updateTask(taskId, { progress: '正在生成...' });
        const { items } = await window.AgentSpaces.invokeService('generate', { input: args.input, meta });
        notifications.finish(taskId);
        updateTask(taskId, { status: 'completed', progress: '已完成', outputUrls: items.map(item => item.url) });
        scheduleRemoval(taskId);
        refreshSharedHistory();
        return;
      }
      if (modeId === 'image_to_image') {
        updateTask(taskId, { progress: '正在上传参考图...' });
        args.input.images = await (upload || window.AgentSpaces.uploadFilesToPublic)(args.input.images);
        args.input.imageSource = 'public';
        updateTask(taskId, { progress: '正在提交...' });
      }
      const result = await window.AgentSpaces.callPluginTool(
        '@flow-spaces/builtin', 'execute_workflow_sync', args,
        { taskId, meta: { ...meta, resolution: args.input.size, workflowId: args.workflow_id } },
      );
      // 白名单拦截等错误没有任务事件。成功结果仅由 taskFinished 落库。
      const { error } = parseWorkflowResult(result);
      if (error) failTask(taskId, error, undefined, result);
      else notifications.finish(taskId);
    } catch (err) {
      console.error('Generation error:', err);
      const msg = err?.message || err?.toString() || '生成失败，请检查参数后重试';
      failTask(taskId, msg);
    } finally {
      queue.release(taskId);
    }
  }, [creatorName, failTask, modelsByMode, updateTask, scheduleRemoval]);

  // 提交前核对登录身份，避免其他标签页切换账号后沿用旧署名。
  const checkCreator = useCallback(async () => {
    try {
      const user = await window.AgentSpacesAPI.getCurrentUser();
      if (user?.id === creatorName && user.role !== 'guest') return true;
      setError('登录账号已改变，请重新打开 AI 创作');
    } catch {
      setError('无法确认登录账号，请稍后重试');
    }
    return false;
  }, [creatorName]);

  const generate = useCallback(async (provider, mode, formData) => {
    if (!await checkCreator()) return;
    const submissionId = newId();
    // 同一次提交只保存一次表单，刷新后每个分任务均可独立重试。
    const imageUrls = (formData.imageUrls || []).map(url => /^(blob|data):/i.test(url) ? '' : url);
    window.AgentSpaces?.setUserSetting?.('lastMode', mode);
    window.AgentSpaces?.setUserSetting?.('submissions', mode, {
      taskId: submissionId, mode, formData: { ...formData, imageUrls },
    });
    const count = ['openai', 'gemini'].includes(provider) ? Math.min(10, Math.max(1, formData.n || 1)) : 1;
    // 同一批次的所有生成任务共享一次上传，单独重试时重新上传。
    let pending;
    const upload = urls => pending ??= window.AgentSpaces.uploadFilesToPublic(urls);
    return Promise.all(Array.from({ length: count }, (_, index) =>
      submitOne(provider, mode, formData, submissionId, index, count, null, upload)
    ));
  }, [submitOne, checkCreator]);

  const retryTask = useCallback(async (task, queryId) => {
    if (queryId !== undefined && (!queryId?.trim() || task.provider !== 'imgapi' || task.unsaved)) return;
    if (task.status !== 'failed' || retrying.current.has(task.id)) return;
    retrying.current.add(task.id);
    try {
      if (!await checkCreator()) return;
      if (queryId) {
        setError(null);
        updateTask(task.id, { status: 'querying', progress: '正在查询原任务…', lastQueryId: queryId, missing: false });
        try {
          const items = await queryImgApi(queryId);
          const { batchId, submittedAt, imageIndex, imageCount, mode, provider, prompt, title, group, creatorName, model, ratio, resolution } = task;
          await saveResults(task.id, { batchId, submittedAt, imageIndex, imageCount, items, mode, provider, prompt, title, group, creatorName, model, ratio, resolution });
        } catch (e) {
          const message = e.message || '查询失败';
          updateTask(task.id, { status: 'failed', error: message, missing: isMissingTask(message), queried: true });
        }
      } else if (task.unsaved) {
        setError(null);
        updateTask(task.id, { status: 'saving', progress: '正在保存...' });
        await saveResults(task.id, task.unsaved);
      } else if (task.formData) {
        await submitOne(task.provider, task.mode, task.formData, task.submissionId, task.imageIndex, task.imageCount, task);
      }
    } finally {
      retrying.current.delete(task.id);
    }
  }, [submitOne, saveResults, updateTask, checkCreator]);

  const dismissTask = useCallback((id) => {
    setTaskQueue(prev => prev.filter(task => task.id !== id));
    setError(null);
  }, []);

  /** 删除指定结果（走服务端，configChanged 回填） */
  const removeResult = useCallback((id) => {
    window.AgentSpaces.invokeService('remove_result', { id }).then(refreshSharedHistory).catch((e) => console.warn('remove_result failed:', e));
  }, []);

  /** 清空所有结果（走服务端，configChanged 回填） */
  const clearResults = useCallback(() => {
    window.AgentSpaces.invokeService('clear_results').then(refreshSharedHistory).catch((e) => console.warn('clear_results failed:', e));
  }, []);

  return {
    error,
    taskQueue,
    generate,
    retryTask,
    dismissTask,
    removeResult,
    clearResults,
  };
}
