# 本地 Python 程序公共安装能力

`local-python-program.cjs` 提供 `createLocalPythonProgram(definition, options?)`，用于需要首次选择服务器本机安装目录的节点。每套程序有独立 id、配置、虚拟环境、安装状态和调用队列。同一个程序的多个节点共用安装；不同程序应选择不同目录。

宿主只把 `src/services/` 顶层文件视为 RPC handler，不扫描本目录。宿主使用 `new Function` 编译服务并剥离静态 import，因此顶层服务通过 `ctx.projectDir`、`pathToFileURL` 和动态 import 加载公共 CJS 模块。无需修改宿主 allowlist，也不接受客户端提供的任意程序定义。

## 接入一个新程序

在 `src/services/my-tool.js` 中建立薄适配层；源 Python 文件放在 `src/python/my-tool/`。安装、验证命令都必须输出 JSON 行，最后一条包含 `{"result": {...}}`。安装命令还可输出 `{"stage":"download","progress":50,"message":"正在下载"}`。下载地址、摘要校验、安全解压等程序专用逻辑由对应 Python 安装命令实现。

```js
let instance;
async function program(ctx) {
  if (!instance) instance = (async () => {
    const [{ pathToFileURL }, path] = await Promise.all([import('node:url'), import('node:path')]);
    const { default: library } = await import(pathToFileURL(path.join(ctx.projectDir, 'src/services/lib/local-python-program.cjs')).href);
    return library.createLocalPythonProgram({
      id: 'my-tool',
      sourceDir: 'src/python/my-tool',
      files: ['tool.py', 'requirements.txt'],
      script: 'tool.py',
      installArgs: config => ['install', '--directory', config.installDir],
      validateArgs: config => ['validate', '--model', config.modelPath],
      installResult: result => {
        if (!result.modelPath) throw new Error('安装结果缺少模型路径');
        return { modelPath: result.modelPath };
      },
      validateResult: result => {
        if (!result.usable) throw new Error('模型不可用');
      },
    });
  })().catch(error => { instance = null; throw error; });
  return instance;
}
async function status(input, ctx) { return (await program(ctx)).status(input, ctx); }
async function install(input, ctx) { return (await program(ctx)).install(input, ctx); }
async function processImage(input, ctx) {
  // 在此校验业务输入；固定脚本/参数结构，不拼接 shell 命令。
  return (await program(ctx)).runReady(ctx, async ({ config, paths, run, parseResult }) =>
    parseResult(await run(paths.python, [paths.script, 'process', '--model', config.modelPath], { input })));
}
export default { my_tool_status: status, my_tool_install: install, my_tool_process: processImage };
```

前端安装组件接入对应的 status/install RPC 名称，业务节点只负责自己的参数和结果展示：

```jsx
const [setup, setSetup] = useState({ status: 'checking' });
<LocalProgramSetup
  statusService="my_tool_status"
  installService="my_tool_install"
  title="本地工具"
  description="首次部署 Python 程序与模型，所有此类节点共用安装。"
  onStatusChange={setSetup}
/>
<button disabled={setup.status !== 'ready'} onClick={processImage}>执行</button>
```

从 `components/LocalProgramSetup` 导入该组件（节点组件中使用 `import LocalProgramSetup from '../LocalProgramSetup'`）。前端 ready 门禁用于交互提示，服务端仍须通过 `runReady` 再次检查。Pixel Atlas 的现有 `pixel_atlas_status`、`pixel_atlas_install`、`pixel_atlas_search` 与 `pixel-atlas.json` 原样保留，旧 ready 配置无需迁移。

## 工厂定义

