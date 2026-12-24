// 《分镜生成视频》5.1 角色设定图，增加背面一列。
const sheet = `Character reference sheet, vertical 9:16, clean grid with two rows and three columns on pure light gray background, professional studio lighting, soft key light from the front-left with gentle fill light, clear facial modeling and natural shadows, high detail photorealistic style.

Both rows from left to right: front view, right-facing side profile, back view.
Top row: close-up portraits, head and shoulders only. Front face looking straight at camera, side profile looking to the right, rear showing the back of the head and hair.
Bottom row: full body from neck to feet, standing naturally, arms relaxed at sides, head completely removed (clean white oval head cutout) in all three views.

{角色描述}

Extremely realistic skin texture on the face: visible pores, fine wrinkles, natural skin imperfections, subtle age spots if appropriate, no smooth skin, no airbrushing, no beauty filter, no plastic-looking skin. Face must be well-lit with clear volume and soft natural shadows that reveal skin texture. Consistent character design, same clothing, same body proportions, same lighting and color grading across all six panels. No text, no watermark, no extra objects.`;

export const characterSheetInstruction = `请根据我提供的剧本、图片、视频或人物描述，为指定人物生成人物三视图的绘图提示词。未指定时提取主要出镜人物，合并同一人的不同称呼。若尚无素材，请先向我索取。
每人一个对象，即使只有一人也输出 JSON 数组。把 title 改为角色名，用英文替换 {角色描述}，写明年龄段、身份、体型、五官气质、发型、服装款式与颜色、鞋履及配饰。每条 prompt 都要完整保留其余模板，不能省略或引用其他条目。
保持 ratio、resolution、n 不变。仅输出合法 JSON，字符串内换行和引号须转义，不要代码围栏或解释。
${JSON.stringify([{ title: '角色名', prompt: sheet, ratio: '9:16', resolution: '1k', n: 1 }], null, 2)}`;
