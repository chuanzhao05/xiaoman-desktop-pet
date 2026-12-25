/**
 * Live2D-inspired 2D Soft Mesh Deformation + Spring-Damper Physics + Eye Expression Engine
 * Renders crisp transparent anime sprites on WebGL (with 2D eye-blink/blush overlay canvas)
 * so hair, cat ears, tail, chest breathing, head tracking, walking, and drag inertia feel alive!
 */
(function (global) {
  const RIGS = {
    jk: {
      neck: [0.515, 0.225],
      earL: [0.34, 0.055],
      earR: [0.59, 0.025],
      eyeL: { u: 0.474, v: 0.162, rx: 0.030, ry: 0.0155, rot: -0.20 },
      eyeR: { u: 0.563, v: 0.144, rx: 0.030, ry: 0.0155, rot: -0.20 },
      cheekL: [0.468, 0.184],
      cheekR: [0.578, 0.164],
      skin: '#FDE4D6',
      lash: '#392A44',
      tailCenter: [0.22, 0.72],
      hairSplitL: 0.34,
      hairSplitR: 0.67
    },
    starry: {
      neck: [0.495, 0.235],
      earL: [0.32, 0.065],
      earR: [0.57, 0.025],
      eyeL: { u: 0.454, v: 0.168, rx: 0.030, ry: 0.0175, rot: -0.19 },
      eyeR: { u: 0.542, v: 0.151, rx: 0.030, ry: 0.0175, rot: -0.19 },
      cheekL: [0.448, 0.192],
      cheekR: [0.556, 0.172],
      skin: '#FDE6D8',
      lash: '#392A44',
      tailCenter: [0.28, 0.75],
      hairSplitL: 0.33,
      hairSplitR: 0.67
    },
    pajama: {
      neck: [0.475, 0.220],
      earL: [0.31, 0.055],
      earR: [0.55, 0.025],
      eyeL: { u: 0.431, v: 0.158, rx: 0.029, ry: 0.0155, rot: -0.18 },
      eyeR: { u: 0.517, v: 0.141, rx: 0.029, ry: 0.0155, rot: -0.18 },
      cheekL: [0.425, 0.180],
      cheekR: [0.532, 0.161],
      skin: '#FCE4D7',
      lash: '#3D2E48',
      tailCenter: [0.18, 0.72],
      hairSplitL: 0.31,
      hairSplitR: 0.68
    },
    peek: {
      isPeek: true,
      neck: [0.54, 0.88],
      earL: [0.10, 0.22],
      earR: [0.73, 0.03],
      ahoge: [0.41, 0.06],
      eyeL: { u: 0.415, v: 0.675, rx: 0.088, ry: 0.072, rot: -0.22 },
      eyeR: { u: 0.680, v: 0.595, rx: 0.088, ry: 0.072, rot: -0.22 },
      cheekL: [0.415, 0.775],
      cheekR: [0.715, 0.685],
      skin: '#FEF1EA',
      lash: '#3F2B3F'
    }
  };

  function clamp(v, lo, hi) { return v < lo ? lo : (v > hi ? hi : v); }
  function smoothstep(edge0, edge1, x) {
    const t = clamp((x - edge0) / (edge1 - edge0), 0, 1);
    return t * t * (3 - 2 * t);
  }
  function gauss(d, sigma) { return Math.exp(-(d * d) / (2 * sigma * sigma)); }

  class Spring {
    constructor(stiffness = 140, damping = 14) {
      this.x = 0; this.v = 0; this.target = 0;
      this.k = stiffness; this.d = damping;
    }
    step(dt) {
      const a = -this.k * (this.x - this.target) - this.d * this.v;
      this.v += a * dt;
      this.x += this.v * dt;
      return this.x;
    }
    impulse(dv) { this.v += dv; }
  }

  class CatgirlMeshEngine {
    constructor(glCanvas, fxCanvas) {
      this.glCanvas = glCanvas;
      this.fxCanvas = fxCanvas;
      this.fxCtx = fxCanvas.getContext('2d');

      this.cols = 22;
      this.rows = 34;
      this.outfit = 'jk';
      this.state = 'idle'; // idle | walk | pat | drag | remind | study | sleep
      this.facing = 1;     // 1 or -1
      this.time = 0;

      // Smooth springs for organic motion
      this.headRotSpring = new Spring(95, 11);
      this.headXSpring = new Spring(90, 12);
      this.headYSpring = new Spring(110, 13);
      this.dragSwingSpring = new Spring(75, 7.5);
      this.squishSpring = new Spring(170, 12); // landing / pat squash & stretch
      this.facingSpring = new Spring(110, 14);
      this.facingSpring.x = 1; this.facingSpring.target = 1;
      this.windSpring = new Spring(55, 8);
      this.earTwitchL = new Spring(320, 16);
      this.earTwitchR = new Spring(320, 16);

      // Blink & mood timers
      this.blinkProgress = 0; // 0 = open, 1 = closed
      this.blinkState = 'open';
      this.nextBlinkAt = 2.4;
      this.nextEarAt = 3.2;
      this.patEnergy = 0;
      this.blushAlpha = 0;
      this.walkPhase = 0;
      this.lastMoveVelX = 0;

      this.textures = {};
      this.images = {};
      this.ready = false;

      this._initGL();
    }

    _initGL() {
      const gl = this.glCanvas.getContext('webgl', {
        alpha: true,
        premultipliedAlpha: true,
        antialias: true
      });
      this.gl = gl;
      if (!gl) return;

      const vsSrc = `
        attribute vec2 a_pos;
        attribute vec2 a_uv;
        varying vec2 v_uv;
        void main() {
          gl_Position = vec4(a_pos, 0.0, 1.0);
          v_uv = a_uv;
        }
      `;
      const fsSrc = `
        precision mediump float;
        uniform sampler2D u_tex;
        uniform float u_alpha;
        varying vec2 v_uv;
        void main() {
          vec4 c = texture2D(u_tex, v_uv);
          gl_FragColor = vec4(c.rgb * c.a * u_alpha, c.a * u_alpha);
        }
      `;

      const compile = (type, src) => {
        const s = gl.createShader(type);
        gl.shaderSource(s, src);
        gl.compileShader(s);
        return s;
      };
      const prog = gl.createProgram();
      gl.attachShader(prog, compile(gl.VERTEX_SHADER, vsSrc));
      gl.attachShader(prog, compile(gl.FRAGMENT_SHADER, fsSrc));
      gl.linkProgram(prog);
      gl.useProgram(prog);
      this.prog = prog;

      // Build grid UVs & indices once
      const cols = this.cols, rows = this.rows;
      const vCount = (cols + 1) * (rows + 1);
      this.uvData = new Float32Array(vCount * 2);
      this.posData = new Float32Array(vCount * 2);
      let idx = 0;
      for (let r = 0; r <= rows; r++) {
        for (let c = 0; c <= cols; c++) {
          this.uvData[idx++] = c / cols;
          this.uvData[idx++] = r / rows;
        }
      }
      const indices = [];
      for (let r = 0; r < rows; r++) {
        for (let c = 0; c < cols; c++) {
          const i0 = r * (cols + 1) + c;
          const i1 = i0 + 1;
          const i2 = i0 + (cols + 1);
          const i3 = i2 + 1;
          indices.push(i0, i2, i1, i1, i2, i3);
        }
      }
      this.indexCount = indices.length;

      this.posBuf = gl.createBuffer();
      this.uvBuf = gl.createBuffer();
      gl.bindBuffer(gl.ARRAY_BUFFER, this.uvBuf);
      gl.bufferData(gl.ARRAY_BUFFER, this.uvData, gl.STATIC_DRAW);

      this.idxBuf = gl.createBuffer();
      gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, this.idxBuf);
      gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, new Uint16Array(indices), gl.STATIC_DRAW);

      this.aPos = gl.getAttribLocation(prog, 'a_pos');
      this.aUv = gl.getAttribLocation(prog, 'a_uv');
      this.uAlpha = gl.getUniformLocation(prog, 'u_alpha');

      gl.enableVertexAttribArray(this.aUv);
      gl.bindBuffer(gl.ARRAY_BUFFER, this.uvBuf);
      gl.vertexAttribPointer(this.aUv, 2, gl.FLOAT, false, 0, 0);

      gl.enable(gl.BLEND);
      gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    }

    async loadSprites(urlMap) {
      const entries = Object.entries(urlMap);
      await Promise.all(entries.map(([key, src]) => new Promise((resolve, reject) => {
        const img = new Image();
        img.onload = () => {
          this.images[key] = img;
          this._uploadTexture(key, img);
          resolve();
        };
        img.onerror = reject;
        img.src = src;
      })));
      this.ready = true;
    }

    _uploadTexture(key, img) {
      const gl = this.gl;
      if (!gl) return;
      const tex = gl.createTexture();
      gl.bindTexture(gl.TEXTURE_2D, tex);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, img);
      this.textures[key] = tex;
    }

    setOutfit(name) {
      if (this.images[name]) {
        this.outfit = name;
        this.squishSpring.impulse(-1.4);
        this.earTwitchL.impulse(2.8);
        this.earTwitchR.impulse(-2.8);
      }
    }

    setState(next) {
      const prev = this.state;
      this.state = next;
      if (next === 'pat') {
        this.patEnergy = 1.0;
        this.squishSpring.impulse(-2.2);
        this.earTwitchL.impulse(4.2);
        this.earTwitchR.impulse(-4.2);
      } else if (prev === 'drag' && next !== 'drag') {
        // Soft squash & bounce landing!
        this.squishSpring.impulse(-3.2);
      } else if (next === 'remind' || next === 'study') {
        this.squishSpring.impulse(-1.1);
      }
    }

    setFacing(dir) {
      this.facing = dir >= 0 ? 1 : -1;
      this.facingSpring.target = this.facing;
    }

    setLookTarget(nx, ny) {
      // nx, ny in [-1, 1] relative to pet center
      const factor = this.facingSpring.x >= 0 ? 1 : -1;
      this.headRotSpring.target = clamp(nx * 0.085 * factor, -0.095, 0.095);
      this.headXSpring.target = clamp(nx * 0.016 * factor, -0.018, 0.018);
      this.headYSpring.target = clamp(ny * 0.012, -0.014, 0.014);
    }

    injectDragVelocity(vx) {
      this.lastMoveVelX = vx;
      this.dragSwingSpring.impulse(clamp(-vx * 0.012, -1.6, 1.6));
      this.windSpring.target = clamp(-vx * 0.0025, -0.055, 0.055);
    }

    triggerPatPulse() {
      this.patEnergy = 1.0;
      this.squishSpring.impulse(-2.0);
      this.earTwitchL.impulse(4.5);
      this.earTwitchR.impulse(-4.5);
    }

    // Core deformation mapping: transforms normalized sprite point (u,v) -> displaced (x,y) in sprite coords
    _deformPoint(u, v, rig, P) {
      let x = u;
      let y = v;

      // Dedicated Q-version taskbar-peeking deformation (paws stay anchored on bottom edge!)
      if (rig.isPeek) {
        const pawLock = (this.state === 'drag') ? 1.0 : smoothstep(0.92, 0.76, v);

        // Gentle peeking up-and-down breath
        const breathe = Math.sin(P.t * 2.2);
        y -= breathe * 0.016 * pawLock;

        // Curious head tilt following mouse around bottom paws pivot
        if (pawLock > 0.001) {
          const dx = x - rig.neck[0];
          const dy = y - rig.neck[1];
          const ang = (P.headRot * 0.95 + P.patNod * 1.1) * pawLock;
          const ca = Math.cos(ang), sa = Math.sin(ang);
          x = rig.neck[0] + dx * ca - dy * sa + P.headX * 1.15 * pawLock;
          y = rig.neck[1] + dx * sa + dy * ca + P.headY * 1.0 * pawLock + P.patPress * 1.6 * pawLock;
        }

        // Bouncy ahoge wag at top
        const dAhoge = Math.hypot((u - rig.ahoge[0]) * 1.1, (v - rig.ahoge[1]) * 1.1);
        const wAhoge = gauss(dAhoge, 0.10);
        const ahogeFreq = this.state === 'pat' ? 9.0 : 2.8;
        const ahogeAmp = this.state === 'pat' ? 0.045 : 0.022;
        x += Math.sin(P.t * ahogeFreq) * ahogeAmp * wAhoge;
        y += Math.cos(P.t * ahogeFreq) * (ahogeAmp * 0.4) * wAhoge;

        // Big cute cat ear independent twitches
        const dEarL = Math.hypot((u - rig.earL[0]) * 1.0, (v - rig.earL[1]) * 1.0);
        const dEarR = Math.hypot((u - rig.earR[0]) * 1.0, (v - rig.earR[1]) * 1.0);
        const wEarL = gauss(dEarL, 0.12);
        const wEarR = gauss(dEarR, 0.12);
        x += P.earL * 0.028 * wEarL + P.earR * 0.028 * wEarR;
        y += Math.abs(P.earL) * 0.022 * wEarL + Math.abs(P.earR) * 0.022 * wEarR;

        // Soft outer hair buns & side locks sway
        const sideHairW = Math.max(smoothstep(0.24, 0.04, u), smoothstep(0.78, 0.96, u)) * smoothstep(0.32, 0.60, v) * pawLock;
        if (sideHairW > 0.001) {
          x += (Math.sin(P.t * 2.5 - v * 5.0) * 0.018 + P.wind) * sideHairW;
        }

        // Sneaky peek-slide along taskbar when walking
        if (this.state === 'walk') {
          const wp = P.walkPhase;
          x += Math.sin(wp) * 0.025 * pawLock;
          y -= Math.abs(Math.sin(wp)) * 0.026 * pawLock;
        }

        // Drag pendulum swing around top scruff
        if (Math.abs(P.dragSwing) > 0.001 || this.state === 'drag') {
          const px = 0.5, py = 0.12;
          const dx = x - px, dy = y - py;
          const ca = Math.cos(P.dragSwing), sa = Math.sin(P.dragSwing);
          x = px + dx * ca - dy * sa;
          y = py + dx * sa + dy * ca;
        }

        // Squash & stretch anchored at bottom paws
        const sq = clamp(P.squish * 0.075, -0.10, 0.10);
        if (Math.abs(sq) > 0.0005) {
          x = 0.5 + (x - 0.5) * (1 - sq * 0.65);
          y = 0.94 + (y - 0.94) * (1 + sq);
        }

        x = 0.5 + (x - 0.5) * P.faceScale;
        return [x, y];
      }

      // 1. Ground anchor factor (feet stay firmly planted unless walking/dragged)
      const groundFree = (this.state === 'drag') ? 1.0 : smoothstep(0.92, 0.72, v);

      // 2. Natural chest breathing (subtle expansion + shoulder lift, feet locked)
      const breatheWave = Math.sin(P.t * 2.05);
      const chestW = gauss(v - 0.37, 0.16) * groundFree;
      x += (u - 0.5) * breatheWave * 0.011 * chestW;
      y -= breatheWave * 0.0065 * smoothstep(0.75, 0.25, v);

      // 3. Head / neck organic tilt + pat nod
      const headW = smoothstep(0.29, 0.19, v);
      if (headW > 0.001) {
        const dx = x - rig.neck[0];
        const dy = y - rig.neck[1];
        const ang = (P.headRot + P.patNod) * headW;
        const ca = Math.cos(ang), sa = Math.sin(ang);
        x = rig.neck[0] + dx * ca - dy * sa + P.headX * headW;
        y = rig.neck[1] + dx * sa + dy * ca + P.headY * headW + P.patPress * headW;
      }

      // 4. Independent cat ear twitch (tiny cute ear flicks!)
      const dEarL = Math.hypot((u - rig.earL[0]) * 1.15, (v - rig.earL[1]) * 1.4);
      const dEarR = Math.hypot((u - rig.earR[0]) * 1.15, (v - rig.earR[1]) * 1.4);
      const wEarL = gauss(dEarL, 0.055);
      const wEarR = gauss(dEarR, 0.055);
      x += P.earL * 0.018 * wEarL + P.earR * 0.018 * wEarR;
      y += Math.abs(P.earL) * 0.014 * wEarL + Math.abs(P.earR) * 0.014 * wEarR;

      // 5. Flowing long purple-blue hair wings (progressive wave from roots to tips!)
      const hairBandY = smoothstep(0.14, 0.28, v) * smoothstep(0.72, 0.56, v);
      const leftHairW = smoothstep(rig.hairSplitL, 0.14, u) * hairBandY;
      const rightHairW = smoothstep(rig.hairSplitR, 0.86, u) * hairBandY;
      const hairW = Math.max(leftHairW, rightHairW);
      if (hairW > 0.001) {
        const distFromRoot = Math.max(0, v - 0.18) + Math.abs(u - 0.5) * 0.6;
        const wave = Math.sin(P.t * 2.4 - distFromRoot * 7.5) * 0.022
                   + Math.sin(P.t * 4.1 - distFromRoot * 11.0) * 0.007;
        x += (wave + P.wind * 1.45) * hairW;
        y += Math.cos(P.t * 2.4 - distFromRoot * 6.5) * 0.008 * hairW;
      }

      // 6. Independent fluffy cat tail S-curve wag!
      const tailW = smoothstep(0.42, 0.24, u) * smoothstep(0.58, 0.67, v) * smoothstep(0.87, 0.78, v);
      if (tailW > 0.001) {
        const tailDist = Math.max(0, 0.42 - u) * 2.5 + Math.max(0, v - 0.62) * 1.4;
        const wagFreq = this.state === 'pat' ? 8.5 : (this.state === 'drag' ? 11.0 : 3.0);
        const wagAmp = this.state === 'pat' ? 0.042 : (this.state === 'drag' ? 0.048 : 0.024);
        const tailS = Math.sin(P.t * wagFreq - tailDist * 3.8) * wagAmp;
        x += (tailS + P.wind * 1.3) * tailW;
        y += Math.cos(P.t * wagFreq - tailDist * 3.2) * (wagAmp * 0.52) * tailW;
      }

      // 7. Walking locomotion: soft hip sway + alternating step lift (NO stiff hopping!)
      if (this.state === 'walk') {
        const wp = P.walkPhase;
        const sway = Math.sin(wp) * 0.020 * smoothstep(0.95, 0.25, v);
        const bounce = -Math.abs(Math.sin(wp)) * 0.018;
        // Subtle alternating leg lift
        const legZone = smoothstep(0.62, 0.80, v);
        const isLeftLeg = smoothstep(0.53, 0.44, u);
        const isRightLeg = smoothstep(0.47, 0.56, u);
        const liftL = Math.max(0, Math.sin(wp)) * 0.022 * legZone * isLeftLeg;
        const liftR = Math.max(0, -Math.sin(wp)) * 0.022 * legZone * isRightLeg;
        const strideL = Math.cos(wp) * 0.014 * legZone * isLeftLeg;
        const strideR = -Math.cos(wp) * 0.014 * legZone * isRightLeg;
        x += sway + strideL + strideR;
        y += bounce - liftL - liftR;
      }

      // 8. Drag pendulum swing around neck scruff (0.5, 0.10) + dangling lower body lag
      if (Math.abs(P.dragSwing) > 0.001 || this.state === 'drag') {
        const px = 0.5, py = 0.10;
        const dx = x - px, dy = y - py;
        const flex = 0.7 + 0.55 * smoothstep(0.15, 0.90, v); // lower body lags more softly
        const ang = P.dragSwing * flex;
        const ca = Math.cos(ang), sa = Math.sin(ang);
        x = px + dx * ca - dy * sa;
        y = py + dx * sa + dy * ca;
        if (this.state === 'drag') {
          // Cute tiny dangling foot kick
          const footW = smoothstep(0.68, 0.88, v);
          x += Math.sin(P.t * 13.0 + (u > 0.5 ? 2.4 : 0)) * 0.018 * footW;
        }
      }

      // 9. Squash & stretch spring (for pat bounce & soft landing, bottom-anchored!)
      const sq = clamp(P.squish * 0.06, -0.09, 0.09);
      if (Math.abs(sq) > 0.0005) {
        x = 0.5 + (x - 0.5) * (1 - sq * 0.7);
        y = 0.96 + (y - 0.96) * (1 + sq);
      }

      // 10. Smooth horizontal facing turn
      const faceScale = P.faceScale;
      x = 0.5 + (x - 0.5) * faceScale;

      return [x, y];
    }

    stepAndRender(dt) {
      if (!this.ready) return;
      dt = Math.min(dt, 0.05);
      this.time += dt;

      // Natural blinking cadence
      if (this.state === 'sleep') {
        this.blinkProgress = clamp(this.blinkProgress + dt * 5, 0, 1);
      } else if (this.state === 'pat' || this.state === 'drag') {
        this.blinkProgress = 0;
      } else {
        this.nextBlinkAt -= dt;
        if (this.blinkState === 'open' && this.nextBlinkAt <= 0) {
          this.blinkState = 'closing';
        }
        if (this.blinkState === 'closing') {
          this.blinkProgress += dt * 13;
          if (this.blinkProgress >= 1) { this.blinkProgress = 1; this.blinkState = 'opening'; }
        } else if (this.blinkState === 'opening') {
          this.blinkProgress -= dt * 10;
          if (this.blinkProgress <= 0) {
            this.blinkProgress = 0;
            this.blinkState = 'open';
            // Occasional cute double-blink!
            this.nextBlinkAt = Math.random() < 0.22 ? 0.18 : (2.6 + Math.random() * 3.4);
          }
        }
      }

      // Occasional cute cat ear twitch
      this.nextEarAt -= dt;
      if (this.nextEarAt <= 0) {
        if (Math.random() < 0.5) this.earTwitchL.impulse(3.5);
        else this.earTwitchR.impulse(-3.5);
        this.nextEarAt = 3.5 + Math.random() * 4.5;
      }

      // Decay pat happiness & blush
      if (this.state === 'pat') {
        this.patEnergy = clamp(this.patEnergy - dt * 0.35, 0.35, 1);
        this.blushAlpha = clamp(this.blushAlpha + dt * 4.0, 0, 0.85);
      } else {
        this.patEnergy = clamp(this.patEnergy - dt * 1.4, 0, 1);
        this.blushAlpha = clamp(this.blushAlpha - dt * 2.2, 0, 0.85);
      }

      // Walk phase & wind trail
      if (this.state === 'walk') {
        this.walkPhase += dt * 7.2;
        this.windSpring.target = -0.022;
      } else if (this.state !== 'drag') {
        this.windSpring.target = Math.sin(this.time * 0.7) * 0.008;
      }

      // Drag gentle idle pendulum if holding still
      if (this.state === 'drag') {
        this.dragSwingSpring.target = Math.sin(this.time * 4.2) * 0.06;
      } else {
        this.dragSwingSpring.target = 0;
      }

      const P = {
        t: this.time,
        headRot: this.headRotSpring.step(dt),
        headX: this.headXSpring.step(dt),
        headY: this.headYSpring.step(dt),
        dragSwing: this.dragSwingSpring.step(dt),
        squish: this.squishSpring.step(dt),
        faceScale: this.facingSpring.step(dt),
        wind: this.windSpring.step(dt),
        earL: this.earTwitchL.step(dt),
        earR: this.earTwitchR.step(dt),
        walkPhase: this.walkPhase,
        patNod: this.state === 'pat' ? Math.sin(this.time * 9.5) * 0.045 : 0,
        patPress: this.patEnergy * 0.014
      };
      // Avoid zero-width flip flash
      if (Math.abs(P.faceScale) < 0.06) P.faceScale = P.faceScale >= 0 ? 0.06 : -0.06;

      const rig = RIGS[this.outfit] || RIGS.jk;
      const img = this.images[this.outfit];
      if (!img) return;

      // Compute aspect-fit rect inside canvas with generous padding for hair/tail swing
      const cw = this.glCanvas.width, ch = this.glCanvas.height;
      const padFrac = 0.095;
      const availW = cw * (1 - padFrac * 2);
      const availH = ch * (1 - padFrac * 1.5);
      const imgAspect = img.width / img.height;
      let drawH = availH;
      let drawW = drawH * imgAspect;
      if (drawW > availW) {
        drawW = availW;
        drawH = drawW / imgAspect;
      }
      const left = (cw - drawW) / 2;
      const top = ch - drawH - ch * 0.04;

      const toClipX = (px) => (px / cw) * 2 - 1;
      const toClipY = (py) => 1 - (py / ch) * 2;

      // Update mesh vertex positions
      const cols = this.cols, rows = this.rows;
      let vi = 0;
      for (let r = 0; r <= rows; r++) {
        const v = r / rows;
        for (let c = 0; c <= cols; c++) {
          const u = c / cols;
          const [du, dv] = this._deformPoint(u, v, rig, P);
          const px = left + du * drawW;
          const py = top + dv * drawH;
          this.posData[vi++] = toClipX(px);
          this.posData[vi++] = toClipY(py);
        }
      }

      // Render WebGL mesh
      const gl = this.gl;
      gl.viewport(0, 0, cw, ch);
      gl.clearColor(0, 0, 0, 0);
      gl.clear(gl.COLOR_BUFFER_BIT);
      gl.useProgram(this.prog);
      gl.uniform1f(this.uAlpha, 1.0);
      gl.bindTexture(gl.TEXTURE_2D, this.textures[this.outfit]);

      gl.bindBuffer(gl.ARRAY_BUFFER, this.posBuf);
      gl.bufferData(gl.ARRAY_BUFFER, this.posData, gl.DYNAMIC_DRAW);
      gl.enableVertexAttribArray(this.aPos);
      gl.vertexAttribPointer(this.aPos, 2, gl.FLOAT, false, 0, 0);

      gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, this.idxBuf);
      gl.drawElements(gl.TRIANGLES, this.indexCount, gl.UNSIGNED_SHORT, 0);

      // Render 2D Face Expressions (blink, happy ^ ^ eyes, panic > < eyes, blush) locked to deformed head!
      const ctx = this.fxCtx;
      ctx.clearRect(0, 0, cw, ch);

      const mapPt = (u, v) => {
        const [du, dv] = this._deformPoint(u, v, rig, P);
        return [left + du * drawW, top + dv * drawH];
      };

      // Cheek blush when patted
      if (this.blushAlpha > 0.02) {
        [rig.cheekL, rig.cheekR].forEach(([cu, cv]) => {
          const [cx, cy] = mapPt(cu, cv);
          const r = drawW * (rig.isPeek ? 0.09 : 0.048);
          const g = ctx.createRadialGradient(cx, cy, 1, cx, cy, r);
          g.addColorStop(0, `rgba(255, 118, 152, ${(this.blushAlpha * 0.65).toFixed(3)})`);
          g.addColorStop(1, 'rgba(255, 118, 152, 0)');
          ctx.fillStyle = g;
          ctx.beginPath();
          ctx.arc(cx, cy, r, 0, Math.PI * 2);
          ctx.fill();
        });
      }

      const drawEyeExpression = (eye, isRight) => {
        const needOverlay = this.blinkProgress > 0.08 || this.state === 'pat' || this.state === 'drag' || this.state === 'sleep';
        if (!needOverlay) return;

        const [ex, ey] = mapPt(eye.u, eye.v);
        const rx = eye.rx * drawW * Math.abs(P.faceScale);
        const ry = eye.ry * drawH;
        const rot = (eye.rot + P.headRot + P.patNod + P.dragSwing) * (P.faceScale >= 0 ? 1 : -1);
        const strokeW = Math.max(1.4, drawW * (rig.isPeek ? 0.020 : 0.011));

        ctx.save();
        ctx.translate(ex, ey);
        ctx.rotate(rot);

        // Soft feathered skin patch covering original open eye
        const coverAlpha = (this.state === 'pat' || this.state === 'drag' || this.state === 'sleep')
          ? 0.99
          : smoothstep(0.15, 0.72, this.blinkProgress);

        if (coverAlpha > 0.02) {
          ctx.save();
          ctx.globalAlpha = coverAlpha;
          const grad = ctx.createRadialGradient(0, 0, rx * 0.42, 0, 0, rx * 1.24);
          grad.addColorStop(0, rig.skin);
          grad.addColorStop(0.84, rig.skin);
          grad.addColorStop(1, 'rgba(254, 241, 234, 0)');
          ctx.fillStyle = grad;
          ctx.beginPath();
          ctx.ellipse(0, 0, rx * 1.24, ry * 1.28, 0, 0, Math.PI * 2);
          ctx.fill();
          ctx.restore();
        }

        ctx.strokeStyle = rig.lash;
        ctx.lineCap = 'round';
        ctx.lineJoin = 'round';

        if (this.state === 'pat') {
          // Happy curved anime smile eye ^ ^
          ctx.lineWidth = strokeW;
          ctx.beginPath();
          ctx.moveTo(-rx * 0.82, ry * 0.22);
          ctx.quadraticCurveTo(0, -ry * 0.72, rx * 0.82, ry * 0.22);
          ctx.stroke();
        } else if (this.state === 'drag') {
          // Panic anime > < eye
          ctx.lineWidth = strokeW;
          const dir = (isRight ? -1 : 1) * (P.faceScale >= 0 ? 1 : -1);
          ctx.beginPath();
          ctx.moveTo(-rx * 0.62 * dir, -ry * 0.52);
          ctx.lineTo(rx * 0.52 * dir, 0);
          ctx.lineTo(-rx * 0.62 * dir, ry * 0.52);
          ctx.stroke();
        } else {
          // Smooth natural eyelid close (blink / sleep)
          const p = this.blinkProgress;
          if (p > 0.25) {
            ctx.globalAlpha = smoothstep(0.25, 0.8, p);
            ctx.lineWidth = strokeW;
            ctx.beginPath();
            ctx.moveTo(-rx * 0.86, -ry * 0.05);
            ctx.quadraticCurveTo(0, ry * 0.56 * p, rx * 0.86, -ry * 0.05);
            ctx.stroke();
          }
        }
        ctx.restore();
      };

      drawEyeExpression(rig.eyeL, false);
      drawEyeExpression(rig.eyeR, true);
    }
  }

  global.CatgirlMeshEngine = CatgirlMeshEngine;
})(window);
