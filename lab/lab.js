"use strict";

const models = window.SonneLabModels;
const colors = {
  amber: "#f3b581",
  blue: "#a1c5da",
  trial: "#d1c6b3",
  grid: "#45433f",
  label: "#bcb4a7",
};

const decimal = value => value == null ? "·" : value.toFixed(2);

function drawChart(canvas, history, options, spike) {
  const bounds = canvas.getBoundingClientRect();
  if (!bounds.width || !bounds.height) return;
  const scale = Math.min(window.devicePixelRatio || 1, 3);
  canvas.width = Math.round(bounds.width * scale);
  canvas.height = Math.round(bounds.height * scale);
  const ctx = canvas.getContext("2d");
  if (!ctx) return;
  ctx.scale(scale, scale);
  const left = 38;
  const right = bounds.width - 13;
  const top = 16;
  const bottom = bounds.height - (spike ? 75 : 32);
  const count = spike ? models.spikeLength : models.eosLength;
  const max = spike ? options.threshold + .8 : 1;
  const x = tick => left + (right - left) * (tick - 1) / (count - 1);
  const y = value => bottom - (bottom - top) * value / max;

  ctx.font = "10px monospace";
  ctx.fillStyle = colors.label;
  ctx.strokeStyle = colors.grid;
  ctx.lineWidth = 1;
  ctx.textAlign = "right";
  ctx.textBaseline = "middle";
  for (let line = 0; line <= 4; line++) {
    const value = max * line / 4;
    const height = y(value);
    ctx.beginPath();
    ctx.moveTo(left, height);
    ctx.lineTo(right, height);
    ctx.stroke();
    ctx.fillText(value.toFixed(2), left - 6, height);
  }
  ctx.textAlign = "center";
  for (let tick = 1; tick <= count; tick++) {
    ctx.beginPath();
    ctx.moveTo(x(tick), top);
    ctx.lineTo(x(tick), bottom);
    ctx.stroke();
    if (tick === 1 || tick % 4 === 0) ctx.fillText(String(tick), x(tick), bounds.height - 11);
  }

  function stroke(values, color, dash = []) {
    ctx.strokeStyle = color;
    ctx.fillStyle = color;
    ctx.lineWidth = 2;
    ctx.setLineDash(dash);
    ctx.beginPath();
    let connected = false;
    values.forEach((value, index) => {
      if (value === null) {
        connected = false;
        return;
      }
      if (connected) ctx.lineTo(x(index + 1), y(value));
      else ctx.moveTo(x(index + 1), y(value));
      connected = true;
    });
    ctx.stroke();
    ctx.setLineDash([]);
    values.forEach((value, index) => {
      if (value === null) return;
      ctx.beginPath();
      ctx.arc(x(index + 1), y(value), 2.45, 0, Math.PI * 2);
      ctx.fill();
    });
  }

  if (spike) {
    ctx.strokeStyle = colors.trial;
    ctx.setLineDash([4, 5]);
    ctx.beginPath();
    ctx.moveTo(left, y(options.threshold));
    ctx.lineTo(right, y(options.threshold));
    ctx.stroke();
    ctx.setLineDash([]);
    [colors.amber, colors.blue].forEach((color, unit) => {
      stroke(history.map(row => row.potential[unit]), color);
      const lane = bottom + 17 + unit * 16;
      ctx.fillStyle = colors.label;
      ctx.textAlign = "right";
      ctx.fillText(unit === 0 ? "Cat" : "Dog", left - 6, lane);
      ctx.strokeStyle = colors.grid;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(left, lane);
      ctx.lineTo(right, lane);
      ctx.stroke();
      ctx.fillStyle = color;
      history.forEach((row, index) => {
        if (row.spikes[unit]) ctx.fillRect(x(index + 1) - 2, lane - 5, 4, 10);
      });
    });
  } else {
    stroke(history.map(row => row.prediction), colors.blue);
    stroke(history.map(row => row.trialPrediction), colors.trial, [4, 3]);
    stroke(history.map(row => row.observed), colors.amber);
    const accepted = history.at(-1)?.receipt;
    if (accepted) {
      ctx.strokeStyle = colors.amber;
      ctx.lineWidth = 1;
      ctx.setLineDash([4, 4]);
      ctx.beginPath();
      ctx.moveTo(x(accepted.acceptedAt), top);
      ctx.lineTo(x(accepted.acceptedAt), bottom);
      ctx.stroke();
      ctx.setLineDash([]);
    }
  }
}

