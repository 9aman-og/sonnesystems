// 3D viewer for the device studies. Nothing loads until a visitor asks for a model.
(() => {
  'use strict';
  const calm = matchMedia('(prefers-reduced-motion: reduce)');
  const HINT = matchMedia('(pointer: coarse)').matches
    ? 'Swipe sideways to turn it, or use the buttons.'
    : 'Drag to turn it, or use the buttons. On a keyboard, use the arrow keys, plus and minus.';
  const START = {
    glasses: [-.43, .23], locket: [-.55, .3], earphones: [1.16, .26],
    beanie: [-.46, .16], view: [.51, .2], dock: [-.62, .77]
  };
  const MOUNTS = [
    ['Watch', /^(Watch|Lower|Upper) /], ['Pendant', /^Pendant /],
    ['Clip', /^Clip /], ['Keyring', /^Keyring /]
  ];
  // The CAD names are written for engineers. These are the same parts in plain words.
  const WORDS = [
    [/^Position 0?(\d+)$/, 'Sensor position $1'], [/^Contact position/, 'Sensor position'],
    [/^L /, 'Left '], [/^R /, 'Right '], [/ PB1$/, ''], [/^Flush /, ''], [/^Satin /, ''],
    [/^Printable /, ''], [/^Cobalt inlay$/, 'Lid inlay'], [/^Cell /, 'Battery '],
    [/^Main PCB /, 'Circuit board '], [/plane guide/, 'light guide'],
    [/optical cartridge/, 'optics holder'], [/\bmic\b/, 'microphone'],
    [/^LCD and flex/, 'Display and cable'], [/ envelope\b/, ' space']
  ];
  // Match the colours in the pictures.
  const PAINT = { 'Cobalt inlay': [1, .41, .22, 1], 'Printable cradle body': [.27, .3, .34, 1] };
  const VERTEX = `
    attribute vec3 position,normal;
    uniform vec3 center,move;
    uniform vec2 ratio,rotation;
    uniform float radius;
    varying vec3 N,P;
    vec3 turn(vec3 p){
      vec2 c=cos(rotation),s=sin(rotation);
      vec3 q=vec3(p.x*c.x+p.z*s.x,p.y,p.z*c.x-p.x*s.x);
      return vec3(q.x,q.y*c.y-q.z*s.y,q.z*c.y+q.y*s.y);
    }
    void main(){
      N=turn(normal);
      vec3 q=turn(position-center+move);
      P=q/radius;
      gl_Position=vec4(q.xy*ratio,-P.z*.3,1.-P.z*.12);
    }`;
  const FRAGMENT = `
    precision highp float;
    varying vec3 N,P;
    uniform vec4 albedo;
    uniform float textile;
    void main(){
      vec3 n=normalize(N); if(n.z<0.) n=-n;
      vec3 r=reflect(normalize(vec3(P.xy*.18,-1.)),n);
      float key=max(0.,dot(n,normalize(vec3(-.6,1.,.5))));
      float rim=pow(1.-abs(n.z),2.9);
      float upper=smoothstep(.65,.97,r.y);
      float soft=pow(max(0.,dot(r,normalize(vec3(-.8,.65,.52)))),14.);
      float strip=pow(max(0.,dot(r,normalize(vec3(1.,.3,-.3)))),28.);
      vec3 c=albedo.rgb*(.34+key*1.14+upper*.6);
      c+=vec3(.76,.86,1.)*(.36*rim+.18*upper+soft*.6);
      c+=vec3(1.,.87,.71)*strip*.8;
      float knit=fract(sin(dot(floor(gl_FragCoord.xy),vec2(12.9898,78.233)))*43758.54);
      c+=(knit-.5)*(.009+.065*textile);
      gl_FragColor=vec4(c,albedo.a<.99?.20+rim*.32:1.);
    }`;

  const el = (tag, props = {}, ...children) => {
    const node = Object.assign(document.createElement(tag), props);
    node.append(...children);
    return node;
  };
  const plain = name => {
    const text = WORDS.reduce((s, [from, to]) => s.replace(from, to), name);
    return text[0].toUpperCase() + text.slice(1);
  };

  async function read(id) {
    const response = await fetch('/assets/engineering/' + id + '.mesh');
    if (!response.ok) throw new Error('Model unavailable');
    const data = await new Response(response.body.pipeThrough(new DecompressionStream('gzip'))).arrayBuffer();
    const length = new DataView(data).getUint32(0, true);
    let offset = 4 + length;
    const take = (Type, count) => {
      const start = offset;
      offset += count * Type.BYTES_PER_ELEMENT;
      return new Type(data.slice(start, offset));
    };
    return JSON.parse(new TextDecoder().decode(new Uint8Array(data, 4, length))).map(([name, color, count, size]) => {
      const positions = take(Int16Array, 3 * count);
      const min = [Infinity, Infinity, Infinity], max = [-Infinity, -Infinity, -Infinity];
      positions.forEach((x, i) => { min[i % 3] = Math.min(min[i % 3], x); max[i % 3] = Math.max(max[i % 3], x) });
      return {
        name, min, max, positions, size,
        color: PAINT[name] || color,
        center: min.map((x, i) => (x + max[i]) / 2),
        normals: take(Int8Array, 3 * count), triangles: take(Uint16Array, size),
        mount: id === 'locket' ? MOUNTS.findIndex(([, test]) => test.test(name)) : -1
      };
    });
  }

  // How far each part travels when the assembly is separated.
  function travel(id, part, index, middle, reach) {
    if (id === 'earphones') return [0, 0, reach * (index < 3 ? .26 : index === 5 || index === 6 ? -.4 : -.11)];
    if (id === 'beanie') return [0, reach * (index === 0 ? .39 : index < 4 ? -.35 : 0), 0];
    const away = part.center.map((x, i) => x - middle[i]);
    if (id === 'locket') return [away[0] * .5, away[1] * .15, away[2] * 4];
    return away.map(x => x * .7);
  }

  function compile(gl) {
    const program = gl.createProgram();
    for (const [type, source] of [[gl.VERTEX_SHADER, VERTEX], [gl.FRAGMENT_SHADER, FRAGMENT]]) {
      const shader = gl.createShader(type);
      gl.shaderSource(shader, source);
      gl.compileShader(shader);
      gl.attachShader(program, shader);
    }
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw new Error('Shader unavailable');
    gl.useProgram(program);
    const at = {};
    for (const name of ['center', 'move', 'ratio', 'rotation', 'radius', 'albedo', 'textile']) at[name] = gl.getUniformLocation(program, name);
    const inputs = ['position', 'normal'].map(name => gl.getAttribLocation(program, name));
    inputs.forEach(i => gl.enableVertexAttribArray(i));
    return { at, inputs };
  }

  async function build(figure, tools, onLost) {
    const id = figure.dataset.model;
    const canvas = el('canvas', { tabIndex: 0 });
    canvas.setAttribute('role', 'application');
    canvas.setAttribute('aria-label', '3D model of ' + figure.dataset.name + '. Arrow keys turn it, plus and minus zoom, zero resets the view.');
    const gl = canvas.getContext('webgl', { antialias: true, powerPreference: 'low-power' });
    if (!gl || !window.DecompressionStream) throw new Error('3D unavailable');
    const parts = await read(id);
    const { at, inputs } = compile(gl);
    const upload = (data, target = gl.ARRAY_BUFFER) => {
      const buffer = gl.createBuffer();
      gl.bindBuffer(target, buffer);
      gl.bufferData(target, data, gl.STATIC_DRAW);
      return buffer;
    };
    for (const part of parts) {
      part.buffers = [upload(part.positions), upload(part.normals), upload(part.triangles, gl.ELEMENT_ARRAY_BUFFER)];
      part.positions = part.normals = part.triangles = null;
    }
    gl.enable(gl.DEPTH_TEST);
    gl.enable(gl.BLEND);
    gl.blendFuncSeparate(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA, gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    gl.clearColor(0, 0, 0, 1);

    let shown, middle, size, mount = 0, only = -1;
    let [yaw, pitch] = START[id], toYaw = yaw, toPitch = pitch, zoom = 1, toZoom = 1, split = 0, toSplit = 0;
    let waiting = false, drag = null;

    function select() {
      const usable = parts.filter(p => p.mount === -1 || p.mount === mount);
      shown = (only < 0 ? usable : [parts[only]]).slice().sort((a, b) => b.color[3] - a.color[3]);
      const min = [0, 1, 2].map(i => Math.min(...shown.map(p => p.min[i])));
      const max = [0, 1, 2].map(i => Math.max(...shown.map(p => p.max[i])));
      middle = min.map((x, i) => (x + max[i]) / 2);
      size = max.map((x, i) => x - min[i]);
      const reach = Math.max(...size);
      parts.forEach((p, i) => { p.travel = only < 0 ? travel(id, p, i, middle, reach) : [0, 0, 0] });
      schedule();
    }
    function schedule() {
      if (!waiting) { waiting = true; requestAnimationFrame(draw) }
    }
    function draw() {
      waiting = false;
      if (!canvas.clientWidth) return;
      const speed = calm.matches ? 1 : .2;
      yaw += (toYaw - yaw) * speed;
      pitch += (toPitch - pitch) * speed;
      zoom += (toZoom - zoom) * speed;
      split += (toSplit - split) * speed;
      const dpr = Math.min(2, devicePixelRatio);
      const width = Math.round(canvas.clientWidth * dpr), height = Math.round(canvas.clientHeight * dpr);
      if (canvas.width !== width || canvas.height !== height) { canvas.width = width; canvas.height = height }
      gl.viewport(0, 0, width, height);
      gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
      // Leave room for the model at any turn, so nothing is cut off while it rotates.
      const flat = Math.hypot(size[0], size[2]);
      const tall = size[1] * Math.cos(START[id][1]) + flat * Math.sin(START[id][1]);
      const scale = zoom * (1 - split * (/^(glasses|view)$/.test(id) ? .4 : .3)) * Math.min(width * .9 / flat, height * .88 / tall);
      gl.uniform2f(at.rotation, yaw, pitch);
      gl.uniform2f(at.ratio, 2 * scale / width, 2 * scale / height);
      gl.uniform1f(at.radius, Math.hypot(...size) / 2);
      gl.uniform3fv(at.center, middle);
      for (const part of shown) {
        gl.uniform3fv(at.move, part.travel.map(x => x * split));
        gl.uniform4fv(at.albedo, part.color);
        gl.uniform1f(at.textile, /^(Knit shell|Folded cuff)$/.test(part.name) ? 1 : 0);
        gl.depthMask(part.color[3] >= .99);
        const [p, n, t] = part.buffers;
        gl.bindBuffer(gl.ARRAY_BUFFER, p);
        gl.vertexAttribPointer(inputs[0], 3, gl.SHORT, false, 0, 0);
        gl.bindBuffer(gl.ARRAY_BUFFER, n);
        gl.vertexAttribPointer(inputs[1], 3, gl.BYTE, true, 0, 0);
        gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, t);
        gl.drawElements(gl.TRIANGLES, part.size, gl.UNSIGNED_SHORT, 0);
      }
      gl.depthMask(true);
      if (Math.abs(yaw - toYaw) + Math.abs(pitch - toPitch) + Math.abs(zoom - toZoom) + Math.abs(split - toSplit) > .001) schedule();
    }

    const turn = (x, y) => {
      toYaw += x;
      toPitch = Math.max(-1.55, Math.min(1.55, toPitch + y));
      schedule();
    };
    const magnify = factor => { toZoom = Math.max(.6, Math.min(4, toZoom * factor)); schedule() };
    const button = (label, action) => el('button', { type: 'button', textContent: label, onclick: action });
    const picker = (label, options, change) => {
      const select = el('select', { onchange: () => change(Number(select.value)) }, ...options.map(([name, value]) => new Option(name, value)));
      return [el('label', {}, label + ' ', select), select];
    };

    const separate = button('Take apart', () => {
      toSplit = toSplit ? 0 : 1;
      separate.setAttribute('aria-pressed', String(Boolean(toSplit)));
      schedule();
    });
    separate.setAttribute('aria-pressed', 'false');
    const [partLabel, partSelect] = picker('Part', [], value => {
      only = value;
      separate.disabled = only >= 0;
      select();
    });
    const list = () => {
      only = -1;
      separate.disabled = false;
      partSelect.replaceChildren(new Option('All parts', -1), ...parts.flatMap((p, i) =>
        p.mount === -1 || p.mount === mount ? [new Option(plain(p.name), i)] : []));
    };
    list();
    const labels = [partLabel];
    if (id === 'locket') {
      labels.unshift(picker('Mount', MOUNTS.map(([name], i) => [name, i]), value => { mount = value; list(); select() })[0]);
    }
    const reset = () => {
      [toYaw, toPitch] = START[id];
      toZoom = 1;
      toSplit = 0;
      separate.setAttribute('aria-pressed', 'false');
      list();
      select();
    };
    tools.append(
      button('Turn', () => turn(Math.PI / 4, 0)), button('Tilt', () => turn(0, toPitch > 1.2 ? -2.4 : .4)),
      button('Reset', reset), button('Zoom in', () => magnify(1.25)), button('Zoom out', () => magnify(.8)),
      separate, ...labels
    );
    // The dock is one solid cradle, so there is nothing to take apart.
    if (id === 'dock') separate.remove();

    canvas.onpointerdown = e => {
      if (e.button !== 0) return;
      drag = e;
      canvas.setPointerCapture(e.pointerId);
    };
    canvas.onpointermove = e => {
      if (!drag || drag.pointerId !== e.pointerId) return;
      turn((e.clientX - drag.clientX) * .011, (e.clientY - drag.clientY) * .009);
      drag = e;
    };
    canvas.onlostpointercapture = canvas.onpointercancel = () => { drag = null };
    canvas.onkeydown = e => {
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      const action = {
        ArrowLeft: () => turn(-.2, 0), ArrowRight: () => turn(.2, 0),
        ArrowUp: () => turn(0, -.2), ArrowDown: () => turn(0, .2),
        '+': () => magnify(1.25), '=': () => magnify(1.25), '-': () => magnify(.8), 0: reset
      }[e.key];
      if (!action) return;
      e.preventDefault();
      action();
    };
    canvas.addEventListener('webglcontextlost', onLost);
    new ResizeObserver(schedule).observe(canvas);
    select();
    return { canvas, schedule };
  }

  document.querySelectorAll('figure[data-model]').forEach(figure => {
    const frame = figure.querySelector('.frame');
    const picture = frame.querySelector('img');
    const tools = el('div', { className: 'model-tools', hidden: true });
    tools.setAttribute('role', 'group');
    tools.setAttribute('aria-label', 'Controls for the ' + figure.dataset.name + ' model');
    const status = el('output', { className: 'model-status' });
    const toggle = el('button', { type: 'button', className: 'model-toggle', textContent: 'View in 3D' });
    toggle.setAttribute('aria-label', 'View in 3D: ' + figure.dataset.name);
    let model = null;

    function show(open) {
      frame.classList.toggle('is-3d', open);
      picture.hidden = open;
      tools.hidden = !open;
      model.canvas.hidden = !open;
      toggle.textContent = open ? 'Show picture' : 'View in 3D';
      toggle.setAttribute('aria-label', (open ? 'Show picture: ' : 'View in 3D: ') + figure.dataset.name);
      status.textContent = open ? HINT : '';
      if (open) { model.schedule(); model.canvas.focus({ preventScroll: true }) }
    }
    function fail() {
      if (model) { show(false); model.canvas.remove(); model = null }
      tools.replaceChildren();
      status.textContent = '3D is not available in this browser. The picture and the files still work.';
    }
    toggle.onclick = async () => {
      if (!model) {
        toggle.disabled = true;
        status.textContent = 'Loading the model.';
        try {
          model = await build(figure, tools, fail);
          frame.append(model.canvas);
        } catch {
          fail();
          return;
        } finally {
          toggle.disabled = false;
        }
      }
      show(model.canvas.hidden || !frame.classList.contains('is-3d'));
    };
    figure.append(el('div', { className: 'model-bar' }, toggle, status), tools);
  });
})();
