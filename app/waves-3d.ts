// Scratch, for the mockup only: the sea in 3D. The same picture runs in the app and, on its own, on the whiteboard.
export const N = 14;
const VERT = `#version 300 es
precision highp float;
layout(location=0) in vec3 a_p;              // metres east and south of the middle; metres to the next point
uniform mat4 u_m; uniform vec4 u_w[${N}]; uniform vec2 u_v[${N}]; uniform float u_t, u_ex, u_R; uniform sampler2D u_shore;
out vec2 v_p; out float v_z, v_fade; out vec3 v_at;
void main(){
  vec4 s=textureLod(u_shore,a_p.xy/(2.0*u_R)+0.5,0.0);
  float near=smoothstep(0.0,0.5,(s.b-0.5)*2.0), z=0.0, amp=0.0; vec2 off=vec2(0.0);
  for(int i=0;i<${N};i++){ vec4 w=u_w[i]; float len=6.2832/length(w.xy), ok=smoothstep(2.5,5.0,len/a_p.z), a=w.z*u_ex*ok; float f=dot(w.xy,a_p.xy)-w.w*u_t+u_v[i].x; z+=a*cos(f); off-=normalize(w.xy)*a*sin(f)*0.8; amp+=a; }
  float lift=mix(0.12,1.0,near); z=(z+amp*0.5)*lift+0.6; off*=lift;
  v_p=a_p.xy; v_z=z; v_at=vec3(a_p.xy+off,z); v_fade=1.0-smoothstep(0.72,0.97,length(a_p.xy)/u_R);
  gl_Position=u_m*vec4(v_at,1.0);
}`;
const FRAG = `#version 300 es
precision highp float;
in vec2 v_p; in float v_z, v_fade; in vec3 v_at; out vec4 o;
uniform vec4 u_w[${N}]; uniform vec2 u_v[${N}]; uniform float u_t, u_ex, u_R, u_hs, u_wind, u_flat, u_seen, u_big; uniform vec3 u_col, u_light, u_eye, u_haze; uniform vec2 u_view, u_dir; uniform sampler2D u_shore, u_vis;
float h2(vec2 p){ p=fract(p*vec2(123.34,456.21)); p+=dot(p,p+45.32); return fract(p.x*p.y); }
float ns(vec2 p){ vec2 i=floor(p),f=fract(p); f=f*f*(3.0-2.0*f); return mix(mix(h2(i),h2(i+vec2(1,0)),f.x),mix(h2(i+vec2(0,1)),h2(i+vec2(1,1)),f.x),f.y); }
void main(){
  vec4 s=texture(u_shore,v_p/(2.0*u_R)+0.5); float a=smoothstep(0.4,0.6,s.r)*v_fade; if(u_seen>0.5) a*=texture(u_vis,gl_FragCoord.xy/u_view).r;
  if(a<0.004) discard; if(u_flat>1.5){ o=vec4(0,0,0,a); return; } if(u_flat>0.5){ o=vec4(a); return; }
  float shore=clamp((s.b-0.5)*2.0,0.0,1.0), edge=clamp((s.g-0.5)*2.0,0.0,1.0), lift=mix(0.12,1.0,smoothstep(0.0,0.5,shore));
  float px=max(length(dFdx(v_p)),length(dFdy(v_p))); vec2 g=vec2(0.0); float z=0.0, tot=0.0;
  for(int i=0;i<${N};i++){ vec4 w=u_w[i]; float k=length(w.xy), ok=1.0-smoothstep(0.18,0.5,k*px/6.2832), f=dot(w.xy,v_p)-w.w*u_t+u_v[i].x; g-=w.xy*w.z*u_ex*sin(f)*ok; z+=w.z*cos(f)*ok; tot+=w.z*w.z; }
  // Chop too small to lift the surface: it only breaks up the light.
  vec2 sd=vec2(-u_dir.y,u_dir.x), rp=vec2(dot(v_p,u_dir),dot(v_p,sd))/u_big; float big=0.06+0.16*u_wind;
  for(int i=0;i<4;i++){ float L=22.0/pow(2.1,float(i)), ok=1.0-smoothstep(0.1,0.34,px/u_big/L); if(ok<=0.0) break; vec2 y=mat2(0.96,0.28,-0.28,0.96)*(rp*vec2(1.0,0.45)-vec2(u_t*(1.5+0.5*L/5.0),0.0))/L*2.0+float(i)*17.3; float d=0.35, n0=ns(y); g+=(u_dir*(ns(y+vec2(d,0.0))-n0)+sd*0.5*(ns(y+vec2(0.0,d))-n0))/d*big*ok; }
  g*=lift; vec3 n=normalize(vec3(-g,1.0)), e=normalize(u_eye-v_at); float hi=z/(1.75*sqrt(tot*0.5)+1e-4), up=clamp(0.5+0.5*hi,0.0,1.0), slope=length(g), face=dot(g,-u_dir);
  // The water: dark in the troughs, the layer's own colour on the slopes, light showing through the thin tops.
  vec3 deep=u_col*vec3(0.34,0.36,0.46), c=mix(deep,u_col,smoothstep(0.05,0.8,up));
  float lit=dot(n,u_light), fres=pow(1.0-max(dot(n,e),0.0),4.0);
  c*=clamp(0.35+0.95*lit,0.25,1.5); c+=mix(u_col,vec3(0.75,0.95,1.0),0.45)*0.42*smoothstep(0.62,1.0,up)*clamp(0.35+face*3.0,0.0,1.0);
  c=mix(c,mix(u_col,vec3(0.84,0.91,0.98),0.7),clamp(fres,0.0,1.0)*0.5*max(0.0,n.z));
  vec3 half_=normalize(u_light+e); c+=vec3(1.0,0.97,0.9)*pow(max(dot(n,half_),0.0),220.0)*0.7;
  // White caps where the wind breaks the crests, their foam trailing down the back; surf where the bottom does.
  vec2 q=v_p/u_big, al=vec2(dot(q,u_dir),dot(q,vec2(-u_dir.y,u_dir.x)))-vec2(u_t*1.2,0.0); float broad=ns(al*vec2(0.012,0.007)+7.0), grain=ns(al*vec2(0.10,0.05))*0.5+ns(al*vec2(0.32,0.2))*0.3+ns(al*0.9)*0.2;
  float want=u_wind*smoothstep(0.42,0.78,broad), top=smoothstep(0.74,0.96,up);
  float caps=smoothstep(0.62-0.22*want,0.74-0.2*want,grain*top+0.12*top)*want, trail=smoothstep(0.63,0.78,grain)*smoothstep(0.35,0.8,up)*want*0.35;
  float surf=(1.0-smoothstep(0.3,0.9,shore))*smoothstep(0.6,0.78,up*0.72+grain*0.4), wash=(1.0-smoothstep(0.02,0.45,edge))*smoothstep(0.32,0.6,grain+0.2*up);
  float foam=clamp(max(caps,trail)+surf*0.95+wash*0.85,0.0,1.0)*(1.0-smoothstep(4.0,20.0,px/u_big)*0.5);
  c=mix(c,vec3(0.94,0.97,1.0)*clamp(0.55+0.5*lit,0.5,1.0),foam);
  float far=smoothstep(0.35,1.0,length(v_p)/u_R); c=mix(c,u_haze,far*0.35);
  o=vec4(clamp(c,0.0,1.0)*a,a);
}`;
export interface Train { h: number; t: number; d: number }
export interface Sea { trains: Train[]; hs: number; wind: number; dir: number; color: [number, number, number] }
export interface View { m: ArrayLike<number>; eye: [number, number, number]; big: number; larger: number; flat?: number; vis?: WebGLTexture | null; w: number; h: number; t: number; light: [number, number, number]; haze: [number, number, number] }
const G = 9.81, SPREAD = [0, -13, 11, -25, 27, 6, -6], LONG = [1, 0.86, 1.13, 0.75, 0.9, 1.05, 0.66], PART = [1, 0.8, 0.72, 0.5, 0.45, 0.6, 0.4];
/** The waves that make a sea of this height, period and direction: a few near each train's own, so no two crests are alike. `loop` seconds later it starts again. */
export function parts(sea: Sea, big: number, loop = 0): { w: Float32Array; v: Float32Array } {
  const w = new Float32Array(N * 4), v = new Float32Array(N * 2), tr = sea.trains.slice(0, 2), each = tr.length > 1 ? 7 : N;
  for (let i = 0; i < N; i++) { w[i * 4] = 1e-3; }
  tr.forEach((q, j) => { const r = []; for (let i = 0; i < each; i++) r.push(PART[i % 7]! * (i > 6 ? 0.55 : 1)); const sum = Math.sqrt(r.reduce((s, x) => s + x * x, 0));
    for (let i = 0; i < each; i++) { const o = j * 7 + i, T = q.t * LONG[i % 7]! * (i > 6 ? 0.62 : 1), a = ((q.d + 180 + SPREAD[i % 7]! * (i > 6 ? -1.3 : 1)) * Math.PI) / 180; let om = (2 * Math.PI) / T; const k = (om * om) / G / big; if (loop) om = (Math.max(1, Math.round((om * loop) / (2 * Math.PI))) * 2 * Math.PI) / loop;
      w[o * 4] = Math.sin(a) * k; w[o * 4 + 1] = -Math.cos(a) * k; w[o * 4 + 2] = ((q.h / 4) * Math.SQRT2 * r[i]!) / sum; w[o * 4 + 3] = om; v[o * 2] = (o * 2.39996 * 7) % 6.2832; } });
  return { w, v };
}
export function makeSea(g: WebGL2RenderingContext, R: number, n = 380) {
  const sh = (t: number, s: string) => { const x = g.createShader(t)!; g.shaderSource(x, s); g.compileShader(x); if (!g.getShaderParameter(x, g.COMPILE_STATUS)) throw new Error('waves: ' + g.getShaderInfoLog(x)); return x; };
  const pr = g.createProgram()!; g.attachShader(pr, sh(g.VERTEX_SHADER, VERT)); g.attachShader(pr, sh(g.FRAGMENT_SHADER, FRAG)); g.linkProgram(pr); if (!g.getProgramParameter(pr, g.LINK_STATUS)) throw new Error('waves: ' + g.getProgramInfoLog(pr));
  const U = (x: string) => g.getUniformLocation(pr, x), at = (i: number) => { const u = (i / (n - 1)) * 2 - 1; return Math.sign(u) * Math.abs(u) ** 2.2 * R; };
  const P = new Float32Array(n * n * 3), I = new Uint32Array((n - 1) * (n - 1) * 6), X = Array.from({ length: n }, (_, i) => at(i)), gap = X.map((x, i) => Math.max(1, i ? x - X[i - 1]! : X[1]! - x)); let o = 0;
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) P.set([X[x]!, X[y]!, Math.max(gap[x]!, gap[y]!)], (y * n + x) * 3);
  for (let y = 0; y < n - 1; y++) for (let x = 0; x < n - 1; x++) { const a = y * n + x; I.set([a, a + n, a + 1, a + n, a + n + 1, a + 1], o); o += 6; }
  const va = g.createVertexArray()!; g.bindVertexArray(va); g.bindBuffer(g.ARRAY_BUFFER, g.createBuffer()); g.bufferData(g.ARRAY_BUFFER, P, g.STATIC_DRAW); g.bindBuffer(g.ELEMENT_ARRAY_BUFFER, g.createBuffer()); g.bufferData(g.ELEMENT_ARRAY_BUFFER, I, g.STATIC_DRAW); g.enableVertexAttribArray(0); g.vertexAttribPointer(0, 3, g.FLOAT, false, 0, 0); g.bindVertexArray(null);
  const tex = (src: TexImageSource) => { const t = g.createTexture()!; g.activeTexture(g.TEXTURE0); g.bindTexture(g.TEXTURE_2D, t); g.pixelStorei(g.UNPACK_FLIP_Y_WEBGL, false); g.pixelStorei(g.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false); g.texImage2D(g.TEXTURE_2D, 0, g.RGBA, g.RGBA, g.UNSIGNED_BYTE, src); for (const [k, v] of [[g.TEXTURE_MIN_FILTER, g.LINEAR], [g.TEXTURE_MAG_FILTER, g.LINEAR], [g.TEXTURE_WRAP_S, g.CLAMP_TO_EDGE], [g.TEXTURE_WRAP_T, g.CLAMP_TO_EDGE]] as const) g.texParameteri(g.TEXTURE_2D, k, v); return t; };
  const L = Object.fromEntries('u_m u_w u_v u_t u_ex u_R u_hs u_wind u_flat u_seen u_big u_col u_light u_eye u_haze u_view u_dir u_shore u_vis'.split(' ').map((x) => [x, U(x)]));
  return { tex, draw(sea: Sea, c: { w: Float32Array; v: Float32Array }, shore: WebGLTexture, q: View) {
    g.useProgram(pr); g.bindVertexArray(va); g.uniformMatrix4fv(L.u_m!, false, new Float32Array(q.m)); g.uniform4fv(L.u_w!, c.w); g.uniform2fv(L.u_v!, c.v); g.uniform1f(L.u_t!, q.t); g.uniform1f(L.u_ex!, q.larger); g.uniform1f(L.u_R!, R); g.uniform1f(L.u_hs!, sea.hs); g.uniform1f(L.u_wind!, Math.min(1, Math.max(0, (sea.wind - 15) / 45))); g.uniform1f(L.u_flat!, q.flat ?? 0); g.uniform1f(L.u_seen!, q.vis ? 1 : 0); g.uniform1f(L.u_big!, q.big);
    g.uniform3f(L.u_col!, ...sea.color); g.uniform3f(L.u_light!, ...q.light); g.uniform3f(L.u_eye!, ...q.eye); g.uniform3f(L.u_haze!, ...q.haze); g.uniform2f(L.u_view!, q.w, q.h); const a = ((sea.dir + 180) * Math.PI) / 180; g.uniform2f(L.u_dir!, Math.sin(a), -Math.cos(a));
    g.activeTexture(g.TEXTURE1); g.bindTexture(g.TEXTURE_2D, q.vis ?? shore); g.uniform1i(L.u_vis!, 1); g.activeTexture(g.TEXTURE0); g.bindTexture(g.TEXTURE_2D, shore); g.uniform1i(L.u_shore!, 0);
    g.drawElements(g.TRIANGLES, I.length, g.UNSIGNED_INT, 0); g.bindVertexArray(null); } };
}
/** The camera's place, from the picture's own matrix. */
export function eyeOf(m: ArrayLike<number>): [number, number, number] {
  // The point every line of sight leaves from: rows x, y and w of the matrix are all zero there.
  const r = [0, 1, 3].map((k) => [m[k]!, m[k + 4]!, m[k + 8]!, -m[k + 12]!]), det = (a: number[][]) => a[0]![0]! * (a[1]![1]! * a[2]![2]! - a[1]![2]! * a[2]![1]!) - a[0]![1]! * (a[1]![0]! * a[2]![2]! - a[1]![2]! * a[2]![0]!) + a[0]![2]! * (a[1]![0]! * a[2]![1]! - a[1]![1]! * a[2]![0]!);
  const D = det(r); return [0, 1, 2].map((c) => det(r.map((x) => x.slice(0, 3).map((v, j) => (j === c ? x[3]! : v)))) / D) as [number, number, number];
}
