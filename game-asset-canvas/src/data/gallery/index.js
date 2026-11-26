// 图库数据注册表：key = 节点类型名（NODE_TYPES 里 gallery 系）。
// 每个库模块统一导出 { TITLE, COUNT, ITEMS, CATEGORIES, thumbUrl, rawUrl }。
import * as costume from './costume.js';
import * as costumeAnime from './costumeAnime.js';
import * as portrait from './portrait.js';
import * as pose from './pose.js';
import * as depth from './depth.js';
import * as anime from './anime.js';

export const GALLERY_LIBRARIES = {
  costumeGallery: costume,
  costumeAnimeGallery: costumeAnime,
  portraitGallery: portrait,
  poseGallery: pose,
  depthGallery: depth,
  animeGallery: anime,
};

export const isGalleryNodeType = (type) => Object.prototype.hasOwnProperty.call(GALLERY_LIBRARIES, type);
