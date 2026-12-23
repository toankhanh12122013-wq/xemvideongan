import { syncMindfulState } from "@/lib/mindful";

export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  try {
    const body = await req.json();
    const result = await syncMindfulState(body);
    return Response.json({ ok: true, ...result });
  } catch (e: any) {
    return Response.json(
      { ok: false, error: e instanceof Error ? e.message : "Không lưu được dữ liệu." },
      { status: Number(e?.status) || 500 },
    );
  }
}
