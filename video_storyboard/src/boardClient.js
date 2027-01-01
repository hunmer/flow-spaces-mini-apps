import boards from './services/boards.js';

export function boardClient(api, id) {
  return (op, args) => {
    // 历史权限由宿主会话判断，客户端不传角色。
    if (api.shared || (api.invokeService && ['list', 'delete', 'restore', 'purge', 'emptyTrash'].includes(op))) {
      return api.invokeService('boardQuery', { op, args });
    }
    return boards.boardQuery({ op, args }, { db: name => api.db(name), user: { id } });
  };
}
