import boards from './services/boards.js';

export function boardClient(api, id) {
  if (api.shared) return (op, args) => api.invokeService('boardQuery', { op, args });
  return (op, args) => boards.boardQuery({ op, args }, { db: name => api.db(name), user: { id } });
}
