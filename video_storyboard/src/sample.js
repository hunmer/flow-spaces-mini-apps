import { isLocalVideo, isProjectAsset } from './model.js';

// 本地示例使用可缩放的静帧，不依赖外部图床。
export const sample = {
  title: '潮汐来信', notes: '从日落到入夜，沿着海岸线追逐最后一束光。', resolution: '1920x1080',
  assets: ['灯塔晚照', '风过岛屿', '远航的船', '蓝色时刻'].map((name, i) => ({
    id: 'coast' + i, name, type: 'image', url: 'sample:' + i, resolution: '1920x1080',
  })),
  clips: [
    ['沿着海岸线缓慢推进，夕阳映亮灯塔，海鸥掠过画面。', '黄昏时，海风带来一封信。'],
    ['向上摇镜，飞鸟掠过远处层叠的岛屿。', '它越过沉默的群岛，'],
    ['长焦跟拍帆船，海面波光粼粼。', '跟随一艘归航的船，'],
    ['镜头缓缓拉远，灯塔亮起，海面渐渐平静。', '停在灯火初亮的岸边。'],
  ].map(([prompt, subtitle], i) => ({ id: 'shot' + i, start: i * 5, duration: 5,
    subtitle, videoPrompt: { prompt: '@[coast' + i + '] ' + prompt, assetIds: ['coast' + i],
      model: 'star-video2.5', enableSound: 'off' } })),
};

