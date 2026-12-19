/**
 * Render pipeline. The world (and the viewmodel on top) render into an HDR,
 * multisampled target. A bloom chain (soft-threshold prefilter, mip-chain
 * downsample, tent upsample) picks up the bright parts: muzzle flashes, lamps,
 * tracers, the sky around the sun. The final pass applies exposure, filmic tone
 * mapping, the map mood's color grade, contrast, saturation and a vignette.
 *
 * Quality 'high': full res (DPR up to 2), 6 bloom levels, 2048 filtered shadows.
 * Quality 'balanced': DPR 1, 5 bloom levels.
 * Quality 'mobile' (default on phones): 2x MSAA, 1024 shadows, 4 bloom levels at
 * quarter res, no sky reflections or surface normal maps, and the render resolution scales every second to hold the frame rate.
 * Quality 'retro': 405 lines, nearest upscaling and a light ordered dither, no bloom.
 */
import * as THREE from 'three';
import { texOptions } from './textures';

export type Quality = 'high' | 'balanced' | 'mobile' | 'retro';

/** Per-quality knobs other render code reads (the arena builds its sun shadow and lamps from this). */
export const gfx = { shadowSize: 2048, lamps: true, ibl: true, detailMaps: true, renderer: null as THREE.WebGLRenderer | null };

const VERT = 'varying vec2 vUv; void main(){ vUv=uv; gl_Position=vec4(position.xy,0.,1.); }';

/** Soft-knee threshold, 13-tap downsample with a Karis average (kills single-pixel fireflies). */
const PREFILTER = `uniform sampler2D t; uniform vec2 texel; uniform float threshold; varying vec2 vUv;
  vec3 acc=vec3(0.); float wsum=0.;
  void tap(vec2 o,float k){ vec3 c=min(texture2D(t,vUv+o*texel).rgb,vec3(64.)); float w=k/(1.+max(c.r,max(c.g,c.b))); acc+=c*w; wsum+=w; }
  void main(){
    tap(vec2(-1,-1),1.); tap(vec2(1,-1),1.); tap(vec2(-1,1),1.); tap(vec2(1,1),1.); tap(vec2(0),2.);
    vec3 col=acc/wsum;
    float br=max(col.r,max(col.g,col.b));
    float knee=threshold*0.6;
    float soft=clamp(br-threshold+knee,0.,2.*knee); soft=soft*soft/(4.*knee+1e-4);
    float w=max(soft,br-threshold)/max(br,1e-4);
    gl_FragColor=vec4(col*w,1.);
  }`;
const DOWN = `uniform sampler2D t; uniform vec2 texel; varying vec2 vUv;
  vec3 s(float x,float y){ return texture2D(t,vUv+vec2(x,y)*texel).rgb; }
  void main(){
    vec3 c=s(0.,0.)*0.125;
    c+=(s(-1.,-1.)+s(1.,-1.)+s(-1.,1.)+s(1.,1.))*0.125;
    c+=(s(-2.,-2.)+s(2.,-2.)+s(-2.,2.)+s(2.,2.))*0.03125;
    c+=(s(0.,-2.)+s(0.,2.)+s(-2.,0.)+s(2.,0.))*0.0625;
    gl_FragColor=vec4(c,1.);
  }`;
const UP = `uniform sampler2D t; uniform vec2 texel; uniform float radius; varying vec2 vUv;
  vec3 s(float x,float y){ return texture2D(t,vUv+vec2(x,y)*texel*radius).rgb; }
  void main(){
    vec3 c=s(0.,0.)*4.;
    c+=(s(-1.,0.)+s(1.,0.)+s(0.,-1.)+s(0.,1.))*2.;
    c+=s(-1.,-1.)+s(1.,-1.)+s(-1.,1.)+s(1.,1.);
    gl_FragColor=vec4(c/16.,1.);
  }`;
const FINAL = `uniform sampler2D t; uniform sampler2D bloom; uniform float bloomOn; uniform float bloomStrength;
  uniform vec3 grade; uniform float exposure; uniform float retro; uniform float vignette; uniform vec4 flash;
  uniform float contrast; uniform float saturation; varying vec2 vUv;
  const float m[16]=float[16](0.,8.,2.,10.,12.,4.,14.,6.,3.,11.,1.,9.,15.,7.,13.,5.);
  vec3 aces(vec3 x){ return clamp((x*(2.51*x+0.03))/(x*(2.43*x+0.59)+0.14),0.,1.); }
  void main(){
    vec3 c=texture2D(t,vUv).rgb;
    if(bloomOn>0.5) c+=texture2D(bloom,vUv).rgb*bloomStrength;
    c*=exposure*grade;
    c=aces(c);
    c=pow(c,vec3(1./2.2));
    float l=dot(c,vec3(0.2126,0.7152,0.0722));
    c=mix(vec3(l),c,saturation);
    c=clamp((c-0.5)*contrast+0.5,0.,1.);
    float v=distance(vUv,vec2(.5));
    c*=1.-v*v*vignette;
    c=mix(c,flash.rgb,flash.a*(0.25+v*1.2));
    if(retro>0.5){ ivec2 p=ivec2(vUv*vec2(textureSize(t,0))); float d=(m[(p.x&3)+(p.y&3)*4]/16.-0.5)*0.5; c=floor(c*48.+d+0.5)/48.; }
    gl_FragColor=vec4(c,1.);
  }`;

