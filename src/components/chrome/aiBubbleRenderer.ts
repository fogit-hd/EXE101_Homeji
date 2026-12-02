const vertex = `#version 300 es
const vec2 points[3]=vec2[3](vec2(-1.,-1.),vec2(3.,-1.),vec2(-1.,3.));
void main(){gl_Position=vec4(points[gl_VertexID],0.,1.);}`
const fragment = `#version 300 es
precision highp float;
uniform vec2 resolution,size,light;
uniform float time,energy,press,dark;
out vec4 pixel;
float sdf(vec2 p){float r=min(size.x,size.y)*.5;vec2 q=abs(p)-size*.5+r;return length(max(q,0.))+min(max(q.x,q.y),0.)-r;}
float hash(vec2 p){return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453);}
float noise(vec2 p){
  vec2 cell=floor(p),f=fract(p);f=f*f*(3.-2.*f);
  return mix(mix(hash(cell),hash(cell+vec2(1.,0.)),f.x),mix(hash(cell+vec2(0.,1.)),hash(cell+vec2(1.,1.)),f.x),f.y);
}
float cloud(vec2 p){
  float density=0.,weight=.57;
  for(int i=0;i<3;i++){density+=noise(p)*weight;p=mat2(1.6,-1.2,1.2,1.6)*p+3.7;weight*=.48;}
  return density;
}
vec3 spectrum(float t){
  vec3 color=vec3(0.);float total=0.;
  for(int i=0;i<5;i++){
    float a=float(i)*1.256637;
    float weight=exp(1.8*cos(t-a));
    vec3 hue=i==0?vec3(.16,.48,1.):i==1?vec3(.1,.87,1.):i==2?vec3(.62,.28,1.):i==3?vec3(1.,.2,.68):vec3(1.,.58,.3);
    color+=hue*weight;total+=weight;
  }
  return color/total;
}
void main(){
  vec2 p=(gl_FragCoord.xy/resolution-.5)*(size+28.);
  float breathe=(.004+energy*.008)*sin(time*1.4);
  p/=vec2(1.+press*.028+breathe,1.-press*.055-breathe);
  p.y+=sin(p.x/max(size.x,1.)*6.+time*1.3)*(.12+energy*.35);
  float d=sdf(p),aa=max(fwidth(d),.35);
  vec2 n=normalize(vec2(sdf(p+vec2(.3,0.))-sdf(p-vec2(.3,0.)),sdf(p+vec2(0.,.3))-sdf(p-vec2(0.,.3)))+vec2(.00001));
  float angle=atan(n.y,n.x);
  float flow=angle+time*.38+.55*sin(angle*2.-time*.65);
  vec3 hue=spectrum(flow);
  float halo=exp(-pow(max(d,0.)/5.4,2.))*(.035+energy*.085)*smoothstep(-.5,1.,d);
  if(d>aa){
    float shadow=exp(-pow(max(sdf(p+vec2(0.,2.)),0.)/3.2,2.))*.085;
    pixel=vec4(hue*halo/max(halo+shadow,.001),halo+shadow);return;
  }
  // A narrow neutral highlight defines the shell. Color pools through its
  // thickness in broad lobes instead of tracing a uniform neon outline.
  float rim=exp(-pow((d+.65)/.7,2.));
  float shoulder=exp(-pow((d+4.2)/3.5,2.));
  float caustic=pow(max(0.,dot(n,normalize(light))),10.)*exp(-pow((d+1.4)/1.3,2.));
  float counter=pow(max(0.,dot(n,normalize(-light))),12.)*rim*.25;
  float pool=.45+.55*pow(.5+.5*sin(flow*1.7+time*.35),2.);
  float internal=exp(-pow((d+7.)/5.,2.))*(.065+energy*.11)*pool;
  float colorAlpha=rim*.16+shoulder*(.34+energy*.25)*pool+internal;
  // Domain-warped density advects broad vapor wisps through the clear volume.
  // Foreground glyphs remain native DOM above this GPU layer.
  vec2 volume=p/max(size.y,1.)*2.2;
  vec2 drift=vec2(time*.17,-time*.12);
  vec2 curl=vec2(cloud(volume+drift),cloud(volume-drift+vec2(8.3,2.1)))-.45;
  float vapor=cloud(volume+curl*2.4+drift);
  float gasAlpha=smoothstep(.28,.75,vapor)*(.22+energy*.09)*smoothstep(0.,5.,-d);
  vec3 gasColor=spectrum(vapor*5.8+volume.x*.8+time*.28);
  float reflection=caustic*.55+counter*.35+rim*(.13+.12*max(0.,n.y));
  float clearAlpha=.035;
  float alpha=clamp(clearAlpha+colorAlpha+reflection+gasAlpha,0.,.9);
  vec3 tint=mix(vec3(.97,.99,1.),vec3(.12,.18,.28),dark);
  vec3 color=(tint*clearAlpha+hue*colorAlpha+gasColor*gasAlpha+vec3(1.)*reflection)/max(alpha,.001);
  pixel=vec4(color,alpha*(1.-smoothstep(-aa*.5,aa*.5,d)));
}`

