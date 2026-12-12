"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const { calculateRealtimeUsage, calculateTranscriptionUsage } = require("../pricing");

const rows = [
  { model: "gpt-realtime-2.1-mini", modality: "audio", pricing_version: "test-v1", input_usd_per_million: 10, cached_input_usd_per_million: 0.3, output_usd_per_million: 20 },
  { model: "gpt-realtime-2.1-mini", modality: "image", pricing_version: "test-v1", input_usd_per_million: 0.8, cached_input_usd_per_million: 0.08, output_usd_per_million: null },
  { model: "gpt-realtime-2.1-mini", modality: "text", pricing_version: "test-v1", input_usd_per_million: 0.6, cached_input_usd_per_million: 0.06, output_usd_per_million: 2.4 },
  { model: "gpt-4o-mini-transcribe", modality: "audio", pricing_version: "test-v1", input_usd_per_million: 1.25, output_usd_per_million: 5, per_minute_usd: 0.003 },
  { model: "gpt-live-transcribe", modality: "audio", pricing_version: "test-v1", input_usd_per_million: null, output_usd_per_million: null, per_minute_usd: 0.017 }
];

test("Realtime usage prices cached and uncached audio, image and text modalities", () => {
  const result = calculateRealtimeUsage({
    total_tokens: 255,
    input_token_details: {
      audio_tokens: 100, image_tokens: 20, text_tokens: 30,
      cached_tokens_details: { audio_tokens: 10, image_tokens: 5, text_tokens: 10 }
    },
    output_token_details: { audio_tokens: 40, text_tokens: 50 }
  }, rows);
  assert.equal(result.cost_micro_usd, 1848);
  assert.equal(result.pricing_version, "test-v1");
});

test("gpt-live-transcribe bills exact fractional duration, not rounded whole seconds", () => {
  const result = calculateTranscriptionUsage({ type: "duration", seconds: 3.75 }, rows, "gpt-live-transcribe");
  assert.equal(result.cost_usd, 3.75 / 60 * 0.017);
  assert.equal(result.cost_micro_usd, 1063);
  assert.equal(result.audio_seconds, 4);
});

test("gpt-4o-mini-transcribe uses provider token usage instead of its average per-minute estimate", () => {
  const result = calculateTranscriptionUsage({ type: "tokens", input_tokens: 13, output_tokens: 9 }, rows, "gpt-4o-mini-transcribe");
  assert.equal(result.cost_usd, (13 * 1.25 + 9 * 5) / 1000000);
  assert.equal(result.cost_micro_usd, 62);
  assert.equal(result.input_tokens, 13);
  assert.equal(result.output_tokens, 9);
});

test("incomplete token usage is rejected rather than recorded as zero cost", () => {
  assert.throws(
    () => calculateTranscriptionUsage({ type: "tokens", input_tokens: 12 }, rows, "gpt-4o-mini-transcribe"),
    /incomplete/
  );
});