export class RetroRenderer {
  renderer: THREE.WebGLRenderer;
  private rt: THREE.WebGLRenderTarget;
  private post: THREE.ShaderMaterial;
  private prefilter = new THREE.ShaderMaterial({ uniforms: { t: { value: null }, texel: { value: new THREE.Vector2() }, threshold: { value: 1.1 } }, vertexShader: VERT, fragmentShader: PREFILTER, depthTest: false, depthWrite: false });
  private down = new THREE.ShaderMaterial({ uniforms: { t: { value: null }, texel: { value: new THREE.Vector2() } }, vertexShader: VERT, fragmentShader: DOWN, depthTest: false, depthWrite: false });
  private up = new THREE.ShaderMaterial({
    uniforms: { t: { value: null }, texel: { value: new THREE.Vector2() }, radius: { value: 1 } }, vertexShader: VERT, fragmentShader: UP,
    depthTest: false, depthWrite: false, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor, blendEquation: THREE.AddEquation,
  });
  private mips: THREE.WebGLRenderTarget[] = [];
  private quad: THREE.Mesh;
  private quadScene = new THREE.Scene();
  private quadCam = new THREE.Camera();
  mode: Quality = 'high';
  width = 0; height = 0;

  constructor(canvas: HTMLCanvasElement) {
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance' });
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.renderer.autoClear = false;
    gfx.renderer = this.renderer;
    texOptions.anisotropy = Math.min(8, this.renderer.capabilities.getMaxAnisotropy());
    this.rt = this.makeTarget();
    this.post = new THREE.ShaderMaterial({
      uniforms: {
        t: { value: this.rt.texture }, bloom: { value: null }, bloomOn: { value: 1 }, bloomStrength: { value: 0.06 },
        grade: { value: new THREE.Vector3(1, 1, 1) }, exposure: { value: 1 }, retro: { value: 0 },
        flash: { value: new THREE.Vector4(0, 0, 0, 0) }, vignette: { value: 0.32 }, contrast: { value: 1.04 }, saturation: { value: 1.08 },
      },
      vertexShader: VERT, fragmentShader: FINAL, depthTest: false, depthWrite: false,
    });
    this.quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this.post);
    this.quad.frustumCulled = false;
    this.quadScene.add(this.quad);
  }

  private makeTarget() {
    const retro = this.mode === 'retro';
    return new THREE.WebGLRenderTarget(4, 4, {
      type: THREE.HalfFloatType, samples: retro ? 0 : this.mode === 'mobile' ? 2 : 4, depthBuffer: true,
      minFilter: retro ? THREE.NearestFilter : THREE.LinearFilter, magFilter: retro ? THREE.NearestFilter : THREE.LinearFilter,
    });
  }

  private bloomLevels() { return this.mode === 'high' ? 6 : this.mode === 'balanced' ? 5 : this.mode === 'mobile' ? 4 : 0; }

  private buildMips() {
    this.mips.forEach((m) => m.dispose());
    this.mips = [];
    const n = this.bloomLevels();
    if (!n || !this.rt.width) return;
    // phones start the chain at quarter res; desktop at half
    let w = this.rt.width >> (this.mode === 'mobile' ? 2 : 1), h = this.rt.height >> (this.mode === 'mobile' ? 2 : 1);
    for (let i = 0; i < n; i++) {
      this.mips.push(new THREE.WebGLRenderTarget(Math.max(1, w), Math.max(1, h), { type: THREE.HalfFloatType, depthBuffer: false, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter }));
      w >>= 1; h >>= 1;
    }
    this.post.uniforms.bloom.value = this.mips[0].texture;
  }

  setQuality(q: Quality) {
    if (q === this.mode) return;
    this.mode = q;
    texOptions.retro = q === 'retro';
    this.rt.dispose();
    this.rt = this.makeTarget();
    this.post.uniforms.t.value = this.rt.texture;
    this.post.uniforms.retro.value = q === 'retro' ? 1 : 0;
    this.post.uniforms.bloomOn.value = q === 'retro' ? 0 : 1;
    this.renderer.shadowMap.type = q === 'retro' ? THREE.BasicShadowMap : THREE.PCFShadowMap;
    gfx.shadowSize = q === 'mobile' ? 1024 : 2048;
    gfx.lamps = q !== 'mobile';
    // phones skip sky reflections and surface normal maps: the two biggest per-pixel costs
    gfx.ibl = gfx.detailMaps = q === 'high' || q === 'balanced';
    texOptions.anisotropy = Math.min(q === 'mobile' ? 4 : 8, this.renderer.capabilities.getMaxAnisotropy());
    this.scale = 1;
    if (this.width) this.resize(this.width, this.height);
  }

  setMood(grade: [number, number, number], exposure: number, look: { bloom?: number; contrast?: number; saturation?: number; vignette?: number } = {}) {
    const u = this.post.uniforms;
    u.grade.value.set(...grade);
    u.exposure.value = exposure;
    u.bloomStrength.value = look.bloom ?? 0.06;
    u.contrast.value = look.contrast ?? 1.04;
    u.saturation.value = look.saturation ?? 1.08;
    u.vignette.value = look.vignette ?? 0.32;
  }
  setFlash(r: number, g: number, b: number, a: number) { this.post.uniforms.flash.value.set(r, g, b, a); }

  /** Render-resolution multiplier, 'mobile' only. Adjusted by adapt(). */
  scale = 1;
  private frameAvg = 1 / 60;
  private adaptT = 0;

  /**
   * Dynamic resolution for 'mobile': drop the internal resolution when frames
   * run long, raise it back when there is headroom. Called once per frame.
   */
  adapt(dt: number) {
    if (this.mode !== 'mobile' || dt <= 0) return;
    this.frameAvg += (dt - this.frameAvg) * 0.1;
    this.adaptT += dt;
    if (this.adaptT < 1) return;
    this.adaptT = 0;
    let next = this.scale;
    if (this.frameAvg > 1 / 50) next = Math.max(0.55, this.scale * 0.85);
    else if (this.frameAvg < 1 / 58 && this.scale < 1) next = Math.min(1, this.scale * 1.08);
    if (Math.abs(next - this.scale) > 0.01) { this.scale = next; this.resize(this.width, this.height); }
  }

  resize(w: number, h: number) {
    const cap = this.mode === 'high' ? 2 : this.mode === 'mobile' ? 1.5 : 1;
    const dpr = Math.min(window.devicePixelRatio || 1, cap);
    this.renderer.setPixelRatio(dpr);
    this.renderer.setSize(w, h, false);
    const ih = this.mode === 'retro' ? 405 : Math.round(h * dpr * (this.mode === 'mobile' ? this.scale : 1));
    this.rt.setSize(Math.round((ih * w) / h), ih);
    this.width = w; this.height = h;
    this.buildMips();
  }

  private pass(mat: THREE.ShaderMaterial, target: THREE.WebGLRenderTarget | null) {
    this.quad.material = mat;
    this.renderer.setRenderTarget(target);
    this.renderer.render(this.quadScene, this.quadCam);
  }

  private runBloom() {
    const m = this.mips;
    if (!m.length) return;
    const r = this.renderer;
    this.prefilter.uniforms.t.value = this.rt.texture;
    this.prefilter.uniforms.texel.value.set(1 / this.rt.width, 1 / this.rt.height);
    this.pass(this.prefilter, m[0]);
    for (let i = 1; i < m.length; i++) {
      this.down.uniforms.t.value = m[i - 1].texture;
      this.down.uniforms.texel.value.set(1 / m[i - 1].width, 1 / m[i - 1].height);
      this.pass(this.down, m[i]);
    }
    // upsample: each level is added on top of the next larger one (additive blend, no clear)
    for (let i = m.length - 1; i > 0; i--) {
      this.up.uniforms.t.value = m[i].texture;
      this.up.uniforms.texel.value.set(1 / m[i].width, 1 / m[i].height);
      this.quad.material = this.up;
      r.setRenderTarget(m[i - 1]);
      r.render(this.quadScene, this.quadCam);
    }
  }

  render(scene: THREE.Scene, cam: THREE.Camera, overlay?: THREE.Scene, overlayCam?: THREE.Camera) {
    const r = this.renderer;
    r.setRenderTarget(this.rt);
    r.clear();
    r.render(scene, cam);
    if (overlay && overlayCam) { r.clearDepth(); r.render(overlay, overlayCam); }
    this.runBloom();
    r.setRenderTarget(null);
    r.clear();
    this.pass(this.post, null);
  }
}
