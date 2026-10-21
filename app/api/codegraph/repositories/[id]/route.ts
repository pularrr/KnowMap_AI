import { NextRequest, NextResponse } from "next/server";
import { authorizeRepositoryContext } from "../../../../../server/codegraph/service";

export const runtime = "nodejs";

export async function PATCH(_request: NextRequest, context: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await context.params;
    return NextResponse.json({ repository: await authorizeRepositoryContext(id) });
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : "无法授权源码上下文。" }, { status: 400 });
  }
}
