/** WebGL2 water drop over the tab labels. Refraction samples a high-resolution label texture
 * with bilinear filtering (no stepped glyphs), along the radial landing profile traced in
 * tabDropletLens. The surface uses the same spherical cap: Schlick Fresnel at the steep rim,
 * a specular highlight, the caustic focused opposite the light, and a cast shadow. */
import { dropSphereRadius } from './tabDropletLens'

const vertex = `#version 300 es
const vec2 P[3]=vec2[3](vec2(-1.,-1.),vec2(3.,-1.),vec2(-1.,3.));
void main(){gl_Position=vec4(P[gl_VertexID],0.,1.);}`

const fragment = `#version 300 es
precision highp float;
uniform sampler2D scene,profile;
uniform vec2 resolution,sceneSize,canvasOrigin,canvasSize,light;
uniform vec4 lensBox;
uniform float sphere,dark;
out vec4 pixel;
vec4 over(vec4 top,vec4 under){float a=top.a+under.a*(1.-top.a);return vec4(a>0.?(top.rgb*top.a+under.rgb*under.a*(1.-top.a))/a:vec3(0.),a);}
vec3 sampleAt(vec2 p){return texture(scene,vec2(p.x/sceneSize.x,1.-p.y/sceneSize.y)).rgb;}
void main(){
  // Rail padding-box coordinates in CSS pixels, y down.
  vec2 p=canvasOrigin+vec2(gl_FragCoord.x/resolution.x,1.-gl_FragCoord.y/resolution.y)*canvasSize;
  float a=lensBox.w*.5,stem=max(0.,lensBox.z*.5-a);
  vec2 centrePoint=lensBox.xy+lensBox.zw*.5,local=p-centrePoint;
  vec2 axisPoint=vec2(clamp(local.x,-stem,stem),0.),q=local-axisPoint;
  float r=length(q),aa=max(fwidth(r),.001)*.75;
  float inside=1.-smoothstep(a-aa,a+aa,r);
  vec2 qUp=vec2(q.x,-q.y),toLight=normalize(light);
  // Shadow cast away from the light, outside the drop only.
  vec2 shadowLocal=local+vec2(toLight.x,-toLight.y)*2.;
  float shadowR=length(shadowLocal-vec2(clamp(shadowLocal.x,-stem,stem),0.))-a;
  vec4 color=vec4(0.,0.,0.,exp(-max(shadowR,0.)*max(shadowR,0.)/12.)*mix(.07,.16,dark)*(1.-inside));
  if(inside>0.){
    vec2 dir=r>1e-3?q/r:vec2(0.);
    float u=clamp(r/a,0.,1.);
    vec3 land=texture(profile,vec2(u*(255./256.)+.5/256.,.5)).rgb*a;
    vec2 base=centrePoint+axisPoint;
    vec3 refracted=vec3(sampleAt(base+dir*land.r).r,sampleAt(base+dir*land.g).g,sampleAt(base+dir*land.b).b);
    vec4 surface=vec4(refracted,1.);
    // Outward normal of the drop's sphere (radius sphere·a) above this point.
    float s=sphere*a;
    vec3 n=normalize(vec3(qUp,sqrt(max(s*s-r*r,0.))));
    float fresnel=.02+.98*pow(1.-n.z,5.);
    vec3 environment=mix(vec3(.18,.2,.22),vec3(.86,.9,.92),dark);
    surface=over(vec4(environment,fresnel*.9),surface);
    vec2 focus=-toLight*a*.38;
    float caustic=exp(-dot(qUp-focus,qUp-focus)/(a*a*.16))*.2;
    surface=over(vec4(vec3(1.),caustic),surface);
    vec3 l=normalize(vec3(toLight,1.4)),h=normalize(l+vec3(0.,0.,1.));
    surface=over(vec4(vec3(1.),min(pow(max(dot(n,h),0.),220.),mix(.75,.5,dark))),surface);
    color=over(vec4(surface.rgb,inside),color);
  }
  pixel=color;
}`

export type DropletFrame = {
  /** Lens box in rail padding-box CSS pixels. */
  lens: { x: number; y: number; width: number; height: number }
  /** Margin drawn around the lens for its shadow, CSS pixels. */
  pad: number
  contactAngle: number
  dark: boolean
  /** Direction toward the light, screen space with y up. */
  light: [number, number]
}

