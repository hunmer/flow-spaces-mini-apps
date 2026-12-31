import { useEffect, useState } from 'react';

const VERTEX_SHADER = `
attribute vec2 a_position;
void main() {
  gl_Position = vec4(a_position, 0.0, 1.0);
}
`;

const FRAGMENT_SHADER = `
precision highp float;

uniform vec2 u_resolution;
uniform float u_time;
uniform float u_dotScale;
uniform float u_dispersion;
uniform float u_bevel;
uniform float u_intensity;
uniform vec2 u_pointer;

const float TAU = 6.28318530718;
const float INV_SQRT2 = 0.70710678118;

void main() {
  vec2 uv = gl_FragCoord.xy / u_resolution.xy;
  vec2 p = (uv - 0.5) * 2.0;

  // 按短边统一坐标尺度，保证任意宽高比下网点保持圆形。
  vec2 boxHalf = u_resolution / min(u_resolution.x, u_resolution.y);
  p *= boxHalf;
  float cornerRadius = 0.07;
  vec2 q = abs(p) - boxHalf + cornerRadius;
  float d = min(max(q.x, q.y), 0.0) + length(max(q, 0.0)) - cornerRadius;

  float px = 2.0 / min(u_resolution.x, u_resolution.y);
  // Smooth C-infinity continuous-curvature outward bevel normal
  vec2 gradD = normalize(sign(p) * pow(abs(p) + 0.0001, vec2(3.0)));

  float edgeDist = max(-d, 0.0);
  float vignette = smoothstep(0.0, 0.095, edgeDist);
  float bevelZone = 1.0 - smoothstep(0.0, 0.30, edgeDist);
  float bevelPull = pow(bevelZone, 2.1) * 0.42 * u_bevel;

  // Seamless 5.00-second cycle: 3x horizontal sweep + 1x orbital tilt & refraction
  float tau = TAU * fract(u_time / 5.0);
  float orbitAngle = tau + 0.73;

  vec2 pSample = p - u_pointer * 0.14;
  vec2 pRefract = pSample + gradD * bevelPull;

  float kx = 1.95;
  float ky = 0.42 + 1.62 * cos(orbitAngle);

  vec2 orbitPos = vec2(cos(orbitAngle - 0.35), sin(orbitAngle + 0.45)) * 0.55;
  float distOrbit = length(pRefract - orbitPos);
  float liquidWarp = 0.28 * sin(pRefract.x * 2.1 - pRefract.y * 1.6 + tau)
                   + 0.22 * exp(-distOrbit * distOrbit * 2.2);

  float basePhi = kx * pRefract.x + ky * pRefract.y + liquidWarp - 3.0 * tau + 0.72;

  // Optical prism chromatic dispersion magnified along the curved glass rim
  float disp = (0.055 + 0.46 * pow(bevelZone, 1.5)) * u_dispersion;
  float radialDisp = dot(gradD, vec2(0.35, 0.65)) * 0.16 * bevelZone * u_dispersion;

  float phiR = basePhi + disp + radialDisp;
  float phiG = basePhi;
  float phiB = basePhi - disp - radialDisp;

  vec3 wave = 0.5 + 0.5 * cos(vec3(phiR, phiG, phiB));
  vec3 lum = pow(wave, vec3(2.35));
  vec3 spec = pow(wave, vec3(7.5)) * 0.20;
  vec3 energy = clamp((lum * 0.86 + spec) * u_intensity, 0.0, 1.15);

  // 45-degree rotated RGB phosphor halftone lattice
  vec2 g = vec2(
    (p.x - p.y) * INV_SQRT2,
    (p.x + p.y) * INV_SQRT2
  ) * u_dotScale;

  vec2 cell = fract(g) - 0.5;
  float aa = max(px * u_dotScale * 1.15, 0.045);

  float dR = length(cell - vec2(-0.105, -0.035));
  float dG = length(cell - vec2( 0.000,  0.055));
  float dB = length(cell - vec2( 0.105, -0.035));

  vec3 radii = mix(vec3(0.22), vec3(0.41), clamp(energy, 0.0, 1.0));
  vec3 dots = vec3(
    1.0 - smoothstep(radii.r - aa, radii.r + aa, dR),
    1.0 - smoothstep(radii.g - aa, radii.g + aa, dG),
    1.0 - smoothstep(radii.b - aa, radii.b + aa, dB)
  );

  vec3 interDotGlow = energy * 0.16;
  vec3 glassFloor = vec3(0.014, 0.015, 0.018) * smoothstep(0.0, 0.22, edgeDist);
  vec3 color = (dots * energy * 0.94 + interDotGlow + glassFloor) * vignette;

  color *= vec3(0.97, 0.98, 1.02);
  color = clamp(color, 0.0, 1.0);

  gl_FragColor = vec4(color, 1.0);
}
`;

const LONG_EDGE = 448;

