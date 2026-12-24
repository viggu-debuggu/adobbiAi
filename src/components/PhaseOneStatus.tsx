import { EXACT_MCP_TOOL_NAMES } from "@twiggy/shared";

interface PhaseOneStatusProps {
  restaurantsCount: number;
  dishesCount: number;
}

export function PhaseOneStatus({
  restaurantsCount,
  dishesCount,
}: PhaseOneStatusProps) {
  return (
    <section className="mt-8 w-full max-w-2xl rounded-2xl border border-slate-800 bg-slate-900/70 p-6 text-left shadow-xl">
      <div className="flex items-center justify-between">
        <span className="rounded-full bg-amber-500/15 px-3 py-1 text-xs font-semibold text-amber-300">
          Phase 1 Foundation
        </span>
        <span className="text-xs text-slate-400">PostgreSQL + Prisma + MCP</span>
      </div>

      <div className="mt-5 grid grid-cols-2 gap-4">
        <div className="rounded-xl border border-slate-800 bg-slate-950/70 p-4">
          <div className="text-xs text-slate-400">Seeded Restaurants</div>
          <div className="mt-1 text-2xl font-bold text-slate-100">
            {restaurantsCount}
          </div>
        </div>
        <div className="rounded-xl border border-slate-800 bg-slate-950/70 p-4">
          <div className="text-xs text-slate-400">Seeded Dishes</div>
          <div className="mt-1 text-2xl font-bold text-slate-100">
            {dishesCount}
          </div>
        </div>
      </div>

      <div className="mt-5">
        <h2 className="text-xs font-semibold uppercase tracking-wider text-slate-400">
          Registered MCP Tools ({EXACT_MCP_TOOL_NAMES.length})
        </h2>
        <div className="mt-2 flex flex-wrap gap-2">
          {EXACT_MCP_TOOL_NAMES.map((tool) => (
            <code
              key={tool}
              className="rounded-md border border-slate-700 bg-slate-950 px-2.5 py-1 text-xs text-emerald-300"
            >
              {tool}
            </code>
          ))}
        </div>
      </div>
    </section>
  );
}