export function createTabDropletRenderer(onLost: () => void) {
  const surface = document.createElement('canvas')
  const gl = surface.getContext('webgl2', { alpha: true, antialias: false, depth: false, stencil: false, premultipliedAlpha: false, powerPreference: 'low-power' })
  if (!gl) return null
  const program = gl.createProgram(), vao = gl.createVertexArray()
  const sceneTexture = gl.createTexture(), profileTexture = gl.createTexture()
  const shaders: WebGLShader[] = []
  let lost = false, sceneSize: [number, number] = [1, 1], profileKey = ''
  function contextLost(event: Event) { event.preventDefault(); lost = true; onLost() }
  const dispose = () => {
    surface.removeEventListener('webglcontextlost', contextLost)
    if (!gl.isContextLost()) {
      shaders.forEach(shader => gl.deleteShader(shader)); gl.deleteProgram(program); gl.deleteVertexArray(vao)
      gl.deleteTexture(sceneTexture); gl.deleteTexture(profileTexture)
    }
  }
  if (!program || !vao || !sceneTexture || !profileTexture) { dispose(); return null }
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
  for (const texture of [sceneTexture, profileTexture]) {
    gl.bindTexture(gl.TEXTURE_2D, texture)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE)
  }
  surface.addEventListener('webglcontextlost', contextLost)
  const u = Object.fromEntries(['scene', 'profile', 'resolution', 'sceneSize', 'canvasOrigin', 'canvasSize', 'light', 'lensBox', 'sphere', 'dark']
    .map(name => [name, gl.getUniformLocation(program, name)]))
  return {
    /** Uploads the painted labels; false if the browser refuses the pixels (tainted canvas). */
    setScene(source: HTMLCanvasElement, width: number, height: number) {
      if (lost) return false
      try {
        gl.bindTexture(gl.TEXTURE_2D, sceneTexture)
        gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true)
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, source)
      } catch { return false }
      sceneSize = [width, height]
      return gl.getError() === gl.NO_ERROR
    },
    /** Uploads a 256-entry RGBA landing profile once per shape. */
    setProfile(key: string, profile: Float32Array) {
      if (lost || key === profileKey) return
      gl.bindTexture(gl.TEXTURE_2D, profileTexture)
      gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false)
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA16F, profile.length / 4, 1, 0, gl.RGBA, gl.FLOAT, profile)
      profileKey = key
    },
    draw(target: HTMLCanvasElement, frame: DropletFrame) {
      if (lost || gl.isContextLost()) return false
      const { lens, pad } = frame
      const cssWidth = lens.width + pad * 2, cssHeight = lens.height + pad * 2
      // Supersampled even at 1x: the canvas is downscaled by the compositor, smoothing glyph edges.
      const ratio = Math.min(Math.max((window.devicePixelRatio || 1) * 1.5, 2), 3, 2048 / cssWidth, 512 / cssHeight)
      const w = Math.max(1, Math.ceil(cssWidth * ratio)), h = Math.max(1, Math.ceil(cssHeight * ratio))
      if (surface.width !== w || surface.height !== h) { surface.width = w; surface.height = h }
      const angle = frame.contactAngle * Math.PI / 180, sphere = dropSphereRadius(1, angle)
      gl.useProgram(program); gl.bindVertexArray(vao); gl.viewport(0, 0, w, h)
      gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, sceneTexture); gl.uniform1i(u.scene, 0)
      gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, profileTexture); gl.uniform1i(u.profile, 1)
      gl.uniform2f(u.resolution, w, h); gl.uniform2f(u.sceneSize, ...sceneSize)
      gl.uniform2f(u.canvasOrigin, lens.x - pad, lens.y - pad); gl.uniform2f(u.canvasSize, cssWidth, cssHeight)
      gl.uniform4f(u.lensBox, lens.x, lens.y, lens.width, lens.height)
      gl.uniform2f(u.light, ...frame.light); gl.uniform1f(u.sphere, sphere)
      gl.uniform1f(u.dark, frame.dark ? 1 : 0)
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