function scene(i) {
  const [top, mid, low, sea, sun, x, y] = [
    ['#364b68','#f39266','#ffcf8e','#27516a','#fff8c7',690,288],
    ['#23648a','#81bdcc','#ffdfba','#136080','#ffe5bd',305,182],
    ['#a4404b','#ff8347','#ffb464','#613856','#ffeda4',436,339],
    ['#111a40','#364a86','#e28887','#162c51','#fcf2c6',835,158],
  ][i];
  let seed = 61 + i;
  const rand = () => (seed = seed * 16807 % 2147483647) / 2147483647;
  const repeat = (n, fn) => Array.from({length:n}, (_, k) => fn(k)).join('');
  const mountains = repeat(4, k => {
    const path = repeat(91, j => ' ' + j * 14 + ',' + (415 - (52 + 21 * k) *
      (1 + Math.cos(j / 12 + i + k * .6)) / 2 + 12 * Math.sin(j / 3) + rand() * 8));
    return `<polygon points="0,424 ${path} 1260,424" fill="${k % 2 ? '#142c46' : '#424368'}" opacity="${.18 + .07*k}"/>`;
  });
  const lighthouse = `<g transform="translate(${i === 3 ? 1170 : 0} 0) scale(${i === 3 ? -1 : 1} 1)">
    <path fill="#19283a" d="M0 323L82 346 155 352 219 378 315 369 361 389 418 399 450 431 495 453 526 505 623 534 653 562 0 630Z"/>
    <path fill="#111f30" d="M0 365L86 407 137 411 156 463 285 484 335 536 443 546 534 608 670 690H0Z"/>
    <path fill="#e2af86" d="M276 374L289 229H319L332 376Z"/><path fill="#583944" d="M276 374L289 229H306V375Z"/>
    <path fill="#ad493f" d="M282 300L285 264H323L326 300Z"/><path fill="#61333b" d="M282 300L285 264H306V300Z"/>
    <path fill="#1b2333" d="M280 222H328L320 235H288ZM280 200L304 178 328 200ZM302 188V157H305V188ZM290 201H318V222H290ZM298 315H305V333H298Z"/>
    <path fill="#ffe197" d="M294 202H303V219H294ZM306 202H315V219H306Z"/>
    <path fill="#ab7158" d="M186 376V345H273V375Z"/><path fill="#182336" d="M164 346L191 318H257L283 346ZM207 352H220V379H207Z"/>
    <path d="M0 410L80 443 167 478 241 521 267 612 411 632 455 675H0Z" fill="#0b1827"/>
    ${repeat(68,() => {const a = rand()*171,b=335+a*.3,h=rand()*75;return `<path fill="#122033" d="M${a} ${b}l8 -${h} 9 ${h}z"/>`})}</g>`;
  return 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="1920" height="1080" viewBox="0 0 1200 675">
    <defs><linearGradient id="sky" x2="0" y2="1"><stop stop-color="${top}"/><stop offset=".7" stop-color="${mid}"/><stop offset="1" stop-color="${low}"/></linearGradient>
    <linearGradient id="water" x2="0" y2="1"><stop stop-color="${mid}"/><stop offset=".32" stop-color="${sea}"/><stop offset="1" stop-color="#102238"/></linearGradient>
    <radialGradient id="glow"><stop stop-color="${sun}" stop-opacity=".6"/><stop offset="1" stop-color="${mid}" stop-opacity="0"/></radialGradient></defs>
    <path fill="url(#sky)" d="M0 0H1200V430H0Z"/><circle cx="${x}" cy="${y}" r="315" fill="url(#glow)"/>
    <circle cx="${x}" cy="${y}" r="${[81,42,125,34][i]}" fill="${sun}"/>
    ${repeat(65, () => `<ellipse cx="${rand()*1200}" cy="${rand()*290+70}" rx="${rand()*145}" ry="${rand()*4}" opacity=".17" fill="${rand()>.5 ? low : top}"/>`)}
    ${mountains}<path fill="url(#water)" d="M0 420H1200V675H0Z"/>
    ${repeat(500, () => `<rect x="${rand()*1200}" y="${420+rand()*258}" width="${rand()*125}" height="${rand()*3}" fill="${rand()>.5 ? low : sea}" opacity=".26"/>`)}
    ${repeat(153, () => {const v=rand()**2;return `<rect x="${x-24+(rand()-.5)*(85+v*200)}" y="${420+245*v}" width="${rand()*52}" height="2" fill="${sun}" opacity="${1-v}"/>`})}
    ${i===0 || i===3 ? lighthouse : ''}
    ${i===2 ? '<path fill="#1b2135" d="M725 470H911L884 490H762ZM829 459H894L829 219ZM819 455H756L819 261Z"/>' : ''}
    ${repeat(i===1 ? 17 : 7, () => `<path transform="translate(${500+rand()*595} ${74+rand()*217}) scale(${rand()*1.2+.4})" fill="#19293f" d="M-23 -6Q-9 -8 0 1Q10 -9 24 -7Q8 -4 0 6Q-8 -3 -23 -6"/>`)}
    </svg>`);
}

// 替换图片可能保留原素材 ID，缩略图以实际落盘的文件名为准。
export function thumbnailSource({ type, url, id, boardId, generated }, currentBoardId) {
  if (type !== 'image' && type !== 'video') return;
  if (isProjectAsset(url)) {
    const match = url.replaceAll('\\', '/').match(/\/(storyboards\/[\w-]+)\/assets\/((?:image|video)-[\w-]+)\.[^.]+$/i);
    if (match) return window.AgentSpaces?.dataFileUrl?.(match[1] + '/thumbnails/' + match[2] + '.webp');
    return;
  }
  // 旧版生成链接和宿主上传没有项目文件路径，补图按所属项目和素材 ID 存放。
  const board = boardId ?? currentBoardId;
  if (!board || !id || !/^[\w-]{1,80}$/.test(board) || !/^[\w-]{1,160}$/.test(id)) return;
  if ((generated && /^https?:\/\//i.test(url)) || /^(?:https?:\/\/[^/]+)?\/static\/uploads\//i.test(url)) {
    return window.AgentSpaces?.dataFileUrl?.('storyboards/' + board + '/thumbnails/' + id + '.webp');
  }
}

const scenes = new Map();
export function source(url) {
  // 只在使用素材时解析宿主地址，避免将临时鉴权信息写入项目或分发给工作流。
  if (isLocalVideo(url) || isProjectAsset(url)) return window.AgentSpaces?.localFileUrl?.(url);
  if (!url.startsWith('sample:')) return url;
  if (!scenes.has(url)) scenes.set(url, scene(Number(url.slice(-1))));
  return scenes.get(url);
}
