/* ProtoCraft UI 原型绘制工坊 — 13. 多页面管理（切换/新增/删除/重命名）
   数据模型：state.pages = [{ id, name, canvasW, canvasH, canvasBg, ratioPreset, elements }]
   约定：state.elements 始终是当前活动页 elements 数组的同一引用；
   任何代码对 state.elements 重新赋值后必须调用 syncActivePage() 回写。 */
    /* ======================================================================
       13.0 游戏界面页面预设（「新建页面」下拉两列展示，点击即生成整页元素）
       ====================================================================== */
    const PAGE_PRESETS = [
      {
        id: 'game-main-menu', name: '主菜单', desc: '游戏入口 · Logo 与导航按钮',
        canvasW: 1280, canvasH: 720, canvasBg: '#0F172A', ratio: '16:9',
        icon: `<svg viewBox="0 0 64 36" class="w-full h-full"><rect width="64" height="36" rx="4" fill="#0F172A"/><rect x="24" y="5" width="16" height="5" rx="2" fill="#F8FAFC"/><rect x="21" y="14" width="22" height="4" rx="2" fill="#2563EB"/><rect x="23" y="21" width="18" height="3.5" rx="1.5" fill="#334155"/><rect x="23" y="26.5" width="18" height="3.5" rx="1.5" fill="#334155"/></svg>`,
        build() {
          const els = [];
          const deco = createShapeElement('ellipse', 850, -230, 940, 660);
          deco.fill = '#1E293B'; deco.stroke = 'transparent'; deco.strokeWidth = 0;
          deco.name = '背景装饰';
          els.push(deco);
          const logo = createShapeElement('text', 340, 120, 600, 80);
          logo.text = '星陨大陆'; logo.fontSize = 52; logo.fontWeight = '800';
          logo.textColor = '#F8FAFC'; logo.textAlign = 'center'; logo.name = '游戏 Logo';
          els.push(logo);
          const ver = createComponentElement('badge', 565, 216, 150, 28);
          ver.text = 'v1.0 · 公测版'; ver.fill = '#1E293B'; ver.stroke = '#334155'; ver.textColor = '#94A3B8';
          els.push(ver);
          const menuBtns = [
            { t: '开始新游戏', v: 'primary' }, { t: '继续冒险', v: 'outline' },
            { t: '设置', v: 'outline' }, { t: '退出游戏', v: 'ghost' }
          ];
          menuBtns.forEach((b, i) => {
            const btn = createComponentElement('button', 490, 286 + i * 68, 300, 50);
            btn.text = b.t; btn.variant = b.v;
            btn.fill = b.v === 'primary' ? '#2563EB' : '#0F172A';
            btn.stroke = '#3B82F6'; btn.textColor = b.v === 'primary' ? '#FFFFFF' : '#93C5FD';
            btn.radius = 10; btn.fontSize = 15;
            els.push(btn);
          });
          const copyright = createShapeElement('text', 240, 682, 800, 20);
          copyright.text = '© 2026 Stardust Studio · All Rights Reserved';
          copyright.fontSize = 12; copyright.textColor = '#475569'; copyright.textAlign = 'center';
          copyright.name = '版权信息';
          els.push(copyright);
          return els;
        }
      },
      {
        id: 'game-battle-hud', name: '战斗 HUD', desc: '血条 · 技能栏 · 小地图',
        canvasW: 1280, canvasH: 720, canvasBg: '#0B1220', ratio: '16:9',
        icon: `<svg viewBox="0 0 64 36" class="w-full h-full"><rect width="64" height="36" rx="4" fill="#0B1220"/><rect x="4" y="5" width="18" height="4" rx="2" fill="#EF4444"/><rect x="4" y="11" width="12" height="3" rx="1.5" fill="#3B82F6"/><rect x="50" y="4" width="10" height="10" rx="2" fill="none" stroke="#64748B" stroke-width="1.2"/><rect x="26" y="6" width="14" height="3" rx="1.5" fill="#DC2626"/><rect x="16" y="26" width="6" height="6" rx="1.5" fill="#1E293B" stroke="#F59E0B" stroke-width="1"/><rect x="25" y="26" width="6" height="6" rx="1.5" fill="#1E293B" stroke="#475569" stroke-width="1"/><rect x="34" y="26" width="6" height="6" rx="1.5" fill="#1E293B" stroke="#475569" stroke-width="1"/><rect x="43" y="26" width="6" height="6" rx="1.5" fill="#1E293B" stroke="#475569" stroke-width="1"/></svg>`,
        build() {
          const els = [];
          const hero = createComponentElement('avatar', 24, 20, 56, 56);
          hero.text = '勇'; els.push(hero);
          const hp = createComponentElement('hpbar', 92, 26, 264, 22);
          hp.text = 'HP 2450/3200'; hp.percent = 0.76; hp.name = '玩家血条';
          els.push(hp);
          const mp = createComponentElement('hpbar', 92, 54, 200, 16);
          mp.text = 'MP 180/240'; mp.percent = 0.75; mp.fill = '#3B82F6';
          mp.name = '玩家魔法条'; mp.fontSize = 10;
          els.push(mp);
          const boss = createComponentElement('hpbar', 400, 108, 480, 22);
          boss.text = '魔王 · 阿加雷斯'; boss.percent = 0.92; boss.fill = '#DC2626';
          boss.name = 'Boss 血条'; boss.radius = 4;
          els.push(boss);
          const minimap = createComponentElement('image', 1172, 20, 84, 84);
          minimap.text = '小地图'; minimap.name = '小地图';
          els.push(minimap);
          const coin = createComponentElement('badge', 1076, 20, 84, 26);
          coin.text = '💰 12,800'; coin.fill = '#1E293B'; coin.stroke = '#F59E0B';
          coin.textColor = '#FBBF24'; coin.name = '金币';
          els.push(coin);
          const skills = [
            { t: 'x1', hot: true }, { t: 'x2' }, { t: 'x3' }, { t: 'x4' }
          ];
          skills.forEach((s, i) => {
            const slot = createComponentElement('itemslot', 552 + i * 68, 636, 58, 58);
            slot.radius = 8;
            if (s.hot) { slot.stroke = '#F59E0B'; slot.strokeWidth = 2.5; }
            slot.name = `技能位 ${i + 1}`;
            els.push(slot);
          });
          const exp = createComponentElement('progressbar', 520, 702, 240, 12);
          exp.text = 'EXP 64%'; exp.percent = 0.64; exp.fill = '#10B981';
          exp.name = '经验条'; exp.fontSize = 9;
          els.push(exp);
          return els;
        }
      },
      {
        id: 'game-inventory', name: '背包界面', desc: '道具网格 · 装备栏 · 金币',
        canvasW: 1280, canvasH: 720, canvasBg: '#0F172A', ratio: '16:9',
        icon: `<svg viewBox="0 0 64 36" class="w-full h-full"><rect width="64" height="36" rx="4" fill="#0F172A"/><rect x="6" y="7" width="9" height="9" rx="2" fill="#1E293B" stroke="#475569" stroke-width="1"/><rect x="18" y="7" width="9" height="9" rx="2" fill="#1E293B" stroke="#475569" stroke-width="1"/><rect x="30" y="7" width="9" height="9" rx="2" fill="#1E293B" stroke="#475569" stroke-width="1"/><rect x="6" y="19" width="9" height="9" rx="2" fill="#1E293B" stroke="#475569" stroke-width="1"/><rect x="18" y="19" width="9" height="9" rx="2" fill="#1E293B" stroke="#F59E0B" stroke-width="1"/><rect x="48" y="7" width="10" height="9" rx="2" fill="#1E293B" stroke="#F59E0B" stroke-width="1"/></svg>`,
        build() {
          const els = [];
          const title = createShapeElement('text', 64, 36, 300, 44);
          title.text = '背 包'; title.fontSize = 28; title.fontWeight = '700';
          title.textColor = '#F8FAFC'; title.name = '标题';
          els.push(title);
          const coin = createComponentElement('badge', 64, 96, 150, 30);
          coin.text = '金币 12,800'; coin.fill = '#1E293B'; coin.stroke = '#F59E0B';
          coin.textColor = '#FBBF24'; coin.name = '金币';
          els.push(coin);
          const cap = createComponentElement('progressbar', 240, 100, 240, 22);
          cap.text = '容量 24/36'; cap.percent = 0.66; cap.fill = '#10B981';
          cap.stroke = '#1E293B'; cap.name = '背包容量'; cap.fontSize = 10;
          els.push(cap);
          // 道具网格 4×3
          for (let row = 0; row < 3; row++) {
            for (let col = 0; col < 4; col++) {
              const idx = row * 4 + col;
              const slot = createComponentElement('itemslot', 64 + col * 104, 156 + row * 104, 88, 88);
              slot.name = `道具位 ${idx + 1}`;
              if (idx === 5) { slot.stroke = '#F59E0B'; slot.strokeWidth = 2.5; slot.name = `道具位 ${idx + 1}（稀有）`; }
              els.push(slot);
            }
          }
          // 右侧装备栏（3 件，金框）
          const gear = ['武器', '护甲', '饰品'];
          gear.forEach((n, i) => {
            const slot = createComponentElement('itemslot', 1128, 156 + i * 104, 88, 88);
            slot.stroke = '#F59E0B'; slot.strokeWidth = 2.5;
            slot.name = `装备位 · ${n}`;
            els.push(slot);
          });
          const gearLabel = createShapeElement('text', 1128, 124, 200, 22);
          gearLabel.text = '装 备 栏'; gearLabel.fontSize = 13; gearLabel.fontWeight = '600';
          gearLabel.textColor = '#FBBF24'; gearLabel.name = '装备栏标题';
          els.push(gearLabel);
          const sortBtn = createComponentElement('button', 1076, 640, 140, 44);
          sortBtn.text = '整理背包'; sortBtn.variant = 'outline'; sortBtn.fill = '#0F172A';
          sortBtn.stroke = '#F59E0B'; sortBtn.textColor = '#FBBF24';
          els.push(sortBtn);
          const closeBtn = createComponentElement('button', 1000, 640, 60, 44);
          closeBtn.text = '✕'; closeBtn.variant = 'ghost'; closeBtn.fill = '#0F172A';
          closeBtn.textColor = '#94A3B8'; closeBtn.fontSize = 16;
          closeBtn.name = '关闭按钮';
          els.push(closeBtn);
          return els;
        }
      },
      {
        id: 'game-story-dialog', name: '剧情对话', desc: 'NPC 台词 · 选项分支',
        canvasW: 1280, canvasH: 720, canvasBg: '#0B1220', ratio: '16:9',
        icon: `<svg viewBox="0 0 64 36" class="w-full h-full"><rect width="64" height="36" rx="4" fill="#0B1220"/><circle cx="13" cy="22" r="7" fill="#DBEAFE"/><path d="M26 10 h26 a4 4 0 0 1 4 4 v9 a4 4 0 0 1 -4 4 h-4 l-3 4 -1-4 h-18 a4 4 0 0 1 -4 -4 v-9 a4 4 0 0 1 4-4z" fill="#334155"/><rect x="30" y="15" width="18" height="2.5" rx="1" fill="#CBD5E1"/><rect x="30" y="20" width="12" height="2.5" rx="1" fill="#94A3B8"/></svg>`,
        build() {
          const els = [];
          const npc = createComponentElement('avatar', 96, 404, 96, 96);
          npc.text = '旅'; npc.name = 'NPC 头像';
          els.push(npc);
          const nameTag = createComponentElement('badge', 96, 372, 120, 26);
          nameTag.text = '神秘旅人'; nameTag.fill = '#1E293B'; nameTag.stroke = '#475569';
          nameTag.textColor = '#E2E8F0'; nameTag.name = 'NPC 名牌';
          els.push(nameTag);
          const bubble = createComponentElement('chatbubble', 220, 380, 760, 130);
          bubble.variant = 'left'; bubble.name = 'NPC 台词';
          els.push(bubble);
          const opt1 = createComponentElement('button', 220, 540, 760, 46);
          opt1.text = '「一起去看看」'; opt1.variant = 'outline'; opt1.fill = '#0F172A';
          opt1.stroke = '#3B82F6'; opt1.textColor = '#93C5FD'; opt1.name = '选项 A';
          els.push(opt1);
          const opt2 = createComponentElement('button', 220, 598, 760, 46);
          opt2.text = '「先回村庄准备补给」'; opt2.variant = 'outline'; opt2.fill = '#0F172A';
          opt2.stroke = '#475569'; opt2.textColor = '#94A3B8'; opt2.name = '选项 B';
          els.push(opt2);
          const hint = createShapeElement('text', 856, 672, 124, 20);
          hint.text = '▼ 继续'; hint.fontSize = 12; hint.textColor = '#64748B';
          hint.textAlign = 'center'; hint.name = '继续提示';
          els.push(hint);
          return els;
        }
      },
      {
        id: 'game-settings', name: '设置界面', desc: '音量滑块 · 画质选项 · 开关',
        canvasW: 1280, canvasH: 720, canvasBg: '#0F172A', ratio: '16:9',
        icon: `<svg viewBox="0 0 64 36" class="w-full h-full"><rect width="64" height="36" rx="4" fill="#0F172A"/><line x1="10" y1="12" x2="54" y2="12" stroke="#CBD5E1" stroke-width="3" stroke-linecap="round"/><line x1="10" y1="12" x2="34" y2="12" stroke="#2563EB" stroke-width="3" stroke-linecap="round"/><circle cx="34" cy="12" r="4" fill="#fff" stroke="#2563EB" stroke-width="1.5"/><rect x="10" y="20" width="28" height="8" rx="4" fill="#10B981"/><rect x="10" y="22" width="14" height="4" rx="2" fill="#fff"/><line x1="10" y1="32" x2="54" y2="32" stroke="#334155" stroke-width="2.5" stroke-linecap="round"/></svg>`,
        build() {
          const els = [];
          const title = createShapeElement('text', 96, 44, 300, 44);
          title.text = '设 置'; title.fontSize = 28; title.fontWeight = '700';
          title.textColor = '#F8FAFC'; title.name = '标题';
          els.push(title);
          const rows = [
            { label: '音乐音量', value: 0.8, txt: '80' },
            { label: '音效音量', value: 0.55, txt: '55' }
          ];
          rows.forEach((r, i) => {
            const lab = createShapeElement('text', 96, 132 + i * 72, 200, 22);
            lab.text = r.label; lab.fontSize = 14; lab.textColor = '#94A3B8';
            lab.name = `${r.label}标签`;
            els.push(lab);
            const s = createComponentElement('slider', 96, 156 + i * 72, 380, 32);
            s.text = r.txt; s.percent = r.value; s.name = r.label;
            els.push(s);
          });
          const sw1 = createComponentElement('switch', 96, 308, 200, 32);
          sw1.text = '震动反馈'; sw1.checked = true; sw1.fill = '#10B981';
          sw1.textColor = '#E2E8F0'; sw1.name = '震动开关';
          els.push(sw1);
          const sw2 = createComponentElement('switch', 96, 352, 200, 32);
          sw2.text = '自动战斗'; sw2.checked = false; sw2.textColor = '#64748B';
          sw2.name = '自动战斗开关';
          els.push(sw2);
          const qLab = createShapeElement('text', 96, 416, 200, 22);
          qLab.text = '画面质量'; qLab.fontSize = 14; qLab.textColor = '#94A3B8';
          qLab.name = '画面质量标签';
          els.push(qLab);
          const radio = createComponentElement('radio', 96, 444, 400, 32);
          radio.text = '流畅, 均衡, 高清'; radio.checkedIndex = 2;
          radio.textColor = '#E2E8F0'; radio.name = '画面质量选项';
          els.push(radio);
          const lLab = createShapeElement('text', 96, 500, 200, 22);
          lLab.text = '游戏语言'; lLab.fontSize = 14; lLab.textColor = '#94A3B8';
          lLab.name = '语言标签';
          els.push(lLab);
          const sel = createComponentElement('select', 96, 526, 180, 38);
          sel.text = '简体中文'; sel.name = '语言选择';
          els.push(sel);
          const save = createComponentElement('button', 96, 606, 150, 46);
          save.text = '保存设置'; save.fill = '#2563EB'; save.radius = 10;
          els.push(save);
          const reset = createComponentElement('button', 262, 606, 150, 46);
          reset.text = '恢复默认'; reset.variant = 'outline'; reset.fill = '#0F172A';
          reset.stroke = '#475569'; reset.textColor = '#94A3B8'; reset.name = '恢复默认按钮';
          els.push(reset);
          return els;
        }
      },
      {
        id: 'game-settlement', name: '结算界面', desc: '战斗胜利 · 星级 · 战绩奖励',
        canvasW: 1280, canvasH: 720, canvasBg: '#0F172A', ratio: '16:9',
        icon: `<svg viewBox="0 0 64 36" class="w-full h-full"><rect width="64" height="36" rx="4" fill="#0F172A"/><polygon points="32,4 35,11 42,11 36.5,15.5 38.5,22 32,18 25.5,22 27.5,15.5 22,11 29,11" fill="#F59E0B"/><rect x="18" y="26" width="13" height="5" rx="2" fill="#2563EB"/><rect x="34" y="26" width="13" height="5" rx="2" fill="#334155"/></svg>`,
        build() {
          const els = [];
          const title = createShapeElement('text', 340, 96, 600, 70);
          title.text = '战 斗 胜 利'; title.fontSize = 46; title.fontWeight = '800';
          title.textColor = '#F59E0B'; title.textAlign = 'center'; title.name = '结算标题';
          els.push(title);
          const stars = [
            { x: 508, y: 208, dim: false }, { x: 602, y: 190, dim: false, big: true }, { x: 696, y: 208, dim: true }
          ];
          stars.forEach((s, i) => {
            const st = createShapeElement('star', s.x, s.y, s.big ? 76 : 64, s.big ? 76 : 64);
            st.fill = s.dim ? '#334155' : '#F59E0B';
            st.stroke = s.dim ? '#475569' : '#B45309'; st.strokeWidth = 2;
            st.name = `星级 ${i + 1}`;
            els.push(st);
          });
          const stats = ['击杀敌人 128', '造成伤害 45,200', '获得经验 +3,200'];
          stats.forEach((s, i) => {
            const li = createComponentElement('listitem', 390, 320 + i * 72, 500, 60);
            li.text = s; li.subtext = i === 0 ? '最高连击 12' : (i === 1 ? '暴击率 34%' : '升级还需 800');
            li.fill = '#1E293B'; li.stroke = '#334155'; li.textColor = '#E2E8F0';
            li.name = `战绩 ${i + 1}`;
            els.push(li);
          });
          const rewards = [
            { x: 450, t: 'x1500', n: '金币奖励' },
            { x: 522, t: 'x3', n: '经验药水' },
            { x: 594, t: 'x1', n: '稀有装备' }
          ];
          rewards.forEach(r => {
            const slot = createComponentElement('itemslot', r.x, 566, 64, 64);
            slot.name = r.n; slot.radius = 8;
            els.push(slot);
          });
          const again = createComponentElement('button', 712, 566, 176, 64);
          again.text = '再来一局'; again.fill = '#2563EB'; again.radius = 10; again.fontSize = 15;
          again.name = '再来一局按钮';
          els.push(again);
          const home = createComponentElement('button', 712, 640, 176, 40);
          home.text = '返回主菜单'; home.variant = 'outline'; home.fill = '#0F172A';
          home.stroke = '#475569'; home.textColor = '#94A3B8'; home.name = '返回主菜单按钮';
          els.push(home);
          return els;
        }
      },
      {
        id: 'game-login', name: '登录界面', desc: '账号密码 · 服务器选择',
        canvasW: 1280, canvasH: 720, canvasBg: '#0B1220', ratio: '16:9',
        icon: `<svg viewBox="0 0 64 36" class="w-full h-full"><rect width="64" height="36" rx="4" fill="#0B1220"/><rect x="18" y="5" width="28" height="26" rx="4" fill="#1E293B" stroke="#334155" stroke-width="1"/><circle cx="24" cy="12" r="3" fill="#64748B"/><rect x="29" y="10.5" width="13" height="3" rx="1.5" fill="#475569"/><circle cx="24" cy="19" r="3" fill="#64748B"/><rect x="29" y="17.5" width="13" height="3" rx="1.5" fill="#475569"/><rect x="20" y="24.5" width="24" height="4.5" rx="2" fill="#2563EB"/></svg>`,
        build() {
          const els = [];
          const deco = createShapeElement('ellipse', -260, 120, 700, 700);
          deco.fill = '#1E293B'; deco.stroke = 'transparent'; deco.strokeWidth = 0;
          deco.name = '背景装饰';
          els.push(deco);
          const logo = createShapeElement('text', 340, 130, 600, 60);
          logo.text = '星陨大陆'; logo.fontSize = 40; logo.fontWeight = '800';
          logo.textColor = '#F8FAFC'; logo.textAlign = 'center'; logo.name = '游戏 Logo';
          els.push(logo);
          const server = createComponentElement('badge', 555, 204, 170, 28);
          server.text = '🌐 电信三区 · 流星湖'; server.fill = '#1E293B'; server.stroke = '#334155';
          server.textColor = '#94A3B8'; server.name = '服务器';
          els.push(server);
          const panel = createShapeElement('rect', 440, 260, 400, 300);
          panel.fill = '#1E293B'; panel.stroke = '#334155'; panel.strokeWidth = 2;
          panel.radius = 16; panel.name = '登录卡片';
          els.push(panel);
          const acc = createComponentElement('input', 468, 288, 344, 44);
          acc.text = '请输入账号 / 手机号'; acc.fill = '#0F172A'; acc.stroke = '#334155';
          acc.textColor = '#64748B'; acc.radius = 10; acc.name = '账号输入框';
          els.push(acc);
          const pwd = createComponentElement('input', 468, 344, 344, 44);
          pwd.text = '请输入密码'; pwd.fill = '#0F172A'; pwd.stroke = '#334155';
          pwd.textColor = '#64748B'; pwd.radius = 10; pwd.name = '密码输入框';
          els.push(pwd);
          const remember = createComponentElement('switch', 468, 402, 160, 28);
          remember.text = '记住密码'; remember.checked = true; remember.fill = '#10B981';
          remember.textColor = '#94A3B8'; remember.name = '记住密码';
          els.push(remember);
          const forgot = createShapeElement('text', 680, 404, 132, 22);
          forgot.text = '忘记密码？'; forgot.fontSize = 12; forgot.textColor = '#60A5FA';
          forgot.textAlign = 'right'; forgot.name = '忘记密码';
          els.push(forgot);
          const loginBtn = createComponentElement('button', 468, 444, 344, 48);
          loginBtn.text = '进 入 游 戏'; loginBtn.fill = '#2563EB'; loginBtn.radius = 10;
          loginBtn.fontSize = 16; loginBtn.name = '登录按钮';
          els.push(loginBtn);
          const reg = createShapeElement('text', 468, 508, 344, 22);
          reg.text = '没有账号？立即注册'; reg.fontSize = 12; reg.textColor = '#64748B';
          reg.textAlign = 'center'; reg.name = '注册引导';
          els.push(reg);
          return els;
        }
      },
      {
        id: 'game-shop', name: '商店界面', desc: '商品卡片 · 货币栏 · 底部导航',
        canvasW: 1280, canvasH: 720, canvasBg: '#0F172A', ratio: '16:9',
        icon: `<svg viewBox="0 0 64 36" class="w-full h-full"><rect width="64" height="36" rx="4" fill="#0F172A"/><rect x="8" y="4" width="20" height="8" rx="2" fill="#334155"/><rect x="40" y="4" width="16" height="8" rx="2" fill="#F59E0B" opacity="0.3"/><rect x="8" y="16" width="14" height="12" rx="2" fill="#1E293B" stroke="#334155" stroke-width="1"/><rect x="25" y="16" width="14" height="12" rx="2" fill="#1E293B" stroke="#334155" stroke-width="1"/><rect x="42" y="16" width="14" height="12" rx="2" fill="#1E293B" stroke="#334155" stroke-width="1"/><rect x="10" y="27" width="10" height="3" rx="1.5" fill="#2563EB"/></svg>`,
        build() {
          const els = [];
          const title = createShapeElement('text', 64, 36, 300, 44);
          title.text = '神秘商店'; title.fontSize = 28; title.fontWeight = '700';
          title.textColor = '#F8FAFC'; title.name = '标题';
          els.push(title);
          const gem = createComponentElement('badge', 64, 94, 140, 30);
          gem.text = '💎 1,280'; gem.fill = '#1E293B'; gem.stroke = '#818CF8';
          gem.textColor = '#A5B4FC'; gem.name = '钻石';
          els.push(gem);
          const gold = createComponentElement('badge', 216, 94, 140, 30);
          gold.text = '💰 45,600'; gold.fill = '#1E293B'; gold.stroke = '#F59E0B';
          gold.textColor = '#FBBF24'; gold.name = '金币';
          els.push(gold);
          const refresh = createShapeElement('text', 1020, 98, 196, 22);
          refresh.text = '🔄 每日 05:00 刷新'; refresh.fontSize = 12; refresh.textColor = '#64748B';
          refresh.textAlign = 'right'; refresh.name = '刷新提示';
          els.push(refresh);
          // 商品卡 3×2
          const goods = [
            { n: '传说武器箱', p: '💰 9,800', tag: '热卖' },
            { n: '高级经验药水', p: '💰 1,200', tag: '' },
            { n: '稀有召唤券', p: '💎 240', tag: '新品' },
            { n: '传说护甲箱', p: '💰 8,800', tag: '' },
            { n: '体力药剂', p: '💰 600', tag: '' },
            { n: '限定皮肤', p: '💎 960', tag: '限时' }
          ];
          for (let i = 0; i < 6; i++) {
            const col = i % 3, row = Math.floor(i / 3);
            const gx = 64 + col * 390, gy = 152 + row * 232;
            const card = createComponentElement('card', gx, gy, 360, 208);
            card.title = goods[i].n; card.subtext = goods[i].p;
            card.fill = '#1E293B'; card.stroke = '#334155'; card.radius = 14;
            card.titleColor = '#F1F5F9'; card.subtextColor = '#94A3B8';
            card.name = `商品卡 ${i + 1} · ${goods[i].n}`;
            els.push(card);
            const slot = createComponentElement('itemslot', gx + 18, gy + 18, 64, 64);
            slot.radius = 8; slot.name = `商品图 ${i + 1}`;
            els.push(slot);
            if (goods[i].tag) {
              const tag = createComponentElement('badge', gx + 260, gy + 18, 76, 24);
              tag.text = goods[i].tag; tag.fill = '#7C2D12'; tag.stroke = '#EA580C';
              tag.textColor = '#FDBA74'; tag.name = `商品标签 ${i + 1}`;
              els.push(tag);
            }
            const buy = createComponentElement('button', gx + 200, gy + 150, 140, 40);
            buy.text = goods[i].p; buy.fill = '#2563EB'; buy.radius = 8;
            buy.fontSize = 12; buy.name = `购买按钮 ${i + 1}`;
            els.push(buy);
          }
          const tab = createComponentElement('tabbar', 430, 648, 420, 64);
          tab.text = '商店, 背包, 任务, 主城, 我的'; tab.name = '底部导航';
          els.push(tab);
          return els;
        }
      },
      {
        id: 'game-gacha', name: '抽卡界面', desc: '召唤卡池 · 单抽/十连 · 保底',
        canvasW: 1280, canvasH: 720, canvasBg: '#0B1220', ratio: '16:9',
        icon: `<svg viewBox="0 0 64 36" class="w-full h-full"><rect width="64" height="36" rx="4" fill="#0B1220"/><polygon points="32,4 35.5,12 44,12 37,17 40,25 32,20 24,25 27,17 20,12 28.5,12" fill="#F59E0B"/><rect x="14" y="28" width="16" height="4" rx="2" fill="#334155"/><rect x="34" y="28" width="16" height="4" rx="2" fill="#2563EB"/></svg>`,
        build() {
          const els = [];
          const pool = createShapeElement('text', 340, 56, 600, 50);
          pool.text = '✦ 星愿召唤 · 限定卡池 ✦'; pool.fontSize = 32; pool.fontWeight = '700';
          pool.textColor = '#FBBF24'; pool.textAlign = 'center'; pool.name = '卡池标题';
          els.push(pool);
          const banner = createComponentElement('image', 440, 130, 400, 240);
          banner.text = 'UP 角色 · 星辉法师'; banner.name = '卡池立绘';
          banner.fill = '#1E293B'; banner.stroke = '#475569';
          els.push(banner);
          const rate = createComponentElement('badge', 470, 388, 120, 26);
          rate.text = 'UP 概率 2%'; rate.fill = '#1E293B'; rate.stroke = '#F59E0B';
          rate.textColor = '#FBBF24'; rate.name = '概率标识';
          els.push(rate);
          const ticket = createComponentElement('itemslot', 660, 376, 64, 48);
          ticket.text = 'x12'; ticket.radius = 8; ticket.name = '召唤券';
          els.push(ticket);
          const ticketLab = createShapeElement('text', 648, 428, 88, 20);
          ticketLab.text = '星愿召唤券'; ticketLab.fontSize = 10; ticketLab.textColor = '#94A3B8';
          ticketLab.textAlign = 'center'; ticketLab.name = '召唤券标签';
          els.push(ticketLab);
          const pity = createComponentElement('progressbar', 480, 452, 320, 16);
          pity.text = '保底进度 45/80'; pity.percent = 0.56; pity.fill = '#8B5CF6';
          pity.fontSize = 10; pity.name = '保底进度';
          els.push(pity);
          const one = createComponentElement('button', 440, 500, 180, 56);
          one.text = '召唤 x1'; one.variant = 'outline'; one.fill = '#0F172A';
          one.stroke = '#F59E0B'; one.textColor = '#FBBF24'; one.radius = 12;
          one.fontSize = 15; one.name = '单抽按钮';
          els.push(one);
          const ten = createComponentElement('button', 660, 500, 180, 56);
          ten.text = '召唤 x10'; ten.fill = '#F59E0B'; ten.radius = 12;
          ten.fontSize = 15; ten.textColor = '#0F172A'; ten.name = '十连按钮';
          els.push(ten);
          const detail = createShapeElement('text', 520, 580, 240, 20);
          detail.text = '查看详情 / 神话榜'; detail.fontSize = 12; detail.textColor = '#64748B';
          detail.textAlign = 'center'; detail.name = '详情入口';
          els.push(detail);
          return els;
        }
      },
      {
        id: 'game-quests', name: '任务面板', desc: '任务列表 · 进度 · 一键领取',
        canvasW: 1280, canvasH: 720, canvasBg: '#0F172A', ratio: '16:9',
        icon: `<svg viewBox="0 0 64 36" class="w-full h-full"><rect width="64" height="36" rx="4" fill="#0F172A"/><rect x="6" y="6" width="10" height="4" rx="2" fill="#F59E0B"/><rect x="6" y="13" width="14" height="2.5" rx="1" fill="#475569"/><rect x="6" y="18" width="12" height="2.5" rx="1" fill="#475569"/><rect x="6" y="23" width="14" height="2.5" rx="1" fill="#475569"/><rect x="46" y="6" width="12" height="22" rx="2" fill="#2563EB" opacity="0.85"/></svg>`,
        build() {
          const els = [];
          const title = createShapeElement('text', 64, 36, 300, 44);
          title.text = '任 务'; title.fontSize = 28; title.fontWeight = '700';
          title.textColor = '#F8FAFC'; title.name = '标题';
          els.push(title);
          const tab = createComponentElement('tabs', 64, 92, 420, 40);
          tab.text = '每日, 每周, 成就'; tab.fill = '#1E293B'; tab.stroke = '#334155';
          tab.name = '任务分类';
          els.push(tab);
          const quests = [
            { n: '击败 20 只魔物', p: 0.8, r: '金币 x500', done: false },
            { n: '完成 3 次地下城', p: 1, r: '钻石 x50', done: true },
            { n: '与好友组队 1 次', p: 0, r: '体力药 x2', done: false },
            { n: '强化装备 5 次', p: 0.6, r: '经验 x1200', done: false },
            { n: '参与竞技场 2 场', p: 1, r: '召唤券 x1', done: true }
          ];
          quests.forEach((q, i) => {
            const qy = 156 + i * 92;
            const li = createComponentElement('listitem', 64, qy, 560, 76);
            li.text = q.n; li.subtext = q.done ? '已完成，可领取' : `进度 ${Math.round(q.p * 100)}%`;
            li.fill = '#1E293B'; li.stroke = '#334155'; li.textColor = '#E2E8F0';
            li.name = `任务 ${i + 1} · ${q.n}`;
            els.push(li);
            const pg = createComponentElement('progressbar', 200, qy + 46, 260, 12);
            pg.text = ''; pg.percent = q.p; pg.fill = q.done ? '#10B981' : '#3B82F6';
            pg.name = `任务 ${i + 1} 进度`;
            els.push(pg);
            const claim = createComponentElement('button', 480, qy + 18, 120, 40);
            claim.text = q.done ? '领取' : '前往'; claim.radius = 8;
            if (q.done) { claim.fill = '#10B981'; claim.fontSize = 13; }
            else { claim.fill = '#0F172A'; claim.variant = 'outline'; claim.stroke = '#475569'; claim.textColor = '#94A3B8'; }
            claim.name = `任务 ${i + 1} 按钮`;
            els.push(claim);
            const reward = createComponentElement('badge', 200, qy + 12, 140, 24);
            reward.text = `🎁 ${q.r}`; reward.fill = '#0F172A'; reward.stroke = '#334155';
            reward.textColor = '#94A3B8'; reward.name = `任务 ${i + 1} 奖励`;
            els.push(reward);
          });
          const claimAll = createComponentElement('button', 900, 92, 200, 44);
          claimAll.text = '一键领取全部'; claimAll.fill = '#F59E0B'; claimAll.radius = 10;
          claimAll.textColor = '#0F172A'; claimAll.name = '一键领取';
          els.push(claimAll);
          // 右侧活跃度
          const actPanel = createShapeElement('rect', 860, 160, 356, 480);
          actPanel.fill = '#1E293B'; actPanel.stroke = '#334155'; actPanel.strokeWidth = 2;
          actPanel.radius = 14; actPanel.name = '活跃度面板';
          els.push(actPanel);
          const actTitle = createShapeElement('text', 884, 184, 300, 30);
          actTitle.text = '每日活跃度'; actTitle.fontSize = 16; actTitle.fontWeight = '600';
          actTitle.textColor = '#F8FAFC'; actTitle.name = '活跃度标题';
          els.push(actTitle);
          const actBar = createComponentElement('progressbar', 884, 232, 308, 18);
          actBar.text = '80 / 150'; actBar.percent = 0.53; actBar.fill = '#8B5CF6';
          actBar.fontSize = 10; actBar.name = '活跃度进度';
          els.push(actBar);
          const actRewards = [60, 100, 150];
          actRewards.forEach((pt, i) => {
            const slot = createComponentElement('itemslot', 884 + i * 108, 280, 80, 80);
            slot.radius = 8; slot.name = `活跃宝箱 ${pt}`;
            els.push(slot);
            const lab = createShapeElement('text', 884 + i * 108, 368, 80, 20);
            lab.text = `${pt} 活跃`; lab.fontSize = 10; lab.textColor = '#94A3B8';
            lab.textAlign = 'center'; lab.name = `活跃宝箱标签 ${pt}`;
            els.push(lab);
          });
          const week = createComponentElement('hpbar', 884, 412, 308, 20);
          week.text = '本周战绩 · S 级评价'; week.percent = 0.88; week.fill = '#10B981';
          week.name = '本周评价';
          els.push(week);
          const ach = createComponentElement('badge', 884, 452, 180, 26);
          ach.text = '🏅 成就 32/128'; ach.fill = '#0F172A'; ach.stroke = '#475569';
          ach.textColor = '#94A3B8'; ach.name = '成就统计';
          els.push(ach);
          return els;
        }
      }
    ];

