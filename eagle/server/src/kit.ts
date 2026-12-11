// UTO-13260 (ask 6081): the resource kit (utopia-models/resource-kit, public, Apache-2.0) is free value for every workspace.
// The owner's /api/kit also says which of his hunts and roosts used each entry; that is his data. This keeps the entries and drops the usage.
type Json = Record<string, any>;
export function publicKit(kit: Json): Json {
  const domains = (Array.isArray(kit?.domains) ? kit.domains : []).map((d: Json) => ({
    ...d,
    entries: (Array.isArray(d?.entries) ? d.entries : []).map((e: Json) => {
      const { uses: _u, by_job: _b, recent: _r, ...rest } = e || {};
      return { ...rest, uses: 0 };
    }),
  }));
  const { uses_readable: _x, ...top } = kit || {};
  return { ...top, domains, used: 0, uses_readable: {} };
}
