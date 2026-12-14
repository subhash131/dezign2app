import { describe, it, expect } from "vitest";
import {
  buildAiUsageEvent,
  createLangGraphStreamUsageCollector,
  estimateAiCostUsd,
  extractUsageFromGroqSdkPayload,
  extractUsageFromLangChainOutput,
} from "@workspace/backend/ai/usageUtils";

describe("AI Usage Tracking Helpers", () => {
  it("extracts tokens and model from LangChain usage_metadata and response_metadata", () => {
    const extracted = extractUsageFromLangChainOutput(
      {
        usage_metadata: {
          input_tokens: 1200,
          output_tokens: 350,
          total_tokens: 1550,
          input_token_details: { cache_read: 400 },
          output_token_details: { reasoning: 80 },
        },
        response_metadata: {
          model_name: "openai/gpt-oss-120b",
        },
      },
      { ls_provider: "groq" },
    );

    expect(extracted).toEqual({
      promptTokens: 1200,
      completionTokens: 350,
      totalTokens: 1550,
      cachedTokens: 400,
      reasoningTokens: 80,
      model: "openai/gpt-oss-120b",
      provider: "groq",
    });
  });

  it("avoids double-counted total_tokens from merged @langchain/groq streaming chunks", () => {
    const extracted = extractUsageFromLangChainOutput({
      response_metadata: {
        usage: {
          input_tokens: 728,
          output_tokens: 56,
          prompt_tokens: 728,
          completion_tokens: 56,
          total_tokens: 1568,
          completion_tokens_details: { reasoning_tokens: 33 },
        },
        model_name: "openai/gpt-oss-20b",
      },
    });

    expect(extracted).toEqual({
      promptTokens: 728,
      completionTokens: 56,
      totalTokens: 784,
      cachedTokens: undefined,
      reasoningTokens: 33,
      model: "openai/gpt-oss-20b",
      provider: "groq",
    });
  });

  it("extracts tokens from Groq SDK completion and streaming x_groq chunks", () => {
    const completionUsage = extractUsageFromGroqSdkPayload({
      model: "openai/gpt-oss-20b",
      usage: {
        prompt_tokens: 500,
        completion_tokens: 120,
        total_tokens: 620,
      },
    });
    expect(completionUsage).toEqual({
      promptTokens: 500,
      completionTokens: 120,
      totalTokens: 620,
      cachedTokens: undefined,
      reasoningTokens: undefined,
      model: "openai/gpt-oss-20b",
      provider: "groq",
    });

    const streamChunkUsage = extractUsageFromGroqSdkPayload({
      model: "openai/gpt-oss-20b",
      x_groq: {
        usage: {
          prompt_tokens: 200,
          completion_tokens: 50,
          total_tokens: 250,
        },
      },
    });
    expect(streamChunkUsage?.totalTokens).toBe(250);
  });

  it("estimates cost for known models and returns undefined for unknown models", () => {
    const cost = estimateAiCostUsd("openai/gpt-oss-20b", 1_000_000, 1_000_000);
    expect(cost).toBeCloseTo(0.375, 6);
    expect(estimateAiCostUsd("unknown/custom-model", 1000, 1000)).toBeUndefined();
  });

  it("collects success and error events from LangGraph streamEvents and drains cleanly", () => {
    const collector = createLangGraphStreamUsageCollector({
      projectId: "proj_1",
      chatId: "chat_1",
      feature: "canvas_ai",
      defaultModel: "openai/gpt-oss-20b",
    });

    collector.handleEvent({
      event: "on_chat_model_start",
      run_id: "run_1",
      metadata: { langgraph_node: "intentIdentifier" },
    });
    collector.handleEvent({
      event: "on_chat_model_end",
      run_id: "run_1",
      metadata: { langgraph_node: "intentIdentifier" },
      data: {
        output: {
          usage_metadata: {
            input_tokens: 100,
            output_tokens: 25,
            total_tokens: 125,
          },
          response_metadata: {
            model_name: "openai/gpt-oss-20b",
          },
        },
      },
    });

    collector.handleEvent({
      event: "on_chat_model_start",
      run_id: "run_2",
      metadata: { langgraph_node: "miniDesignAgent" },
    });
    collector.handleEvent({
      event: "on_chat_model_error",
      run_id: "run_2",
      metadata: { langgraph_node: "miniDesignAgent" },
      data: { error: new Error("Rate limit reached") },
    });

    const events = collector.drainEvents();
    expect(events).toHaveLength(2);
    expect(events[0]).toMatchObject({
      projectId: "proj_1",
      chatId: "chat_1",
      feature: "canvas_ai",
      operation: "intentIdentifier",
      provider: "groq",
      model: "openai/gpt-oss-20b",
      promptTokens: 100,
      completionTokens: 25,
      totalTokens: 125,
      status: "success",
    });
    expect(events[1]).toMatchObject({
      feature: "canvas_ai",
      operation: "miniDesignAgent",
      status: "error",
      errorMessage: "Rate limit reached",
    });

    // Second drain is empty
    expect(collector.drainEvents()).toHaveLength(0);
  });

  it("builds normalized usage events with estimated cost", () => {
    const ev = buildAiUsageEvent({
      feature: "code_generator",
      provider: "groq",
      model: "openai/gpt-oss-120b",
      promptTokens: 1000,
      completionTokens: 500,
      totalTokens: 1500,
      status: "success",
    });
    expect(ev.estimatedCostUsd).toBeCloseTo(0.00045, 8);
    expect(typeof ev.createdAt).toBe("number");
  });
});
