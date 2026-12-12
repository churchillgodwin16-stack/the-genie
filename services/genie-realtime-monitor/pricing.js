"use strict";

function findPrice(rows, model, modality) {
  return rows.find(row => row.model === model && row.modality === modality) || null;
}

function numeric(value) {
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}

function calculateRealtimeUsage(usage, pricingRows) {
  const input = usage.input_token_details || usage.input_tokens_details || {};
  const output = usage.output_token_details || usage.output_tokens_details || {};
  const cached = input.cached_tokens_details || {};
  const audioIn = Math.max(0, Number(input.audio_tokens) || 0);
  const imageIn = Math.max(0, Number(input.image_tokens) || 0);
  const textIn = Math.max(0, Number(input.text_tokens) || 0);
  const audioOut = Math.max(0, Number(output.audio_tokens) || 0);
  const textOut = Math.max(0, Number(output.text_tokens) || 0);
  const modalityTokenTotal = audioIn + imageIn + textIn + audioOut + textOut;
  const providerTotalTokens = Math.max(0, Number(usage.total_tokens) || 0);
  if (providerTotalTokens > 0 && modalityTokenTotal === 0) throw new Error("Realtime provider usage omitted modality token details.");
  const cachedAudio = Math.min(audioIn, Math.max(0, Number(cached.audio_tokens) || 0));
  const cachedImage = Math.min(imageIn, Math.max(0, Number(cached.image_tokens) || 0));
  const cachedText = Math.min(textIn, Math.max(0, Number(cached.text_tokens) || 0));
  const audioPrice = findPrice(pricingRows, "gpt-realtime-2.1-mini", "audio");
  const imagePrice = findPrice(pricingRows, "gpt-realtime-2.1-mini", "image");
  const textPrice = findPrice(pricingRows, "gpt-realtime-2.1-mini", "text");
  if (!audioPrice || !imagePrice || !textPrice) throw new Error("Realtime modality pricing is incomplete.");
  const terms = [
    [audioIn - cachedAudio, numeric(audioPrice.input_usd_per_million)],
    [cachedAudio, numeric(audioPrice.cached_input_usd_per_million)],
    [imageIn - cachedImage, numeric(imagePrice.input_usd_per_million)],
    [cachedImage, numeric(imagePrice.cached_input_usd_per_million)],
    [textIn - cachedText, numeric(textPrice.input_usd_per_million)],
    [cachedText, numeric(textPrice.cached_input_usd_per_million)],
    [audioOut, numeric(audioPrice.output_usd_per_million)],
    [textOut, numeric(textPrice.output_usd_per_million)]
  ];
  if (terms.some(([tokens, rate]) => tokens > 0 && rate === null)) throw new Error("Realtime pricing contains a missing modality rate.");
  const costUsd = terms.reduce((sum, [tokens, rate]) => sum + tokens * (rate || 0), 0) / 1000000;
  return {
    input_tokens: audioIn + imageIn + textIn,
    output_tokens: audioOut + textOut,
    cost_usd: costUsd,
    cost_micro_usd: Math.ceil(costUsd * 1000000),
    pricing_version: audioPrice.pricing_version || "unverified",
    breakdown: { audioIn, imageIn, textIn, audioOut, textOut, cachedAudio, cachedImage, cachedText }
  };
}

function calculateTranscriptionUsage(usage, pricingRows, model) {
  if (!usage || typeof usage !== "object") throw new Error("Transcription usage payload is missing.");
  const price = findPrice(pricingRows, model, "audio");
  if (!price) throw new Error("Transcription pricing is missing for " + model + ".");
  if (usage.type === "duration") {
    const seconds = Number(usage.seconds);
    const perMinute = numeric(price.per_minute_usd);
    if (!Number.isFinite(seconds) || seconds < 0 || perMinute === null) {
      throw new Error("Transcription duration usage or per-minute pricing is invalid for " + model + ".");
    }
    const costUsd = (seconds / 60) * perMinute;
    return {
      cost_usd: costUsd,
      cost_micro_usd: Math.ceil(costUsd * 1000000),
      input_tokens: 0,
      output_tokens: 0,
      audio_seconds: Math.ceil(seconds),
      pricing_version: price.pricing_version || "unverified"
    };
  }
  if (usage.type === "tokens") {
    const inputTokens = Number(usage.input_tokens);
    const outputTokens = Number(usage.output_tokens);
    const inputRate = numeric(price.input_usd_per_million);
    const outputRate = numeric(price.output_usd_per_million);
    if (!Number.isFinite(inputTokens) || inputTokens < 0 || !Number.isFinite(outputTokens) || outputTokens < 0
      || (inputTokens > 0 && inputRate === null) || (outputTokens > 0 && outputRate === null)) {
      throw new Error("Transcription token usage or pricing is incomplete for " + model + ".");
    }
    const costUsd = (inputTokens * (inputRate || 0) + outputTokens * (outputRate || 0)) / 1000000;
    return {
      cost_usd: costUsd,
      cost_micro_usd: Math.ceil(costUsd * 1000000),
      input_tokens: inputTokens,
      output_tokens: outputTokens,
      audio_seconds: 0,
      pricing_version: price.pricing_version || "unverified"
    };
  }
  throw new Error("Transcription usage evidence has an unsupported shape.");
}

module.exports = { findPrice, numeric, calculateRealtimeUsage, calculateTranscriptionUsage };