export function createAiBubbleRenderer(canvas: HTMLCanvasElement, onLost: () => void) {
  const gl = canvas.getContext('webgl2', { alpha: true, antialias: false, depth: false, stencil: false, premultipliedAlpha: false, powerPreference: 'low-power' })
  if (!gl) return null
  const program = gl.createProgram(), vao = gl.createVertexArray(), shaders: WebGLShader[] = []
  let lost = false
  function contextLost(event: Event) { event.preventDefault(); lost = true; onLost() }
  const dispose = () => {
    canvas.removeEventListener('webglcontextlost', contextLost)
    if (!gl.isContextLost()) {
      shaders.forEach(shader => gl.deleteShader(shader)); gl.deleteProgram(program); gl.deleteVertexArray(vao)
      gl.getExtension('WEBGL_lose_context')?.loseContext()
    }
  }
  try {
    if (!program || !vao) throw Error('AI bubble GPU resources unavailable')
    for (const [type, source] of [[gl.VERTEX_SHADER, vertex], [gl.FRAGMENT_SHADER, fragment]] as const) {
      const shader = gl.createShader(type)
      if (!shader) throw Error('AI bubble shader unavailable')
      shaders.push(shader); gl.shaderSource(shader, source); gl.compileShader(shader)
      if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) throw Error('AI bubble shader compilation failed')
      gl.attachShader(program, shader)
    }
    gl.linkProgram(program)
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw Error('AI bubble shader linking failed')
  } catch { dispose(); return null }
  canvas.addEventListener('webglcontextlost', contextLost)
  const uniforms = Object.fromEntries(['resolution', 'size', 'light', 'time', 'energy', 'press', 'dark'].map(name => [name, gl.getUniformLocation(program, name)]))
  return {
    draw(width: number, height: number, time: number, energy: number, press: number, light: [number, number], dark: boolean) {
      if (lost || gl.isContextLost()) return false
      const ratio = Math.min(devicePixelRatio || 1, 2, 1024 / (width + 28), 256 / (height + 28))
      const w = Math.max(1, Math.round((width + 28) * ratio)), h = Math.max(1, Math.round((height + 28) * ratio))
      if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h }
      gl.useProgram(program); gl.bindVertexArray(vao); gl.viewport(0, 0, w, h)
      gl.uniform2f(uniforms.resolution, w, h); gl.uniform2f(uniforms.size, width, height); gl.uniform2f(uniforms.light, ...light)
      gl.uniform1f(uniforms.time, time); gl.uniform1f(uniforms.energy, energy); gl.uniform1f(uniforms.press, press); gl.uniform1f(uniforms.dark, dark ? 1 : 0)
      gl.drawArrays(gl.TRIANGLES, 0, 3)
      return gl.getError() === gl.NO_ERROR
    }, dispose,
  }
}
