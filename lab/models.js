"use strict";

(function () {
  const cat = [
    [.62, .27], [.72, .16], [.54, .21], [.68, .24], [.74, .28], [.55, .19],
    [.63, .11], [.66, .35], [.57, .25], [.73, .19], [.71, .33], [.59, .22],
    [.63, .16], [.68, .37], [.55, .28], [.72, .17],
  ];
  const mixed = [
    [.49, .47], [.60, .62], [.45, .48], [.53, .49], [.50, .53], [.66, .64],
    [.39, .43], [.59, .56], [.58, .58], [.46, .49], [.64, .63], [.47, .46],
    [.52, .54], [.60, .59], [.33, .38], [.65, .63],
  ];
  const spikeInputs = {
    cat,
    dog: cat.map(([catInput, dogInput]) => [dogInput, catInput]),
    mixed,
  };
  const observations = {
    noise: [.24, .25, .21, .81, .26, .23, .24, .25, .21, .24, .24, .27],
    reuse: [.22, .26, .61, .64, .60, .63, .61, .25, .22, .22, .26, .24],
    shift: [.24, .23, .25, .83, .86, .81, .85, .84, .80, .82, .85, .83],
  };
  const knownStart = [.24, .62];
  const margin = .12;
  const minimumGain = .08;

  function spikeStep(history, { sample, threshold, leak, earlyExit }) {
    const tick = history.length + 1;
    const previous = history.at(-1);
    const input = spikeInputs[sample][tick - 1];
    if (!input || previous?.finished) return null;

    const prior = previous?.remaining ?? [0, 0];
    const potential = input.map((current, index) => prior[index] * leak + current);
    const spikes = potential.map(voltage => Math.floor(voltage / threshold));
    const remaining = potential.map((voltage, index) => voltage - spikes[index] * threshold);
    const totals = spikes.map((count, index) => count + (previous?.totals[index] ?? 0));
    const lead = totals[0] - totals[1];
    const atEnd = tick === spikeInputs[sample].length;
    const stoppedEarly = earlyExit && tick >= 4 && Math.abs(lead) >= 2 && !atEnd;

    return { tick, input, potential, spikes, remaining, totals, lead, stoppedEarly, finished: stoppedEarly || atEnd };
  }

  function eosStep(history, { sample, required }) {
    const tick = history.length + 1;
    const previous = history.at(-1);
    const known = previous?.known ?? knownStart;
    const active = previous?.active ?? knownStart[0];
    const prior = previous?.candidate ?? null;
    const prediction = active;
    const trialPrediction = prior?.value ?? null;
    const observed = observations[sample][tick - 1];
    if (observed === undefined) return null;

    const error = Math.abs(observed - prediction);
    const trialError = trialPrediction === null ? null : Math.abs(observed - trialPrediction);
    const nearest = known.reduce((best, value) => Math.abs(observed - value) < Math.abs(observed - best) ? value : best, active);
    const row = {
      tick, prediction, trialPrediction, observed, error, trialError, active, known,
      candidate: null, receipt: previous?.receipt ?? null, action: "Keep",
      detail: "The active prediction matches this observation.",
      finished: tick === observations[sample].length,
    };

    if (Math.abs(observed - nearest) <= margin) {
      row.active = nearest;
      if (nearest !== active) {
        row.action = "Reuse";
        row.detail = "A stored regime already explains this observation.";
      } else if (prior) {
        row.action = "Discard";
        row.detail = "The active regime explains fresh evidence. The candidate is dropped.";
      }
      return row;
    }

    if (prior && trialError <= margin && error - trialError >= minimumGain) {
      const confirmed = [...prior.confirmed, tick];
      if (confirmed.length >= required) {
        row.active = prior.value;
        row.known = [...known, prior.value];
        row.receipt = { value: prior.value, proposedAt: prior.proposedAt, confirmed, acceptedAt: tick };
        row.action = "Commit";
        row.detail = "The candidate earned enough fresh confirmations. It is now active.";
      } else {
        row.candidate = { ...prior, confirmed };
        row.action = "Confirm";
        row.detail = "The candidate predicted this observation more closely. It stays in review.";
      }
      return row;
    }

    row.candidate = { value: observed, proposedAt: tick, confirmed: [] };
    row.action = prior ? "Replace trial" : "Propose";
    row.detail = "An unexplained observation starts a trial. It contributes zero confirmations.";
    return row;
  }

  const models = {
    spikeStep,
    eosStep,
    spikeLength: spikeInputs.cat.length,
    eosLength: observations.noise.length,
  };
  if (typeof module === "object" && module.exports) module.exports = models;
  else window.SonneLabModels = models;
})();
