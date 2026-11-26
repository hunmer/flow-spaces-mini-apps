import { useEffect, useState } from 'react';
import { fetchWorkflowInputFields, peekWorkflowInputFields } from '../utils/workflow-inputs';

/**
 * 读取工作流 start 节点 inputFields 的 select 选项（模块级缓存 + TTL，
 * 多个节点/对话框共享同一次拉取）。
 * 返回 null（未加载 / 失败 / 无 select 字段，调用方回退内置常量）
 * 或 { fields, optionsMap, defaults }。
 */
export default function useWorkflowFieldOptions(workflowId) {
  const [state, setState] = useState(() => (workflowId ? peekWorkflowInputFields(workflowId) : null));

  useEffect(() => {
    if (!workflowId) return undefined;
    let alive = true;
    fetchWorkflowInputFields(workflowId)
      .then((res) => {
        if (alive && res) setState(res);
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [workflowId]);

  return state && state.fields?.length ? state : null;
}