function renderSpike(root, history, options) {
  const line = history.at(-1);
  const tick = history.length;
  const decision = line?.finished
    ? line.lead === 0 ? "No decision" : line.lead > 0 ? "Cat-like" : "Dog-like"
    : tick ? "Collecting spikes" : "Waiting for input";
  const detail = !line ? "Run a sequence or advance one tick at a time."
    : line.stoppedEarly ? "A two-spike lead triggered an early exit."
    : line.finished ? "The run reached its final tick." : "Inputs charge both units. A spike releases charge.";
  root.querySelector("[data-counter]").textContent = tick + " / " + models.spikeLength + " ticks";
  root.querySelector("[data-cat]").textContent = line?.totals[0] ?? 0;
  root.querySelector("[data-dog]").textContent = line?.totals[1] ?? 0;
  root.querySelector("[data-decision]").textContent = decision;
  root.querySelector("[data-status]").textContent = detail;
  root.querySelector("[data-threshold]").textContent = decimal(options.threshold);
  root.querySelector("[data-leak]").textContent = Math.round(options.leak * 100) + "%";
  return "Tick " + tick + ". " + decision + ". " + detail;
}

function renderEOS(root, history, options) {
  const line = history.at(-1);
  const count = line?.candidate?.confirmed.length ?? line?.receipt?.confirmed.length ?? 0;
  const detail = line?.detail ?? "Run the sequence or reveal one observation at a time.";
  const receipt = line?.receipt;
  root.querySelector("[data-counter]").textContent = history.length + " / " + models.eosLength + " observations";
  root.querySelector("[data-active]").textContent = decimal(line?.active ?? .24);
  root.querySelector("[data-evidence]").textContent = count + " / " + options.required;
  root.querySelector("[data-decision]").textContent = line?.action ?? "Waiting for input";
  root.querySelector("[data-status]").textContent = detail;
  root.querySelector("[data-receipt]").textContent = receipt
    ? "Committed " + decimal(receipt.value) + " at tick " + receipt.acceptedAt + ". Proposed at tick " + receipt.proposedAt + ". Confirmed at ticks " + receipt.confirmed.join(", ") + "."
    : "No committed update in this run.";
  return "Observation " + history.length + ". " + detail;
}

function mountDemo(root) {
  const spike = root.dataset.demo === "spike";
  const run = root.querySelector("[data-play]");
  const step = root.querySelector("[data-step]");
  const reset = root.querySelector("[data-reset]");
  const chart = root.querySelector("[data-chart]");
  const rows = root.querySelector("[data-rows]");
  const announce = root.querySelector("[data-announce]");
  const controls = root.querySelector(".lab-controls");
  const advance = spike ? models.spikeStep : models.eosStep;
  const render = spike ? renderSpike : renderEOS;
  let timer = null;
  let history = [];
  let options;
  let message;

  function paint() {
    message = render(root, history, options);
    drawChart(chart, history, options, spike);
    run.textContent = timer !== null ? "Pause" : history.at(-1)?.finished ? "Run again" : history.length ? "Resume" : "Run";
    step.disabled = timer !== null || !!history.at(-1)?.finished;
    reset.disabled = history.length === 0;
  }

  function stop() {
    if (timer !== null) window.clearInterval(timer);
    timer = null;
  }

  function clear(shouldAnnounce = false) {
    stop();
    history = [];
    rows.replaceChildren();
    options = {};
    for (const field of controls.querySelectorAll("[data-setting]")) {
      options[field.dataset.setting] = field.type === "range" || field.dataset.setting === "required"
        ? Number(field.value)
        : field.type === "checkbox" ? field.checked : field.value;
    }
    paint();
    announce.textContent = shouldAnnounce ? "Simulation reset." : "";
  }

  function stepOnce(shouldAnnounce) {
    const row = advance(history, options);
    if (!row) return;
    history.push(row);
    const values = spike
      ? [row.tick, ...row.input.map(decimal), ...row.potential.map(decimal), row.spikes.join(" / ")]
      : [row.tick, decimal(row.prediction), decimal(row.trialPrediction), decimal(row.observed), row.action];
    const tr = rows.insertRow();
    for (const value of values) tr.insertCell().textContent = value;
    if (row.finished) stop();
    const moveFocus = row.finished && document.activeElement === step;
    paint();
    if (moveFocus) run.focus({ preventScroll: true });
    if (shouldAnnounce || row.finished) announce.textContent = message;
  }

  run.addEventListener("click", () => {
    if (timer !== null) {
      stop();
      paint();
      announce.textContent = "Paused at " + (spike ? "tick " : "observation ") + history.length + ".";
      return;
    }
    if (history.at(-1)?.finished) clear();
    timer = window.setInterval(() => stepOnce(false), spike ? 320 : 470);
    stepOnce(false);
  });
  step.addEventListener("click", () => stepOnce(true));
  reset.addEventListener("click", () => {
    clear(true);
    run.focus({ preventScroll: true });
  });
  controls.addEventListener("input", () => clear());
  window.addEventListener("pagehide", () => {
    stop();
    paint();
  });
  new ResizeObserver(() => drawChart(chart, history, options, spike)).observe(chart);
  controls.disabled = false;
  clear();
}

document.querySelectorAll("[data-demo]").forEach(mountDemo);
