// 与宿主 saveDataFile / deleteDataFile 使用相同的应用数据目录。
export default {
  exportDataDir(_, ctx) {
    if (!ctx.projectDir) throw Error('当前宿主不支持定位应用目录');
    return ctx.projectDir + '/data';
  },
};
