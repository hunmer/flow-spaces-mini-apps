export default `
.vs-light {color-scheme:light}
.vs-dark {color-scheme:dark}
.vs-app {
  --text:light-dark(#20242c,#f2f3f6);--bg:light-dark(#f4f5f7,#141518);--panel:light-dark(#ffffff,#1b1c20);--line:light-dark(#d9dde4,#303237);--soft:light-dark(#edf0f4,#27292e);--muted:light-dark(#606673,#a0a3ad);--accent:light-dark(#397209,#c0f477);
  height:100%;width:100%;background:var(--bg);color:var(--text);
  font:13px/1.5 -apple-system,BlinkMacSystemFont,"PingFang SC","Microsoft Yahei",sans-serif;
  overflow:auto;position:relative;container-type:inline-size;isolation:isolate;
}
/* 媒体上的文字和控件始终使用深色衬底，避免受画面亮度影响。 */
.vs-app :is(.shot-body,.clip-mark,.actions,.ref-thumb,.reference-window,.cover-edit),.vs-app .asset .cover,.vs-asset-preview .vs-audio-preview {color-scheme:dark;color:#f2f3f6}
.vs-app * {box-sizing:border-box;scrollbar-width:thin;scrollbar-color:light-dark(#c1c7d1,#42444b) transparent}
.vs-app :is(header,main) {min-width:920px}
.vs-app :is(button,input,textarea,select) {font:inherit;color:inherit;margin:0}
.vs-app :is(button,.file) {display:inline-flex;align-items:center;justify-content:center;gap:6px;cursor:pointer;border:0;background:none;padding:6px;border-radius:7px;line-height:1.4;white-space:nowrap;transition:background .13s,color .13s}
.vs-app button:hover,.vs-app .file:hover {background:light-dark(#1018200c,#ffffff10)}
.vs-app button:disabled {opacity:.38;cursor:default}
.vs-app :focus-visible {outline:2px solid var(--accent);outline-offset:-2px}
.vs-app .primary {color:light-dark(#fff,#17200a);background:var(--accent);font-weight:600;padding:9px 18px}
.vs-app .primary:hover {background:#d5ff9d}
.vs-app .secondary,.vs-app .file {padding:6px 10px;background:var(--soft);border:1px solid light-dark(#d1d6df,#36383e);font-size:12px}
.vs-app .secondary:hover {background:light-dark(#e0e5eb,#363940)}
.vs-app small,.vs-app .hint {font-size:12px;color:var(--muted);font-weight:400}
.vs-app svg {flex-shrink:0}
.vs-app .spacer {flex:1}
.vs-app :is(header,.bar,strong,.controls,.expand,.tracknames>div) {display:flex;align-items:center;gap:9px}
.vs-app strong {font-size:14px;font-weight:600;white-space:nowrap}
.vs-app header {height:60px;background:var(--panel);border-bottom:1px solid var(--line);padding:0 18px;gap:12px}
.vs-app .queue-badge {min-width:18px;padding:0 5px;border-radius:999px;background:var(--accent);color:light-dark(#fff,#17200a);font-size:11px;font-weight:600;line-height:18px;text-align:center;font-variant-numeric:tabular-nums}
.vs-app .project-tabs {display:flex;align-items:center;min-width:0;flex:1;gap:5px}
.vs-app .empty-projects {min-height:100%;display:grid;place-content:center;justify-items:center;gap:20px;padding:24px}
.vs-app .empty-projects strong {font-size:18px}
.vs-app .empty-projects>div {display:grid;gap:8px;width:240px}
.vs-app .empty-projects button {justify-content:flex-start;gap:12px;padding:13px 18px;background:var(--soft)}
.vs-app .empty-projects button:first-child {color:var(--accent)}
.vs-app .empty-projects button:hover {background:light-dark(#e0e5eb,#363940)}
.vs-app .tab-strip {display:flex;overflow-x:auto;scrollbar-width:thin;min-width:0;gap:5px}
.vs-app .project-tab {display:flex;align-items:center;flex:none;max-width:200px;padding:4px 5px 4px 8px;border:1px solid transparent;border-radius:8px;color:var(--muted);background:var(--bg)}
.vs-app .project-tab[data-active=true] {color:var(--accent);border-color:light-dark(#3972095c,#c0f4775c);background:light-dark(#39720910,#c0f47710)}
.vs-app .project-tab>button {padding:5px 4px}
.vs-app .project-menu:has(+ :popover-open) {color:var(--accent);background:light-dark(#1018200c,#ffffff10)}
.vs-app .project-tabs .shot-menu button {justify-content:flex-start;padding:8px 10px;gap:9px}
.vs-app .project-tab button[role=tab] {display:block;min-width:0;max-width:135px;overflow:hidden;text-overflow:ellipsis;text-align:left}
.vs-app .project-tab svg {width:14px;height:14px}
.vs-app .project-edit {display:grid;gap:14px;color:var(--text)}
.vs-app .project-edit :is(label,label > span,[data-slot=select-value]) {color:var(--text)}
.vs-app .project-edit :is(input,textarea)::placeholder {color:var(--muted);opacity:1}
.vs-app .project-edit .primary:enabled:hover {background:light-dark(#305f08,#d5ff9d)}
.vs-app .project-edit > label:has(> input:not([type=checkbox]), > textarea) {display:block}
.vs-app .collaboration-users {max-height:160px;overflow:auto;margin:8px 0}
.vs-app .collaboration-users label {display:flex;padding:6px 0}
.vs-app .project-edit textarea {font:inherit}
.vs-app .export-history {border-top:1px solid var(--line);padding-top:12px;display:grid;gap:10px;grid-template-columns:minmax(0,1fr);scroll-margin-top:12px;overflow-wrap:anywhere}
.vs-app .export-history>.bar button {font-size:12px;color:var(--muted)}
.vs-app .export-row {display:grid;grid-template-columns:minmax(0,1fr);gap:7px;background:var(--bg);padding:12px;border-radius:10px}
.vs-app .export-row>* {min-width:0}
.vs-app .export-row b {overflow:hidden;white-space:nowrap;text-overflow:ellipsis}
.vs-app .export-row span {white-space:nowrap;color:var(--accent);font-size:12px}
.vs-app .export-row button {justify-self:end}
.vs-app .export-row progress {width:100%;height:6px;accent-color:var(--accent)}
.vs-app main {display:grid;grid-template-rows:minmax(0,1fr);height:calc(100% - 60px);min-height:550px}
.vs-app aside {background:var(--panel);display:flex;flex-direction:column;min-height:0;min-width:0}
.vs-app .resizer {position:relative;display:grid;place-items:center;background:light-dark(#ebedf1,#16171a);cursor:col-resize;touch-action:none;user-select:none;z-index:4}
.vs-app .resizer::before {content:'';position:absolute;inset:0 -2px}
.vs-app .resizer::after {content:'';width:2px;height:34px;border-radius:2px;background:light-dark(#abb2bd,#50535b)}
.vs-app .resizer[aria-orientation=horizontal] {height:6px;flex:none;cursor:row-resize}
.vs-app .resizer[aria-orientation=horizontal]::before {inset:-2px 0}
.vs-app .resizer[aria-orientation=horizontal]::after {width:34px;height:2px}
.vs-app .resizer:is(:hover,:focus-visible,:active) {background:light-dark(#39720925,#c0f47725)}
.vs-app .resizer:is(:hover,:focus-visible,:active)::after {background:var(--accent)}
.vs-app .library>.bar {padding:15px 16px 12px}
.vs-app .filters {display:flex;gap:4px;margin:0 14px 12px}
.vs-app .filters>button {color:var(--muted);font-size:12px}
.vs-app .filters>button:not([popovertarget]) {flex:1}
.vs-app .filters>button:is(.filtered,:has(+ :popover-open)) {color:var(--accent);background:light-dark(#39720912,#c0f47712)}
.vs-app button.active {background:light-dark(#e1e6ed,#313338);color:light-dark(#161b22,#fff)}
.vs-app .filters .shot-menu {overflow:auto;overscroll-behavior:contain}
.vs-app .filter-header {position:sticky;top:-5px;display:flex;align-items:center;justify-content:space-between;padding:3px 3px 3px 9px;background:light-dark(#ffffff,#2b2d32);border-bottom:1px solid light-dark(#d1d6df,#454850)}
.vs-app .filter-header button {color:var(--accent);font-size:12px}
.vs-app .asset-options+.asset-options {border-top:1px solid light-dark(#d1d6df,#454850);margin-top:4px;padding-top:4px}
.vs-app .asset-options small {display:block;padding:4px 9px}
.vs-app .asset-options label {display:flex;align-items:center;gap:9px;padding:5px 9px;cursor:pointer;border-radius:6px;overflow-wrap:anywhere}
.vs-app .asset-options label:hover {background:light-dark(#1018200c,#ffffff10)}
.vs-app .asset-options label:has(:checked) {color:var(--accent)}
.vs-app .asset-options input {flex:none;accent-color:var(--accent);cursor:pointer}
.vs-app :is(.asset,.preset-card) input[type=checkbox] {position:absolute;left:6px;top:6px;width:17px;height:17px;cursor:pointer;accent-color:var(--accent);box-shadow:0 1px 5px #0007}
.vs-app .preset-card {position:relative;min-width:0}
.vs-app .preset-card .ref-preset[aria-pressed] {padding-top:23px;min-height:74px}
.vs-app .preset-card .ref-preset[aria-pressed=true] {border:1px solid var(--accent)}
.vs-app .asset-batch {flex:none;display:grid;gap:6px;border-top:1px solid var(--line);padding:10px 14px}
.vs-app .asset-batch .bar {gap:6px}
.vs-app .asset-batch small {flex:1;font-size:11px}
.vs-app .asset-batch .primary {flex:1;padding:8px 5px}
.vs-app .asset-batch .shot-menu button {justify-content:flex-start;padding:9px 12px;gap:10px}
.vs-app .asset-batch .secondary {align-self:stretch;padding-inline:16px}
.vs-app .asset-batch[data-manage] {display:flex;flex-wrap:wrap;justify-content:space-between}
.vs-app .asset-batch .selection-count {cursor:pointer}
.vs-app .selection-count input {width:16px;height:16px;accent-color:var(--accent);cursor:pointer}
.vs-app .asset-batch .selection-count small {white-space:nowrap}
.vs-app .asset-batch[data-manage] .bar:last-child {margin-left:auto}
.vs-app .asset-batch :is(.batch-download,.danger,.cancel-selection) {width:32px;height:32px;padding:0}
.vs-app .asset-batch .batch-download {background:light-dark(#39720916,#c0f47716);color:var(--accent)}
.vs-app .asset-batch .danger {background:#ff827817}
.vs-app .asset-batch :is(.batch-download,.danger):enabled:hover {background:light-dark(#10182014,#ffffff1a)}
.vs-app .library-body {flex:1;overflow:auto;padding:1px 14px}
.vs-app .asset-grid .ref-preset {width:100%;height:auto;min-width:0;aspect-ratio:1.46;align-self:start}
.vs-app .asset {min-width:0;position:relative}
.vs-asset-preview {
  pointer-events:none;box-sizing:border-box;width:min(320px,42vw);padding:8px;border:1px solid light-dark(#c1c7d1,#42444b);
  background:light-dark(#fff,#202126);color:light-dark(#20242c,#f2f3f6);border-radius:12px;box-shadow:0 10px 32px #0008;overflow:hidden;
}
.vs-asset-preview :is(img,video) {display:block;width:100%;max-height:46vh;object-fit:contain;background:#0d0e11;border-radius:6px}
.vs-asset-preview .vs-audio-preview {display:grid;place-items:center;height:76px;background:#15171a;color:light-dark(#397209,#c0f477);border-radius:6px}
.vs-asset-preview progress {display:block;width:100%;height:4px;accent-color:light-dark(#397209,#c0f477);margin-top:6px}
.vs-asset-preview .vs-preset-prompt {padding:4px;font-size:13px;line-height:1.65;white-space:pre-wrap;overflow-wrap:anywhere;display:-webkit-box;-webkit-line-clamp:9;-webkit-box-orient:vertical;overflow:hidden}
.vs-preview-info {display:flex;align-items:center;gap:8px;justify-content:space-between;padding:8px 2px 1px;font-size:12px}
.vs-preview-info b {font-weight:500;overflow:hidden;white-space:nowrap;text-overflow:ellipsis}
.vs-preview-info small {flex:none;color:light-dark(#59606c,#b9bbc3);font-size:11px}
.vs-app .asset.located {border-radius:8px;background:light-dark(#39720926,#c0f47726);box-shadow:0 0 0 3px var(--accent)}
.vs-app .asset .actions {right:5px;background:#101114c9}
.vs-app .asset .regeneration-status {width:100%;padding:4px;margin-bottom:5px;background:light-dark(#3972091a,#c0f4771a);color:var(--accent);font-size:11px}
.vs-app .asset .regeneration-status:hover {background:light-dark(#39720930,#c0f47730);text-decoration:underline}
.vs-app .asset .shot-menu button {justify-content:flex-start;padding:8px 10px;gap:9px}
.vs-app .asset .cover {position:relative;padding:0;width:100%;aspect-ratio:1.46;overflow:hidden;display:block;background:light-dark(#e6e9ee,#101114);border-radius:8px;margin-bottom:7px}
.vs-app .asset .cover>svg {position:absolute;inset:0;margin:auto}
.vs-app :is(.cover,.picker,.ref-list,.shot) :is(img,video) {width:100%;height:100%;object-fit:cover;display:block;pointer-events:none}
.vs-app .asset .cover :is(img,video) {object-fit:contain}
.vs-app .cover:hover,.vs-app .used .cover {outline:2px solid var(--accent);outline-offset:-2px}
.vs-app .cover :is(span,em) {position:absolute;bottom:5px;left:5px;display:flex;align-items:center;gap:3px;padding:3px 5px;background:#090b10af;border-radius:4px;font-size:10px}
.vs-app .cover em {left:auto;right:5px;color:var(--accent);font-style:normal}
.vs-app .cover em.editing {inset:0;flex-direction:column;justify-content:center;gap:6px;font-size:12px}
.vs-app .asset b {font-weight:500;display:block;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.vs-app .asset small {font-size:11px;font-variant-numeric:tabular-nums}
.vs-app .refs {display:flex;margin-top:5px;font-size:11px;color:var(--muted)}
.vs-app .ref-count {padding:1px 6px;background:light-dark(#e9edf2,#303439);color:light-dark(#343c48,#ced1da);border-radius:4px}
.vs-app .used .ref-count,.vs-app .ref-count:hover {background:#b6ee701c;color:var(--accent)}
.vs-app .ref-count svg {transform:rotate(180deg)}
.vs-app .refs .shot-menu {overflow:auto;overscroll-behavior:contain;font-size:13px;color:var(--text)}
.vs-app .refs .shot-menu small {margin-inline-start:auto}
.vs-app .hint {padding:10px 14px;font-size:11px}
.vs-app .empty {color:var(--muted);padding:48px 12px;text-align:center}
.vs-app .middle {container:workarea / inline-size;min-width:0;min-height:0;display:flex;flex-direction:column}
.vs-app .viewer {display:flex;flex-direction:column;min-height:0;flex:1;background:light-dark(#e6e9ee,#101114)}
.vs-app .reference-layer {position:absolute;inset:14px;z-index:8;pointer-events:none;container-type:size}
.vs-app .reference-layer:popover-open {position:fixed;inset:14px 14px 0;width:auto;height:auto;margin:0;padding:0;border:0;background:transparent;color:inherit;translate:none!important}
/* 初始位置避开提示词工具栏，拖动和缩放仍可使用整个可见高度。 */
.vs-app .reference-layer:popover-open .reference-window[data-initial] {translate:0 max(calc(100% - 100cqh),calc(-9vh - 76px))}
.vs-app .viewer:fullscreen .reference-layer {bottom:65px}
.vs-app .reference-window {
  --header:36px;position:absolute;display:flex;flex-direction:column;container:reference / inline-size;
  width:min(clamp(220px,23%,320px),max(168px,calc(36cqh * var(--ratio))));
  max-width:min(100%,calc((100cqh - var(--header)) * var(--ratio)));max-height:100%;
  pointer-events:auto;touch-action:none;user-select:none;cursor:grab;overflow:hidden;
  background:#0c0d10;border-radius:10px;box-shadow:0 0 0 1px #484b54,0 8px 30px #0009
}
.vs-app .reference-window:active {cursor:grabbing}
.vs-app .reference-title {display:flex;align-items:center;gap:5px;height:var(--header);padding:0 10px 0 12px;background:#222429;flex:none}
.vs-app .reference-title>svg,.vs-app .reference-open[data-enabled=true] {color:var(--accent)}
.vs-app .reference-title strong {font-size:12px}
.vs-app .reference-title small {flex:1;overflow:hidden;white-space:nowrap;text-overflow:ellipsis}
.vs-app .volume-trigger:has(+ :popover-open) {color:var(--accent);background:light-dark(#1018200c,#ffffff10)}
.vs-app .volume-panel {display:grid;justify-items:center;gap:6px;padding-top:3px;font-size:11px;font-variant-numeric:tabular-nums;cursor:default}
.vs-app .volume-panel input[type=range] {writing-mode:vertical-lr;direction:rtl;accent-color:var(--accent);cursor:pointer;touch-action:none;width:20px;height:112px;padding:0;border:0;margin:0}
.vs-app .reference-window video {pointer-events:none;width:100%;aspect-ratio:var(--ratio);min-height:0;object-fit:contain}
.vs-app .reference-window .reference-play {position:absolute;inset:var(--header) 0 0;background:none;cursor:inherit}
.vs-app .reference-play svg {pointer-events:none;opacity:0;width:36px;height:36px;padding:9px;border-radius:50%;background:#08090cb3}
.vs-app .reference-play:is(:hover,:focus-visible):not(:active) svg {opacity:1}
.vs-app .reference-corner {position:absolute;width:16px;height:16px;cursor:nwse-resize}
.vs-app .reference-corner::after {content:'';position:absolute;inset:3px;border:solid #ffffffb3;border-width:2px 0 0 2px;border-radius:7px 0 0;opacity:0}
.vs-app .reference-window:hover .reference-corner::after {opacity:1}
.vs-app .reference-corner:hover::after {border-color:var(--accent)}
.vs-app .reference-corner[data-corner=nw] {top:0;left:0}
.vs-app .reference-corner[data-corner=ne] {top:0;right:0;rotate:90deg;cursor:nesw-resize}
.vs-app .reference-corner[data-corner=sw] {bottom:0;left:0;rotate:-90deg;cursor:nesw-resize}
.vs-app .reference-corner[data-corner=se] {bottom:0;right:0;rotate:180deg}
@container reference (max-width:205px) {
  .vs-app .reference-title>svg,.vs-app .reference-title small {display:none}
  .vs-app .reference-title strong {margin-right:auto}
}
@container reference (max-width:145px) {
  .vs-app .reference-title strong {display:none}
  .vs-app .reference-title {justify-content:flex-end}
}
.vs-app .reference-window [role=alert] {padding:18px 12px;color:light-dark(#b42318,#ffaba0);font-size:12px}
.vs-app button.stage {flex:1;padding:0;background:none;opacity:1;min-height:0;display:grid;place-items:center;position:relative;margin:20px 22px 0}
.vs-app .stage canvas {position:absolute;max-width:100%;max-height:100%;width:100%;height:100%;object-fit:contain}
.vs-app .stage span {position:absolute;color:light-dark(#535966,#c9cbd1);font-size:12px}
.vs-app .controls {height:57px;flex-shrink:0;position:relative;justify-content:center}
.vs-app .controls .play {background:light-dark(#252931,#f6f6f7);color:light-dark(#fff,#1d1e20);border-radius:100%;width:31px;height:31px}
.vs-app .counter,.vs-app .expand {position:absolute;font-size:12px;font-variant-numeric:tabular-nums}
.vs-app .counter {left:20px}
.vs-app .expand {right:15px}
.vs-app .controls .expand select {width:68px;margin:0;padding:4px 6px;border-radius:6px;font-size:12px;cursor:pointer}
.vs-app .controls .expand select:hover {border-color:#626571}
.vs-app .timeline-panel {flex:none}
.vs-app .timeline {display:flex;flex-direction:column;height:100%;background:light-dark(#fafbfc,#191a1e);user-select:none}
.vs-app .timeline .hint {display:flex;align-items:center;gap:12px;flex:none;height:37px;padding:0 14px;white-space:nowrap}
.vs-app .timeline-help {position:relative}
.vs-app .timeline-help button {display:flex;padding:4px;cursor:help}
.vs-app .timeline-help button:hover {color:var(--accent)}
.vs-app .timeline-help [role=tooltip] {position:absolute;z-index:9;left:0;bottom:100%;display:grid;grid-template-columns:auto 1fr;gap:7px 14px;width:340px;padding:15px;border:1px solid light-dark(#d1d6df,#454850);border-radius:10px;background:light-dark(#fff,#26282d);color:light-dark(#343c48,#d7d9e0);box-shadow:0 8px 28px #0008;white-space:normal;font-size:12px}
.vs-app .timeline-help strong {grid-column:1/-1;margin-bottom:3px;color:var(--text);font-size:13px}
.vs-app .timeline-help b {color:var(--accent);font-weight:500}
.vs-app .timeline-stats {display:flex;align-items:center;flex:1;font-variant-numeric:tabular-nums}
.vs-app .timeline-stats span+span {border-left:1px solid light-dark(#c1c7d1,#42444b);margin-left:12px;padding-left:12px}
.vs-app .project-status {display:inline-flex;align-items:center;gap:4px;flex:none;padding:3px 8px;border-radius:99px;font-weight:500;color:light-dark(#175d99,#abdaff);background:#65b5ff1a}
.vs-app .project-status[data-state=saved] {color:var(--accent);background:light-dark(#3972091a,#c0f4771a)}
.vs-app .project-status[data-state=failed] {color:light-dark(#b42318,#ffaba0);background:#ff86751f}
.vs-app .timeline .bar {height:49px;flex:none;border-bottom:1px solid var(--line);padding:0 16px;gap:6px}
.vs-app .reference-switch {appearance:none;flex:none;width:30px;height:18px;padding:3px;border:0;border-radius:12px;background:#60636c;cursor:pointer}
.vs-app .reference-switch::before {content:"";display:block;width:12px;height:12px;border-radius:50%;background:white;transition:transform .15s}
.vs-app .reference-switch:checked {background:var(--accent)}
.vs-app .reference-switch:checked::before {transform:translateX(12px);background:light-dark(#fff,#203012)}
.vs-app .reference-switch:focus-visible {outline-offset:2px}
.vs-app .reference-clear {color:var(--muted)}
.vs-app .reference-clear:hover {color:light-dark(#b42318,#ffaba0);background:#ff86751f}
.vs-app .zoom {font-size:11px;width:38px}
.vs-app .lanes {flex:1;min-height:0;display:flex;padding:6px 9px 0 0}
.vs-app .viewport {touch-action:pan-x;overflow:auto hidden;flex:1;padding:0 7px 6px}
.vs-app .ruler {height:28px;position:relative;cursor:crosshair;touch-action:none;font:10px/1.3 monospace;color:light-dark(#626978,#9497a1)}
.vs-app .viewport .ruler {background:repeating-linear-gradient(90deg,light-dark(#b8bfca,#4c4e55) 0 1px,transparent 1px 10px) left bottom 4px / 100% 4px no-repeat;overflow:hidden}
.vs-app .ruler span {position:absolute;top:2px}
.vs-app .tracknames {font-size:12px;color:light-dark(#434956,#cccfd6);padding:0 10px 6px 16px}
.vs-app .tracknames,.vs-app .viewport>div {display:grid;height:100%;grid-template-rows:28px minmax(0,1fr) minmax(0,2.4fr) minmax(0,1fr);grid-template-columns:minmax(0,1fr)}
.vs-app .tracknames {grid-template-columns:auto}
.vs-app .track {position:relative}
.vs-app .film {margin:7px 0}
.vs-app .tracknames .caption svg {color:light-dark(#6944ac,#c3a9fa)}
.vs-app .tracknames .film svg {color:light-dark(#1761a5,#92c8ff)}
.vs-app .tracknames .audio svg {color:light-dark(#08725e,#79dbc2)}
.vs-app .track.caption button {display:block;position:absolute;text-align:left;padding:0 10px;overflow:hidden;text-overflow:ellipsis;font-size:12px;color:light-dark(#54368d,#d6c8ff);border-radius:6px;border-right:2px solid var(--panel);background:light-dark(#e9e2fa,#39324d);height:100%}
.vs-app .track.caption button:hover {background:light-dark(#dbcef5,#494062)}
.vs-app .track.audio {display:flex;background:light-dark(#d9f2ed,#1f302f);border:1px dashed light-dark(#98d7cb,#38564e);color:light-dark(#125d50,#9cdac9);border-radius:6px;overflow:hidden;font-size:12px}
.vs-app .track.audio button:first-child {flex:1;min-width:0;overflow:hidden}
.vs-app .shot {position:absolute;height:100%;padding-right:2px}
.vs-app .shot-insert {position:absolute;top:0;bottom:0;width:3px;z-index:4;background:var(--accent);box-shadow:0 0 6px #101311;pointer-events:none}
.vs-app .shot-body {container:shot / size;cursor:grab;position:relative;height:100%;width:100%;background:#26303e;overflow:hidden;padding:0}
.vs-app .clip-mark {position:absolute;top:4px;left:32px;max-width:calc(100% - 62px);display:block;overflow:hidden;text-overflow:ellipsis;border-left:7px solid;border-radius:3px;background:#121317ed;padding:2px 6px;font-size:11px}
.vs-app .clip-mark:hover {background:#25262b}
.vs-app.vs-select-dialog.clip-editor {width:680px}
.vs-app.clip-editor .edit-player {width:100%;height:min(40vh,360px);background:#0b0c0e;border-radius:9px;flex:none}
.vs-app.vs-select-dialog.clip-editor label,.vs-app dialog.mark-dialog label {white-space:nowrap}
.vs-app dialog input[type=color] {width:54px;height:34px;padding:3px;cursor:pointer;margin:0}
.vs-app .edit-range {position:relative;height:56px;margin:9px 17px}
.vs-app .edit-strip {position:absolute;inset:0;overflow:hidden;background:var(--bg);pointer-events:none}
.vs-app .edit-strip video {width:100%;height:100%;object-fit:cover}
.vs-app .edit-strip i:active {cursor:grabbing}
.vs-app .edit-strip i {pointer-events:auto;touch-action:none;user-select:none;cursor:grab;position:absolute;inset:0;border-block:3px solid var(--accent);box-shadow:0 0 0 100vw #07080ac4}
.vs-app .edit-strip span {position:absolute;inset:0 auto 0 0;width:2px;background:white;box-shadow:0 0 3px #000}
.vs-app .edit-range input[type=range] {position:absolute;inset:0 -9px;appearance:none;pointer-events:none;width:calc(100% + 18px);margin:0;padding:0;background:none;border:0}
.vs-app .edit-range input:first-of-type {transform:translateX(-8px)}
.vs-app .edit-range input:last-of-type {transform:translateX(8px)}
.vs-app .edit-range input::-webkit-slider-thumb {appearance:none;pointer-events:auto;width:18px;height:56px;border-radius:5px;border:0;background:linear-gradient(light-dark(#fff,#384927),light-dark(#fff,#384927)) center/3px 18px no-repeat var(--accent);cursor:ew-resize}
.vs-app .edit-queue {display:grid;gap:8px;max-height:280px;overflow:auto;flex:none}
.vs-app .edit-queue>div {display:grid;gap:6px;padding:10px;background:var(--soft);border-radius:9px;overflow-wrap:anywhere;min-width:0}
.vs-app .edit-queue .bar {flex-wrap:wrap;gap:3px}
.vs-app .edit-queue button {padding:5px;font-size:12px}
.vs-app .shot-filmstrip,.vs-app .shot-references {width:100%;height:100%;display:block;pointer-events:none}
.vs-app .shot-references {display:flex;gap:1px;overflow:hidden}
.vs-app .shot-references :is(img,video) {flex:1 1 0;min-width:0}
.vs-app .shot.chosen .shot-body {outline:2px solid var(--accent);outline-offset:-2px}
.vs-app .cover[draggable=true] {cursor:grab}
.vs-app .shot.dropping .shot-body {outline:3px dashed var(--accent);outline-offset:-4px;filter:brightness(1.35)}
.vs-app .track[data-muted=true] {opacity:.4}
.vs-app .tracknames>div {gap:4px}
.vs-app .tracknames button {padding:4px 6px}
.vs-app .shot-body::before {content:'';position:absolute;inset:0;background:linear-gradient(#0007,transparent 55%,#0009)}
.vs-app .shot-body b,.vs-app .shot-duration {position:absolute;left:9px;font-size:11px}
.vs-app .shot-body b {top:5px}
.vs-app .shot-duration {bottom:5px}
.vs-app .shot-status {position:absolute;bottom:4px;right:8px;display:flex;align-items:center;gap:3px;font-size:10px;padding:2px 5px;line-height:14px;background:#101114da;color:light-dark(#343c48,#d7d9e0);border-radius:5px;pointer-events:none}
.vs-app [data-status=completed] .shot-status {color:var(--accent)}
.vs-app [data-status=queued] .shot-status {color:light-dark(#175d99,#abdaff)}
.vs-app :is([data-status=paused],[data-status=pausing]) .shot-status {color:light-dark(#825409,#ffda91)}
.vs-app [data-status=failed] .shot-status {color:light-dark(#b42318,#ffaba0)}
.vs-app .shot-body[aria-busy=true]::before {background:#080a0ec2}
.vs-app .shot-body[aria-busy=true] .shot-status {inset:0;flex-direction:column;justify-content:center;color:var(--accent);font-size:11px;gap:5px;background:none;padding:0}
.vs-app.startup {display:flex;align-items:center;justify-content:center;flex-direction:column;gap:12px}
.vs-app .shot-loader {display:block;width:64px;max-width:85%;height:8px;border-radius:2px;background:#dce5ff}
.vs-app .shot-status .shot-loader {width:min(64px,78cqw);max-width:none}
.vs-app .ref-preset[aria-busy] {opacity:1}
.vs-app dialog>.shot-loader {width:100%;max-width:none}
@media (prefers-reduced-motion:reduce) {.vs-app .shot-loader path {transform:translateX(12px) !important}}
@container shot (max-width:102px) {
  .vs-app .shot-percent {display:none}
}
@container shot (min-width:72px) and (max-width:95px) {
  .vs-app .shot-status svg:not(.shot-loader) {display:none}
  .vs-app .shot-duration {left:5px}
  .vs-app .shot-status {padding-inline:4px;right:6px}
}
@container shot (max-width:71px) {
  .vs-app .shot-label {display:none}
}
@container shot (max-height:56px) {
  .vs-app .shot-body[aria-busy=true] .shot-label {display:none}
}
@container shot (max-width:58px) {
  .vs-app .shot-duration {display:none}
  .vs-app .shot-status {right:50%;transform:translateX(50%)}
  .vs-app .shot-body[aria-busy=true] .shot-status {transform:none}
  .vs-app .shot-body b {left:4px}
}
.vs-app .actions {position:absolute;right:7px;top:5px;background:#0c101599;padding:2px;z-index:1}
.vs-app .actions:hover {background:#121418}
.vs-app .handle {position:absolute;right:-5px;top:calc(50% - 12px);background:#52575f;padding:0;width:12px;height:25px;cursor:ew-resize;touch-action:none;z-index:2;border:1px solid #151515;border-radius:4px}
.vs-app .handle::after {content:'';border-inline:1px solid currentColor;width:4px;height:12px}
.vs-app .chosen .handle,.vs-app .handle:hover {color:light-dark(#fff,#1c2510);background:var(--accent)}
.vs-app .handle.ratio {outline:2px solid var(--accent);outline-offset:2px;color:light-dark(#fff,#161b10);background:var(--accent);box-shadow:0 0 0 4px #111}
.vs-app .range-mask {position:absolute;inset-block:0;background:#05060ab0;pointer-events:none;z-index:3}
.vs-app .range-mask.before {border-right:2px solid var(--accent)}
.vs-app .range-mask.after {border-left:2px solid var(--accent)}
.vs-app .playhead {position:absolute;left:0;top:16px;bottom:-3px;width:1.5px;background:var(--accent);pointer-events:none;z-index:3}
.vs-app .playhead::before {content:'';display:block;background:var(--accent);width:11px;height:12px;transform:translateX(-5px);clip-path:polygon(0 0,100% 0,100% 55%,50% 100%,0 55%)}
.vs-app .shot-menu:popover-open,.vs-app .picker {position:absolute;z-index:8;display:grid;padding:5px;border-radius:10px;background:light-dark(#ffffff,#2b2d32);border:1px solid light-dark(#d1d6df,#454850);box-shadow:0 8px 28px #0008}
.vs-app .shot-menu:popover-open {position:fixed;inset:auto;margin:0;color:inherit}
.vs-app .danger {color:light-dark(#b42318,#ffa298)}
.vs-app .tabs {display:flex;flex-shrink:0;border-bottom:1px solid var(--line);height:54px}
.vs-app .tabs button {flex:1;color:var(--muted);border-radius:0}
.vs-app .tabs button.active {background:none;box-shadow:inset 0 -2px var(--accent);color:var(--accent)}
.vs-app .form {padding:18px;display:flex;flex-direction:column;gap:18px;overflow:auto;flex:1}
.vs-app .form .bar {justify-content:space-between}
.vs-app .form label,.vs-app .field-title {display:block;color:light-dark(#4c5360,#c4c6ce);font-size:12px}
.vs-app .project-cover {display:grid;grid-template-columns:78px minmax(0,1fr);gap:14px;align-items:center}
.vs-app .cover-thumb {position:relative}
.vs-app .cover-open,.vs-app .cover-empty {width:100%;height:104px;display:grid;place-items:center;padding:0;overflow:hidden;border:1px solid var(--line);background:var(--bg);border-radius:9px;color:var(--muted)}
.vs-app .cover-open:hover {border-color:var(--accent)}
.vs-app .cover-open img {width:100%;height:102px;object-fit:contain}
.vs-app .cover-edit {position:absolute;top:4px;right:4px;width:25px;height:25px;padding:0;background:#090b10c9;border:1px solid #ffffff30;border-radius:7px;color:white}
.vs-app .cover-edit:hover {background:#15171b;color:var(--accent)}
.vs-app .cover-actions {display:grid;gap:7px}
.vs-app .cover-tools {display:flex;gap:7px}
.vs-app .cover-tools button {width:34px;height:34px;padding:0}
.vs-app .cover-tools button:nth-child(2) {color:var(--accent)}
.vs-app .cover-history {grid-column:1/-1;display:grid;gap:7px;min-width:0}
.vs-app .cover-versions {display:grid;grid-template-columns:repeat(auto-fill,minmax(50px,1fr));gap:7px;max-height:178px;overflow:auto}
.vs-app .cover-versions button {position:relative;width:100%;aspect-ratio:3/4;padding:0;overflow:hidden;border:1px solid var(--line);background:var(--bg)}
.vs-app .cover-versions img {width:100%;height:100%;object-fit:cover}
.vs-app .cover-versions button:hover {border-color:var(--accent)}
.vs-app .cover-versions button[aria-pressed=true] {border:2px solid var(--accent)}
.vs-app .cover-versions span {position:absolute;right:2px;bottom:2px;display:grid;place-items:center;width:17px;height:17px;border-radius:50%;color:light-dark(#fff,#182109);background:var(--accent)}
.vs-app .cover-preview img {max-height:72vh;object-fit:contain}
.vs-app dialog.preset-library {width:540px}
.vs-app dialog.asset-library {width:min(1180px,95vw);height:88vh;padding:14px 16px 0;overflow:visible;gap:12px;background:light-dark(#fff,#161616)}
.vs-app .asset-hover-layer {position:absolute;inset:0;pointer-events:none}
.vs-app dialog.asset-library.maximized {width:100vw;height:100dvh;max-width:100vw;max-height:100dvh;border-radius:0}
.vs-app .asset-library>.bar {gap:4px}
.vs-app .asset-library>.bar strong {flex:1;flex-wrap:wrap;gap:4px;font-size:13px}
.vs-app .asset-library>.bar button,.vs-app .asset-types>button {color:var(--muted);font-weight:500}
.vs-app .asset-library button[aria-pressed=true] {color:var(--text);font-weight:600}
.vs-app .asset-views {display:inline-flex;gap:2px;background:var(--soft);padding:3px;border-radius:9px;margin-inline-end:4px}
.vs-app .asset-views button[aria-pressed=true] {background:light-dark(#fff,#46474a);box-shadow:0 1px 3px #0002}
.vs-app .asset-types {display:flex;align-items:center;gap:4px;flex-wrap:wrap}
.vs-app .asset-types>button {border-radius:18px;padding:7px 12px;gap:5px}
.vs-app .asset-types>button[aria-pressed=true],.vs-app .asset-types>.view-settings {background:light-dark(#edf0f4,#2b2b2b)}
.vs-app .asset-types>.view-settings {border-radius:8px;padding:8px;color:var(--text)}
.vs-app .asset-types small {font-variant-numeric:tabular-nums}
.vs-app .asset-types .asset-options label {justify-content:space-between;padding:9px;color:var(--text)}
.vs-app .asset-types input[type=range] {flex:1;min-width:0;accent-color:var(--text);margin:0;padding:0;border:0}
.vs-app .asset-types .asset-options select {background:transparent;border:0;max-width:112px;padding:4px;margin:0;cursor:pointer;text-align:right;text-overflow:ellipsis}
.vs-app .asset-types option {background:var(--panel)}
.vs-app .asset-scroll {flex:1;min-height:0;overflow:auto;overscroll-behavior:contain;padding:0 4px 18px 0;margin-right:-6px}
.vs-app .asset-group .view-movies {position:absolute;inset-inline-end:2px;top:50%;transform:translateY(-50%);background:var(--soft);color:var(--text)}
.vs-app .asset-group .view-movies:hover {color:var(--accent)}
.vs-app .asset-library>.bar .movie-scope {max-width:35%}
.vs-app .movie-scope bdi {overflow:hidden;text-overflow:ellipsis}
.vs-app .movie-grid {margin-bottom:26px}
.vs-app .asset-scroll .movie-tile {position:relative;width:100%;height:100%;padding:0;border-radius:15px;background:var(--soft)}
.vs-app .movie-tile :is(img,video) {width:100%;height:100%;object-fit:cover;border-radius:inherit}
.vs-app .movie-tile:hover :is(img,video) {filter:brightness(.9)}
.vs-app .movie-tile span {position:absolute;right:8px;bottom:8px;background:#111b;color:white;border-radius:6px;font-size:12px;padding:1px 5px;font-variant-numeric:tabular-nums}
.vs-app .movie-tile small {position:absolute;top:100%;left:2px;right:2px;display:flex;justify-content:space-between;gap:6px;line-height:26px}
.vs-app .movie-tile bdi {color:var(--text);overflow:hidden;text-overflow:ellipsis}
.vs-app .asset-group {position:relative;height:100%;padding:0 3px;padding-inline-end:44px;display:grid;align-content:center;gap:6px;container-type:inline-size;grid-template-columns:minmax(0,1fr);color:var(--muted);white-space:nowrap;font-size:12px;font-variant-numeric:tabular-nums}
.vs-app .asset-owner,.vs-app .asset-totals,.vs-app .asset-totals>div {display:flex;align-items:center;gap:14px}
.vs-app .asset-owner :is(h3,span) {overflow:hidden;text-overflow:ellipsis}
.vs-app .asset-project {margin:0;font-size:15px;font-weight:600;color:var(--text)}
.vs-app .asset-owner span:first-of-type {max-width:30%;flex-shrink:0}
.vs-app .asset-owner span:last-of-type {flex:none}
.vs-app .asset-cost {display:flex;align-items:center;gap:6px;margin-inline-start:auto;flex:none}
.vs-app .asset-cost b {color:var(--accent);font-size:14px;font-weight:600}
.vs-app .asset-totals b {font-weight:600;color:var(--text)}
.vs-app .asset-totals>div+div {padding-left:14px;border-left:1px solid var(--line)}
@container (max-width:580px) {
  .vs-app .asset-owner,.vs-app .asset-totals>div {gap:8px}
  .vs-app .asset-totals {display:grid;gap:0}
  .vs-app .asset-totals>div+div {padding:0;border:0}
}
@container (max-width:640px) {
  .vs-app .asset-owner {display:grid;grid-template-columns:minmax(0,1fr) auto;gap:0 8px;line-height:16px}
  .vs-app .asset-project {font-size:13px}
  .vs-app .asset-cost {grid-column:2;grid-row:1}
  .vs-app .asset-owner span:first-of-type {max-width:none}
  .vs-app .asset-totals {line-height:16px}
}
.vs-app .asset-scroll .asset-tile {position:relative;width:100%;height:100%;border-radius:15px;padding:0;background:light-dark(#e8eaef,#2b2b2b);color:var(--muted);overflow:hidden}
.vs-app .asset-tile :is(img,video) {width:100%;height:100%;object-fit:cover;transition:transform .2s}
.vs-app .asset-tile:hover :is(img,video) {transform:scale(1.04)}
.vs-app .asset-masonry .asset-tile :is(img,video) {object-fit:contain;transform:none}
.vs-app .asset-tile span {position:absolute;bottom:9px;left:10px;background:#111a;color:white;border-radius:6px;font-size:12px;padding:1px 4px;font-weight:600}
.vs-app .asset-tile b {position:absolute;inset:0 0 auto;overflow:hidden;text-overflow:ellipsis;padding:10px 10px 20px;text-align:left;font-weight:500;font-size:12px;color:white;background:linear-gradient(#000b,transparent);opacity:0}
.vs-app .asset-tile:is(:hover,:focus-visible) b {opacity:1}
.vs-app dialog.library-preview {width:fit-content;min-width:min(380px,90vw);max-width:90vw}
.vs-app .library-preview strong {display:block;max-width:70vw;overflow:hidden;text-overflow:ellipsis}
.vs-app .library-preview :is(video,img) {max-height:68vh;max-width:82vw;object-fit:contain;align-self:center}
.vs-app .library-preview audio {width:100%}
.vs-app .preset-library .tabs {height:36px}
.vs-app .preset-library .tabs button {flex:none;padding:0 16px}
.vs-app .preset-library section {display:grid;gap:14px}
.vs-app .preset-preview {max-height:40vh;overflow:auto;white-space:pre-wrap;line-height:1.8;color:light-dark(#3c4450,#d4d6db);background:var(--bg);border:1px solid var(--line);border-radius:10px;padding:12px 14px}
.vs-app .clip-history {display:grid;grid-template-columns:minmax(0,1fr);gap:7px;container-type:inline-size}
.vs-app .clip-version {display:grid;grid-template-columns:minmax(0,1fr) auto;align-items:center;background:var(--bg);border:1px solid var(--line);border-radius:9px}
.vs-app .clip-version:hover {border-color:#53565f}
.vs-app .clip-version:has([aria-pressed=true]) {background:light-dark(#3972090a,#c0f4770a);border-color:light-dark(#39720966,#c0f47766)}
.vs-app .clip-version>button[aria-pressed] {gap:9px;padding:7px;text-align:left}
.vs-app .clip-version .version-info {margin-right:5px;color:var(--accent);font-size:12px;padding:8px 5px}
.vs-app .clip-version>button>:is(img,video) {width:68px;height:42px;object-fit:cover;border-radius:5px;background:#0d0e11;flex:none}
.vs-app .clip-version span {flex:1;min-width:0}
.vs-app .clip-version span small {display:block;overflow:hidden;text-overflow:ellipsis;margin-top:3px;font-size:11px}
.vs-app .clip-version em {margin-left:7px;font-style:normal;font-size:11px;color:var(--accent)}
@container (max-width:305px) {
  .vs-app .clip-version>button>:is(img,video) {width:48px}
  .vs-app .clip-version button>small {display:none}
}
.vs-app dialog.video-info {width:580px}
.vs-app .video-info .video-links {display:flex;gap:9px;flex-wrap:wrap}
.vs-app .video-info a {display:inline-flex;align-items:center;gap:7px;color:var(--accent);background:var(--soft);border:1px solid light-dark(#cdd3dc,#41434a);border-radius:8px;padding:7px 11px;text-decoration:none}
.vs-app .video-info a:hover {background:light-dark(#e0e5eb,#363940);border-color:light-dark(#39720966,#c0f47766)}
.vs-app .video-info dl {margin:0;user-select:text}
.vs-app .video-info dl>div {display:grid;grid-template-columns:84px minmax(0,1fr);gap:10px;padding:7px 0;border-top:1px solid var(--line)}
.vs-app .video-info dt {color:var(--muted)}
.vs-app .video-info dd {margin:0;overflow-wrap:anywhere;font-variant-numeric:tabular-nums}
.vs-app .video-info summary {color:var(--accent);cursor:pointer}
.vs-app .video-info p {white-space:pre-wrap;overflow-wrap:anywhere;line-height:1.7;user-select:text}
.vs-app .fields {display:grid;grid-template-columns:2fr 3fr;gap:10px}
.vs-app .fields>* {min-width:0}
.vs-app :is(input:not([type=checkbox],[type=radio]),textarea,select,.prompt) {resize:vertical;min-width:0;width:100%;background:var(--bg);border:1px solid light-dark(#cdd3dc,#37393f);padding:9px 10px;border-radius:8px;color:light-dark(#222632,#f1f2f4);font-size:13px;margin-top:7px}
.vs-app div.prompt {position:relative;padding:0}
.vs-app .prompt:focus-within {border-color:var(--accent)}
.vs-app .prompt .tiptap {padding:9px 10px;line-height:1.8;min-height:103px;height:138px;resize:vertical;overflow:auto;white-space:pre-wrap;overflow-wrap:anywhere;outline:none}
.vs-app .prompt.expanded .tiptap {height:218px}
.vs-app .prompt p {margin:0}
.vs-app .prompt-body.has-shots {position:relative}
.vs-app .prompt .prompt-body.has-shots .tiptap {position:relative;padding-right:var(--shot-inset)}
.vs-app .shot-icons {position:absolute;inset:0 15px 0 0;overflow:hidden;pointer-events:none}
.vs-app .shot-icons>div {position:absolute;right:0}
.vs-app .shot-icons button {display:grid;place-items:center;width:23px;height:23px;padding:0;pointer-events:auto;color:var(--accent);background:transparent;border:0;cursor:pointer}
.vs-app .shot-icons button:hover {background:#8882;border-radius:5px}
.vs-app .shot-icons img {width:22px;height:22px;object-fit:cover;border-radius:4px}
.vs-app dialog.shot-board {width:min(850px,94vw)}
.vs-app .shot-board fieldset {display:flex;flex-direction:column;gap:14px;min-width:0;padding:0;border:0;margin:0}
.vs-app .shot-board .bar {display:flex;flex-wrap:wrap;justify-content:flex-start;gap:10px;align-items:center}
.vs-app .shot-board fieldset>.bar:last-child {justify-content:space-between}
.vs-app .shot-board select {max-width:100%;border-radius:6px;background:var(--soft);padding:5px;border:1px solid var(--line)}
.vs-app .shot-board .file {white-space:normal;overflow-wrap:anywhere}
.vs-app .board-cards,.vs-app .board-mapping {display:grid;gap:10px}
.vs-app .board-cards>div {min-width:0;background:var(--soft);border-radius:9px;padding:7px}
.vs-app .board-cards select {display:block;width:100%;margin-top:4px;background:var(--panel)}
.vs-app .board-thumb {display:grid;place-items:center;aspect-ratio:16/9;overflow:hidden;background:#25272b;border-radius:5px;color:white;font-size:17px;margin-bottom:6px}
.vs-app .board-thumb img {width:100%;height:100%;min-height:0;object-fit:contain}
.vs-app .board-preview {position:relative;align-self:center;max-width:100%}
.vs-app .board-preview img {display:block;max-width:100%;max-height:40vh}
.vs-app .board-preview>div {position:absolute;inset:0;display:grid}
.vs-app .board-preview span {outline:1px solid #fff9;overflow:hidden;color:white;text-shadow:0 1px 4px #000;padding:2px}
.vs-app .board-mapping {grid-template-columns:repeat(auto-fill,minmax(140px,1fr))}
.vs-app .shot-board [role=alert] {color:light-dark(#b42119,#ff948e)}
.vs-app .shot-images>.bar {flex-wrap:wrap;gap:5px}
.vs-app .shot-images>.bar>button {width:28px;height:28px;padding:0}
.vs-app .shot-images .shot-menu button {padding:8px 12px;justify-content:flex-start}
.vs-app .shot-board .bar label,.vs-app .board-mapping label {white-space:nowrap}
.vs-app .shot-board .bar label select,.vs-app .board-mapping select,.vs-app .board-options .bar select {width:auto;margin:0}
.vs-app .board-cards>div>label {display:block}
.vs-app .video-board {min-width:0;border:1px solid var(--line);border-radius:10px;padding:10px 12px}
.vs-app .image-form .board-toggle {display:flex;align-items:center;gap:7px;font-size:13px;color:var(--text);cursor:pointer}
.vs-app .board-toggle input {width:15px;height:15px;accent-color:var(--accent)}
.vs-app .board-toggle small {margin-left:auto}
.vs-app .board-content {display:grid;grid-template-columns:minmax(0,1fr);gap:9px;margin-top:10px}
.vs-app .board-content .bar {display:flex;align-items:center;justify-content:space-between;gap:6px;flex-wrap:wrap}
.vs-app .board-options .bar {margin:8px 0}
.vs-app .board-options summary {cursor:pointer;color:var(--accent)}
.vs-app .board-content textarea {margin:0}
.vs-app .board-zoom summary {display:block;cursor:zoom-in;background:#17191c;border-radius:7px;overflow:hidden}
.vs-app .board-zoom img {width:100%;display:block;max-height:200px;object-fit:contain}
.vs-app .board-zoom[open] summary {cursor:zoom-out;overflow:auto;max-height:55vh}
.vs-app .board-zoom[open] img {max-height:none;max-width:none;width:200%}
.vs-app .shot-image-list {display:grid;grid-template-columns:repeat(auto-fill,minmax(76px,1fr));gap:8px;margin-top:8px}
.vs-app .shot-image-list>div {position:relative;min-width:0}
.vs-app .shot-image-list button:first-child {display:grid;width:100%;gap:3px;padding:0 0 4px;justify-content:stretch;font-size:12px}
.vs-app .shot-image-list span {position:relative;display:grid;place-items:center;aspect-ratio:16/10;background:var(--bg);color:var(--muted);border:1px dashed var(--line);border-radius:7px;overflow:hidden}
.vs-app .shot-image-list button:hover span {border-color:var(--accent);color:var(--accent)}
.vs-app .shot-image-list :is(img,b) {position:absolute;inset:0;width:100%;height:100%;object-fit:cover}
.vs-app .shot-image-list b {display:grid;place-items:center;background:#0009;color:white;font-size:11px;white-space:normal}
.vs-app .shot-image-list small {font-size:11px;overflow:hidden;text-overflow:ellipsis}
.vs-asset-preview.vs-shot-gallery {pointer-events:auto;max-height:60vh;overflow:auto;overscroll-behavior:contain}
.vs-shot-gallery>div+div {margin-top:10px}
.vs-app .tiptap::highlight(vs-shot-number) {color:light-dark(#6e38ac,#d1b4ff);background:#b887ff1c}
.vs-app .tiptap::highlight(vs-shot-objects) {color:light-dark(#5045ad,#c0b7ff);background:#9584ff1c}
.vs-app .tiptap::highlight(vs-shot-scene) {color:light-dark(#08745e,#67e2c1);background:#50dfae16}
.vs-app .tiptap::highlight(vs-shot-visual) {color:light-dark(#2559aa,#86b3ff);background:#6a9dff1a}
.vs-app .tiptap::highlight(vs-shot-camera) {color:light-dark(#a82a65,#ffa0c8);background:#ff78b119}
.vs-app .tiptap::highlight(vs-shot-sound) {color:light-dark(#826008,#f3dd78);background:#f6d24e17}
.vs-app .tiptap::highlight(vs-shot-transition) {color:light-dark(#86299d,#efa2ff);background:#d677ff1a}
.vs-app .tiptap::highlight(vs-shot-duration) {color:light-dark(#b33020,#ffa494);background:#ff745b1a}
.vs-app .tiptap::highlight(vs-shot-effect) {color:light-dark(#076881,#83e5ff);background:#40cff51a}
.vs-app .tiptap::highlight(vs-shot-dialogue) {color:light-dark(#934900,#ffca82);background:#ffaf4517}
.vs-app .tiptap::highlight(vs-shot-local) {color:light-dark(#397209,#c0f477);background:light-dark(#39720912,#c0f47712);text-decoration:underline}
.vs-app .tiptap::highlight(vs-shot-original) {color:light-dark(#11639a,#89ceff);background:#83c8ff13;text-decoration:underline}
.vs-app .prompt .is-editor-empty:first-child:before {content:attr(data-placeholder);float:left;color:var(--muted);height:0;pointer-events:none}
.vs-app .prompt [data-type=mention] {display:inline-block;max-width:100%;overflow:hidden;vertical-align:middle;white-space:nowrap;text-overflow:ellipsis;font-size:12px;line-height:1.5;margin:0 2px;padding:0 5px;border-radius:5px;color:var(--tint,light-dark(#135d98,#83c8ff));border:1px solid color-mix(in srgb,currentColor 40%,transparent);background:color-mix(in srgb,currentColor 10%,transparent)}
.vs-app .prompt [data-type=mention] {cursor:pointer}
.vs-app .prompt [data-type=mention]:hover {border-color:currentColor;background:color-mix(in srgb,currentColor 20%,transparent)}
.vs-app .prompt [data-pending=true] {border-style:dashed}
.vs-app .prompt [data-pending=true]:after {content:' · 待生成';font-size:10px}
.vs-app .prompt-tools {display:flex;align-items:center;justify-content:space-between;border-top:1px solid var(--line);padding:4px 6px;color:var(--muted);font-size:12px}
.vs-app .prompt-error {font-size:12px;padding:6px 10px}
.vs-app .prompt-tools button:enabled:hover:not(.primary) {color:light-dark(#161b22,#fff)}
.vs-app dialog.prompt-dialog,.vs-app.vs-select-dialog.prompt-dialog {width:94vw;height:88vh}
.vs-app .prompt-nav {margin-left:auto;display:flex;align-items:center;gap:4px;border-right:1px solid var(--line);padding-right:9px}
.vs-app .prompt-nav button[aria-pressed] {font-size:12px;padding:6px 9px;margin-right:5px;color:var(--muted);background:var(--soft)}
.vs-app .prompt-nav button[aria-pressed=true] {color:var(--accent);background:light-dark(#3972091a,#c0f4771a);box-shadow:inset 0 0 0 1px light-dark(#39720940,#c0f47740)}
.vs-app .prompt-nav small {min-width:76px;text-align:center;font-variant-numeric:tabular-nums;white-space:nowrap}
.vs-app.prompt-dialog .prompt {flex:1;display:flex;flex-direction:column;min-height:0;margin:0;padding:0}
.vs-app.prompt-dialog .prompt-body {flex:1;min-height:0}
.vs-app.prompt-dialog .prompt-content {height:100%}
.vs-app.prompt-dialog .prompt .tiptap {height:100%!important;min-height:0;resize:none;padding:16px 20px;font-size:15px}
.vs-app.prompt-dialog .prompt-tools {padding:8px 12px}
.vs-app.prompt-dialog .picker {top:auto;bottom:54px;left:8px;width:min(360px,95%);max-height:min(36vh,280px)}
.vs-app .picker {left:0;right:0;top:calc(100% + 4px);max-height:232px;grid-template-rows:auto minmax(0,1fr);grid-template-columns:minmax(0,1fr);gap:4px}
.vs-app .picker-filters {display:flex;flex-wrap:wrap;gap:3px;padding-bottom:4px;border-bottom:1px solid var(--line)}
.vs-app .picker .picker-filters button {font-size:12px;padding:3px 6px;min-height:24px;color:var(--muted);background:transparent}
.vs-app .picker .picker-filters button:is(:hover,[aria-pressed=true]) {color:var(--accent);background:color-mix(in srgb,var(--accent) 12%,transparent)}
.vs-app .picker-items {display:grid;grid-template-columns:minmax(0,1fr);overflow:auto;overscroll-behavior:contain}
.vs-app .picker-items>small {padding:6px;margin:0}
.vs-app .picker button {justify-content:start;overflow:hidden}
.vs-app .picker button span {overflow:hidden;text-overflow:ellipsis}
.vs-app .picker small {flex-shrink:0;margin-left:auto}
.vs-app .picker button.active {background:light-dark(#e0e6ef,#45494f)}
.vs-app .picker :is(img,video) {width:36px;height:26px;border-radius:4px}
.vs-app [data-file-over] {outline:2px dashed var(--accent);outline-offset:-2px;background:light-dark(#3972090a,#c0f4770a)}
.vs-app .ref-upload {width:68px;height:54px;flex-direction:column;gap:2px;border:1px dashed #626571;color:var(--muted);font-size:11px}
.vs-app .ref-upload:hover,.vs-app [data-file-over] .ref-upload {color:var(--accent);border-color:currentColor}
.vs-app .ref-list {display:flex;align-items:flex-start;gap:8px;flex-wrap:wrap;margin-top:8px}
.vs-app .ref-list>small {align-self:center}
.vs-app .ref-card {width:68px;border-radius:6px}
.vs-app .ref-card>small {display:block;margin-top:4px;text-align:center;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.vs-app .ref-thumb {height:54px;position:relative;overflow:hidden;border-radius:6px}
.vs-app .ref-list .shot-menu button {justify-content:flex-start;padding:8px 10px;gap:9px}
.vs-app .ref-list .ref-target {outline:2px solid var(--accent);outline-offset:1px}
.vs-app .ref-list [draggable=true] :is(.ref-preview,.frame-upload) {cursor:grab}
.vs-app .ref-thumb>span {pointer-events:none;position:absolute;bottom:0;left:0;padding:2px 5px;background:#0b1013a6;font-size:10px}
.vs-app .ref-list .ref-preview {width:100%;height:100%;padding:0;cursor:pointer}
.vs-app .ref-list .frame-upload {position:absolute;bottom:0;left:0;gap:2px;padding:3px 5px;background:#0b1013d9;font-size:11px}
.vs-app .ref-thumb button:not(.ref-preview,.frame-upload) {position:absolute;top:1px;right:1px;border-radius:50%;background:#0007;padding:1px}
.vs-app .ref-thumb button.ref-regenerate {left:1px;right:auto;color:var(--accent)}
.vs-app button.ref-preset {--tint:light-dark(#135d98,#83c8ff);width:68px;height:54px;flex-direction:column;gap:4px;padding:5px;border:1px dashed color-mix(in srgb,var(--tint) 48%,transparent);background:color-mix(in srgb,var(--tint) 8%,transparent)}
.vs-app .ref-preset[data-type=character],.vs-app .prompt [data-kind=character] {--tint:light-dark(#6935a6,#c5a6ff)}
.vs-app .ref-preset[data-type=scene],.vs-app .prompt [data-kind=scene] {--tint:light-dark(#086d57,#69dfbd)}
.vs-app .ref-preset[data-type=prop],.vs-app .prompt [data-kind=prop] {--tint:light-dark(#915104,#ffc36e)}
.vs-app .ref-preset[data-type=voice],.vs-app .prompt [data-kind=voice] {--tint:light-dark(#ac235b,#ff98bc)}
.vs-app .ref-preset[data-status=failed] {--tint:light-dark(#b42318,#ffaba0)}
.vs-app .ref-preset:where(:enabled):hover {background:color-mix(in srgb,var(--tint) 15%,transparent);border-color:var(--tint)}
.vs-app .ref-preset small {display:flex;align-items:center;gap:4px;color:var(--tint);font-size:11px}
.vs-app .ref-preset b {max-width:100%;overflow:hidden;text-overflow:ellipsis;font-size:12px;font-weight:500}
.vs-app .video-settings {border-block:1px solid var(--line);font-size:12px;color:light-dark(#4c5360,#c4c6ce)}
.vs-app .generation-duration>div {display:flex;align-items:center;gap:5px}
.vs-app .generation-duration output {color:var(--accent);font-variant-numeric:tabular-nums}
.vs-app .generation-duration button {margin-left:auto;padding:2px 4px;font-size:11px}
.vs-app .generation-duration button[aria-pressed=true] {color:var(--accent);background:light-dark(#3972091a,#c0f4771a)}
.vs-app .generation-duration input[type=range] {padding:0;border:0;cursor:pointer;accent-color:var(--accent);margin:10px 0 0}
.vs-app .video-settings summary {cursor:pointer;padding:10px 0}
.vs-app .video-settings .grouped-select,.vs-app .generation-choices {margin:10px 0 14px;min-width:0}
.vs-app .grouped-select {min-width:0}
.vs-app .grouped-select [data-slot=select-label] {margin-bottom:7px;font:inherit;color:inherit}
.vs-app .video-settings [data-slot=select-label] {margin-bottom:5px;color:var(--muted)}
.vs-app .form .grouped-select {font-size:12px;color:light-dark(#4c5360,#c4c6ce)}
.vs-app .grouped-select [data-slot=select-trigger] {width:100%;font-size:13px;min-height:39px;justify-content:space-between;background:var(--bg);border:1px solid light-dark(#cdd3dc,#37393f);padding:8px 10px;color:light-dark(#222632,#f1f2f4)}
.vs-app .grouped-select [data-slot=select-trigger]:hover {border-color:#626571}
:is(.vs-light,.vs-dark)[data-slot=select-popup] {background:light-dark(#fff,#2b2d32);color:light-dark(#20242c,#f2f3f6);border-color:light-dark(#d1d6df,#454850)}
:is(.vs-light,.vs-dark) [data-slot=select-item] {color:inherit}
:is(.vs-light,.vs-dark) [data-slot=select-item]:is([data-selected],[data-focused]) {background:light-dark(#e0e5eb,#45494f)}
.vs-select-group::before {content:attr(aria-label);display:block;padding:6px 8px;color:inherit;opacity:.7;font-size:12px;font-weight:600}
.vs-app .generation-choices [role=group] {display:flex;flex-wrap:wrap;gap:5px;max-height:154px;overflow:auto;margin-top:5px}
.vs-app .generation-choices button {font-size:12px;background:var(--soft);white-space:normal;overflow-wrap:anywhere;text-align:left}
.vs-app .generation-choices button[aria-pressed=true] {color:var(--accent);background:light-dark(#39720919,#c0f47719)}
.vs-app .image-settings summary {cursor:pointer;color:var(--muted);font-size:12px;overflow-wrap:anywhere}
.vs-app .generate {padding:14px 18px 18px;border-top:1px solid var(--line);display:grid;gap:10px}
.vs-app .generate .primary {padding:11px}
.vs-app .notice {position:absolute;z-index:9;bottom:30px;left:50%;transform:translateX(-50%);padding:10px 12px 10px 18px;display:flex;align-items:center;border:1px solid light-dark(#e2aca7,#814745);background:light-dark(#ffe8e5,#422928);border-radius:12px;overflow-wrap:anywhere}
.vs-app dialog,.vs-app.vs-select-dialog {margin:auto;width:460px;max-width:95vw;max-height:90vh;overflow:auto;padding:20px;background:var(--panel);border:1px solid light-dark(#cdd3dc,#41434a);border-radius:16px;color:inherit;box-shadow:0 18px 80px #0008}
.vs-app dialog[open],.vs-app.vs-select-dialog {display:flex;flex-direction:column;gap:16px}
.vs-app.vs-select-dialog {height:auto;color:var(--text)}
.vs-app .generation-toast.grid-notice {display:flex;align-items:center;gap:8px;pointer-events:auto;padding:6px 10px;max-width:90%}
.vs-app .grid-notice button {background:transparent;color:inherit;border:0}
.vs-app .grid-notice button:hover {text-decoration:underline}
.vs-app .generation-toast {position:fixed;bottom:32px;left:50%;transform:translateX(-50%);z-index:20;pointer-events:none;padding:10px 18px;border-radius:10px;background:var(--text);color:var(--panel);box-shadow:0 4px 20px #0003}
.video-dialog .video-column {display:contents}
.video-dialog .video-refs {order:1}
.video-dialog .video-submit {order:2;display:grid;gap:14px;min-width:0}
@media (min-width:900px) {
  .vs-app.vs-select-dialog.video-dialog {width:min(1080px,94vw)}
  .vs-app.video-dialog .image-form {grid-template-columns:minmax(0,1.15fr) minmax(0,1fr);column-gap:22px}
  .video-dialog .video-column {display:grid;align-content:start;gap:14px;min-width:0}
  .vs-app.video-dialog .prompt.expanded .tiptap {height:clamp(260px,42vh,480px)}
}
.vs-app.vs-select-dialog [data-slot=dialog-title] {color:inherit;font-size:14px;font-weight:600}
.vs-app dialog::backdrop {background:#050608aa}
.vs-app dialog.mention-preview {width:min(95vw,1100px)}
.vs-app .mention-preview :is(img,video) {width:100%;max-height:75vh;object-fit:contain}
.vs-app dialog .bar,.vs-select-dialog .bar {justify-content:space-between}
.vs-app dialog textarea {font:12px/1.6 monospace}
.vs-app dialog label,.vs-select-dialog label {display:flex;align-items:center;gap:9px}
.vs-app dialog :is(progress,input),.vs-select-dialog input {accent-color:var(--accent)}
.vs-app dialog progress {width:100%}
.vs-app .batch-open {color:var(--accent);background:light-dark(#39720914,#c0f47714);font-size:12px;padding:6px 9px}
.vs-app .timeline .batch-open {margin-left:5px}
.vs-app .timeline .batch-open + .shot-menu button {justify-content:flex-start;padding:9px 10px;gap:8px}
.vs-app .usage-user {max-width:100px;text-overflow:ellipsis;overflow:hidden;color:var(--accent)}
.vs-app .usage {width:720px;max-width:95vw}
.vs-app section.usage {display:flex;flex-direction:column;gap:16px;margin:auto;padding:24px 12px}
.vs-app .usage>.bar strong,.vs-app section.usage>strong {white-space:normal;overflow-wrap:anywhere}
.vs-app .usage-range {display:flex;align-items:center;gap:6px;flex-wrap:wrap}
.vs-app .usage input {margin:0;background:var(--bg);border:1px solid var(--line);border-radius:7px;padding:6px;width:auto}
.vs-app .usage input[type=number] {width:78px}
.vs-app .usage-range [aria-pressed=true] {color:var(--accent);background:light-dark(#39720914,#c0f47714)}
.vs-app .usage-summary {display:grid;grid-template-columns:repeat(auto-fit,minmax(110px,1fr));gap:8px}
.vs-app .usage-summary>div {background:var(--soft);padding:12px;border-radius:10px}
.vs-app .usage-summary strong {font-size:22px;font-variant-numeric:tabular-nums}
.vs-app .usage-summary>div:last-child strong,.vs-app .usage-row>svg {color:var(--accent)}
.vs-app .usage b {color:#ffd48c;font-weight:normal}
.vs-app .usage-list {overflow:auto;min-height:80px}
.vs-app .usage-row {display:grid;grid-template-columns:auto minmax(0,1fr) auto;gap:12px;align-items:center;overflow-wrap:anywhere;padding:12px 4px;border-top:1px solid var(--line)}
.vs-app .usage-row>div:last-child {display:grid;justify-items:end;gap:4px}
.vs-app.vs-select-dialog.project-history {width:840px;gap:12px}
.vs-app .history-actions {display:flex;align-items:center;justify-content:flex-end;gap:8px;margin-inline-start:auto}
.vs-app .history-search,.vs-app .history-filters {display:grid;align-items:end;gap:10px;grid-template-columns:minmax(0,1fr) 182px auto auto}
.vs-app.project-history [data-slot=select-trigger] svg {width:16px;height:16px}
.vs-app .history-search .grouped-select [data-slot=select-label] {position:absolute;clip-path:inset(50%)}
.vs-app .history-search input[type=search],.vs-app .history-search>button,.vs-app .history-filters input[type=date] {height:39px;min-width:0;width:100%;margin:0}
.vs-app .history-search [aria-expanded=true] {color:var(--accent);border-color:currentColor}
.vs-app .history-filters {grid-template-columns:repeat(3,minmax(0,1fr));color:var(--muted);font-size:12px}
.vs-app .history-filters>label {display:grid;min-width:0;gap:7px}
.vs-app .project-list {display:grid;grid-template-columns:minmax(0,1fr);overflow:auto;gap:8px;max-height:56vh;min-height:0}
.vs-app .project-row {display:grid;grid-template-columns:144px minmax(0,1fr) auto;align-items:center;gap:14px;padding:12px;background:var(--bg);border:1px solid var(--line);border-radius:12px}
.vs-app .project-row[data-current=true] {border-color:var(--accent)}
.vs-app .history-cover {display:grid;place-items:center;aspect-ratio:16/9;overflow:hidden;border-radius:8px;background:var(--soft);color:var(--muted)}
.vs-app .history-cover img {width:100%;height:100%;object-fit:cover;min-height:0}
.vs-app .project-summary :is(strong,small) {display:block;overflow:hidden;white-space:nowrap;text-overflow:ellipsis}
.vs-app .project-summary small {margin-top:4px}
.vs-app .project-buttons,.vs-app .history-footer {display:flex;align-items:center;gap:10px}
.vs-app .project-buttons [aria-current=true] {color:var(--accent);font-size:12px}
.vs-app .history-footer {flex-wrap:wrap;border-top:1px solid var(--line);padding-top:12px}
.vs-app .history-footer .primary {margin-inline-start:auto}
.vs-app.history-confirm {overflow-wrap:anywhere}
.vs-app.history-confirm small {display:block;margin-top:4px}
.vs-app .confirm-delete {background:#b42318;color:white;padding:8px 14px;font-weight:600}
.vs-app .confirm-delete:hover {background:#912018}
@container (max-width:670px) {
  .vs-app .history-search {grid-template-columns:minmax(0,1fr) auto auto}
  .vs-app .history-search input[type=search],.vs-app .history-filters .grouped-select {grid-column:1/-1}
  .vs-app .history-filters {grid-template-columns:repeat(2,minmax(0,1fr))}
  .vs-app .project-row {grid-template-columns:112px minmax(0,1fr);gap:10px}
  .vs-app .project-buttons {grid-column:1/-1;justify-content:flex-end}
  .vs-app .project-summary small {white-space:normal;overflow-wrap:anywhere}
}
@container (max-width:480px) {
  .vs-app.project-history .bar:has(>.history-actions) {flex-wrap:wrap}
  .vs-app.project-history .bar:has(>.history-actions) .history-actions {order:1;width:100%;justify-content:space-between}
  .vs-app .project-row {grid-template-columns:minmax(0,1fr)}
  .vs-app .history-cover:has(svg) {display:none}
  .vs-app .history-footer .bar {width:100%}
}
.vs-app .model-defaults {display:grid;gap:10px}
.vs-app .model-defaults .grouped-select,.vs-app.clip-editor .grouped-select {display:grid;grid-template-columns:95px minmax(0,1fr);align-items:center;gap:9px}
.vs-app.batch .model-defaults .grouped-select {grid-template-columns:140px minmax(0,1fr)}
.vs-app .model-defaults [data-slot=select-label] {margin:0}
.vs-app.queue-settings .queue-limit {padding:12px 14px;background:var(--bg);border-radius:10px;gap:12px}
.vs-app.queue-settings label svg {color:var(--accent)}
.vs-app.queue-settings label small {display:block;margin-top:3px}
.vs-app.queue-settings label input[type=number] {margin:0 0 0 auto;width:78px;background:var(--soft);text-align:center}
.vs-app dialog.queue-manager {width:744px;gap:13px}
.vs-app .queue-filters {display:flex;gap:4px;flex-wrap:wrap}
.vs-app .queue-filters button {flex:1;color:var(--muted);font-size:12px}
.vs-app .queue-filters [aria-pressed=true] {color:var(--accent);background:light-dark(#39720914,#c0f47714)}
.vs-app .queue-progress {display:flex;align-items:center;gap:10px}
.vs-app .queue-progress progress {height:6px;min-width:0;appearance:none;border:0;border-radius:6px;overflow:hidden;background:light-dark(#d1d6df,#36383e)}
.vs-app .queue-progress progress::-webkit-progress-bar {background:light-dark(#d1d6df,#36383e)}
.vs-app .queue-progress progress::-webkit-progress-value {background:var(--accent)}
.vs-app .queue-progress small {min-width:34px;text-align:right;font-variant-numeric:tabular-nums}
.vs-app .queue-row[draggable=true],.vs-app .queue-row[draggable=true] label {cursor:grab;user-select:none}
.vs-app .queue-row[data-drop=before] {box-shadow:inset 0 3px var(--accent)}
.vs-app .queue-row[data-drop=after] {box-shadow:inset 0 -3px var(--accent)}
.vs-app .queue-grip {font-size:17px;color:var(--muted)}
.vs-app .queue-row button {justify-self:end}
.vs-app .queue-tools {display:flex;flex-wrap:wrap;align-items:center;gap:8px}
.vs-app .queue-list {overflow:auto;min-height:80px;max-height:55vh;display:flex;flex-direction:column;gap:8px}
.vs-app .queue-row {display:grid;grid-template-columns:145px minmax(0,1fr) 65px;align-items:center;gap:12px;padding:14px;border:1px solid var(--line);background:var(--bg);border-radius:10px;overflow-wrap:anywhere}
.vs-app .queue-row[data-checked=true] {border-color:light-dark(#39720954,#c0f47754);background:light-dark(#39720908,#c0f47708)}
.vs-app .queue-row label {cursor:pointer}
.vs-app .queue-row input {width:16px;height:16px;flex:none}
.vs-app .queue-result {display:flex;flex-wrap:wrap;gap:6px;align-items:center}
.vs-app .queue-lookup {display:grid;gap:6px;margin-top:6px}
.vs-app .queue-lookup input {width:100%;height:34px;min-width:0}
.vs-app .queue-steps {color:var(--muted);font-size:12px;line-height:1.8}
.vs-app .queue-steps :is([data-status=running],[data-status=completed]) {color:var(--accent)}
.vs-app .queue-steps :is([data-status=pausing],[data-status=paused]) {color:light-dark(#835409,#efd18e)}
.vs-app .queue-steps [data-status=failed] {color:light-dark(#b42318,#ffa298)}
.vs-app.vs-select-dialog.batch {width:640px;max-height:92vh;gap:12px}
.vs-app.batch fieldset {display:flex;flex-direction:column;gap:12px;border:0;padding:0;margin:0;min-height:0;min-width:0}
.vs-app .batch-rows {overflow:auto;min-height:110px;max-height:40vh;display:grid;gap:8px;padding-right:3px}
.vs-app .batch-row {display:grid;grid-template-columns:124px minmax(0,1fr);gap:12px;align-items:center;padding:10px 12px;background:var(--bg);border:1px solid var(--line);border-radius:10px}
.vs-app .batch-row[data-checked=true] {background:light-dark(#39720908,#c0f47708);border-color:light-dark(#39720954,#c0f47754)}
.vs-app .batch-row label {cursor:pointer;font-variant-numeric:tabular-nums}
.vs-app .batch-choice {display:flex;align-items:center;gap:9px}
.vs-app .batch-choice button {padding:0}
.vs-app .batch-row input {width:16px;height:16px;flex:none}
.vs-app .batch-row input:not([type=checkbox]) {width:100%;height:auto;margin:5px 0 0}
.vs-app .batch-row>div {min-width:0}
.vs-app .batch-row :is(img,video) {width:72px;height:46px;object-fit:cover;border-radius:6px}
.vs-app .batch-row p {margin:0 0 3px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.vs-app .batch-row textarea {margin:0;padding:6px 9px;font:inherit;line-height:1.45;resize:vertical}
.vs-app .image-modes {display:flex;gap:4px;background:var(--bg);padding:4px;border-radius:10px}
.vs-app .image-modes button {flex:1}
.vs-app .image-modes .active {color:var(--accent)}
.vs-app .image-form {display:grid;gap:14px;padding:0;margin:0;border:none;min-width:0}
.vs-app .image-form label {display:block;font-size:12px;color:light-dark(#4c5360,#c4c6ce);min-width:0}
.vs-app .image-form .replace-original {display:flex;align-items:center;gap:6px;margin:8px 0;overflow-wrap:anywhere;cursor:pointer}
.vs-app .replace-original input {margin:0;accent-color:var(--accent)}
.vs-app .image-prompt .prompt.expanded .tiptap {height:138px}
.vs-app .voice-settings {font-size:12px;color:var(--muted)}
.vs-app .voice-settings summary {cursor:pointer}
.vs-app .voice-settings [role=group] {display:flex;flex-wrap:wrap;gap:5px;margin:10px 0}
.vs-app .voice-settings button {background:var(--soft)}
.vs-app .voice-settings button[aria-pressed=true] {color:var(--accent);background:light-dark(#39720919,#c0f47719)}
.vs-app .voice-settings label {margin-top:10px}
.vs-app .image-options {margin:8px 0;display:flex;flex-wrap:wrap;gap:8px;max-height:132px;overflow:auto}
.vs-app .image-options button {width:72px;height:54px;padding:0;overflow:hidden;position:relative}
.vs-app .image-options [aria-pressed=true] {outline:2px solid var(--accent);outline-offset:-2px}
.vs-app .image-options [data-object=character] img {object-position:center top}
.vs-app .image-options [data-object=character] .object-name {top:auto;bottom:2px;max-width:calc(100% - 25px)}
.vs-app .image-options .object-name {position:absolute;left:2px;top:2px;max-width:calc(100% - 4px);padding:1px 4px;border-radius:4px;color:white;background:#101015bf;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;font-size:10px;line-height:15px}
.vs-app .image-options b {position:absolute;bottom:3px;right:3px;background:var(--accent);color:light-dark(#fff,#171819);padding:2px 6px;border-radius:4px}
.vs-app .image-options img {width:100%;height:100%;object-fit:cover}
@container (max-width:1080px) {
  .vs-app header {gap:7px;padding:0 10px}
  .vs-app header>.secondary svg {display:none}
  .vs-app .project-tab {max-width:min(200px, 31cqw)}
  .vs-app header .secondary {padding:6px 8px}
  .vs-app .form {padding:14px}
}
@container workarea (max-width:720px) {
  .vs-app .timeline .bar {padding:0 8px;gap:2px}
  .vs-app .timeline .bar .secondary,.vs-app .timeline .batch-open {padding:6px;margin:0}
}
@container workarea (max-width:620px) {
  .vs-app .expand small {display:none}
  .vs-app .tracknames {padding:0 6px 6px 10px}
  .vs-app .timeline .bar strong {display:none}
  .vs-app .timeline .bar>button:not(.zoom) {padding-inline:3px}
  .vs-app .timeline .bar :is(.batch-open,.secondary) svg,.vs-app .reference-open span {display:none}
}
@container workarea (max-width:520px) {
  .vs-app .expand {right:8px;gap:3px}
}
@container workarea (max-width:440px) {
  .vs-app .expand button {padding-inline:4px}
  .vs-app .timeline .hint {gap:5px;padding:0 6px}
  .vs-app .timeline-stats span+span {margin-left:6px;padding-left:6px}
}

.vs-app dialog.sb-editor {width:min(1540px,96vw);height:94dvh;max-height:96dvh;max-width:98vw;overflow:hidden;gap:12px;container-type:inline-size}
.sb-editor>.bar>strong {min-width:0;flex:1;white-space:normal;overflow-wrap:anywhere;flex-wrap:wrap}
.sb-editor .sb-columns {display:grid;grid-template-columns:minmax(0,1fr) clamp(325px,29%,450px);gap:18px;min-height:0;flex:1}
.sb-editor .prompt.expanded .tiptap {height:clamp(180px,32vh,380px)}
.sb-editor .sb-full {grid-template-columns:1fr}
.sb-editor :is(.sb-scroll,aside) {overflow:auto;min-width:0;min-height:0;overscroll-behavior:contain;padding:0 6px 10px 0}
.sb-editor aside {border-left:1px solid var(--line);padding-left:16px}
.sb-editor .sb-stack {display:flex;flex-direction:column;gap:10px;min-width:0}
.sb-stack>* {flex-shrink:0}
.vs-app .sb-editor .bar {gap:6px;flex-wrap:wrap}
.sb-editor .sb-card {border:1px solid var(--line);border-radius:12px;padding:10px;background:var(--bg);overflow-wrap:anywhere}
.sb-editor .sb-cards {display:grid;gap:12px;margin:10px 0;grid-template-columns:repeat(auto-fit,minmax(min(100%,max(200px,(100% + 12px)/var(--columns) - 12px)),1fr))}
.sb-card {min-width:0;cursor:pointer}
.sb-editor .sb-current {border-color:var(--accent);box-shadow:inset 0 0 0 1px var(--accent)}
.sb-editor .sb-card b,.sb-editor [aria-pressed=true] {color:var(--accent)}
.sb-editor button[aria-pressed=true] {box-shadow:inset 0 0 0 1px var(--accent)}
.vs-app .sb-editor .sb-image {background:#101114;color:#a9afb9;font-size:32px;font-weight:500;width:100%;padding:0;overflow:hidden;margin:8px 0}
.sb-image img {width:100%;height:100%;object-fit:contain}
.sb-editor :is(.sb-name,.sb-summary) {white-space:nowrap;text-overflow:ellipsis;overflow:hidden;flex:1;min-width:0}
.sb-editor .sb-summary {margin-bottom:5px}
.sb-editor .sb-actions {border-block:1px solid var(--line);padding:9px 0}
.sb-editor .sb-actions button:not(.primary),.sb-editor aside button:not(.primary) {background:var(--soft);padding:6px 8px}
.vs-app .sb-editor :is(select,textarea,input[type=number]) {background:var(--bg);border:1px solid var(--line);border-radius:7px;padding:7px;min-width:0;width:100%;font:inherit}
.sb-editor textarea {resize:vertical}
.sb-editor label {white-space:normal;overflow-wrap:anywhere}
.sb-editor label :is(select,input[type=number]) {flex:1}
.vs-app .sb-thumbs {display:flex;flex-wrap:wrap;gap:6px}
.vs-app .sb-thumbs button {flex-direction:column;padding:4px;font-size:12px}
.sb-thumbs .sb-no-image {display:grid;place-items:center;width:68px;height:52px;border:1px dashed currentColor;border-radius:5px;opacity:.65}
.sb-thumbs img,.sb-candidate-waiting .sb-waiting {width:68px;height:52px;object-fit:cover;border-radius:5px}
.sb-editor .sb-history {flex-wrap:nowrap;overflow-x:auto}
.sb-history img,.sb-history .sb-waiting {width:96px;height:64px;object-fit:contain}
.sb-editor .sb-thumbs button:has(.sb-waiting) {opacity:1;color:var(--muted)}
.sb-waiting {display:flex;flex-direction:column;align-items:center;justify-content:center;gap:6px;border:1px dashed var(--line);border-radius:5px;background:var(--bg)}
.vs-app .sb-waiting progress {width:72%;height:5px}
.sb-editor aside:has(.sb-single) {padding-bottom:0}
.sb-editor .clip-history {border-top:1px solid var(--line);padding-top:12px}
.sb-editor .sb-single {position:sticky;bottom:0;margin-top:auto;display:flex;justify-content:flex-end;padding:10px 0;background:var(--panel)}
.sb-editor .sb-columns>aside {padding:12px 16px}
.sb-editor .sb-board {min-height:0}
.sb-editor .sb-canvas-tools {display:flex;align-items:center;gap:4px;overflow-x:auto;white-space:nowrap}
.sb-editor .sb-canvas-tools>button {flex:none;width:32px;height:32px;padding:0}
.sb-canvas-tools>span {flex:none;width:1px;height:18px;background:var(--line);margin:0 4px}
.sb-canvas-tools>small {flex:1;min-width:0;text-align:center;overflow:hidden;text-overflow:ellipsis}
.sb-canvas-tools button[aria-pressed=true] {background:var(--soft)}
.sb-editor .sb-frame .canvas-container {flex:none}
.sb-editor .sb-frame canvas {max-width:none;max-height:none}
.sb-editor pre {font:inherit;white-space:pre-wrap;overflow-wrap:anywhere;margin:4px 0}
.vs-app .sb-alert {color:light-dark(#964710,#ffbc85);background:#d0842218;white-space:normal;padding:8px;border-radius:7px}
.sb-editor .sb-note {position:absolute;z-index:1;width:min(288px,100%);max-height:100%;overflow:auto;padding:10px 12px;border-radius:10px;border:1px solid var(--line);box-shadow:0 4px 24px #0004;background:var(--panel);user-select:text}
.sb-editor .sb-note button {color:var(--accent);padding:3px 6px}
.sb-editor .sb-frame-prompt .prompt.expanded .tiptap {height:clamp(112px,18vh,210px)}
.sb-editor .sb-note .prompt.expanded .tiptap {min-height:82px;height:96px;resize:none;padding:6px 8px}
.sb-editor .sb-note .picker {position:static;max-height:186px}
.sb-editor .sb-frame {position:relative;overflow:hidden;background:#0d0d10;display:flex;align-items:center;justify-content:center;touch-action:none;user-select:none;min-height:0;flex:1}
.sb-editor>.sb-cut-actions>strong {flex:none}
.sb-cut-area {flex:1;min-height:0;container-type:size;display:flex;align-items:center;justify-content:center}
.sb-cut-image {position:relative;user-select:none;overflow:hidden;border-radius:6px}
.sb-cut-image img {display:block;width:100%;height:100%;pointer-events:none}
.vs-app dialog .sb-pick {position:absolute;align-items:flex-start;overflow:hidden;cursor:pointer}
.sb-pick span {display:flex;align-items:center;gap:6px;margin:12px;padding:4px 8px;border-radius:6px;background:#101318ce;color:white;white-space:nowrap;font-size:12px}
.sb-pick input {accent-color:#bafb73}
.sb-pick:has(:checked) span {background:#bafb73;color:#182508;font-weight:600}
.sb-cut {position:absolute;touch-action:none;display:grid;place-items:center;--cut:#bafb73}
.sb-cut[aria-orientation=vertical] {width:20px;transform:translateX(-50%);cursor:col-resize}
.sb-cut[aria-orientation=horizontal] {width:100%;height:20px;transform:translateY(-50%);cursor:row-resize}
.sb-cut::before,.sb-cut::after {content:'';position:absolute;background:var(--cut);box-shadow:0 0 0 1px #10131870}
.sb-cut::before {width:2px;height:100%}
.sb-cut[aria-orientation=horizontal]::before {width:100%;height:2px}
.sb-cut::after {width:12px;height:32px;border-radius:8px;background:radial-gradient(circle,#233119 1px,transparent 1.5px) center / 100% 6px repeat-y var(--cut)}
.sb-cut[aria-orientation=horizontal]::after {transform:rotate(90deg)}
.vs-app .sb-cut:is(:hover,:focus-visible,:active) {--cut:#fff;outline:none}
@container (max-width:930px) {
  .sb-editor .sb-columns:not(.sb-full) {grid-template-columns:1fr;grid-template-rows:minmax(180px,1fr) minmax(140px,1fr)}
  .sb-editor aside {border-left:none;border-top:1px solid var(--line);padding:10px 0}
  .sb-editor>.bar>strong {font-size:12px}
}
`;
