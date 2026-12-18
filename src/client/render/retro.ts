/**
 * Render pipeline. The world (and the viewmodel on top) render into an HDR,
 * multisampled target; a post pass applies exposure, filmic tone mapping,
 * the map mood's color grade and a soft vignette. Quality 'retro' renders at
 * 405 lines with nearest upscaling and a light ordered dither instead.
 * Quality 'mobile' (the default on phones) uses smaller shadows and 2x MSAA, and
 * scales its render resolution up and down every second to hold the frame rate.
 */
import * as THREE from 'three';
import { texOptions } from './textures';

export type Quality = 'high' | 'balanced' | 'mobile' | 'retro';

/** Per-quality knobs other render code reads (the arena builds its sun shadow from this). */
export const gfx = { shadowSize: 2048 };

export class RetroRenderer {
  renderer: THREE.WebGLRenderer;
  private rt: THREE.WebGLRenderTarget;
  private post: THREE.ShaderMaterial;
  private quadScene = new THREE.Scene();
  private quadCam = new THREE.Camera();
  mode: Quality = 'high';
  width = 0; height = 0;

  constructor(canvas: HTMLCanvasElement) {
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance' });
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.autoClear = false;
    texOptions.anisotropy = Math.min(8, this.renderer.capabilities.getMaxAnisotropy());
    this.rt = this.makeTarget();
    this.post = new THREE.ShaderMaterial({
      uniforms: {
        t: { value: this.rt.texture }, grade: { value: new THREE.Vector3(1, 1, 1) }, exposure: { value: 1 }, retro: { value: 0 },
        flash: { value: new THREE.Vector4(0, 0, 0, 0) }, vignette: { value: 0.35 },
      },
      vertexShader: 'varying vec2 vUv; void main(){ vUv=uv; gl_Position=vec4(position.xy,0.,1.); }',
      fragmentShader: `uniform sampler2D t; uniform vec3 grade; uniform float exposure; uniform float retro; uniform float vignette; uniform vec4 flash; varying vec2 vUv;
        const float m[16]=float[16](0.,8.,2.,10.,12.,4.,14.,6.,3.,11.,1.,9.,15.,7.,13.,5.);
        vec3 aces(vec3 x){ return clamp((x*(2.51*x+0.03))/(x*(2.43*x+0.59)+0.14),0.,1.); }
        void main(){
          vec3 c=texture2D(t,vUv).rgb*exposure;
          c=aces(c*grade);
          c=pow(c,vec3(1./2.2));
          float v=distance(vUv,vec2(.5));
          c*=1.-v*v*vignette;
          c=mix(c,flash.rgb,flash.a*(0.25+v*1.2));
          if(retro>0.5){ ivec2 p=ivec2(vUv*vec2(textureSize(t,0))); float d=(m[(p.x&3)+(p.y&3)*4]/16.-0.5)*0.5; c=floor(c*48.+d+0.5)/48.; }
          gl_FragColor=vec4(c,1.);
        }`,
    });
    this.quadScene.add(new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this.post));
  }

  private makeTarget() {
    const retro = this.mode === 'retro';
    return new THREE.WebGLRenderTarget(4, 4, {
      type: THREE.HalfFloatType, samples: retro ? 0 : this.mode === 'mobile' ? 2 : 4, depthBuffer: true,
      minFilter: retro ? THREE.NearestFilter : THREE.LinearFilter, magFilter: retro ? THREE.NearestFilter : THREE.LinearFilter,
    });
  }

  setQuality(q: Quality) {
    if (q === this.mode) return;
    this.mode = q;
    texOptions.retro = q === 'retro';
    this.rt.dispose();
    this.rt = this.makeTarget();
    this.post.uniforms.t.value = this.rt.texture;
    this.post.uniforms.retro.value = q === 'retro' ? 1 : 0;
    this.renderer.shadowMap.type = q === 'retro' ? THREE.BasicShadowMap : q === 'mobile' ? THREE.PCFShadowMap : THREE.PCFSoftShadowMap;
    gfx.shadowSize = q === 'mobile' ? 1024 : 2048;
    texOptions.anisotropy = Math.min(q === 'mobile' ? 4 : 8, this.renderer.capabilities.getMaxAnisotropy());
    this.scale = 1;
    if (this.width) this.resize(this.width, this.height);
  }

  setMood(grade: [number, number, number], exposure: number) {
    this.post.uniforms.grade.value.set(...grade);
    this.post.uniforms.exposure.value = exposure;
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
  }

  render(scene: THREE.Scene, cam: THREE.Camera, overlay?: THREE.Scene, overlayCam?: THREE.Camera) {
    const r = this.renderer;
    r.setRenderTarget(this.rt);
    r.clear();
    r.render(scene, cam);
    if (overlay && overlayCam) { r.clearDepth(); r.render(overlay, overlayCam); }
    r.setRenderTarget(null);
    r.clear();
    r.render(this.quadScene, this.quadCam);
  }
}
