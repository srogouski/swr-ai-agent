import { NextResponse } from "next/server";
import { getAllowedModelIds, getModelOptions } from "../../../src/lib/model-registry";

export async function GET() {
  try {
    const [modelIds, models] = await Promise.all([
      getAllowedModelIds(),
      getModelOptions(),
    ]);

    const configuredDefault = (process.env.OPENAI_MODEL ?? "").trim();
    const defaultModel = configuredDefault || modelIds[0] || "gpt-4.1-mini";

    return NextResponse.json({
      defaultModel,
      models,
    });
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Failed to load models." },
      { status: 500 },
    );
  }
}
