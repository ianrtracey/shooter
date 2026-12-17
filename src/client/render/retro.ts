/**
 * Retro render pipeline: render the world (and the viewmodel on top) into a
 * low-resolution target, then upscale with nearest filtering through a post
 * pass that grades color and adds a light ordered dither.
 */
import * as THREE from 'three';

export type PixelMode = 'classic' | 'sharp' | 'native';
export const PIXEL_HEIGHT: Record<PixelMode, number> = { classic: 405, sharp: 720, native: 0 };

export class RetroRenderer {
  renderer: THREE.WebGLRenderer;
  private rt: THREE.WebGLRenderTarget;
  private post: THREE.ShaderMaterial;
  private quadScene = new THREE.Scene();
  private quadCam = new THREE.Camera();
  mode: PixelMode = 'classic';
  width = 0; height = 0;

  constructor(canvas: HTMLCanvasElement) {
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance' });
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.BasicShadowMap;
    this.renderer.autoClear = false;
    this.rt = new THREE.WebGLRenderTarget(4, 4, { minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter, depthBuffer: true });
    this.post = new THREE.ShaderMaterial({
      uniforms: { t: { value: this.rt.texture }, grade: { value: new THREE.Vector3(1, 1, 1) }, levels: { value: 48 }, amt: { value: 0.5 }, gam: { value: 1 }, flash: { value: new THREE.Vector4(0, 0, 0, 0) } },
      vertexShader: 'varying vec2 vUv; void main(){ vUv=uv; gl_Position=vec4(position.xy,0.,1.); }',
      fragmentShader: `uniform sampler2D t; uniform vec3 grade; uniform float levels; uniform float gam; uniform float amt; uniform vec4 flash; varying vec2 vUv;
        const float m[16]=float[16](0.,8.,2.,10.,12.,4.,14.,6.,3.,11.,1.,9.,15.,7.,13.,5.);
        void main(){
          vec3 c=texture2D(t,vUv).rgb; c=pow(clamp(c,0.,1.),vec3(1./2.2));
          c=pow(c,vec3(gam)); c*=grade; c=mix(c,smoothstep(0.,1.,c),0.55);
          float v=distance(vUv,vec2(.5)); c*=1.-v*v*0.4;
          c=mix(c,flash.rgb,flash.a*(0.35+v));
          ivec2 p=ivec2(vUv*vec2(textureSize(t,0)));
          float d=(m[(p.x&3)+(p.y&3)*4]/16.-0.5)*amt;
          if(amt>0.) c=floor(c*levels+d+0.5)/levels;
          gl_FragColor=vec4(c,1.);
        }`,
    });
    this.quadScene.add(new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this.post));
  }

  setMood(grade: [number, number, number], gamma: number) {
    this.post.uniforms.grade.value.set(...grade);
    this.post.uniforms.gam.value = gamma;
  }
  setDither(on: boolean) { this.post.uniforms.amt.value = on ? 0.5 : 0; }
  setFlash(r: number, g: number, b: number, a: number) { this.post.uniforms.flash.value.set(r, g, b, a); }

  resize(w: number, h: number) {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.renderer.setPixelRatio(dpr);
    this.renderer.setSize(w, h, false);
    const target = PIXEL_HEIGHT[this.mode];
    const ih = target ? Math.min(target, Math.round(h * dpr)) : Math.round(h * dpr);
    const iw = Math.round((ih * w) / h);
    this.rt.setSize(iw, ih);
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
