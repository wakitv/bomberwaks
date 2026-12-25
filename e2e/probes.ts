/** What one of the two cameras drew last, read from the graphics calls themselves. */
export interface CameraReport {
  /** The region of the canvas in device pixels, measured from the bottom left. */
  viewport: [x: number, y: number, width: number, height: number];
  position: { x: number; y: number; z: number };
  aspect: number;
  /** When it was drawn, on the page's clock. */
  at: number;
}

/** Where a name tag was drawn. It always floats exactly above its player. */
export interface TagReport {
  at: number;
  x: number;
  z: number;
}

const TAG_HEIGHT = 1.62;

declare global {
  interface Window {
    __cameras: Map<string, CameraReport>;
    __tags: TagReport[];
    __keyAt: number;
    /** Makes the page believe that its tab is in the background. */
    __setHidden(hidden: boolean): void;
    __ears: AnalyserNode | null;
  }
}

/**
 * Runs in the page before the game starts. The game itself contains no test
 * code, so this listens in on the browser's graphics and sound functions.
 */
export function installProbes(tagHeight: number): void {
  window.__cameras = new Map();
  window.__tags = [];
  window.__ears = null;
  window.__keyAt = 0;
  window.addEventListener('keydown', () => (window.__keyAt = performance.now()), true);

  const gl = WebGL2RenderingContext.prototype;
  const names = new WeakMap<WebGLUniformLocation, string>();
  let framebuffer: WebGLFramebuffer | null = null;
  let viewport: CameraReport['viewport'] = [0, 0, 0, 0];
  let aspect = 0;

  const { getUniformLocation, bindFramebuffer, viewport: setViewport, uniformMatrix4fv } = gl;
  gl.getUniformLocation = function (program, name) {
    const location = getUniformLocation.call(this, program, name);
    if (location && (name === 'viewMatrix' || name === 'projectionMatrix' || name === 'modelMatrix')) names.set(location, name);
    return location;
  };
  gl.bindFramebuffer = function (target, buffer) {
    if (target !== this.READ_FRAMEBUFFER) framebuffer = buffer;
    bindFramebuffer.call(this, target, buffer);
  };
  gl.viewport = function (x, y, width, height) {
    viewport = [x, y, width, height];
    setViewport.call(this, x, y, width, height);
  };
  gl.uniformMatrix4fv = function (this: WebGL2RenderingContext, ...args: Parameters<typeof uniformMatrix4fv>) {
    const [location, , m] = args as unknown as [WebGLUniformLocation | null, boolean, Float32Array];
    const name = location && names.get(location);
    // Shadows are drawn into a framebuffer. Only the visible picture counts.
    if (name && framebuffer === null) {
      if (name === 'projectionMatrix') aspect = m[5]! / m[0]!;
      else if (name === 'modelMatrix') {
        if (Math.abs(m[13]! - tagHeight) < 0.001) window.__tags.push({ at: performance.now(), x: m[12]!, z: m[14]! });
        if (window.__tags.length > 4000) window.__tags.splice(0, 2000);
      } else {
        const along = (i: number): number => -(m[i]! * m[12]! + m[i + 1]! * m[13]! + m[i + 2]! * m[14]!);
        window.__cameras.set(viewport.join(), { viewport, aspect, position: { x: along(0), y: along(4), z: along(8) }, at: performance.now() });
      }
    }
    uniformMatrix4fv.apply(this, args);
  };

  const connect = AudioNode.prototype.connect as (this: AudioNode, target: AudioNode | AudioParam, ...rest: number[]) => AudioNode;
  AudioNode.prototype.connect = function (this: AudioNode, target: AudioNode | AudioParam, ...rest: number[]) {
    if (target instanceof AudioDestinationNode && !window.__ears) {
      window.__ears = this.context.createAnalyser();
      window.__ears.fftSize = 8192;
      connect.call(this, window.__ears);
    }
    return connect.call(this, target, ...rest);
  } as typeof AudioNode.prototype.connect;

  // Browsers stop drawing in hidden tabs, and so does this imitation.
  let hidden = false;
  const waiting: FrameRequestCallback[] = [];
  const draw = window.requestAnimationFrame.bind(window);
  window.requestAnimationFrame = (callback) => (hidden ? waiting.push(callback) : draw(callback));
  Object.defineProperty(document, 'hidden', { get: () => hidden });
  Object.defineProperty(document, 'visibilityState', { get: () => (hidden ? 'hidden' : 'visible') });
  window.__setHidden = (value) => {
    hidden = value;
    document.dispatchEvent(new Event('visibilitychange'));
    if (!hidden) waiting.splice(0).forEach(draw);
  };
}

export { TAG_HEIGHT };
