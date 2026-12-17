/* SilkGet — live silk background (WebGL). Used by the mockups and later by the app UI.
   attachSilk(el, {stops:[c0,c1,c2,c3], light:false, speed:1}) -> handle {set(opts), destroy()}
   c0 = deepest shadow, c1 = body colour, c2 = lit fold, c3 = sheen highlight. Colours are "#rrggbb".
   Renders at reduced resolution and max ~30 fps; pauses when the tab/window is hidden. */
(function () {
  const VS = 'attribute vec2 a;void main(){gl_Position=vec4(a,0.,1.);}';
  const FS = `precision mediump float;
uniform vec2 R;uniform float T;uniform vec3 C0,C1,C2,C3;uniform float L;uniform float ASP;uniform vec2 OFF;
float h(vec2 p){
  float t=T*.11;
  vec2 q=p;
  q.x+=.38*sin(q.y*1.25+t*1.7)+.12*sin(q.y*3.1-t*1.1);
  q.y+=.26*sin(q.x*1.05-t*1.3);
  float d=q.x*.92+q.y*.48;
  return .66*sin(d*2.3+sin(q.y*1.3+t)*1.5+t*1.4)+.34*sin(d*1.1-t*1.05+q.y*.8);
}
float hash(vec2 p){return fract(sin(dot(p,vec2(12.9898,78.233)))*43758.5453);}
void main(){
  vec2 uv=gl_FragCoord.xy/R;
  vec2 p=vec2(uv.x*ASP,uv.y)*1.35+OFF;
  float e=.004;
  float dx=h(p+vec2(e,0.))-h(p-vec2(e,0.));
  float dy=h(p+vec2(0.,e))-h(p-vec2(0.,e));
  vec3 n=normalize(vec3(-dx/(2.*e)*.34,-dy/(2.*e)*.34,1.));
  vec3 Ld=normalize(vec3(-.55,.62,.62));
  float diff=clamp(dot(n,Ld),0.,1.);
  float spec=pow(max(dot(reflect(-Ld,n),vec3(0.,0.,1.)),0.),L>.5?16.:22.);
  vec3 col;
  if(L>.5){
    col=mix(C0,C1,smoothstep(.15,.6,diff));
    col=mix(col,C2,smoothstep(.6,.95,diff));
    col+=C3*spec*.35;
  }else{
    col=mix(C0,C1,smoothstep(.05,.55,diff));
    col=mix(col,C2,smoothstep(.55,.92,diff));
    col+=C3*spec*.85;
    float v=smoothstep(1.25,.2,length(uv-vec2(.62,.55)));
    col*=.55+.45*v;
  }
  col+=(hash(gl_FragCoord.xy+T)-.5)*.022;
  gl_FragColor=vec4(col,1.);
}`;
  const hex = (c) => { const n = parseInt(c.slice(1), 16); return [(n >> 16) / 255, (n >> 8 & 255) / 255, (n & 255) / 255]; };
  const all = new Set();
  let raf = 0, last = 0;
  function loop(ts) {
    raf = requestAnimationFrame(loop);
    if (document.hidden || ts - last < 33) return;
    last = ts;
    all.forEach((s) => s.draw(ts / 1000));
  }
  window.attachSilk = function (el, opts) {
    const cv = document.createElement('canvas');
    cv.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;display:block';
    el.appendChild(cv);
    const gl = cv.getContext('webgl', { antialias: false, premultipliedAlpha: false, preserveDrawingBuffer: false });
    if (!gl) { cv.remove(); return { set() {}, destroy() {} }; }
    const sh = (t, s) => { const o = gl.createShader(t); gl.shaderSource(o, s); gl.compileShader(o); return o; };
    const pr = gl.createProgram();
    gl.attachShader(pr, sh(gl.VERTEX_SHADER, VS)); gl.attachShader(pr, sh(gl.FRAGMENT_SHADER, FS));
    gl.linkProgram(pr); gl.useProgram(pr);
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    const a = gl.getAttribLocation(pr, 'a'); gl.enableVertexAttribArray(a); gl.vertexAttribPointer(a, 2, gl.FLOAT, false, 0, 0);
    const U = {}; ['R', 'T', 'C0', 'C1', 'C2', 'C3', 'L', 'ASP', 'OFF'].forEach((k) => (U[k] = gl.getUniformLocation(pr, k)));
    let o = Object.assign({ speed: 1, scale: 0.5, offset: [0, 0], still: false }, opts);
    const s = {
      draw(t) {
        const w = Math.max(2, Math.round(cv.clientWidth * o.scale)), hgt = Math.max(2, Math.round(cv.clientHeight * o.scale));
        if (cv.width !== w || cv.height !== hgt) { cv.width = w; cv.height = hgt; }
        gl.viewport(0, 0, w, hgt);
        gl.uniform2f(U.R, w, hgt); gl.uniform1f(U.T, o.still ? 40 : t * o.speed + 40);
        gl.uniform1f(U.ASP, w / hgt); gl.uniform2f(U.OFF, o.offset[0], o.offset[1]);
        gl.uniform1f(U.L, o.light ? 1 : 0);
        ['C0', 'C1', 'C2', 'C3'].forEach((k, i) => gl.uniform3fv(U[k], hex(o.stops[i])));
        gl.drawArrays(gl.TRIANGLES, 0, 3);
      },
      set(n) { Object.assign(o, n); },
      destroy() { all.delete(s); const x = gl.getExtension('WEBGL_lose_context'); if (x) x.loseContext(); cv.remove(); },
    };
    all.add(s);
    s.draw(performance.now() / 1000);
    if (!raf) raf = requestAnimationFrame(loop);
    return s;
  };
})();
