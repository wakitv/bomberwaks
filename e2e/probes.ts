/** What a camera drew last, read from the graphics calls themselves. */
export interface CameraReport {
  /** The region of the canvas in device pixels, measured from the bottom left. */
  viewport: [x: number, y: number, width: number, height: number];
  position: { x: number; y: number; z: number };
  aspect: number;
  /** The matrices that turn a point in the world into a point on the screen, column by column. */
  view: number[];
  projection: number[];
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
  /** What each program was told last. Nobody repeats it while the camera stands still. */
  const cameras = new WeakMap<WebGLProgram, Record<string, number[]>>();
  let program: WebGLProgram | null = null;
  let framebuffer: WebGLFramebuffer | null = null;
  let viewport: CameraReport['viewport'] = [0, 0, 0, 0];

  const { getUniformLocation, bindFramebuffer, useProgram, viewport: setViewport, uniformMatrix4fv } = gl;
  gl.getUniformLocation = function (program, name) {
    const location = getUniformLocation.call(this, program, name);
    if (location && (name === 'viewMatrix' || name === 'projectionMatrix' || name === 'modelMatrix')) names.set(location, name);
    return location;
  };
  gl.bindFramebuffer = function (target, buffer) {
    if (target !== this.READ_FRAMEBUFFER) framebuffer = buffer;
    bindFramebuffer.call(this, target, buffer);
  };
  gl.useProgram = function (next) {
    program = next;
    useProgram.call(this, next);
  };
  gl.viewport = function (x, y, width, height) {
    viewport = [x, y, width, height];
    setViewport.call(this, x, y, width, height);
  };
  gl.uniformMatrix4fv = function (this: WebGL2RenderingContext, ...args: Parameters<typeof uniformMatrix4fv>) {
    const [location, , m] = args as unknown as [WebGLUniformLocation | null, boolean, Float32Array];
    const name = location && names.get(location);
    if (name === 'modelMatrix') {
      // Shadows are drawn into a framebuffer. Only the visible picture counts.
      if (framebuffer === null && Math.abs(m[13]! - tagHeight) < 0.001) window.__tags.push({ at: performance.now(), x: m[12]!, z: m[14]! });
      if (window.__tags.length > 4000) window.__tags.splice(0, 2000);
    } else if (name && program) {
      cameras.set(program, { ...cameras.get(program), [name]: Array.from(m) });
    }
    uniformMatrix4fv.apply(this, args);
  };

  /** Notes which camera a part of the visible picture is drawn with. */
  const look = (): void => {
    if (framebuffer !== null || !program) return;
    const { viewMatrix: view, projectionMatrix: projection } = cameras.get(program) ?? {};
    if (!view || !projection) return;
    const key = viewport.join();
    const known = window.__cameras.get(key);
    const at = performance.now();
    if (known?.view === view) {
      known.at = at;
      return;
    }
    const along = (i: number): number => -(view[i]! * view[12]! + view[i + 1]! * view[13]! + view[i + 2]! * view[14]!);
    window.__cameras.set(key, { viewport, position: { x: along(0), y: along(4), z: along(8) }, aspect: projection[5]! / projection[0]!, view, projection, at });
  };
  for (const name of ['drawArrays', 'drawElements', 'drawArraysInstanced', 'drawElementsInstanced'] as const) {
    const draw = gl[name] as (this: WebGL2RenderingContext, ...args: number[]) => void;
    gl[name] = function (this: WebGL2RenderingContext, ...args: number[]) {
      look();
      draw.apply(this, args);
    } as never;
  }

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