// 同比例占位共用一次绘制，不同尺寸复用同一个 WebGL 上下文。
function animateTiles(grid) {
  if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return;
  const surface = document.createElement('canvas');
  surface.width = surface.height = LONG_EDGE;
  const gl = surface.getContext('webgl');
  if (!gl) return;

  const program = gl.createProgram();
  if (!program) return;
  for (const [type, source] of [[gl.VERTEX_SHADER, VERTEX_SHADER], [gl.FRAGMENT_SHADER, FRAGMENT_SHADER]]) {
    const shader = gl.createShader(type);
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    gl.attachShader(program, shader);
    gl.deleteShader(shader);
  }
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
    gl.deleteProgram(program);
    return;
  }

  gl.useProgram(program);
  const buffer = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
  const position = gl.getAttribLocation(program, 'a_position');
  gl.enableVertexAttribArray(position);
  gl.vertexAttribPointer(position, 2, gl.FLOAT, false, 0, 0);
  const uniform = (name) => gl.getUniformLocation(program, name);
  const resolution = uniform('u_resolution');
  gl.uniform1f(uniform('u_dotScale'), 40);
  for (const name of ['u_dispersion', 'u_bevel', 'u_intensity']) gl.uniform1f(uniform(name), 1);
  const time = uniform('u_time');
  let frame;
  let last = -Infinity;
  function draw(now) {
    if (now - last >= 1000 / 30) {
      gl.uniform1f(time, now / 1000);
      const groups = new Map();
      for (const tile of grid.querySelectorAll('canvas[data-generating]')) {
        const key = tile.width + 'x' + tile.height;
        if (!groups.has(key)) groups.set(key, []);
        groups.get(key).push(tile);
      }
      for (const tiles of groups.values()) {
        const { width, height } = tiles[0];
        gl.viewport(0, 0, width, height);
        gl.uniform2f(resolution, width, height);
        gl.drawArrays(gl.TRIANGLES, 0, 3);
        for (const tile of tiles) {
          tile.getContext('2d')?.drawImage(surface, 0, surface.height - height, width, height, 0, 0, width, height);
        }
      }
      last = now;
    }
    frame = requestAnimationFrame(draw);
  }
  draw(performance.now());
  return () => {
    cancelAnimationFrame(frame);
    gl.deleteBuffer(buffer);
    gl.deleteProgram(program);
    gl.getExtension('WEBGL_lose_context')?.loseContext();
  };
}

function TileCanvas({ ratio }) {
  const [w, h] = ratio.split(':').map(Number);
  const scale = LONG_EDGE / Math.max(w, h);
  return (
    <canvas data-generating="" width={Math.round(w * scale)} height={Math.round(h * scale)} aria-hidden="true"
      style={{ position: 'absolute', inset: 0, width: '100%', height: '100%' }} />
  );
}

function FailedTile({ task, retryTask, dismissTask }) {
  const canRetry = task.unsaved || task.formData;
  const canQuery = !window.AgentSpaces.shared && task.provider === 'imgapi' && !task.unsaved;
  const [manualId, setManualId] = useState(task.lastQueryId || '');
  const [confirming, setConfirming] = useState(task.missing && !task.unsaved);
  useEffect(() => {
    if (task.missing && !task.unsaved) setConfirming(true);
  }, [task.missing, task.unsaved]);
  const queryId = task.remoteId || manualId.trim();
  const label = task.unsaved ? '保存失败' : task.missing ? '任务不存在' : task.queried ? task.error : '生成失败';
  return (
    <div style={styles.failure} title={task.error}>
      <span style={{ fontSize: 12, opacity: 0.85, overflowWrap: 'anywhere' }}>{label}</span>
      {confirming && canRetry ? (
        <>
          <strong>是否重新生成？可能再次计费</strong>
          <div>
            <button type="button" style={styles.retry} onClick={() => setConfirming(false)}>取消</button>
            <button type="button" style={styles.retry} onClick={() => retryTask(task)}>确认重新生成</button>
          </div>
        </>
      ) : (
        <>
          {canQuery && !task.remoteId && <input aria-label="ImgAPI 任务 ID" placeholder="请填入原 ImgAPI 任务 ID"
            value={manualId} onChange={e => setManualId(e.target.value)} style={{ width: '90%', padding: 4 }} />}
          <div>
            {canQuery && <button type="button" disabled={!queryId} style={styles.retry}
              onClick={() => retryTask(task, queryId)}>重新查询</button>}
            <button type="button" disabled={!canRetry} style={styles.retry}
              onClick={() => canQuery ? setConfirming(true) : retryTask(task)}>
              {!canRetry ? '请重新提交' : task.unsaved ? '重试保存' : canQuery ? '重新生成' : '点击重试'}
            </button>
          </div>
        </>
      )}
      <button type="button" aria-label="移除失败任务" onClick={() => dismissTask(task.id)} style={styles.close}>×</button>
    </div>
  );
}

const styles = {
  failure: {
    position: 'absolute', inset: 0, background: 'rgba(220, 38, 38, 0.06)',
    display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'safe center',
    overflowY: 'auto', textAlign: 'center', gap: 5, padding: '10px 18px', fontSize: 13,
    border: '1px solid rgba(220, 38, 38, 0.2)', borderRadius: 8,
  },
  retry: {
    margin: 3, padding: '4px 8px', cursor: 'pointer', fontSize: 13,
    border: '1px solid #8886', borderRadius: 6, color: 'inherit',
  },
  close: {
    position: 'absolute', top: 2, right: 2, width: 28, height: 28, fontSize: 18,
    cursor: 'pointer', background: 'transparent', border: 0, color: 'inherit',
  },
};

export function useTileAnimation(grid, running) {
  useEffect(() => {
    if (running && grid.current) return animateTiles(grid.current);
  }, [grid, running]);
}

export default function GenerationPlaceholder({ task, Skeleton, retryTask, dismissTask }) {
  if (['queued', 'querying', 'saving'].includes(task.status)) {
    return <div role="status" style={{ position: 'absolute', inset: 0, display: 'grid', placeItems: 'center', background: '#8881', fontSize: 13 }}>{task.progress}</div>;
  }
  if (task.status === 'failed') {
    return <FailedTile task={task} retryTask={retryTask} dismissTask={dismissTask} />;
  }
  return (
    <div role="status" aria-label="图片生成中" style={{ position: 'absolute', inset: 0 }}>
      <Skeleton style={{ width: '100%', height: '100%' }} />
      <TileCanvas ratio={task.ratio} />
    </div>
  );
}
