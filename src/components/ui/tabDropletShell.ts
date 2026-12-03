/** WebGL2 surface of the water drop, from the same spherical-cap geometry as the refraction:
 * Fresnel reflection of the surroundings (it darkens the steep rim of a real drop), a sharp
 * specular highlight of the light, the caustic the drop focuses onto the surface on the side
 * away from the light, and its faint shadow. Water itself is clear: no fill. */
const vertex = `#version 300 es
const vec2 P[3]=vec2[3](vec2(-1.,-1.),vec2(3.,-1.),vec2(-1.,3.));
void main(){gl_Position=vec4(P[gl_VertexID],0.,1.);}`

const fragment = `#version 300 es
precision highp float;
uniform vec2 resolution,size,light;
uniform float pad,angle,dark;
out vec4 pixel;
vec2 axis(vec2 p){float a=size.y*.5;return p-vec2(clamp(p.x,-(size.x*.5-a),size.x*.5-a),0.);}
vec4 over(vec4 top,vec4 under){float a=top.a+under.a*(1.-top.a);return vec4(a>0.?(top.rgb*top.a+under.rgb*under.a*(1.-top.a))/a:vec3(0.),a);}
void main(){
  vec2 p=(gl_FragCoord.xy/resolution-.5)*(size+vec2(pad*2.));
  float a=size.y*.5;
  vec2 q=axis(p);float r=length(q);
  float aa=fwidth(r)*.75;
  float inside=1.-smoothstep(a-aa,a+aa,r);
  vec2 toLight=normalize(light);
  // Shadow cast away from the light, only outside the drop.
  float sr=length(axis(p+toLight*2.))-a;
  vec4 color=vec4(0.,0.,0.,exp(-max(sr,0.)*max(sr,0.)/12.)*mix(.07,.16,dark)*(1.-inside));
  if(inside>0.){
    float sphere=a/sin(angle);
    float rr=min(r,a);
    vec3 n=vec3(q/sphere,sqrt(max(sphere*sphere-rr*rr,0.))/sphere);
    // Schlick Fresnel for water (F0 = 0.02): only the steep rim reflects noticeably.
    float fresnel=.02+.98*pow(1.-n.z,5.);
    vec3 environment=mix(vec3(.18,.2,.22),vec3(.86,.9,.92),dark);
    color=over(vec4(environment,fresnel*inside*.9),color);
    // Light passing through the drop converges on the surface opposite the light.
    vec2 focus=-toLight*a*.38;
    float caustic=exp(-dot(p-focus,p-focus)/(a*a*.16))*(.16+.1*sin(angle))*inside;
    color=over(vec4(vec3(1.),caustic),color);
    // Mirror reflection of the light source: a small, sharp highlight.
    vec3 l=normalize(vec3(toLight,1.4)),h=normalize(l+vec3(0.,0.,1.));
    float specular=pow(max(dot(n,h),0.),220.)*inside;
    color=over(vec4(vec3(1.),min(specular,mix(.75,.5,dark))),color);
  }
  pixel=color;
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
  const u = Object.fromEntries(['resolution', 'size', 'light', 'pad', 'angle', 'dark'].map(name => [name, gl.getUniformLocation(program, name)]))
  return {
    /** Draws into `target`, sized (width + 2·pad) × (height + 2·pad) CSS pixels.
     * `light` points toward the light in screen space with y up. */
    draw(target: HTMLCanvasElement, width: number, height: number, pad: number, contactAngle: number, dark: boolean, light: [number, number]) {
      if (lost || gl.isContextLost()) return false
      const ratio = Math.min(Math.max(window.devicePixelRatio || 1, 1), 3, 2048 / (width + pad * 2), 512 / (height + pad * 2))
      const w = Math.max(1, Math.ceil((width + pad * 2) * ratio)), h = Math.max(1, Math.ceil((height + pad * 2) * ratio))
      if (surface.width !== w || surface.height !== h) { surface.width = w; surface.height = h }
      gl.useProgram(program); gl.bindVertexArray(vao); gl.viewport(0, 0, w, h)
      gl.uniform2f(u.resolution, w, h); gl.uniform2f(u.size, width, height); gl.uniform2f(u.light, ...light)
      gl.uniform1f(u.pad, pad); gl.uniform1f(u.angle, contactAngle * Math.PI / 180); gl.uniform1f(u.dark, dark ? 1 : 0)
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