| 字段 | 约定 |
| --- | --- |
| `id` | 必填，小写字母开头，可含数字与连字符，应用内唯一 |
| `configPath` | 可选，默认 `local-programs/<id>.json`；通过 `ctx.readConfig/updateConfig` 持久化 |
| `sourceDir` | 相对 mini-app 根目录的源程序目录，禁止路径穿越 |
| `files` | 要复制的相对文件路径数组，须包含 `script` 和启用的依赖清单 |
| `script` | 安装目录中的 Python 入口文件相对路径 |
| `requirements` | 默认 `requirements.txt`；设为 `null` 可跳过 pip |
| `installArgs({installDir})` | 返回安装命令参数数组，不含 Python 路径和脚本名 |
| `validateArgs(config)` | 返回验证命令参数数组；安装完成与服务重启首次读取 ready 时执行 |
| `installResult(result)` | 验证结果并返回需保存在配置中的程序专用字段，不满足条件时抛错 |
| `validateResult(result, config)` | 可选，验证真实可用性，不满足条件时抛错 |
| `readyMessage(result)` | 可选，自定义就绪文案 |
| `dependenciesMessage` / `notReadyMessage` | 可选，自定义依赖安装/未就绪文案 |
| `installTimeout` / `validateTimeout` | 毫秒，默认 2100000 / 120000 |

工厂第二参数 `{run}` 仅供测试注入子进程实现。生产使用默认 `runProcess`，固定 `shell:false`；业务输入走 stdin JSON。stdout 最多 4MiB，stderr 保留最后 6000 字符，超时会终止子进程。

## 返回 API 与状态协议

- `status(input, ctx)`：返回 `{status,stage,message,progress,installDir,error?}`。status 为 `unconfigured|installing|ready|error`。首次读取 ready 会实际执行验证；失效转 error。
- `install({installDir,pythonCommand?}, ctx)`：验证绝对路径并快速返回 installing，后台创建 venv、复制文件、pip、执行安装与验证。默认命令 Windows 为 `python`，其他系统为 `python3`。安装失败写入 error，可重复调用重试。
- `runReady(ctx, action)`：确认 ready 后串行执行 action，传入 `{config,paths:{python,script,requirements},run,parseResult}`；安装中、配置变化时拒绝。业务失败会清除验证缓存，下次需重新验证。
- `whenIdle(ctx)`：等待当前后台安装结束，主要用于测试；生产界面使用 status 获取进度。

公共状态管理字段 `status/stage/message/progress/installDir/pythonCommand/updatedAt/error/installationId` 保留给工厂；`installResult` 仅返回程序专用字段。新安装成功会生成 installationId；旧配置可用 dataDir 作为兼容验证标识。

## 目录、并发和恢复

- 公共运行时存放在全局 Symbol 下，按应用路径、projectId 和程序 id 隔离，服务热重载不重复安装。同程序并发 install 返回现有任务。
- 每个安装目录保留 `.local-python-program.json` 归属标记，记录程序 id 与应用身份。其他程序或应用不能覆盖该目录，即使前一个任务已经完成。迁移老安装时会首次声明目录归属，不会要求重新下载。
- `.local-python-install.lock` 阻止多进程同时写同一环境；可确认 PID 已结束的遗留锁自动清除。无法确认归属的锁报错，不强制覆盖。
- 服务重启后遗留 installing 标记转 error，用户重试。不同程序应选独立目录；不要选互为嵌套的目录或应用源码目录。
- 程序安装前等待已进入的业务调用结束；排队但尚未执行的调用在安装状态变化后拒绝，避免读写环境重叠。
- 安装清单改变后请在界面重新安装；公共 CJS 模块自身更新需重启服务端（Node 模块缓存），薄适配顶层服务继续由宿主 watcher 热重载。

## 验证

从 mini-app 根目录执行：

```sh
node --test src/services/tests/local-python-program.test.mjs src/services/tests/pixel-atlas.test.mjs
```

共 12 项：真实子进程 JSON/UTF-8/超时、两个不同程序独立安装与配置、同目录冲突、安装后真实验证与重试、串行调用、输入校验，以及 pixel-atlas 三个旧 handler、旧配置（含缺字段同步验证失败后的重装与再次验证）、后台安装去重与热重载兼容。测试以假安装命令和临时目录运行，不安装依赖、不下载完整数据集。
