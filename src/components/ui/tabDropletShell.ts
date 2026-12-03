/** WebGL2 shell of the tab droplet, modelled on Apple's Liquid Glass references: a faint
 * fill, ONE thin specular rim that is brightest along the light diagonal, and a soft
 * shadow that only deepens when the droplet is lifted. No stacked bevel bands. */
const vertex = `#version 300 es
const vec2 P[3]=vec2[3](vec2(-1.,-1.),vec2(3.,-1.),vec2(-1.,3.));
void main(){gl_Position=vec4(P[gl_VertexID],0.,1.);}`

const fragment = `#version 300 es
precision highp float;
uniform vec2 resolution,size,light;
uniform float pad,lift,dark;
out vec4 pixel;
float capsule(vec2 p){float r=size.y*.5;vec2 q=abs(p)-vec2(size.x*.5-r,0.);return length(max(q,0.))+min(max(q.x,q.y),0.)-r;}
void main(){
  vec2 p=(gl_FragCoord.xy/resolution-.5)*(size+vec2(pad*2.));
  float d=capsule(p),aa=fwidth(d)*.75;
  float inside=1.-smoothstep(-aa,aa,d);
  // Soft, low contact shadow; outside the shape only.
  float ds=max(capsule(p-vec2(0.,-1.5-lift*1.5)),0.);
  float shadow=exp(-ds*ds/(10.+lift*30.))*mix(.05,.12,dark)*(.6+lift)*(1.-inside);
  // Rim direction from the capsule's outward normal.
  vec2 e=vec2(.5,0.);
  vec2 n=normalize(vec2(capsule(p+e.xy)-capsule(p-e.xy),capsule(p+e.yx)-capsule(p-e.yx))+1e-5);
  float facing=abs(dot(n,normalize(light)));
  float rim=exp(-pow((d+.7)/.55,2.))*(.28+.72*pow(facing,1.5));
  // A faint volume: the face brightens a little toward its edge, continuously.
  float body=mix(.1,.05,dark)+smoothstep(-size.y*.35,0.,d)*mix(.06,.04,dark);
  float alpha=inside*clamp(body+rim*mix(.75,.55,dark),0.,1.);
  vec3 color=vec3(1.);
  // Premultiply shadow (black) under the face.
  float outA=alpha+shadow*(1.-alpha);
  pixel=vec4(outA>0.?color*alpha/outA:vec3(0.),outA);
}`

export function createTabDropletShell(onLost: () => void) {
  const surface = document.createElement('canvas')
  const gl = surface.getContext('webgl2', { alpha: true, antialias: false, depth: false, stencil: false, premultipliedAlpha: false, powerPreference: 'low-power' })
  if (!gl) return null
  const program = gl.createProgram(), vao = gl.createVertexArray()
  if (!program || !vao) { gl.deleteProgram(program); gl.deleteVertexArray(vao); return null }
  const shaders: WebGLShader[] = []
  let lost = false
  function contextLost(event: Event) { event.preventDefault(); lost = true; onLost() }
  const dispose = () => {
    surface.removeEventListener('webglcontextlost', contextLost)
    if (!gl.isContextLost()) { shaders.forEach(shader => gl.deleteShader(shader)); gl.deleteProgram(program); gl.deleteVertexArray(vao) }
  }
  try {
    for (const [type, source] of [[gl.VERTEX_SHADER, vertex], [gl.FRAGMENT_SHADER, fragment]] as const) {
      const shader = gl.createShader(type)
      if (!shader) throw Error('Droplet shader unavailable')
      shaders.push(shader); gl.shaderSource(shader, source); gl.compileShader(shader)
      if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) throw Error('Droplet shader compilation failed')
      gl.attachShader(program, shader)
    }
    gl.linkProgram(program)
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw Error('Droplet shader linking failed')
  } catch { dispose(); return null }
  surface.addEventListener('webglcontextlost', contextLost)
  const u = Object.fromEntries(['resolution', 'size', 'light', 'pad', 'lift', 'dark'].map(name => [name, gl.getUniformLocation(program, name)]))
  return {
    /** Draws into `target`, sized (width + 2·pad) × (height + 2·pad) CSS pixels. */
    draw(target: HTMLCanvasElement, width: number, height: number, pad: number, lift: number, dark: boolean, light: [number, number]) {
      if (lost || gl.isContextLost()) return false
      // Full device resolution: a 2x cap left visible steps on curved rims at higher zoom.
      const ratio = Math.min(Math.max(window.devicePixelRatio || 1, 1), 3, 2048 / (width + pad * 2), 512 / (height + pad * 2))
      const w = Math.max(1, Math.ceil((width + pad * 2) * ratio)), h = Math.max(1, Math.ceil((height + pad * 2) * ratio))
      if (surface.width !== w || surface.height !== h) { surface.width = w; surface.height = h }
      gl.useProgram(program); gl.bindVertexArray(vao); gl.viewport(0, 0, w, h)
      gl.uniform2f(u.resolution, w, h); gl.uniform2f(u.size, width, height); gl.uniform2f(u.light, ...light)
      gl.uniform1f(u.pad, pad); gl.uniform1f(u.lift, lift); gl.uniform1f(u.dark, dark ? 1 : 0)
      gl.drawArrays(gl.TRIANGLES, 0, 3)
      if (gl.getError() !== gl.NO_ERROR) return false
      const context = target.getContext('2d')
      if (!context) return false
      if (target.width !== w || target.height !== h) { target.width = w; target.height = h }
      context.clearRect(0, 0, w, h); context.drawImage(surface, 0, 0)
      return true
    },
    dispose,
  }
}
